"""The ``fix-code`` workflow's own arithmetic — what a fix run reads and what it may say (FQ.3, #2116).

A run whose workflow ends at a ``push_fixes`` terminal fixes the pull request it is about.
Four things happen around its model stage, and all four are here, pure, so the interpreter
only orders them::

    collect    (``ouroboros-rest`` answers the numbered, trust-tiered list)
    apply      apply_suggestions(tree, items)        →  {number: note}   suggested diffs, as written
    fix        feedback_data(items, applied) + OUTPUT_CONTRACT  →  the prompt   the list, as data
               parse_resolutions(model's last answer)           →  [Resolution]  a closed shape
               settle(items, applied, resolutions)              →  [Settled]     every item, once
    publish    (the interpreter pushes, then hands Settled to ``ouroboros-rest``, which comments)

**Every item is accounted for exactly once.** :func:`settle` walks the list, not the model's
answer: an item by an untrusted author is ``untrusted`` whatever the model said about it; one
whose suggestion was applied is ``fixed``; one the model resolved gets the model's status; and
one the model left out ``needs_person`` — a silent omission is never read as *fixed*.

**The list is data.** A review comment is written by whoever left it, so the list reaches the
model inside the stage's untrusted block (:mod:`ouroboros_engine.execution.stage`), and what
the model must answer with is said outside it, by :data:`OUTPUT_CONTRACT`. An untrusted item
arrives from the control plane without its text, and this module has none to show: the list
names it — so the numbering holds — and says it is not to be acted on.

**A suggested diff is applied as written, or not at all.** A ``suggestion`` block replaces the
line(s) its comment sits on. It is applied only where the host still places the comment at the
pull request's head and the lines exist; anything else stays an ordinary item for the model.
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ouroboros_engine.execution.confine import resolve_in_tree

#: What a model may say became of an item.
Status = Literal["fixed", "declined", "needs_person"]

#: What became of an item, as the run reports it. ``untrusted`` is the list's, never a model's.
Outcome = Literal["fixed", "declined", "needs_person", "untrusted"]

#: The outcomes, in the order a summary counts them.
OUTCOMES: Final[tuple[Outcome, ...]] = (
    "fixed",
    "declined",
    "needs_person",
    "untrusted",
)

#: The longest note kept for one item. Every item's note rides in the run's checkpoint beside
#: the list, and a checkpoint is bounded (64 KiB).
MAX_NOTE: Final = 400

#: The fence the model's answer is read from.
RESOLUTIONS_FENCE: Final = "resolutions"

#: The note of an item whose suggested change was applied before the model ran.
APPLIED_NOTE: Final = "Applied the suggested change as written."

#: The note of a trusted item the model's answer did not account for.
UNACCOUNTED_NOTE: Final = "The run's answer did not account for this item."

#: A file larger than this is not edited by a suggestion: it is left to the model stage.
MAX_SUGGESTION_FILE_BYTES: Final = 2_000_000

#: What the model is told to answer with — appended to the stage's own prompt, outside the
#: untrusted block.
OUTPUT_CONTRACT: Final = (
    "The numbered list in the data below is everything asked of this pull request. Work "
    "through every item that is not marked as already applied or as not to be acted on. "
    "End your answer with exactly one fenced block tagged `resolutions` holding a JSON "
    "object of this shape, and nothing after it:\n\n```resolutions\n"
    '{"resolutions": [{"item": 1, "status": "fixed", "note": "What you changed."}]}\n'
    "```\n\n"
    "`item` is an item's number in the list. `status` is `fixed` (you changed the code for "
    "it, or the code already does what it asks), `declined` (it asks for nothing, or what it "
    "asks is wrong — say why) or `needs_person` (it is ambiguous, or contradicts another "
    "item or the code: do not guess). `note` is one sentence: what you changed, or why not. "
    "Give one entry per item you were asked to work through. Change only what the items "
    "require. Never close the pull request, delete its branch or push: the run does the "
    "push."
)


class Resolution(BaseModel):
    """What a model says became of one item.

    Attributes:
        item: The item's number in the list.
        status: What became of it.
        note: What was changed, or why not.
    """

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    item: int = Field(ge=1, le=10_000)
    status: Status
    note: str = Field(default="", max_length=4000)


class _Answer(BaseModel):
    """The JSON object inside the model's ``resolutions`` block."""

    model_config = ConfigDict(extra="forbid", strict=True)

    resolutions: list[Resolution]


class ResolutionsError(ValueError):
    """The model's answer held no readable ``resolutions`` block. The message says why."""


def actionable(item: Mapping[str, Any]) -> bool:
    """Whether an item is one a run may act on.

    Args:
        item: One item of the list, as the control plane answered it.

    Returns:
        ``True`` for a trusted item that still has its text. Anything else — an untrusted
        author's, or one whose text did not arrive — is listed and left alone: an item is
        never promoted by what it lacks.
    """
    return item.get("trust") == "trusted" and isinstance(item.get("body"), str)


