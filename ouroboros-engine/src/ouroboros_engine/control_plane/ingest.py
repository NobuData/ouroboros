"""``ouroboros-rest``'s run-ingestion contract, mirrored: six operations and their shapes.

AP.1 (`#303 <https://github.com/NobuData/ouroboros/issues/303>`_), decision **R2**: one
internal contract carries everything an executor reports about a run: the stage it moved,
what was said, the files it changed, the commits it made and what it spent. The
``runs`` tag of
`openapi.internal.yaml <https://github.com/NobuData/ouroboros/blob/main/ouroboros-rest/openapi.internal.yaml>`_
is the authority, and this module is that tag written as Python, next to
:mod:`~ouroboros_engine.control_plane.contract`, which mirrors the rest of the document.

Two callers are written against it. The run simulator (AP.5,
`#307 <https://github.com/NobuData/ouroboros/issues/307>`_) calls it today and real execution
(AR.1, `#315 <https://github.com/NobuData/ouroboros/issues/315>`_) will call it later, and
both use these same models. The shapes live in the production package because that second
caller belongs there. The driver is development tooling and does not ship.

Three rules from the document shape what is *absent* below:

* **No workspace and no** ``simulated`` **field.** The workspace is resolved from the
  ticket and the watermark follows the secret the caller presented, so neither can be
  claimed or cleared by a body.
* **No** ``note`` **on a stage transition.** The database composes it from the transition
  (*"attempt 1 failed tests — loop returned from gate ↺"*). Sending one is a ``422``.
* **No** ``seq`` **on an event.** The store allocates it densely. The caller's ``hint`` is
  checked for order and is not adopted.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, model_validator

from ouroboros_engine.control_plane.contract import _Request, _Response

#: ``POST``: lease the head of a workspace's queue (#91). The open consumes the lease.
QUEUE_CLAIM_PATH = "/internal/queue/claim"

#: ``POST``: open a run for a canonical ticket, pinned to one published workflow version.
RUNS_PATH = "/internal/runs"

#: ``POST``: move one attempt of one stage. ``{id}`` is the run.
RUN_STAGE_TRANSITIONS_PATH = "/internal/runs/{id}/stage-transitions"

#: ``POST``: append a batch of transcript entries.
RUN_EVENTS_PATH = "/internal/runs/{id}/events"

#: ``PUT``: report the whole change-set, which triggers guardrail evaluation (AP.3).
RUN_FILES_PATH = "/internal/runs/{id}/files"

#: ``POST``: append commits, oldest first.
RUN_COMMITS_PATH = "/internal/runs/{id}/commits"

#: ``POST``: attribute spend, and take or release a build-farm reservation.
RUN_RESOURCES_PATH = "/internal/runs/{id}/resources"

#: Every ingestion path, in the order a run meets them.
INGEST_PATHS: tuple[str, ...] = (
    QUEUE_CLAIM_PATH,
    RUNS_PATH,
    RUN_STAGE_TRANSITIONS_PATH,
    RUN_EVENTS_PATH,
    RUN_FILES_PATH,
    RUN_COMMITS_PATH,
    RUN_RESOURCES_PATH,
)

#: ``run_stages.status`` (V045). ``pending`` → ``active`` → ``succeeded`` | ``failed``, and
#: ``skipped`` for a stage the path went around.
STAGE_STATUSES: tuple[str, ...] = (
    "pending",
    "active",
    "succeeded",
    "failed",
    "skipped",
)

#: What kind of node a loop edge left from, with ``flow`` resolved into ``gate`` and
#: ``decision``.
RETURN_KINDS: tuple[str, ...] = ("trigger", "llm", "infra", "gate", "decision", "term")

#: How the previous attempt ended. Closed, because the generated note maps each to a phrase.
RETURN_REASONS: tuple[str, ...] = (
    "failed_tests",
    "failed_build",
    "failed_checks",
    "failed_review",
    "gate_rejected",
    "budget_exhausted",
    "timed_out",
    "errored",
)

#: Who is speaking in a transcript entry: the chip mockup 10 draws.
EVENT_ACTORS: tuple[str, ...] = ("plan", "tool", "model", "gate", "user", "system")

#: What happened to a file of a change-set, in git's own four words.
FILE_STATUSES: tuple[str, ...] = ("added", "modified", "deleted", "renamed")

#: The three kinds of diff line.
HUNK_LINE_KINDS: tuple[str, ...] = ("ctx", "del", "add")

#: How the pinned terminal merges.
MERGE_STRATEGIES: tuple[str, ...] = ("squash", "merge", "rebase")

#: The four checks AP.3 judges a change-set by, in the Guardrails card's order.
GUARDRAIL_CHECKS: tuple[str, ...] = (
    "allowed_paths",
    "ci_config",
    "secrets",
    "review_required",
)

#: What the ingestion operations can refuse with, beyond the boundary's ``unauthenticated``.
#: ``events_out_of_order`` and ``stage_transition_invalid`` carry what the store already
#: holds in ``details``, which is how a caller tells a lost response from a bug.
#: ``workspace_paused`` and ``workspace_pending_delete`` (BR.5, #489) are holds, not failures:
#: a run may not open and a stage may not start while the workspace is not ``active``, so the
#: caller keeps its ticket queued (or its stage pending) and asks again later.
INGEST_ERRORS: tuple[str, ...] = (
    "unauthenticated",
    "validation_failed",
    "run_not_found",
    "ticket_not_found",
    "ticket_ambiguous",
    "ticket_not_numbered",
    "repository_not_found",
    "workflow_pin_not_found",
    "workflow_pin_unreadable",
    "stage_transition_invalid",
    "attempt_limit_exceeded",
    "stage_not_in_pin",
    "stage_return_not_a_retry",
    "events_out_of_order",
    "build_job_not_found",
    "idempotency_key_reused",
    "workspace_paused",
    "workspace_pending_delete",
    "deployment_disabled",
    "workspace_not_found",
    "queue_claim_lost",
    "queue_item_mismatch",
)

#: The idempotency key every write carries: the caller's name for one submission. Replaying
#: it returns the first answer, and presenting it with a different body is refused.
IdempotencyKey = Annotated[
    str, Field(min_length=1, max_length=128, pattern=r"^\S(.*\S)?$")
]

#: A DSL node id, which is what a stage key is.
_STAGE_KEY = r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$"

StageStatus = Literal["pending", "active", "succeeded", "failed", "skipped"]
ReturnKind = Literal["trigger", "llm", "infra", "gate", "decision", "term"]
ReturnReason = Literal[
    "failed_tests",
    "failed_build",
    "failed_checks",
    "failed_review",
    "gate_rejected",
    "budget_exhausted",
    "timed_out",
    "errored",
]
EventActor = Literal["plan", "tool", "model", "gate", "user", "system"]
FileStatus = Literal["added", "modified", "deleted", "renamed"]
MergeStrategy = Literal["squash", "merge", "rebase"]


# --- claiming the queue (#91) ---------------------------------------------------------------


class ClaimQueueItemRequest(_Request):
    """The body of ``POST /internal/queue/claim``.

    Attributes:
        idempotency_key: This claim's name. A replay answers the item it already leases.
        workspace: ``organization.id`` or its slug — whose queue to take from.
        worker: The worker claiming, as it names itself.
        executors: The stage-executor kinds this worker has registered (#1312). An empty
            list is refused ``409 no_executor``; absent, the control plane asks the
            engine's ``/v0/status`` instead.
    """

    idempotency_key: IdempotencyKey
    workspace: str = Field(min_length=1, max_length=128)
    worker: str = Field(min_length=1, max_length=128, pattern=r"^\S(.*\S)?$")
    executors: list[Literal["native", "harness"]] | None = Field(
        default=None, max_length=2
    )


class ClaimedWorkflow(_Response):
    """The workflow an item was queued under.

    Attributes:
        tag: ``workflows.slug``.
        version: The pinned version, or ``None`` for an item queued without one.
    """

    tag: str
    version: int | None = None


class ClaimedTicket(_Response):
    """The ticket the claimed item's run is opened for.

    Attributes:
        source: ``ticket_sources.id``.
        external_key: ``tickets.external_key``.
    """

    source: str
    external_key: str

    def reference(self) -> TicketReference:
        """The ticket as the open names it.

        Returns:
            A :class:`TicketReference`.
        """
        return TicketReference(source=self.source, external_key=self.external_key)


class ClaimedPullRequest(_Response):
    """The pull request the claimed item's run is opened on (FQ.1, #2114).

    Attributes:
        source: ``ticket_sources.id`` — the git-host source the pull request lives on.
        number: The host's number.
    """

    source: str
    number: int = Field(ge=1)

    def reference(self) -> PullRequestReference:
        """The pull request as the open names it.

        Returns:
            A :class:`PullRequestReference`.
        """
        return PullRequestReference(source=self.source, number=self.number)


class QueueItemClaimed(_Response):
    """A queue item leased to this worker, with what opening its run needs.

    Attributes:
        id: ``queue_items.id``.
        claim_token: The lease's secret — :attr:`QueueItemLease.claim_token` on the open.
        expires_at: When the lease runs out, ISO 8601.
        organization_id: The workspace.
        repository: ``github_repos.id`` — the open's ``repository``.
        issue_number: The issue's number.
        issue_title: The issue's title, as queued.
        workflow: The workflow the item was queued under.
        playbook_id: The playbook it was launched through, or ``None``.
        ticket: The ticket to open the run for, or ``None`` when no source has mirrored it —
            and always ``None`` for an item queued against a pull request.
        subject: What the item is about (FQ.1, #2114): ``issue`` — also what a control plane
            that predates the field means — or ``pull_request``.
        pull_request: The pull request to open the run on, for a ``pull_request`` subject.
        model: The model the run will record (#160): the pinned workflow's first model
            stage's alias, else the route default. ``None`` from a control plane that
            predates it.
    """

    id: str
    claim_token: str
    expires_at: str
    organization_id: str
    repository: str
    issue_number: int
    issue_title: str
    workflow: ClaimedWorkflow
    playbook_id: str | None = None
    ticket: ClaimedTicket | None = None
    subject: Literal["issue", "pull_request"] = "issue"
    pull_request: ClaimedPullRequest | None = None
    model: str | None = None

    def lease(self) -> QueueItemLease:
        """The lease as the open presents it.

        Returns:
            A :class:`QueueItemLease`.
        """
        return QueueItemLease(id=self.id, claim_token=self.claim_token)


class QueueItemLease(_Request):
    """The queue item a run is opened from, and its lease. Opening the run removes the item.

    Attributes:
        id: ``queue_items.id``.
        claim_token: The lease's secret.
    """

    id: str
    claim_token: str


# --- opening a run --------------------------------------------------------------------------


class TicketReference(_Request):
    """Which canonical ticket a run is opened for, and so which workspace it belongs to.

    Attributes:
        source: ``ticket_sources.id``.
        external_key: ``tickets.external_key``, the display form: ``#482``, ``PROJ-142``.
    """

    source: str
    external_key: str = Field(min_length=1, max_length=128)


class PullRequestReference(_Request):
    """Which mirrored pull request a run is opened on (FQ.1, #2114), and so which workspace.

    Attributes:
        source: ``ticket_sources.id`` — the git-host source the pull request lives on.
        number: ``pull_requests.external_number`` — the host's number.
    """

    source: str
    number: int = Field(ge=1, le=2_147_483_647)


class WorkflowPin(_Request):
    """Which published workflow version the run pins: ``standard-fix v14``.

    Attributes:
        tag: ``workflows.slug``.
        version: ``workflow_versions.version``.
    """

    tag: str = Field(min_length=1, max_length=64)
    version: int = Field(ge=1, le=1_000_000)


class OpenRunRequest(_Request):
    """The body of ``POST /internal/runs``.

    Attributes:
        idempotency_key: This submission's name.
        ticket: The ticket the run is for — or ``None`` when ``pull_request`` names its
            subject instead. Exactly one of the two is set.
        pull_request: The pull request the run is opened on (FQ.1, #2114). Such a run is
            always opened from the ``queue_item`` it was confirmed on.
        repository: ``github_repos.id``, validated against the ticket's workspace.
        workflow: The pinned workflow version.
        model: ``runs.model``, what the dashboard's row renders.
        branch_name: The branch the loop works on, when it has one.
        merge_strategy: How the pinned terminal merges.
        queue_item: The claimed queue item the run consumes (#91), when it has one.
    """

    idempotency_key: IdempotencyKey
    ticket: TicketReference | None = None
    pull_request: PullRequestReference | None = None
    repository: str
    workflow: WorkflowPin
    model: str = Field(min_length=1, max_length=200)
    branch_name: str | None = Field(default=None, max_length=255)
    merge_strategy: MergeStrategy | None = None
    queue_item: QueueItemLease | None = None

    @model_validator(mode="after")
    def _one_subject(self) -> OpenRunRequest:
        """Hold the body to one subject — what the control plane refuses otherwise.

        Returns:
            The request.

        Raises:
            ValueError: Both or neither of ``ticket`` and ``pull_request`` are set, or a pull
                request is named without the queue item it was confirmed on.
        """
        if (self.ticket is None) == (self.pull_request is None):
            raise ValueError(
                "a run is opened for a ticket or on a pull request, not both"
            )
        if self.pull_request is not None and self.queue_item is None:
            raise ValueError("a run on a pull request is opened from its queue item")
        return self


class RunOpened(_Response):
    """The run that was opened.

    Attributes:
        id: ``runs.id``, which every later report is addressed to.
        loop_seq: The *Loop #1847* counter, allocated by the database.
        organization_id: The workspace, resolved from the ticket.
        issue_number: The ticket's number.
        issue_title: The ticket's title, frozen when the run opened.
        workflow_tag: The pinned workflow.
        workflow_version_pin: Its version.
        branch_name: The branch, or ``None``.
        merge_strategy: The merge method, or ``None``.
        model: The model.
        simulated: Decision **R4**'s watermark, which follows the secret the caller
            presented. A simulator reads it to confirm its run is marked as one.
        status: ``runs.status`` at creation.
        started_at: When, ISO 8601.
    """

    id: str
    loop_seq: int
    organization_id: str
    issue_number: int
    issue_title: str
    workflow_tag: str
    workflow_version_pin: int
    branch_name: str | None = None
    merge_strategy: str | None = None
    model: str
    simulated: bool
    status: str
    started_at: str


# --- stages ---------------------------------------------------------------------------------


class StageReturn(_Request):
    """Where a loop edge brought a run back from: the three facts a note is composed of.

    Attributes:
        stage_key: The DSL node the loop edge left from: ``checks-green``.
        kind: What kind of node that is: ``gate``.
        reason: How the previous attempt ended: ``failed_tests``.
    """

    stage_key: str = Field(max_length=64, pattern=_STAGE_KEY)
    kind: ReturnKind
    reason: ReturnReason


class StageSkill(_Request):
    """Which copy of its skill a skill-mode stage runs (#2118, FQ.5).

    Attributes:
        slug: The skill the node names.
        source: ``repository`` — the checked-out commit's own SKILL.md — or ``registry`` —
            the workspace's published Knowledge copy.
        path: ``repository``: the SKILL.md path in the commit.
        blob: ``repository``: its git blob id.
        version: ``registry``: the published version.
    """

    slug: str = Field(max_length=128, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")
    source: Literal["repository", "registry"]
    path: str | None = Field(default=None, min_length=1, max_length=512)
    blob: str | None = Field(default=None, pattern=r"^[0-9a-f]{40}$")
    version: int | None = Field(default=None, ge=1)


class StageTransitionRequest(_Request):
    """The body of ``POST /internal/runs/{id}/stage-transitions``: one move of one attempt.

    Attributes:
        idempotency_key: This submission's name.
        stage_key: The DSL node id.
        status: Where the attempt moves to.
        attempt: Which attempt. ``None`` means the attempt that exists, so only a retry
            has to name one.
        at: When it happened by the executor's clock, ISO 8601. ``None`` is the server's.
        returned_from: For a retry, where the loop came back from.
        epoch: The execution epoch this worker holds (#160). A stale one is refused
            ``409 fenced``; absent, nothing is fenced (the simulator).
        skill: Which copy of its skill a skill-mode stage runs, on its ``active`` move
            (#2118); ``None`` for every other move and stage.
    """

    idempotency_key: IdempotencyKey
    stage_key: str = Field(max_length=64, pattern=_STAGE_KEY)
    status: StageStatus
    attempt: int | None = Field(default=None, ge=1, le=11)
    at: str | None = None
    returned_from: StageReturn | None = None
    epoch: int | None = Field(default=None, ge=1)
    skill: StageSkill | None = None


class StageReturned(_Response):
    """A :class:`StageReturn`, as the answer carries it back.

    Attributes:
        stage_key: The node the loop edge left from.
        kind: Its kind.
        reason: How the previous attempt ended.
    """

    stage_key: str
    kind: str
    reason: str


class StageTransition(_Response):
    """Where the stage stands after a transition, with the note the database composed.

    Attributes:
        run_stage_id: ``run_stages.id``.
        stage_key: The node id.
        stage_label: The node's title as the pin had it.
        position: Where it sits in the document, from 1.
        attempt: Which attempt.
        max_attempts: The ``3`` of *attempt 2/3*, or ``None``.
        token_budget: The stage's token budget, or ``None``.
        status: Where it stands now.
        note: The composed warn note, or ``None``.
        started_at: When it started, or ``None``.
        finished_at: When it ended, or ``None``.
        returned_from: Where a retry came back from, or ``None``.
    """

    run_stage_id: str
    stage_key: str
    stage_label: str
    position: int
    attempt: int
    max_attempts: int | None = None
    token_budget: int | None = None
    status: str
    note: str | None = None
    started_at: str | None = None
    finished_at: str | None = None
    returned_from: StageReturned | None = None


# --- transcript -----------------------------------------------------------------------------


class IngestEvent(_Request):
    """One transcript entry, as an executor reports it.

    Attributes:
        hint: The executor's own monotonic ordering number, checked and not adopted.
        actor: Who is speaking.
        ts: When, ISO 8601.
        stage_key: The stage it belongs to.
        attempt: The attempt it belongs to.
        tool_tag: The tool, for a ``tool`` entry only.
        model_id: Which model said it. Required on a ``model`` entry, with a stage and an
            attempt, so no model output is ever recorded without its provenance.
        body: The text.
        payload: The structure: diff ``hunks``, a ``progress`` fraction, a tool result.
    """

    hint: int = Field(ge=1, le=2_147_483_647)
    actor: EventActor
    ts: str | None = None
    stage_key: str | None = Field(default=None, max_length=64, pattern=_STAGE_KEY)
    attempt: int | None = Field(default=None, ge=1, le=11)
    tool_tag: str | None = Field(
        default=None, max_length=64, pattern=r"^[a-z0-9]([a-z0-9_]*[a-z0-9])?$"
    )
    model_id: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, min_length=1, max_length=20_000)
    payload: dict[str, object] | None = None


class IngestEventsRequest(_Request):
    """The body of ``POST /internal/runs/{id}/events``: one batch, in the executor's order.

    Attributes:
        idempotency_key: This submission's name.
        events: One to 500 entries, with strictly increasing hints.
        epoch: The execution epoch this worker holds (#160). A stale one is refused
            ``409 fenced``; absent, nothing is fenced (the simulator).
    """

    idempotency_key: IdempotencyKey
    events: list[IngestEvent] = Field(min_length=1, max_length=500)
    epoch: int | None = Field(default=None, ge=1)


class EventsAppended(_Response):
    """What the transcript did with a batch.

    Attributes:
        submitted: How many entries the batch carried.
        stored: How many were stored. Lower when a cap refused some.
        first_seq: The first dense ``seq`` allocated, or ``None``.
        last_seq: The last one, or ``None``.
        hint: The ordering hint the run now stands at.
        elided: Whether a cap has elided this transcript. Once true, further posting is
            pointless.
    """

    submitted: int
    stored: int
    first_seq: int | None = None
    last_seq: int | None = None
    hint: int
    elided: bool


# --- change-set -----------------------------------------------------------------------------


class IngestHunkLine(_Request):
    """One diff line.

    Attributes:
        kind: ``ctx``, ``del`` or ``add``. Only ``add`` lines are scanned for secrets.
        text: The line without its diff marker.
    """

    kind: Literal["ctx", "del", "add"]
    text: str = Field(max_length=20_000)


class IngestHunk(_Request):
    """One hunk of a file's diff.

    Attributes:
        new_start: The new-file line the hunk's first line sits at.
        lines: Its lines.
    """

    new_start: int = Field(ge=0, le=100_000_000)
    lines: list[IngestHunkLine] = Field(max_length=2000)


class IngestFile(_Request):
    """One file of a change-set, as it stands against the run's base.

    Attributes:
        path: Relative to the repository root, with no ``..`` segment.
        status: What happened to it.
        additions: Lines added against the base.
        deletions: Lines removed against the base.
        hunks: The diff, for the secrets check. Read in memory and stored nowhere.
    """

    path: str = Field(min_length=1, max_length=1024)
    status: FileStatus
    additions: int | None = Field(default=None, ge=0, le=10_000_000)
    deletions: int | None = Field(default=None, ge=0, le=10_000_000)
    hunks: list[IngestHunk] | None = Field(default=None, max_length=200)


class ReportFilesRequest(_Request):
    """The body of ``PUT /internal/runs/{id}/files``: the **whole** change-set, not a delta.

    Attributes:
        idempotency_key: This submission's name.
        files: Every file the run has changed. Empty triggers no evaluation.
        epoch: The execution epoch this worker holds (#160). A stale one is refused
            ``409 fenced``; absent, nothing is fenced (the simulator).
    """

    idempotency_key: IdempotencyKey
    files: list[IngestFile] = Field(max_length=2000)
    epoch: int | None = Field(default=None, ge=1)


#: A guardrail check's mode in its workspace (#315): only a ``block`` fail needs a person.
GuardrailMode = Literal["block", "warn"]


class GuardrailEvidence(_Response):
    """What a failed check found, as far as the control plane echoes it.

    Attributes:
        path: The file it found it in.
        line: The line, when known.
        rule_id: The rule that matched (``rule_id`` or ``ruleId`` on the wire).
        glob: The protected-path glob the file fell under.
        detail: One sentence, when the check wrote one.
    """

    path: str | None = None
    line: int | None = None
    rule_id: str | None = None
    glob: str | None = None
    detail: str | None = None


class GuardrailVerdict(_Response):
    """One failed check of a change-set report, with the mode it was judged under.

    Attributes:
        check: ``allowed_paths``, ``ci_config``, ``secrets`` or ``review_required``.
        mode: ``block`` stops the stage; ``warn`` is shown and does not.
        evidence: What it found, when the control plane has it.
    """

    check: str
    mode: GuardrailMode = "block"
    evidence: GuardrailEvidence | None = None


class ChangeSet(_Response):
    """The change-set as it now stands, and what judging it produced.

    The verdicts are AP.3's (`#305 <https://github.com/NobuData/ouroboros/issues/305>`_),
    computed by the control plane inside the report's own transaction. A caller reads them
    here and never posts one.

    Attributes:
        change_set_seq: Which report this was, from 1.
        files: How many files the change-set holds.
        additions: Their additions.
        deletions: Their deletions.
        guardrail_checks: How many checks this report evaluated. ``0`` with no files.
        guardrail_failures: The checks that failed — block and warn — in the card's order.
        guardrail_warnings: The warn-mode subset of those names (#315). Empty from a
            control plane that predates modes.
        guardrail_verdicts: One per failed check, with its mode and evidence (#315).
        needs_human: Whether a **block**-mode failure flags the run for a person.
    """

    change_set_seq: int
    files: int
    additions: int
    deletions: int
    guardrail_checks: int
    guardrail_failures: list[str] = Field(default_factory=list)
    guardrail_warnings: list[str] = Field(default_factory=list)
    guardrail_verdicts: list[GuardrailVerdict] = Field(default_factory=list)
    needs_human: bool


# --- commits --------------------------------------------------------------------------------


class IngestCommit(_Request):
    """One commit.

    Attributes:
        sha: The object name, 7 to 40 lower-case hex characters.
        message: The commit message.
        committed_at: Git's clock, ISO 8601. Required, because the gap to the report's
            arrival is ingestion lag.
    """

    sha: str = Field(pattern=r"^[0-9a-f]{7,40}$")
    message: str = Field(min_length=1, max_length=8192)
    committed_at: str


class ReportCommitsRequest(_Request):
    """The body of ``POST /internal/runs/{id}/commits``.

    Attributes:
        idempotency_key: This submission's name.
        commits: One to 200 commits, oldest first.
        epoch: The execution epoch this worker holds (#160). A stale one is refused
            ``409 fenced``; absent, nothing is fenced (the simulator).
    """

    idempotency_key: IdempotencyKey
    commits: list[IngestCommit] = Field(min_length=1, max_length=200)
    epoch: int | None = Field(default=None, ge=1)


class CommitsAppended(_Response):
    """What the commit list did with a report.

    Attributes:
        submitted: How many the report carried.
        appended: How many were new.
        duplicates: How many were already recorded, whatever request they arrived in.
        last_seq: Where the sequence stands, or ``None``.
    """

    submitted: int
    appended: int
    duplicates: int
    last_seq: int | None = None


# --- resources ------------------------------------------------------------------------------


class TokenSpend(_Request):
    """One attributed spend, as ``token_usage`` stores it.

    Attributes:
        provider: The provider kind that answered.
        model: The model id that answered. Never an alias.
        tokens_in: Tokens sent.
        tokens_out: Tokens received.
        cost_cents: Cents as a decimal **string**. ``None`` is *unpriced*, not free.
        task_kind: The task kind, for the routing aggregates.
        latency_ms: How long the call took.
        occurred_at: When, ISO 8601.
        stage: The stage of the pinned workflow the spend belongs to (#91).
        attempt: Which attempt of that stage.
    """

    provider: str = Field(max_length=64, pattern=r"^[a-z0-9]+([._-][a-z0-9]+)*$")
    model: str = Field(min_length=1, max_length=200)
    tokens_in: int = Field(ge=0, le=1_000_000_000)
    tokens_out: int = Field(ge=0, le=1_000_000_000)
    cost_cents: str | None = Field(default=None, pattern=r"^\d{1,10}(\.\d{1,4})?$")
    task_kind: str | None = Field(
        default=None, max_length=64, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$"
    )
    latency_ms: int | None = Field(default=None, ge=0, le=86_400_000)
    occurred_at: str | None = None
    stage: str | None = Field(default=None, min_length=1, max_length=64)
    attempt: int | None = Field(default=None, ge=1, le=1_000)


class ReportResourcesRequest(_Request):
    """The body of ``POST /internal/runs/{id}/resources``.

    ``reserved_build_job`` has three states on the wire, so the client sends it only when
    it was set: a uuid takes a job, ``None`` releases the one held, and leaving it unset says
    nothing.

    Attributes:
        idempotency_key: This submission's name.
        spend: A spend to attribute, or ``None``.
        reserved_build_job: ``build_jobs.id`` to hold, or ``None`` to release.
        epoch: The execution epoch this worker holds (#160). A stale one is refused
            ``409 fenced``; absent, nothing is fenced (the simulator).
    """

    idempotency_key: IdempotencyKey
    spend: TokenSpend | None = None
    reserved_build_job: str | None = None
    epoch: int | None = Field(default=None, ge=1)


class ResourcesReported(_Response):
    """What the run has spent in total, and what it holds.

    Attributes:
        tokens_in: Every attributed row's input tokens.
        tokens_out: Their output tokens.
        cost_cents: The sum as a decimal string, or ``None`` when every row is unpriced.
        unpriced_events: How many rows carry no price.
        reserved_build_job_id: The job held, or ``None``.
    """

    tokens_in: int
    tokens_out: int
    cost_cents: str | None = None
    unpriced_events: int
    reserved_build_job_id: str | None = None
