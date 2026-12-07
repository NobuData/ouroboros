"""The ``code-review`` workflow's own arithmetic — what a review reads and what it may say (FQ.2, #2115).

A run whose workflow ends at a ``post_review`` terminal reviews the pull request it is about.
Three things happen around its model stage, and all three are here, pure, so the interpreter
only orders them::

    fetch      pull_request_diff(repo, base, head)  →  ReviewDiff     what the PR changes
    analyze    review_data(diff) + OUTPUT_CONTRACT  →  the prompt     the diff, as data
               parse_findings(model's last answer)  →  [Finding]      a closed shape
               admit(findings, diff)                →  Admitted       only lines in the diff
    publish    (the interpreter hands Admitted to ``ouroboros-rest``, which posts it)

**A finding is anchored or it is dropped.** A host accepts an inline comment only on a line the
diff shows, and a finding moved to some other line would be a comment about code it does not
describe. One whose path or line is not in the diff is counted in ``dropped`` and posted
nowhere.

**The diff is data.** A pull request's text is written by whoever opened it, so it reaches the
model inside the stage's untrusted block (:mod:`ouroboros_engine.execution.stage`), and what the
model must answer with is said outside it, by :data:`OUTPUT_CONTRACT` — the workflow's words,
never the pull request's.

Nothing here approves, requests changes or merges: there is no verdict in the shape, only
findings.
"""

from __future__ import annotations

import difflib
import json
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final, Literal

from dulwich.diff_tree import tree_changes
from dulwich.graph import find_merge_base
from dulwich.objects import Blob, Commit
from dulwich.repo import Repo
from pydantic import BaseModel, ConfigDict, Field, ValidationError

#: How bad a finding is. ``critical`` and ``suggestion`` start a fix round; a ``nit`` does not.
Severity = Literal["critical", "suggestion", "nit"]

#: The severities, most severe first — the order a summary counts them in.
SEVERITIES: Final[tuple[Severity, ...]] = ("critical", "suggestion", "nit")

#: The severities that make a review one with findings to fix (the ``post_review`` terminal's ``chain``).
ACTIONABLE: Final[frozenset[str]] = frozenset({"critical", "suggestion"})

#: The most findings one review carries. A model that reports more keeps its first ones, in
#: its own order, and the rest are counted as dropped — a review of hundreds of comments is
#: not one anybody reads.
MAX_FINDINGS: Final = 50

#: How large a review's kept findings may be together, as JSON. They ride in the run's
#: checkpoint between the model stage and the terminal, and a checkpoint is bounded (64 KiB).
MAX_FINDINGS_BYTES: Final = 40_000

#: The lines of context a hunk shows around a change, as ``git diff`` does.
CONTEXT_LINES: Final = 3

#: A file longer than this on either side is listed without a patch: a line diff of it costs
#: more than a review of it is worth, and no finding can be anchored in it.
MAX_FILE_LINES: Final = 20_000

#: How much of the diff the prompt carries, in characters. Past it, whole files are listed by
#: name only and the prompt says so; the model can still read them in the working tree.
MAX_DIFF_CHARS: Final = 120_000

#: The fence the model's answer is read from.
FINDINGS_FENCE: Final = "findings"

#: What the model is told to answer with — appended to the stage's own prompt, outside the
#: untrusted block.
OUTPUT_CONTRACT: Final = (
    "End your answer with exactly one fenced block tagged `findings` holding a JSON object "
    'of this shape, and nothing after it:\n\n```findings\n{"findings": [{"path": '
    '"src/app.py", "line": 12, "severity": "critical", "body": "What is wrong and why.", '
    '"replacement": "the corrected line"}]}\n```\n\n'
    "`path` is a changed file's path as the diff names it and `line` a line number in the "
    "new version of that file that the diff shows. `severity` is `critical` (a bug, a "
    "security problem, data loss), `suggestion` (a real improvement) or `nit` (style). "
    "`body` says what is wrong and why. `replacement` is optional: the full new text of "
    "that one line, only when a concrete fix fits on it. Report only problems in what the "
    'pull request changes. A pull request with nothing to report answers `{"findings": []}`. '
    "You are reviewing, not deciding: never approve, request changes or merge."
)


