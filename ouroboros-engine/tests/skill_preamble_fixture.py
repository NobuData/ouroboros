"""Every instruction of the shipped skills a skill-mode stage cannot honour (#2157, FS.1).

The skill workflow pack (V163) runs ``.claude/skills/{implement,code-review,fix-code}/SKILL.md``
verbatim as skill-mode stages. They are written for a person at a CLI, and the stage's agent
has five file tools and nothing else, so the engine's preamble
(:mod:`ouroboros_engine.execution.skill_preamble`) tells it what to do instead. This module is
the ledger between the two:

* :func:`skill_needles` finds, in a SKILL.md, each instruction the executor cannot honour — a
  shell block (by its first line), a command written in backticks (``gh``, ``git``, ``yarn``,
  ``uv``…), or a call to stop and ask a person or switch to plan mode;
* :data:`UNHONOURABLE` lists each one per skill, with the preamble clause that covers it.

``test_skill_preamble.py`` holds the two equal: a new such instruction in a SKILL.md fails until
it is listed here under the clause that answers it — and a clause that answers none of them
is one the preamble does not need.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Final

#: The repository's skills, from this file rather than the working directory.
SKILLS_ROOT: Final = Path(__file__).resolve().parents[2] / ".claude" / "skills"

#: The skills the pack ships.
PACK_SKILLS: Final = ("implement", "code-review", "fix-code")

#: A command written in backticks: a tool the stage is not offered, or a check it cannot run.
_COMMAND = re.compile(
    r"`((?:gh|git|yarn|npx|npm|uv|make|docker|go|curl|nice|scripts/)\b[^`]*)`"
)

#: A call for a person, or for plan mode — up to the end of its clause.
_ASK = re.compile(r"(?i)\bplan mode\b|\bask\b[^.;:]*")

#: The fence languages a shell block is written in.
_SHELL_FENCES: Final = frozenset({"bash", "sh"})


def skill_needles(text: str) -> list[str]:
    """Each instruction in a SKILL.md that a skill-mode stage cannot honour.

    Args:
        text: The whole SKILL.md.

    Returns:
        One needle per instruction, first occurrence order, without repeats: a shell block's
        first non-blank line; each backticked command; each plan-mode or ask phrase, up to
        the next ``.``, ``;`` or ``:``. Text inside any fenced block is read only as a shell
        block, never for phrases.
    """
    needles: list[str] = []
    fence: str | None = None
    first_seen = False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("```"):
            fence = stripped[3:] if fence is None else None
            first_seen = False
            continue
        if fence is not None:
            if fence in _SHELL_FENCES and stripped and not first_seen:
                needles.append(stripped)
                first_seen = True
            continue
        needles.extend(_COMMAND.findall(stripped))
        needles.extend(found.group(0).strip() for found in _ASK.finditer(stripped))
    return list(dict.fromkeys(needles))


def read_skill(slug: str) -> str:
    """A shipped skill's SKILL.md.

    Args:
        slug: One of :data:`PACK_SKILLS`.

    Returns:
        The file's text.
    """
    return (SKILLS_ROOT / slug / "SKILL.md").read_text(encoding="utf-8")


#: Per skill: each needle :func:`skill_needles` finds → the preamble clause that covers it.
UNHONOURABLE: Final[dict[str, dict[str, str]]] = {
    "implement": {
        "gh": "tools",
        "Ask every open question in one round, as soon as the gaps are known": "ask",
        "PLAN MODE": "ask",
        "git checkout main": "publish",
        "git checkout -b ticket-<number>": "publish",
        "ask whether to reset or reuse": "ask",
        "yarn screenshots --only <id>": "generated",
        "yarn gen:config-reference": "generated",
        "yarn check:cli-flags": "checks",
        "yarn check:coverage": "checks",
        "yarn lint": "checks",
        "uv run ruff check .": "checks",
        "yarn test": "checks",
        "go test": "checks",
        "yarn build": "checks",
        "nice -n 10": "checks",
        '. "$(git rev-parse --show-toplevel)/.claude/skills/implement/budget.sh"'
        " && nice -n 10 <test command below>": "checks",
        "yarn typecheck": "checks",
        "npx jest --maxWorkers=$HALF --workerIdleMemoryLimit=${HEAP_MB}M": "checks",
        "yarn test --maxWorkers=$HALF": "checks",
        "yarn api:sync": "generated",
        "uv run ruff format --check .": "checks",
        "uv run pytest": "checks",
        "scripts/run-tests.sh ouroboros-db/tests": "checks",
        "make lint": "checks",
        "scripts/run-tests.sh scripts/tests": "checks",
        "yarn check:*": "checks",
        "git add -A": "publish",
        "git push origin ticket-<number>": "publish",
        "gh pr create \\": "publish",
        "ask before creating the PR": "ask",
    },
    "code-review": {
        "gh": "tools",
        "gh pr view <pr-number> --repo <owner>/<repo> --json "
        "title,body,baseRefName,headRefName,author,labels,files": "tools",
        "gh pr diff <pr-number> --repo <owner>/<repo>": "tools",
        "gh pr view <pr-number> --repo <owner>/<repo> --json files "
        "--jq '.files[].path'": "tools",
        "yarn": "checks",
        "uv": "checks",
        "gh api repos/<owner>/<repo>/pulls/<pr-number>/reviews \\": "publish",
        'gh pr comment <pr-number> --body "<comment-body>"': "publish",
        'gh pr comment <pr-number> --body "<summary>"': "publish",
        "ask": "ask",
    },
    "fix-code": {
        "gh": "tools",
        "plan mode": "ask",
        "ask for clarification": "ask",
        "gh pr view <number> --repo <owner>/<repo> --json "
        "title,body,headRefName,baseRefName,author,state,reviewComments,comments": "tools",
        "git checkout <branch-name>": "publish",
        "ask** before proceeding": "ask",
        "yarn build": "checks",
        "yarn test": "checks",
        "git add -A": "publish",
        "git push origin <branch-name>": "publish",
        "gh pr comment <number> --repo <owner>/<repo> --body \"$(cat <<'EOF'": "publish",
        "ask": "ask",
        "git checkout main": "publish",
    },
}
