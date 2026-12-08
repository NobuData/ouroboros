"""The engine's preamble before a skill-mode stage's skill (#2157, FS.1).

The preamble's text and the open-question reader are unit-tested here; the shipped skills are
held against the preamble through ``skill_preamble_fixture.py``; and every seeded skill-mode
stage — the pack's templates as the migrations ship them — is rendered as the interpreter
renders it, to show the preamble comes first.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from ouroboros_engine.execution.events import ModelTurn
from ouroboros_engine.execution.executors.claude_agent_tools import OFFERED_TOOLS
from ouroboros_engine.execution.skill_preamble import (
    OPEN_QUESTION_MARKER,
    PREAMBLE_CLAUSES,
    PREAMBLE_TOOLS,
    open_question,
    skill_preamble,
)
from ouroboros_engine.execution.skills import ResolvedSkill, strip_frontmatter
from ouroboros_engine.execution.stage import render_prompt
from ouroboros_engine.workflows.dsl import LlmConfig
from skill_preamble_fixture import (
    PACK_SKILLS,
    UNHONOURABLE,
    read_skill,
    skill_needles,
)

#: Where ``ouroboros-db``'s migrations live.
_MIGRATIONS = Path(__file__).resolve().parents[2] / "ouroboros-db" / "migrations"

#: The migration that ships the pack (V163), and its dollar-quote tag per template.
_PACK = _MIGRATIONS / "V163__skill_workflow_pack.sql"
_PACK_TAGS = {
    "implement": "implement_v1",
    "code-review": "code_review_v1",
    "fix-code": "fix_code_v1",
}

#: The migration that ships implement v2's stage prompt (V164), and the prompt's tag.
_IMPLEMENT_V2 = _MIGRATIONS / "V164__implement_prompt_no_changelog.sql"
_IMPLEMENT_V2_TAG = "implement_prompt_v2"


def _quoted(path: Path, tag: str) -> str:
    """The one body a migration writes under a dollar-quote tag.

    Args:
        path: The migration.
        tag: The tag, without its dollar signs.

    Returns:
        The text between the tags.
    """
    found = re.findall(
        rf"\${tag}\$(.*?)\${tag}\$", path.read_text(encoding="utf-8"), re.DOTALL
    )
    assert len(found) == 1, f"{path.name} writes ${tag}$ {len(found)} times"
    return found[0]


def _seeded_skill_stages() -> list[tuple[str, dict[str, Any]]]:
    """Every skill-mode stage the shipped templates carry, at their latest version.

    Returns:
        ``(template slug, node)`` per ``llm`` node in skill mode, implement's prompt as V164
        ships it.
    """
    stages: list[tuple[str, dict[str, Any]]] = []
    for slug, tag in _PACK_TAGS.items():
        document = json.loads(_quoted(_PACK, tag))
        for node in document["nodes"]:
            if node["type"] == "llm" and node["config"]["mode"] == "skill":
                if node["id"] == "implement":
                    node["config"]["prompt_template"] = _quoted(
                        _IMPLEMENT_V2, _IMPLEMENT_V2_TAG
                    )
                stages.append((slug, node))
    return stages


# --- the preamble ---------------------------------------------------------------------------


def test_the_preamble_names_exactly_the_tools_the_executor_offers() -> None:
    assert PREAMBLE_TOOLS == OFFERED_TOOLS


def test_the_preamble_names_every_offered_tool_and_each_clause() -> None:
    preamble = skill_preamble()

    assert preamble.startswith("<engine>\n")
    assert preamble.endswith("\n</engine>")
    assert f"you are offered {', '.join(OFFERED_TOOLS)}" in preamble
    for text in PREAMBLE_CLAUSES.values():
        assert f"- {text}" in preamble
    assert f"`{OPEN_QUESTION_MARKER}`" in preamble


def test_the_preamble_states_what_the_engine_does_and_what_cannot_be_produced() -> None:
    preamble = skill_preamble()

    for promise in (
        "commits your edits",
        "pushes them",
        "opens or updates the pull request",
    ):
        assert promise in PREAMBLE_CLAUSES["publish"]
    assert "lint, build and tests run as farm stages" in PREAMBLE_CLAUSES["checks"]
    for artefact in ("generated files", "lockfiles", "screenshots", "binary"):
        assert artefact in PREAMBLE_CLAUSES["generated"]
    assert "no shell, no `git`, no `gh`, no network, no plan mode" in preamble


def test_apply_puts_the_preamble_before_the_skill_and_the_skill_before_the_prompt() -> (
    None
):
    skill = ResolvedSkill(slug="implement", source="registry", body="Body.", version=1)

    prompt = skill.apply("The stage prompt.")

    assert prompt.startswith(skill_preamble())
    assert (
        prompt.index("</engine>")
        < prompt.index('<skill name="implement">\nBody.\n</skill>')
        < prompt.index("The stage prompt.")
    )


# --- the shipped skills, against the preamble -------------------------------------------------


@pytest.mark.parametrize("slug", PACK_SKILLS)
def test_every_unhonourable_instruction_is_listed_against_a_clause(slug: str) -> None:
    found = skill_needles(read_skill(slug))
    listed = UNHONOURABLE[slug]

    unlisted = [needle for needle in found if needle not in listed]
    stale = [needle for needle in listed if needle not in found]
    assert not unlisted, (
        f"{slug}/SKILL.md asks for what a skill-mode stage cannot do; list each in "
        f"skill_preamble_fixture.UNHONOURABLE under the preamble clause that covers it: "
        f"{unlisted}"
    )
    assert not stale, f"no longer in {slug}/SKILL.md — drop from the fixture: {stale}"


def test_every_listed_clause_is_in_the_preamble_and_every_clause_is_needed() -> None:
    used = {clause for listed in UNHONOURABLE.values() for clause in listed.values()}

    assert used <= set(PREAMBLE_CLAUSES)
    # `tools` is needed whatever the skills say; every other clause answers an instruction.
    assert set(PREAMBLE_CLAUSES) == used


def test_the_needles_are_shell_blocks_commands_and_calls_for_a_person() -> None:
    text = (
        "Run `yarn lint` first. If unsure, stop and ask. Then:\n"
        "```bash\ngit add -A\ngit commit -m x\n```\n"
        '```json\n{"ask": "`gh pr view`"}\n```\n'
        "Switch to plan mode: and `yarn lint` again.\n"
    )

    assert skill_needles(text) == ["yarn lint", "ask", "git add -A", "plan mode"]


@pytest.mark.parametrize("slug", PACK_SKILLS)
def test_the_skill_files_carry_no_engine_text_so_a_cli_runs_them_unchanged(
    slug: str,
) -> None:
    text = read_skill(slug)

    assert text.startswith(f"---\nname: {slug}\n")
    assert strip_frontmatter(text).startswith("# ")
    for engine_only in ("<engine>", OPEN_QUESTION_MARKER):
        assert engine_only not in text


def test_fix_code_no_longer_runs_the_root_build_and_test() -> None:
    text = read_skill("fix-code")

    assert "```bash\nyarn build\n```" not in text
    assert "```bash\nyarn test\n```" not in text
    assert "Never run the root `yarn build` or `yarn test`" in text


def test_code_review_does_not_grade_what_it_forbids_commenting_on() -> None:
    text = read_skill("code-review")
    nit = next(line for line in text.splitlines() if "**🟢 Nit**" in line)

    assert "DO NOT Comment on style, formatting" in text
    assert "never style or formatting" in nit
    assert "; style" not in nit


# --- the seeded skill stages ------------------------------------------------------------------


def test_the_pack_has_one_skill_stage_per_template() -> None:
    assert [
        (slug, node["config"]["skill"]) for slug, node in _seeded_skill_stages()
    ] == [
        ("implement", "implement"),
        ("code-review", "code-review"),
        ("fix-code", "fix-code"),
    ]


@pytest.mark.parametrize(
    ("slug", "node"), _seeded_skill_stages(), ids=lambda value: str(value)[:12]
)
def test_each_seeded_skill_stage_renders_the_preamble_before_its_skill(
    slug: str, node: dict[str, Any]
) -> None:
    config = LlmConfig.model_validate(node["config"])
    body = strip_frontmatter(read_skill(slug))
    skill = ResolvedSkill(slug=slug, source="registry", body=body, version=1)

    prompt = skill.apply(render_prompt(config, 7, "A title", "A body"))

    assert prompt.startswith(skill_preamble())
    preamble_end = prompt.index("</engine>")
    skill_start = prompt.index(f'<skill name="{slug}">')
    assert preamble_end < skill_start
    assert prompt.index(body.strip()) > skill_start
    assert prompt.index(config.prompt_template) > prompt.index("</skill>")


def test_the_seeded_implement_prompt_asks_for_no_changelog() -> None:
    v1 = json.loads(_quoted(_PACK, "implement_v1"))
    (implement,) = [
        node for slug, node in _seeded_skill_stages() if slug == "implement"
    ]
    (shipped,) = [node for node in v1["nodes"] if node["id"] == "implement"]

    assert "CHANGELOG" in shipped["config"]["prompt_template"]
    assert "CHANGELOG" not in implement["config"]["prompt_template"]
    assert "do not run them yourself" in implement["config"]["prompt_template"]


# --- the open question ------------------------------------------------------------------------


def _turns(*texts: str) -> list[ModelTurn]:
    """Model turns saying ``texts``, in order."""
    return [
        ModelTurn(
            seq=seq,
            stage_key="implement",
            attempt=1,
            ts="2026-12-08T00:00:00Z",
            model_id="claude-test",
            text=text,
        )
        for seq, text in enumerate(texts, start=1)
    ]


def test_the_final_turns_question_is_read_and_its_whitespace_collapsed() -> None:
    turns = _turns(
        "Looking around.",
        "I made no edits.\n\nOPEN QUESTION: Should the flag default\n  to on or off?\n",
    )

    assert open_question(turns) == "Should the flag default to on or off?"


def test_only_the_final_turn_and_its_last_marker_count() -> None:
    assert open_question(_turns("OPEN QUESTION: early?", "Done, edits made.")) is None
    assert (
        open_question(_turns("OPEN QUESTION: first?\nOPEN QUESTION: second?"))
        == "second?"
    )


def test_a_marker_in_list_or_emphasis_markup_still_counts() -> None:
    assert open_question(_turns("- **OPEN QUESTION:** Which table?")) == "Which table?"
    assert open_question(_turns("> OPEN QUESTION: Which table?")) == "Which table?"


@pytest.mark.parametrize(
    "text",
    [
        "Done.",
        "OPEN QUESTION:",
        "OPEN QUESTION:   \n  ",
        "The marker is OPEN QUESTION: mid-line, so it is not a question.",
    ],
)
def test_no_question_without_a_marker_line_and_text_after_it(text: str) -> None:
    assert open_question(_turns(text)) is None


def test_no_turn_no_question() -> None:
    assert open_question([]) is None