class Finding(BaseModel):
    """One thing a review found, anchored to one line of the pull request's new version.

    Attributes:
        path: The changed file, relative to the repository root.
        line: The line in the file's new version, from 1.
        severity: How bad it is.
        body: What is wrong and why.
        replacement: The line's corrected text, when a concrete fix fits on it.
    """

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    path: str = Field(min_length=1, max_length=1024)
    line: int = Field(ge=1, le=10_000_000)
    severity: Severity
    body: str = Field(min_length=1, max_length=4000)
    replacement: str | None = Field(default=None, max_length=4000)


class _Answer(BaseModel):
    """The JSON object inside the model's ``findings`` block."""

    model_config = ConfigDict(extra="forbid", strict=True)

    findings: list[Finding]


@dataclass(frozen=True, slots=True)
class DiffFile:
    """One file the pull request changes.

    Attributes:
        path: Its path in the new version — or the old one, for a deleted file.
        status: ``added``, ``modified`` or ``deleted``.
        additions: Lines added; ``None`` when no line diff was made.
        deletions: Lines removed; ``None`` when no line diff was made.
        patch: Its unified diff, or ``None`` for a binary or oversized file.
        lines: The new version's line numbers the diff shows — changed lines and their
            context. Empty for a deleted, binary or oversized file.
    """

    path: str
    status: Literal["added", "modified", "deleted"]
    additions: int | None
    deletions: int | None
    patch: str | None
    lines: frozenset[int]


@dataclass(frozen=True, slots=True)
class ReviewDiff:
    """What a pull request changes: its head against where it left its base branch.

    Attributes:
        base: The merge base, 40-hex.
        head: The pull request's head commit, 40-hex.
        files: One entry per changed path, sorted by path.
    """

    base: str
    head: str
    files: tuple[DiffFile, ...]

    @property
    def additions(self) -> int:
        """Lines added across every file that has a line diff.

        Returns:
            The total.
        """
        return sum(file.additions or 0 for file in self.files)

    @property
    def deletions(self) -> int:
        """Lines removed across every file that has a line diff.

        Returns:
            The total.
        """
        return sum(file.deletions or 0 for file in self.files)

    def commentable(self) -> dict[str, frozenset[int]]:
        """Where a finding may be anchored.

        Returns:
            The new version's commentable lines, by path. A path with none is absent.
        """
        return {file.path: file.lines for file in self.files if file.lines}


@dataclass(frozen=True, slots=True)
class Admitted:
    """A review's findings after the diff was held against them.

    Attributes:
        findings: The findings anchored to a line the diff shows, in the model's order.
        dropped: How many were not — wrong path, line outside the diff, or past
            :data:`MAX_FINDINGS` or :data:`MAX_FINDINGS_BYTES`.
    """

    findings: tuple[Finding, ...]
    dropped: int

    def counts(self) -> dict[Severity, int]:
        """The kept findings, counted by severity.

        Returns:
            Every severity, most severe first, with its count — zero included.
        """
        return {
            severity: sum(
                1 for finding in self.findings if finding.severity == severity
            )
            for severity in SEVERITIES
        }

    @property
    def actionable(self) -> int:
        """How many kept findings are worth a fix round.

        Returns:
            The ``critical`` and ``suggestion`` findings.
        """
        return sum(1 for finding in self.findings if finding.severity in ACTIONABLE)


class FindingsError(ValueError):
    """The model's answer held no readable ``findings`` block. The message says why."""


def merge_base(repo: Repo, base: str, head: str) -> str:
    """Where a pull request's head left its base branch.

    Args:
        repo: A repository holding both commits.
        base: The base branch's commit, 40-hex.
        head: The pull request's head commit, 40-hex.

    Returns:
        Their merge base, 40-hex — or ``base`` itself when the two share no history, which
        is the only thing left to compare a head against.
    """
    found = find_merge_base(repo, [base.encode("ascii"), head.encode("ascii")])
    return found[0].decode("ascii") if found else base


