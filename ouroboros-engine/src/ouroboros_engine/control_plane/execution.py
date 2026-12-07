r"""``ouroboros-rest``'s execution routes, mirrored: start, heartbeat, checkpoint and finish.

#160 (the workflow execution bridge) under decision **A** of
``docs/DECISION_EXECUTION_ENGINE.md``. A live run is *executed* by exactly one engine
worker at a time, and these four ``/internal/runs/{id}/…`` routes are how that worker holds
it:

* ``start`` increments the run's **epoch** and answers everything executing it needs: the
  pinned workflow document, the repository and its per-call credential, the protected
  paths, the base commit and the last checkpoint.
* ``heartbeat`` says the worker is still alive. A stale epoch is refused ``409 fenced``.
* ``checkpoint`` stores the interpreter's opaque state, and the base commit once.
* ``finish`` ends the run with one of four outcomes.

DI.2 (#1310) adds ``push`` and ``push/result`` for the run branch, and DI.3 (#1311)
``pull-request``, which opens that branch's draft pull request — or answers the one already
open — at the ``open_pr_automerge`` terminal.

Every engine write — these and AP.1's reports in
:mod:`~ouroboros_engine.control_plane.ingest` — carries the epoch, and a write under a stale
one is refused ``409 fenced``. That is what keeps a zombie worker from writing after a
supervisor handed its run to another.

Unlike AP.1's camel-case reports, these four routes speak **snake_case** on the wire — the
contract the two halves of #160 were built to — so their request bodies are
:class:`_SnakeRequest`\ s. The answers are read with
:class:`~ouroboros_engine.control_plane.contract._Response`, which accepts either spelling.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr

from ouroboros_engine.control_plane.contract import _Response
from ouroboros_engine.control_plane.ingest import IdempotencyKey

#: ``POST``: take the run — the epoch is incremented and the execution brief answered.
RUN_START_PATH = "/internal/runs/{id}/start"

#: ``POST``: the worker is still alive.
RUN_HEARTBEAT_PATH = "/internal/runs/{id}/heartbeat"

#: ``PUT``: store the interpreter's state, and the base commit once.
RUN_CHECKPOINT_PATH = "/internal/runs/{id}/checkpoint"

#: ``POST``: end the run.
RUN_FINISH_PATH = "/internal/runs/{id}/finish"

#: ``POST``: ask to push the run's branch — the refspec and a one-call credential (DI.2).
RUN_PUSH_PATH = "/internal/runs/{id}/push"

#: ``POST``: what the push did — the audit row and the console's record of it (DI.2).
RUN_PUSH_RESULT_PATH = "/internal/runs/{id}/push/result"

#: ``POST``: open the run branch's draft pull request, or answer the one already open (DI.3).
RUN_PULL_REQUEST_PATH = "/internal/runs/{id}/pull-request"

#: ``POST``: publish a review run's findings as one comment-only review and one summary
#: comment on the pull request the run is about, or answer why nothing was posted (FQ.2).
RUN_REVIEW_PATH = "/internal/runs/{id}/review"

#: ``POST``: collect what was written on the pull request the run is about — its description,
#: review comments and conversation — as one numbered, trust-tiered list (FQ.3, #2116).
RUN_FEEDBACK_PATH = "/internal/runs/{id}/feedback"

#: ``POST``: leave a fix run's report as one comment on its pull request, or answer why nothing
#: was posted, and record the push as a revision (FQ.3, #2116).
RUN_FIX_REPORT_PATH = "/internal/runs/{id}/fix-report"

#: Every execution path, in the order a run meets them.
EXECUTION_PATHS: tuple[str, ...] = (
    RUN_START_PATH,
    RUN_HEARTBEAT_PATH,
    RUN_CHECKPOINT_PATH,
    RUN_FEEDBACK_PATH,
    RUN_PUSH_PATH,
    RUN_PUSH_RESULT_PATH,
    RUN_PULL_REQUEST_PATH,
    RUN_REVIEW_PATH,
    RUN_FIX_REPORT_PATH,
    RUN_FINISH_PATH,
)

#: A write carried an epoch other than the run's current one: another worker holds it.
FENCED = "fenced"

#: The run is not ``coding``/``building`` any more — finished, in review, or cancelled.
RUN_NOT_EXECUTABLE = "run_not_executable"

#: The run is simulated; only live runs execute.
RUN_SIMULATED = "run_simulated"

#: The run's base commit is already set to another value.
BASE_COMMIT_MISMATCH = "base_commit_mismatch"

#: The claim was refused because this worker registered no executor (#1312).
NO_EXECUTOR = "no_executor"

#: What the execution routes can refuse with, beyond AP.1's codes.
EXECUTION_ERRORS: tuple[str, ...] = (
    "run_not_found",
    RUN_SIMULATED,
    RUN_NOT_EXECUTABLE,
    FENCED,
    BASE_COMMIT_MISMATCH,
)

#: Why ``ouroboros-rest`` refuses a push (DI.2, #1310) — each one before any credential is
#: opened, so a refused push never reaches the host.
PUSH_REFUSALS: tuple[str, ...] = (
    "force_push_refused",
    "branch_mismatch",
    "not_a_run_branch",
    "fork_pull_request",
    "dry_run_push",
    "default_branch",
    "changes_not_evaluated",
    "guardrail_blocking",
    "github_not_configured",
    "protected_branch",
    "branch_check_failed",
)

#: Why ``ouroboros-rest`` refuses to open the run's draft pull request (DI.3, #1311), in
#: the order it checks them after ``fenced`` and ``run_not_executable``: the branch was never
#: pushed, the ticket has no source that can open a pull request, the host would not open it
#: as a draft (or an open non-draft one already holds the branch), or the host failed
#: (``pr_create_failed`` is the one ``502``).
PULL_REQUEST_REFUSALS: tuple[str, ...] = (
    "not_pushed",
    "pr_source_unavailable",
    "draft_refused",
    "pr_create_failed",
)

#: Why ``ouroboros-rest`` refuses to publish a review (FQ.2, #2115), in the order it checks
#: them after ``fenced`` and ``run_not_executable``: the run is not about a pull request, that
#: pull request's row or source is gone, or the host failed (``review_failed`` is the one
#: ``502``). Dry-run and a host without inline reviews are *answers*, not refusals.
REVIEW_REFUSALS: tuple[str, ...] = (
    "not_a_pull_request_run",
    "pr_source_unavailable",
    "review_failed",
)

#: The one push refusal that is not a failure (FQ.3, #2116): the repository is in dry-run and
#: the pull request is not a draft, so the push is held back and the run goes on without it.
DRY_RUN_PUSH = "dry_run_push"

#: Why ``ouroboros-rest`` refuses a fix run's two calls (FQ.3, #2116), in the order it checks
#: them after ``fenced`` and ``run_not_executable``: the run is not about a pull request, that
#: pull request's row or source is gone, or the host failed the read (``feedback_failed``) or
#: the comment (``fix_report_failed``) — the two ``502``s. Dry-run is an *answer*.
FIX_REFUSALS: tuple[str, ...] = (
    "not_a_pull_request_run",
    "pr_source_unavailable",
    "feedback_failed",
    "fix_report_failed",
)

#: The codes after which a worker must stop writing: it no longer holds the run.
LOST_RUN_CODES: frozenset[str] = frozenset({FENCED, RUN_NOT_EXECUTABLE})

#: How a run can finish. ``review`` stays active; the other three end it.
FinishOutcome = Literal["review", "needs_human", "failed", "back_to_queue"]

#: A 40-hex commit id.
_COMMIT = r"^[0-9a-f]{40}$"


class _SnakeRequest(BaseModel):
    """Base of the execution routes' request bodies: closed, snake_case on the wire."""

    model_config = ConfigDict(extra="forbid")


class StartRunRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/start``.

    Attributes:
        worker: Who is starting it — the same shape as a queue claim's worker.
    """

    worker: str = Field(min_length=1, max_length=128, pattern=r"^\S(.*\S)?$")


class StartedWorkflow(_Response):
    """The run's pinned workflow version, as stored.

    Attributes:
        tag: ``workflows.slug``.
        version: The pinned version.
        document: The version's DSL document, exactly as stored — never the latest.
    """

    tag: str
    version: int
    document: dict[str, Any]


class StartedRepositoryRef(_Response):
    """The repository as the clone store and run workspaces name it.

    Attributes:
        workspace: The workspace's uuid.
        slug: ``owner/name``.
        remote: The fetch URL.
        token: This call's credential, or ``None``. Opened per call; never stored.
    """

    workspace: str
    slug: str
    remote: str
    token: str | None = None


class StartedRepository(_Response):
    """The run's repository.

    Attributes:
        id: ``github_repos.id``.
        slug: ``owner/name``.
        default_branch: The branch a new run's base commit is resolved from, or
            ``None`` when the mirror does not know it (the clone's ``HEAD`` is used).
        ref: The clone reference.
    """

    id: str
    slug: str
    default_branch: str | None = None
    ref: StartedRepositoryRef


class StartedBy(_Response):
    """The person who started the run — the co-author of every commit it pushes (DI.2).

    Attributes:
        name: Their display name.
        email: Their address.
    """

    name: str
    email: str


class AcceptanceCriterion(_Response):
    """One imported acceptance criterion of the run's issue (AX.3 / #359).

    Attributes:
        id: The criterion's id.
        text: What it says — tracker data, never an instruction.
    """

    id: str
    text: str


class StartedPullRequest(_Response):
    """The pull request a run is about (FQ.1, #2114) — checked out instead of a new branch.

    Attributes:
        number: The host's number — the ``<n>`` of ``refs/pull/<n>/head``, its head commit.
        url: The pull request's page.
        head_branch: The branch it merges from: the run's branch, and the only one it pushes.
        base_branch: The branch it merges into — what a review compares the head against.
        head_repository: ``owner/name`` of the repository the head branch lives in, or ``None``
            when the control plane does not know.
        fork: Whether the head branch lives outside the run's repository. A fork is
            read-only: it is reviewed, and a push is refused without being asked for.
    """

    number: int = Field(ge=1)
    url: str
    head_branch: str = Field(min_length=1)
    base_branch: str = Field(min_length=1)
    head_repository: str | None = None
    fork: bool = True


class StartedSubject(_Response):
    """What a run is about (FQ.1, #2114).

    Attributes:
        type: ``issue``, or ``pull_request``.
        number: The subject's number — the same as the run's ``issue_number``.
        pull_request: The pull request, for a ``pull_request`` subject; ``None`` for an issue,
            and for a pull-request run whose mirror row is gone (it cannot be checked out).
    """

    type: Literal["issue", "pull_request"] = "issue"
    number: int | None = None
    pull_request: StartedPullRequest | None = None


class StartedSkill(_Response):
    """A workspace's published copy of a skill a skill-mode stage names (#2118, FQ.5).

    The fallback: a stage runs the repository's own SKILL.md when it has one — at the run's base
    commit, or at the default branch's for a run about a pull request.

    Attributes:
        slug: The skill.
        version: The published version in force.
        body: Its markdown, without frontmatter.
    """

    slug: str
    version: int = Field(ge=1)
    body: str


class RunStarted(_Response):
    """Everything executing a run needs, answered by ``start``.

    Attributes:
        run_id: ``runs.id``.
        epoch: The epoch this worker now holds; every write carries it.
        organization_id: The workspace.
        issue_number: The issue the run works on.
        issue_title: Its title.
        issue_body: Its body, or ``None``.
        labels: The ticket's labels; empty from a control plane that predates them.
        effort: The ticket's size (``xs`` … ``xl``), or ``None`` when unsized.
        model: The model the run records — the fallback alias of a stage that inherits a task
            whose route is not in ``task_models``.
        task_models: Task kind → the alias its route starts on, for each task the pinned
            workflow's stages inherit (DI.6, #1321); empty from a control plane that predates
            it.
        branch_name: ``ouro/run-<run>-<issue>``.
        workflow: The pinned version and its document.
        repository: The repository and its clone reference.
        protected_paths: The workspace's effective protected-path globs.
        base_commit: The commit the run starts from, or ``None`` before the first start.
        checkpoint: The interpreter's last saved state, or ``None``.
        status: ``coding`` or ``building``.
        acceptance_criteria: The issue's imported acceptance criteria, in their stored
            order; empty when there are none, or from a control plane that predates them
            (DH.3, #1308).
        started_by: Who started the run, or ``None`` — a run opened without a person's
            confirmation, or by a control plane that predates the field (DI.2, #1310).
        subject: What the run is about — an issue, or the pull request it checks out (FQ.1,
            #2114). ``None`` from a control plane that predates it, which is an issue.
        skills: The workspace's published copy of each skill the pinned workflow's skill-mode
            stages name (#2118); empty from a control plane that predates it.
    """

    run_id: str
    epoch: int
    organization_id: str
    issue_number: int
    issue_title: str
    issue_body: str | None = None
    labels: list[str] = Field(default_factory=list)
    effort: Literal["xs", "s", "m", "l", "xl"] | None = None
    model: str
    task_models: dict[str, str] = Field(default_factory=dict)
    branch_name: str | None = None
    workflow: StartedWorkflow
    repository: StartedRepository
    protected_paths: list[str] = Field(default_factory=list)
    base_commit: str | None = None
    checkpoint: dict[str, Any] | None = None
    status: str
    acceptance_criteria: list[AcceptanceCriterion] = Field(default_factory=list)
    started_by: StartedBy | None = None
    subject: StartedSubject | None = None
    skills: list[StartedSkill] = Field(default_factory=list)

    @property
    def on_pull_request(self) -> bool:
        """Whether the run's subject is a pull request rather than an issue.

        Returns:
            ``True`` for a ``pull_request`` subject — with or without its mirror row.
        """
        return self.subject is not None and self.subject.type == "pull_request"

    @property
    def pull_request(self) -> StartedPullRequest | None:
        """The pull request a pull-request run checks out.

        Returns:
            The pull request, or ``None`` for an issue run — and for a pull-request run whose
            mirror row is gone, which :attr:`on_pull_request` tells apart.
        """
        return (
            self.subject.pull_request if self.on_pull_request and self.subject else None
        )


class HeartbeatRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/heartbeat``.

    Attributes:
        epoch: The epoch this worker holds.
    """

    epoch: int = Field(ge=1)


class HeartbeatAccepted(_Response):
    """The answer to a heartbeat.

    Attributes:
        epoch: The run's epoch — the one sent.
        heartbeat_at: When it was recorded, ISO 8601.
    """

    epoch: int
    heartbeat_at: str


class CheckpointRequest(_SnakeRequest):
    """The body of ``PUT /internal/runs/{id}/checkpoint``.

    Attributes:
        epoch: The epoch this worker holds.
        base_commit: The run's base commit — sent once, before its tree is made.
        state: The interpreter's state (see :mod:`ouroboros_engine.execution.state`).
    """

    epoch: int = Field(ge=1)
    base_commit: str | None = Field(default=None, pattern=_COMMIT)
    state: dict[str, Any]


class CheckpointSaved(_Response):
    """The answer to a checkpoint.

    Attributes:
        checkpoint_at: When it was stored, ISO 8601.
    """

    checkpoint_at: str


class ReviewCounts(_SnakeRequest):
    """How many findings a review kept, by severity (FQ.2, #2115).

    Sent with a review run's finish: a count of ``critical`` plus ``suggestion`` above zero
    is what lets the ``post_review`` terminal's ``chain`` queue the fix.

    Attributes:
        critical: Bugs, security problems, data loss.
        suggestion: Real improvements.
        nit: Style.
    """

    critical: int = Field(ge=0, le=1000)
    suggestion: int = Field(ge=0, le=1000)
    nit: int = Field(ge=0, le=1000)


class FixCounts(_SnakeRequest):
    """What became of a fix run's items (FQ.3, #2116).

    Sent with a fix run's finish — what the pull request's revision cycle shows for the round.

    Attributes:
        fixed: Items the run changed the code for.
        declined: Items the run declined, each with a reason.
        needs_person: Items left for a person.
        untrusted: Items by an untrusted author — listed and not acted on.
    """

    fixed: int = Field(ge=0, le=1000)
    declined: int = Field(ge=0, le=1000)
    needs_person: int = Field(ge=0, le=1000)
    untrusted: int = Field(ge=0, le=1000)


class FinishRunRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/finish``.

    Attributes:
        epoch: The epoch this worker holds.
        idempotency_key: This submission's name.
        outcome: How the run ends.
        reason: One sentence a person can read.
        stage_key: The stage it ended at, when there is one.
    """

    epoch: int = Field(ge=1)
    idempotency_key: IdempotencyKey
    outcome: FinishOutcome
    reason: str = Field(min_length=1, max_length=500)
    stage_key: str | None = Field(default=None, max_length=64)
    findings: ReviewCounts | None = None
    """A review run's findings by severity (FQ.2, #2115); absent for every other run."""
    fixes: FixCounts | None = None
    """A fix run's items by outcome (FQ.3, #2116); absent for every other run."""
    pushed: bool | None = None
    """Whether a fix run pushed to its pull request's branch (FQ.3, #2116) — what the
    ``push_fixes`` terminal's ``chain`` reads. Absent for every other run."""


class RunFinished(_Response):
    """The answer to a finish.

    Attributes:
        run_id: ``runs.id``.
        status: The run's status afterwards.
        requeued_queue_item_id: The new, unconfirmed queue item for ``back_to_queue``.
    """

    run_id: str
    status: str
    requeued_queue_item_id: str | None = None


class PushRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/push`` — asking for one push of the run branch.

    The engine names what it wants pushed; ``ouroboros-rest`` decides whether, and builds the
    refspec itself. ``force`` exists only so a request for one is refused by name: this
    engine never sends it.

    Attributes:
        idempotency_key: This submission's name.
        epoch: The epoch this worker holds.
        branch: The run's branch, as ``start`` answered it.
        head_sha: The commit the branch is to point at.
        change_set_seq: The change-set report the pushed tree was judged in — the
            guardrails must have evaluated exactly it.
        force: Never ``True`` from this engine.
    """

    idempotency_key: IdempotencyKey
    epoch: int = Field(ge=1)
    branch: str = Field(min_length=1, max_length=255)
    head_sha: str = Field(pattern=_COMMIT)
    change_set_seq: int = Field(ge=1)
    force: bool | None = None


class PushGrant(_Response):
    """The answer to a push request: what to push, where, and this one call's credential.

    The credential is a :class:`~pydantic.SecretStr`, so neither ``repr`` nor a log line nor
    ``model_dump`` writes it out; :meth:`secret` is the one way to read it.

    Attributes:
        refspec: ``refs/heads/<branch>:refs/heads/<branch>`` — built by the control plane.
        remote: The repository's https URL.
        username: The credential's user name (``x-access-token``).
        password: The credential, for this push only.
    """

    refspec: str
    remote: str
    username: str
    password: SecretStr

    def secret(self) -> str:
        """The credential, for the push and nothing else.

        Returns:
            Its plaintext.
        """
        return self.password.get_secret_value()


#: What a push did.
PushOutcome = Literal["pushed", "failed"]


class PushResultRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/push/result`` — the push's audit row.

    Attributes:
        idempotency_key: This submission's name.
        epoch: The epoch this worker holds.
        branch: The branch pushed.
        outcome: ``pushed`` or ``failed``.
        pushed_sha: The commit the branch now points at, when pushed.
        reason: The host's reason, when it failed.
    """

    idempotency_key: IdempotencyKey
    epoch: int = Field(ge=1)
    branch: str = Field(min_length=1, max_length=255)
    outcome: PushOutcome
    pushed_sha: str | None = Field(default=None, pattern=_COMMIT)
    reason: str | None = Field(default=None, min_length=1, max_length=500)


class PushRecorded(_Response):
    """The answer to a push result.

    Attributes:
        recorded: Always ``True``.
    """

    recorded: bool


class PullRequestRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/pull-request`` — open the run's draft PR (DI.3).

    The engine names nothing about the pull request: ``ouroboros-rest`` composes the title,
    the body, the base and the head from what it already holds, and always asks the host for
    a **draft**. Sending the same run twice answers the pull request already open, so a
    resumed terminal can ask again safely.

    Attributes:
        idempotency_key: This submission's name.
        epoch: The epoch this worker holds.
    """

    idempotency_key: IdempotencyKey
    epoch: int = Field(ge=1)


class PullRequestOpened(_Response):
    """The answer to a pull-request request: the run's draft pull request.

    Attributes:
        pull_request_id: The control plane's id for the pull request's row.
        number: The pull request's number on the host.
        url: Its page on the host.
        draft: Whether the host holds it as a draft — always ``True`` from a control plane
            that keeps its contract.
        created: ``True`` when this call opened it; ``False`` when it was already open for
            the run (the idempotent path a resumed terminal takes).
    """

    pull_request_id: str
    number: int = Field(ge=1)
    url: str
    draft: bool
    created: bool


class ReviewFinding(_SnakeRequest):
    """One finding of a review, as the control plane posts it (FQ.2, #2115).

    Attributes:
        path: The changed file, relative to the repository root.
        line: The line in the file's new version.
        severity: ``critical``, ``suggestion`` or ``nit``.
        body: What is wrong and why.
        replacement: The line's corrected text, posted as a suggested change.
    """

    path: str = Field(min_length=1, max_length=1024)
    line: int = Field(ge=1, le=10_000_000)
    severity: Literal["critical", "suggestion", "nit"]
    body: str = Field(min_length=1, max_length=4000)
    replacement: str | None = Field(default=None, max_length=4000)


class ReviewRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/review`` — publish a review run's findings.

    The engine names what it found and at which commit; ``ouroboros-rest`` decides whether
    anything reaches the host (dry-run or not, #2146), composes the review and the
    summary, and always posts the review as a **comment** — there is no field here that
    could ask for an approval or a request for changes. The same head commit sent twice
    posts no second review and edits the one summary.

    Attributes:
        idempotency_key: This submission's name.
        epoch: The epoch this worker holds.
        head_sha: The pull request's head commit the findings are about.
        model: The model that produced them, as the run recorded it.
        findings: The findings anchored in the diff, at most 50.
        dropped: How many findings were left out because their line is not in the diff.
    """

    idempotency_key: IdempotencyKey
    epoch: int = Field(ge=1)
    head_sha: str = Field(pattern=_COMMIT)
    model: str = Field(min_length=1, max_length=200)
    findings: list[ReviewFinding] = Field(max_length=50)
    dropped: int = Field(ge=0, le=100_000)


#: What became of one item of a fix run's list. ``untrusted`` is never a model's answer.
FixOutcome = Literal["fixed", "declined", "needs_person", "untrusted"]

#: Where on a pull request a piece of feedback was written.
FeedbackSource = Literal["description", "review", "inline", "conversation"]


class FeedbackRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/feedback`` — collect the pull request's feedback.

    Attributes:
        idempotency_key: This submission's name.
        epoch: The epoch this worker holds.
    """

    idempotency_key: IdempotencyKey
    epoch: int = Field(ge=1)


class FeedbackItem(_Response):
    """One numbered thing a fix run has to account for (FQ.3, #2116).

    Attributes:
        number: Its number in the list, from 1.
        source: Where it was written.
        author: The author's login, or ``None``.
        trust: ``trusted`` — acted on — or ``untrusted`` — listed and not acted on.
        path: The file an inline comment sits in.
        line: The line at the pull request's head, or ``None`` (not inline, or outdated).
        start_line: The first line of a multi-line inline comment.
        outdated: An inline comment whose code has changed since it was written.
        body: The Markdown — ``None`` for an untrusted item, whose text is never passed on.
        suggestion: The text of the comment's ``suggestion`` block, or ``None``.
    """

    number: int
    source: str
    author: str | None = None
    trust: str
    path: str | None = None
    line: int | None = None
    start_line: int | None = None
    outdated: bool = False
    body: str | None = None
    suggestion: str | None = None


class FeedbackCollected(_Response):
    """The answer to a feedback request.

    Attributes:
        items: The numbered list — the description first, then oldest first. May be empty.
        omitted: How many entries did not fit in the list.
        round: Which run of this workflow on this pull request this is, from 1.
    """

    items: list[FeedbackItem]
    omitted: int = 0
    round: int = 1


class FixResolution(_SnakeRequest):
    """One item and what became of it, as the report lists it (FQ.3, #2116).

    Attributes:
        number: The item's number in the list.
        source: Where it was written.
        author: Its author's login.
        path: The file, for an inline item.
        line: The line, for an inline item the host could still place.
        outcome: What became of it.
        note: What was done, or why not.
    """

    number: int = Field(ge=1, le=50)
    source: FeedbackSource
    author: str | None = Field(default=None, max_length=100)
    path: str | None = Field(default=None, max_length=1024)
    line: int | None = Field(default=None, ge=1, le=10_000_000)
    outcome: FixOutcome
    note: str | None = Field(default=None, max_length=500)


class FixReportRequest(_SnakeRequest):
    """The body of ``POST /internal/runs/{id}/fix-report`` — report a fix run per item.

    The engine names each item by its number and says what became of it; ``ouroboros-rest``
    composes the comment, decides whether it reaches the host (it does not under dry-run),
    and brings the pull request's mirror up to the pushed commit. No commenter's text is in
    this body — only the run's own notes.

    Attributes:
        idempotency_key: This submission's name.
        epoch: The epoch this worker holds.
        pushed_sha: The commit pushed to the pull request's branch; absent when nothing was.
        model: The model that made the changes, as the run recorded it.
        resolutions: Every item with its outcome, in list order.
        omitted: How many entries the list left out.
    """

    idempotency_key: IdempotencyKey
    epoch: int = Field(ge=1)
    pushed_sha: str | None = Field(default=None, pattern=_COMMIT)
    model: str = Field(min_length=1, max_length=200)
    resolutions: list[FixResolution] = Field(max_length=50)
    omitted: int = Field(ge=0, le=100_000)


class FixReported(_Response):
    """The answer to a fix report.

    Attributes:
        published: Whether the host now holds this run's report comment — always ``True``:
            dry-run does not hold a report back (#2146).
        reason: Always ``None``; kept so the answer's shape stays the review's.
        comment: ``created``, ``edited`` or ``unchanged``.
        url: The comment's page on the host, when there is one.
        synced: Whether the push was recorded as a revision of the pull request.
    """

    published: bool
    reason: str | None = None
    comment: str | None = None
    url: str | None = None
    synced: bool = False


class ReviewPublished(_Response):
    """The answer to a review request.

    Attributes:
        published: Whether the host now holds this head commit's review and summary.
        reason: Why nothing was posted — ``reviews_unsupported`` (the source cannot post
            inline reviews); ``None`` when ``published``. Dry-run does not hold a review
            back (#2146).
        review: ``created`` when this call posted the review, ``unchanged`` when the head
            commit already had one; ``None`` when nothing was posted.
        summary: ``created``, ``edited`` or ``unchanged`` — what happened to the one summary
            comment; ``None`` when nothing was posted.
        url: The summary comment's page on the host, when there is one.
    """

    published: bool
    reason: str | None = None
    review: str | None = None
    summary: str | None = None
    url: str | None = None