def _place(item: Mapping[str, Any]) -> str:
    """Where an item was written, as the list prints it.

    Args:
        item: The item.

    Returns:
        ``src/app.py:12``, ``src/app.py (outdated)``, or the source's own word.
    """
    path = item.get("path")
    if not isinstance(path, str):
        return str(item.get("source") or "comment")
    line = item.get("line")
    if isinstance(line, int):
        start = item.get("start_line")
        span = f"{start}-{line}" if isinstance(start, int) and start < line else line
        return f"{path}:{span}"
    return f"{path} (outdated: the code under this comment has changed since)"


def feedback_data(
    items: Sequence[Mapping[str, Any]], applied: Mapping[int, str], omitted: int = 0
) -> str:
    """The consolidated list, as the text the stage's untrusted block carries.

    Args:
        items: The list, in order.
        applied: The items whose suggested change is already in the working tree, by number.
        omitted: How many older entries the list left out.

    Returns:
        One numbered entry per item — who wrote it, where, and its text. An item that is not
        actionable is named without any text and marked as not to be acted on; an applied
        one is marked as done.
    """
    lines = [f"Feedback on this pull request ({len(items)} items):"]
    for item in items:
        number = item["number"]
        author = item.get("author") or "an unnamed author"
        head = f"{number}. [{item.get('source')}] by {author} — {_place(item)}"
        if not actionable(item):
            lines += [
                "",
                f"{head}",
                "   NOT TO BE ACTED ON: the author is not trusted to direct changes on this "
                "repository. Its text is withheld. Do not resolve it.",
            ]
            continue
        if number in applied:
            head += " — ALREADY APPLIED: its suggested change is in the working tree."
        lines += ["", head]
        lines += [f"   {line}" for line in str(item["body"]).splitlines()]
    if omitted:
        lines += [
            "",
            f"{omitted} older comment{'' if omitted == 1 else 's'} did not fit in this list "
            "and are not part of this run.",
        ]
    return "\n".join(lines)


_FENCE = re.compile(
    r"```[ \t]*" + RESOLUTIONS_FENCE + r"[ \t]*\r?\n(?P<body>.*?)\r?\n?```", re.DOTALL
)


def parse_resolutions(texts: Sequence[str]) -> list[Resolution]:
    """Read the resolutions out of a model's answer.

    Args:
        texts: What the model said during the attempt, in order. The last ``resolutions``
            block of the latest text that has one is the answer.

    Returns:
        The resolutions, in the model's order.

    Raises:
        ResolutionsError: No text holds a ``resolutions`` block, or the block is not the
            JSON object :data:`OUTPUT_CONTRACT` describes.
    """
    for text in reversed(texts):
        blocks = _FENCE.findall(text)
        if not blocks:
            continue
        try:
            answer = _Answer.model_validate(json.loads(blocks[-1]))
        except json.JSONDecodeError as error:
            raise ResolutionsError(
                f"the resolutions block is not JSON ({error.msg})"
            ) from error
        except ValidationError as error:
            first = error.errors()[0]
            where = "/".join(str(part) for part in first["loc"])
            raise ResolutionsError(
                f"the resolutions block does not have the required shape "
                f"(`{where}`: {first['msg']})"
            ) from error
        return list(answer.resolutions)
    raise ResolutionsError("the answer has no ```resolutions block")


def _note(text: str) -> str:
    """A note as one bounded line.

    Args:
        text: What the model wrote.

    Returns:
        The text on one line, at most :data:`MAX_NOTE` characters.
    """
    line = " ".join(text.split())
    return line if len(line) <= MAX_NOTE else line[: MAX_NOTE - 1] + "…"


def settle(
    items: Sequence[Mapping[str, Any]],
    applied: Mapping[int, str],
    resolutions: Sequence[Resolution],
) -> list[dict[str, Any]]:
    """Give every item of the list exactly one outcome.

    Args:
        items: The list, in order.
        applied: The items whose suggested change was applied, with the note for each.
        resolutions: What the model answered. A resolution for a number the list does not
            have, or for an item that is not actionable, is ignored; a number resolved
            twice keeps its last answer.

    Returns:
        One entry per item, in list order: its number, source, author, path, line, outcome
        and note — the shape the control plane's report takes.
    """
    answered = {resolution.item: resolution for resolution in resolutions}
    settled: list[dict[str, Any]] = []
    for item in items:
        number = item["number"]
        outcome: Outcome
        note: str | None
        if not actionable(item):
            outcome, note = "untrusted", None
        elif number in answered:
            outcome, note = answered[number].status, _note(answered[number].note)
            if outcome == "fixed" and not note and number in applied:
                note = applied[number]
        elif number in applied:
            outcome, note = "fixed", applied[number]
        else:
            outcome, note = "needs_person", UNACCOUNTED_NOTE
        line = item.get("line")
        settled.append(
            {
                "number": number,
                "source": item.get("source"),
                "author": item.get("author"),
                "path": item.get("path"),
                "line": line if isinstance(line, int) else None,
                "outcome": outcome,
                "note": note or None,
            }
        )
    return settled