def pull_request_diff(repo: Repo, base: str, head: str) -> ReviewDiff:
    """Diff a pull request's head against a base commit.

    Args:
        repo: A repository holding both commits.
        base: The commit to compare against — :func:`merge_base`'s answer.
        head: The pull request's head commit.

    Returns:
        The changed files, each with its patch and the lines a finding may name.
    """
    store = repo.object_store
    files: list[DiffFile] = []
    for change in tree_changes(store, _tree_of(repo, base), _tree_of(repo, head)):
        old, new = change.old, change.new
        old_sha = old.sha if old is not None else None
        new_sha = new.sha if new is not None else None
        if new is not None and new.path is not None:
            raw_path = new.path
        elif old is not None and old.path is not None:
            raw_path = old.path
        else:  # pragma: no cover — tree_changes never yields an empty change
            continue
        status: Literal["added", "modified", "deleted"] = (
            "added" if old_sha is None else "deleted" if new_sha is None else "modified"
        )
        path = raw_path.decode("utf-8", "surrogateescape")
        files.append(
            _diff_file(path, status, _blob(repo, old_sha), _blob(repo, new_sha))
        )
    return ReviewDiff(
        base=base, head=head, files=tuple(sorted(files, key=lambda file: file.path))
    )


def _tree_of(repo: Repo, sha: str) -> bytes:
    """A commit's tree.

    Args:
        repo: The repository.
        sha: The commit, 40-hex.

    Returns:
        The tree id.
    """
    commit = repo[sha.encode("ascii")]
    assert isinstance(commit, Commit)  # noqa: S101 — both ends are commits by construction
    return commit.tree


def _blob(repo: Repo, sha: bytes | None) -> bytes | None:
    """A blob's content.

    Args:
        repo: The repository.
        sha: The blob id, or ``None`` for one side of an add or a delete.

    Returns:
        Its bytes; ``None`` for no blob, or an entry that is not one (a submodule).
    """
    if sha is None:
        return None
    found = repo.object_store[sha]
    return found.as_raw_string() if isinstance(found, Blob) else None


def _diff_file(
    path: str,
    status: Literal["added", "modified", "deleted"],
    old: bytes | None,
    new: bytes | None,
) -> DiffFile:
    """Diff one file's two versions.

    Args:
        path: Its path.
        status: How it changed.
        old: The base content, or ``None``.
        new: The head content, or ``None``.

    Returns:
        The file, with a patch and commentable lines unless it is binary or oversized.
    """
    if any(side is not None and b"\x00" in side for side in (old, new)):
        return DiffFile(path, status, None, None, None, frozenset())
    before = (old or b"").decode("utf-8", "replace").splitlines()
    after = (new or b"").decode("utf-8", "replace").splitlines()
    if max(len(before), len(after)) > MAX_FILE_LINES:
        return DiffFile(path, status, None, None, None, frozenset())
    matcher = difflib.SequenceMatcher(None, before, after, autojunk=False)
    additions = deletions = 0
    lines: set[int] = set()
    patch = [
        f"--- {'/dev/null' if status == 'added' else 'a/' + path}",
        f"+++ {'/dev/null' if status == 'deleted' else 'b/' + path}",
    ]
    for group in matcher.get_grouped_opcodes(CONTEXT_LINES):
        first, last = group[0], group[-1]
        patch.append(f"@@ -{_span(first[1], last[2])} +{_span(first[3], last[4])} @@")
        for tag, i1, i2, j1, j2 in group:
            if tag == "equal":
                patch.extend(f" {line}" for line in before[i1:i2])
            else:
                deletions += i2 - i1
                additions += j2 - j1
                patch.extend(f"-{line}" for line in before[i1:i2])
                patch.extend(f"+{line}" for line in after[j1:j2])
            lines.update(range(j1 + 1, j2 + 1))
    return DiffFile(
        path=path,
        status=status,
        additions=additions,
        deletions=deletions,
        patch="\n".join(patch),
        lines=frozenset(lines) if status != "deleted" else frozenset(),
    )


