"""What the engine tells a skill-mode stage before its skill (#2157, FS.1).

A skill-mode stage runs a repository's ``SKILL.md`` verbatim (:mod:`.skills`). Those files are
written for a person at a CLI: they say to run ``gh``, create a branch, run lint and tests,
commit, push, open the pull request and stop to ask when unsure. The stage's agent can do none
of that — it is offered five file tools (:data:`PREAMBLE_TOOLS`) and a call to any other tool
ends the attempt ``halted``. So the engine writes a preamble, placed before the skill, that
says what the stage can do, what the engine does for it, what it cannot produce, and how to
hand a question to a person.

The question is the one thing the preamble asks the agent to *say*: a line starting
:data:`OPEN_QUESTION_MARKER` in its final message. :func:`open_question` reads it back, and the
interpreter finishes the run ``needs_human`` with it when the stage made no change — so the
question reaches the transcript and Needs You instead of an empty build of an unpushed branch.

Each clause has an id (:data:`PREAMBLE_CLAUSES`). ``tests/skill_preamble_fixture.py`` names,
for every instruction in the shipped ``implement``, ``code-review`` and ``fix-code`` skills that
the executor cannot honour, the clause that covers it; a new such instruction fails a test
until it is listed there.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Final

from ouroboros_engine.execution.events import ModelTurn

#: The file tools the stage's executor offers, by the names the agent sees. Core code reaches
#: an executor through the SPI only, so this is the adapter's ``OFFERED_TOOLS`` restated —
#: ``test_skill_preamble.py`` holds the two equal.
PREAMBLE_TOOLS: Final[tuple[str, ...]] = ("Read", "Glob", "Grep", "Edit", "Write")

#: The line prefix an agent puts its question for a person behind.
OPEN_QUESTION_MARKER: Final = "OPEN QUESTION:"

#: The marker at the start of a line — after any quote, list or emphasis markup — and everything
#: after it to the end of the message.
_QUESTION = re.compile(
    rf"^[ \t>*_-]*{re.escape(OPEN_QUESTION_MARKER)}[ \t*_]*(?P<question>.+)",
    re.MULTILINE | re.DOTALL,
)

#: Preamble clause id → its text, in the order the preamble lists them.
PREAMBLE_CLAUSES: Final[dict[str, str]] = {
    "tools": (
        f"Tools: you are offered {', '.join(PREAMBLE_TOOLS)} on the checked-out working "
        "tree, and nothing else — no shell, no `git`, no `gh`, no network, no plan mode, no "
        "sub-agents. A call to any other tool ends the attempt. Skip every step that needs "
        "one: the issue or pull request, with its comments, is already given to you below."
    ),
    "publish": (
        "Publishing: the engine names and checks out the branch, commits your edits, "
        "pushes them, and opens or updates the pull request with its own description and "
        "audit lines. Do not create or switch branches, commit, push, comment on or close "
        "the pull request — leave your edits in the working tree."
    ),
    "checks": (
        "Checks: lint, build and tests run as farm stages after you finish, and a failure "
        "comes back to your next attempt with its output. Do not try to run them."
    ),
    "generated": (
        "What you cannot produce: generated files, lockfiles, screenshots and other binary "
        "files need a command to regenerate. Leave them as they are, and name each one that "
        "needs regenerating in your final message."
    ),
    "ask": (
        "Questions: nobody answers during the stage. When you cannot go on without a "
        "person's decision, make no edits and end your final message with a line that "
        f"starts `{OPEN_QUESTION_MARKER}` followed by the question — the run then stops and "
        "the question reaches Needs You. Otherwise decide from the codebase and say in your "
        "final message what you assumed."
    ),
}


def skill_preamble() -> str:
    """The engine's note to a skill-mode stage, delimited, for before its skill.

    Returns:
        An ``<engine>`` block: one sentence on where the stage runs, then each clause of
        :data:`PREAMBLE_CLAUSES` as a bullet.
    """
    bullets = "\n".join(f"- {text}" for text in PREAMBLE_CLAUSES.values())
    return (
        "<engine>\n"
        "You are one stage of an automated Ouroboros workflow, not a person's terminal "
        "session. The skill below was written for a person running it in a CLI; where it "
        "asks for something this stage cannot do, follow this note instead.\n"
        f"{bullets}\n"
        "</engine>"
    )


def open_question(turns: Sequence[ModelTurn]) -> str | None:
    """The question for a person the stage's final message ends with, if any.

    Args:
        turns: The attempt's model turns, in order. Only the last is the stage's result.

    Returns:
        The text after the last :data:`OPEN_QUESTION_MARKER` line of the final turn, with its
        whitespace collapsed, or ``None`` when there is no turn, no marker or nothing after it.
    """
    if not turns:
        return None
    found = _QUESTION.search(turns[-1].text)
    if found is None:
        return None
    # The match runs to the end of the message, so a second marker line inside it starts the
    # question that counts: the last one.
    question = found.group("question").rsplit(OPEN_QUESTION_MARKER, 1)[-1]
    return " ".join(question.split()) or None