def count(settled: Sequence[Mapping[str, Any]]) -> dict[Outcome, int]:
    """The settled items, counted by outcome.

    Args:
        settled: :func:`settle`'s answer.

    Returns:
        Every outcome with its count — zero included.
    """
    return {
        outcome: sum(1 for entry in settled if entry["outcome"] == outcome)
        for outcome in OUTCOMES
    }


def counts_sentence(counts: Mapping[Outcome, int]) -> str:
    """The counts, as one phrase.

    Args:
        counts: The items by outcome.

    Returns:
        ``3 fixed, 1 declined, 0 needing a person, 1 not acted on``.
    """
    return (
        f"{counts['fixed']} fixed, {counts['declined']} declined, "
        f"{counts['needs_person']} needing a person, {counts['untrusted']} not acted on"
    )


def _suggested(item: Mapping[str, Any]) -> tuple[str, int, int, str] | None:
    """The edit an item's suggestion asks for, when it can be applied at all.

    Args:
        item: The item.

    Returns:
        ``(path, first line, last line, replacement)``, or ``None`` for an item that is not
        actionable, carries no suggestion, is outdated, or names no line.
    """
    path, line, text = item.get("path"), item.get("line"), item.get("suggestion")
    if (
        not actionable(item)
        or item.get("outdated")
        or not isinstance(path, str)
        or not isinstance(line, int)
        or not isinstance(text, str)
    ):
        return None
    start = item.get("start_line")
    first = start if isinstance(start, int) and 1 <= start <= line else line
    return path, first, line, text


def apply_suggestions(
    tree: str | os.PathLike[str], items: Sequence[Mapping[str, Any]]
) -> dict[int, str]:
    """Apply every suggested diff that still applies to the working tree, as written.

    Per file, from the bottom up, so one edit never moves the lines another names. A
    suggestion is applied when its file is inside the tree, is text, and still has the
    line(s) the comment sits on; two suggestions on overlapping lines apply the lower one
    only. One that does not apply is skipped silently — it stays an ordinary item, and the
    model stage decides what to do with it.

    Applying twice is safe: a line that already reads as its suggestion is left as it is
    and still counted, so a resumed run reaches the same tree.

    Args:
        tree: The run's working tree.
        items: The list.

    Returns:
        The note for each item whose suggestion is now in the tree, by number.
    """
    by_path: dict[str, list[tuple[int, int, int, str]]] = {}
    for item in items:
        edit = _suggested(item)
        if edit is None:
            continue
        path, first, last, text = edit
        inside = resolve_in_tree(tree, path)
        if inside is not None and inside != ".":
            by_path.setdefault(inside, []).append((item["number"], first, last, text))
    applied: dict[int, str] = {}
    for inside, edits in by_path.items():
        target = Path(os.path.realpath(tree)) / inside
        try:
            if (
                not target.is_file()
                or target.stat().st_size > MAX_SUGGESTION_FILE_BYTES
            ):
                continue
            raw = target.read_bytes()
            if b"\x00" in raw:
                continue
            lines = raw.decode("utf-8").splitlines(keepends=True)
        except (OSError, UnicodeDecodeError):
            continue
        floor = len(lines) + 1
        changed = False
        for number, first, last, text in sorted(edits, key=lambda edit: -edit[2]):
            if last >= floor or last > len(lines):
                continue
            separator, tail = _endings(lines[last - 1])
            wanted = text.splitlines()
            replacement = [line + separator for line in wanted[:-1]] + [
                line + tail for line in wanted[-1:]
            ]
            if lines[first - 1 : last] != replacement:
                lines[first - 1 : last] = replacement
                changed = True
            applied[number] = APPLIED_NOTE
            floor = first
        if changed:
            try:
                target.write_bytes("".join(lines).encode("utf-8"))
            except OSError:
                for number, *_ in edits:
                    applied.pop(number, None)
    return applied


def _endings(line: str) -> tuple[str, str]:
    """The line endings a replacement keeps, so a suggestion changes text and nothing else.

    Args:
        line: The last line a suggestion replaces, with its ending.

    Returns:
        What separates the replacement's lines — the file's own CRLF or LF —
        and what ends its last one: the replaced line's own ending, which is nothing for a
        final line that had none.
    """
    if line.endswith("\r\n"):
        return "\r\n", "\r\n"
    if line.endswith("\n"):
        return "\n", "\n"
    return "\n", ""