def _span(start: int, stop: int) -> str:
    """One side of a hunk header, as ``git diff`` writes it.

    Args:
        start: The first line's index, from 0.
        stop: One past the last line's index.

    Returns:
        ``start,length`` with 1-based ``start`` — and ``start-1,0``'s spelling, ``N,0``, for
        an empty side.
    """
    length = stop - start
    return f"{start + 1 if length else start},{length}"


def review_data(diff: ReviewDiff, limit: int = MAX_DIFF_CHARS) -> str:
    """The pull request's changes, as the text the stage's untrusted block carries.

    Args:
        diff: What the pull request changes.
        limit: How many characters of patch to carry.

    Returns:
        The commits compared, the changed-file list, then each file's patch in path order
        until ``limit`` is reached. Files past it — and binary or oversized ones — are named
        without a patch, and a closing line says the working tree holds them.
    """
    lines = [
        f"Head commit: {diff.head}",
        f"Compared against: {diff.base}",
        "",
        f"Changed files ({len(diff.files)}):",
    ]
    lines += [
        f"- {file.path} ({file.status}"
        + (
            ", no line diff)"
            if file.additions is None
            else f", +{file.additions} -{file.deletions})"
        )
        for file in diff.files
    ]
    spent = 0
    omitted: list[str] = []
    for file in diff.files:
        if file.patch is None:
            continue
        if spent + len(file.patch) > limit:
            omitted.append(file.path)
            continue
        spent += len(file.patch)
        lines += ["", file.patch]
    if omitted:
        lines += [
            "",
            "The diff of these files is not shown because the review's size limit was "
            "reached; read them in the working tree: " + ", ".join(omitted),
        ]
    return "\n".join(lines)


_FENCE = re.compile(
    r"```[ \t]*" + FINDINGS_FENCE + r"[ \t]*\r?\n(?P<body>.*?)\r?\n?```", re.DOTALL
)


def parse_findings(texts: Sequence[str]) -> list[Finding]:
    """Read the findings out of a model's answer.

    Args:
        texts: What the model said during the attempt, in order. The last ``findings``
            block of the latest text that has one is the answer.

    Returns:
        The findings, in the model's order — an empty list for a clean review.

    Raises:
        FindingsError: No text holds a ``findings`` block, or the block is not the JSON
            object :data:`OUTPUT_CONTRACT` describes.
    """
    for text in reversed(texts):
        blocks = _FENCE.findall(text)
        if not blocks:
            continue
        try:
            answer = _Answer.model_validate(json.loads(blocks[-1]))
        except json.JSONDecodeError as error:
            raise FindingsError(
                f"the findings block is not JSON ({error.msg})"
            ) from error
        except ValidationError as error:
            first = error.errors()[0]
            where = "/".join(str(part) for part in first["loc"])
            raise FindingsError(
                f"the findings block does not have the required shape "
                f"(`{where}`: {first['msg']})"
            ) from error
        return list(answer.findings)
    raise FindingsError("the answer has no ```findings block")


def admit(
    findings: Iterable[Finding], commentable: Mapping[str, frozenset[int]]
) -> Admitted:
    """Keep the findings a host can show, and count the rest.

    Args:
        findings: What the model reported.
        commentable: :meth:`ReviewDiff.commentable`'s answer.

    Returns:
        At most :data:`MAX_FINDINGS` findings — and :data:`MAX_FINDINGS_BYTES` of them —
        whose path and line the diff shows, and how many were left out. A finding is never
        moved to another line.
    """
    kept: list[Finding] = []
    dropped = spent = 0
    for finding in findings:
        anchored = finding.line in commentable.get(finding.path, frozenset())
        size = len(finding.model_dump_json(exclude_none=True).encode())
        if anchored and len(kept) < MAX_FINDINGS and spent + size <= MAX_FINDINGS_BYTES:
            kept.append(finding)
            spent += size
        else:
            dropped += 1
    return Admitted(findings=tuple(kept), dropped=dropped)
