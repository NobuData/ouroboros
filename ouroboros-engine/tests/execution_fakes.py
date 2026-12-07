"""A fake control plane, workflow documents and scripted executors for the bridge (#160).

:class:`FakeControl` stands in for ``ouroboros-rest``'s internal run surface. It records
every call, fences writes on the epoch exactly as the contract says (a body whose ``epoch``
is not the run's current one is ``409 fenced``), enforces AP.1's transcript ordering, keeps
the checkpoint ``start`` hands back, and lets a test script any refusal per operation.
"""

from __future__ import annotations

import asyncio
import threading
from collections.abc import AsyncIterator, Callable
from itertools import pairwise
from typing import Any, ClassVar

from ouroboros_engine.control_plane.builds import (
    RunBuild,
    RunBuildCancelRequest,
    RunBuildRequest,
)
from ouroboros_engine.control_plane.client import ControlPlaneError
from ouroboros_engine.control_plane.contract import (
    AckedControl,
    ControlsFetched,
    PendingControl,
)
from ouroboros_engine.control_plane.execution import (
    CheckpointRequest,
    CheckpointSaved,
    FeedbackCollected,
    FeedbackRequest,
    FinishRunRequest,
    FixReported,
    FixReportRequest,
    HeartbeatAccepted,
    PullRequestOpened,
    PullRequestRequest,
    PushGrant,
    PushRecorded,
    PushRequest,
    PushResultRequest,
    ReviewPublished,
    ReviewRequest,
    RunFinished,
    RunStarted,
)
from ouroboros_engine.control_plane.ingest import (
    ChangeSet,
    CommitsAppended,
    EventsAppended,
    IngestEventsRequest,
    OpenRunRequest,
    QueueItemClaimed,
    ReportCommitsRequest,
    ReportFilesRequest,
    ReportResourcesRequest,
    ResourcesReported,
    RunOpened,
    StageTransition,
    StageTransitionRequest,
)
from ouroboros_engine.execution.events import ModelTurn, StageEvent
from ouroboros_engine.execution.spi import (
    Checkpoint,
    ExecutorCapabilities,
    ExecutorKind,
    StageContext,
    StageExecutor,
    StageOutcome,
)
from stage_executor_fakes import FAKE_MODEL, FAKE_TS, FakeNativeExecutor, Script

RUN = "0b5e0160-0000-4000-8000-000000000001"
ORG = "org-acme"
SLUG = "acme/helios-firmware"
ISSUE = 160
NOW = "2026-10-15T12:00:00.000Z"

#: The credential a push grant hands over — a canary: it must never be written anywhere.
PUSH_TOKEN = "ghp_canary-1310"


def fenced(current: int) -> ControlPlaneError:
    """The refusal a stale epoch gets."""
    return ControlPlaneError(
        "fenced", "another worker holds the run", 409, {"current_epoch": current}
    )


def farm_job(phase: str, number: int = 483, **over: Any) -> dict[str, Any]:
    """One read of a run's farm job, as ``ouroboros-rest`` answers it (AJ.3, #265).

    Args:
        phase: ``waiting``, ``offered``, ``accepted``, ``running``, ``succeeded``,
            ``failed`` or ``canceled``.
        number: The job's number; its id is derived from it.
        **over: Any other field — ``exit_code``, ``queue_state``, ``ccache``.

    Returns:
        The job's camel-case fields.
    """
    finished = phase in ("succeeded", "failed")
    job: dict[str, Any] = {
        "jobId": f"5eed0028-0000-4000-8000-{number:012d}",
        "number": number,
        "phase": phase,
        "queueState": None,
        "pool": "pool-a",
        "runnerName": None if phase == "waiting" else "forge-02",
        "stageKey": "build",
        "stageAttempt": 1,
        "exitCode": (0 if phase == "succeeded" else 2) if finished else None,
        "ccache": {"hits": 784, "misses": 216, "hitRatePct": 78.4}
        if finished
        else None,
        "retries": 0,
    }
    job.update(over)
    return job


#: A build that is offered, runs and passes — the default round.
PASSING_BUILD: list[dict[str, Any]] = [
    farm_job("offered"),
    farm_job("running"),
    farm_job("succeeded"),
]

#: A build that is offered, runs and fails with exit 2.
FAILING_BUILD: list[dict[str, Any]] = [
    farm_job("offered"),
    farm_job("running"),
    farm_job("failed"),
]


def refusal(code: str, status: int = 409, **details: Any) -> ControlPlaneError:
    """Any control-plane refusal."""
    return ControlPlaneError(code, code, status, details)


class FakeControl:
    """An in-memory control plane that records, fences and answers."""

    def __init__(
        self,
        document: dict[str, Any],
        *,
        remote: str,
        base_commit: str | None = None,
        checkpoint: dict[str, Any] | None = None,
        protected_paths: tuple[str, ...] = ("boot/**",),
        accepted_hint: int = 0,
        default_branch: str | None = "main",
        labels: tuple[str, ...] = (),
        effort: str | None = None,
    ) -> None:
        """Hold the run as the control plane would."""
        self.document = document
        self.remote = remote
        self.base_commit = base_commit
        self.state = checkpoint
        self.protected_paths = list(protected_paths)
        self.epoch = 0
        self.hint = accepted_hint
        self.default_branch = default_branch
        self.labels = list(labels)
        self.effort = effort
        self.needs_human = False
        self.acceptance_criteria: list[dict[str, str]] = []
        #: The workspace's published skills, as ``start`` answers them (#2118).
        self.skills: list[dict[str, Any]] = []
        self.calls: list[tuple[str, Any]] = []
        self.refusals: dict[str, list[ControlPlaneError | None]] = {}
        self.claimed: QueueItemClaimed | None = None
        self.opened: RunOpened | None = None
        self.planned: list[tuple[Callable[[FakeControl], bool], PendingControl]] = []
        self.guardrail_failures: list[str] = []
        self.guardrail_warnings: list[str] = []
        self.guardrail_verdicts: list[dict[str, Any]] = []
        #: Who started the run, as ``start`` answers it (DI.2) — ``None`` for nobody.
        self.started_by: dict[str, str] | None = {
            "name": "Ken Suenobu",
            "email": "ken@acme-robotics.dev",
        }
        #: The push grant's refspec, when a test wants another than the run branch's.
        self.push_refspec: str | None = None
        #: The push grant's remote; the run's remote unless a test sets another.
        self.push_remote: str | None = None
        #: The farm's answers per build submission (AJ.3): each submission takes the next
        #: round (the last repeats); its first entry answers the submit and each read
        #: answers the next, staying on the last.
        self.build_rounds: list[list[dict[str, Any]]] = [PASSING_BUILD]
        self._round: list[dict[str, Any]] = []
        self._last_build: dict[str, Any] | None = None
        #: The draft pull request REST opened for the run (DI.3) — ``None`` until one is.
        self.pull_request_opened: PullRequestOpened | None = None
        #: What ``review`` answers instead of publishing — a dry-run, say (FQ.2, #2115).
        self.review_answer: ReviewPublished | None = None
        #: The head commits a review has been published for.
        self.reviewed: set[str] = set()
        #: The list ``feedback`` answers (FQ.3, #2116): the pull request's numbered feedback.
        self.feedback_answer: FeedbackCollected = FeedbackCollected(items=[])
        #: What ``fix_report`` answers instead of publishing — a dry-run, say.
        self.fix_report_answer: FixReported | None = None
        #: How many fix reports reached the host as a new comment.
        self.fix_reports = 0
        #: How many pull requests REST created on the host — a re-run must not add one.
        self.pull_requests_created = 0
        #: The run's subject as ``start`` answers it (FQ.1, #2114); ``None`` is an issue run
        #: from a control plane that says nothing about it.
        self.subject: dict[str, Any] | None = None
        #: What the host's pull request says about being a draft; ``False`` breaks contract.
        self.pull_request_draft = True
        self._lock = threading.Lock()
        self._keys = 0

    # --- bookkeeping ------------------------------------------------------------------------

    def _record(self, operation: str, body: Any) -> None:
        """Record a call, then raise the next scripted refusal for it, if any."""
        with self._lock:
            self.calls.append((operation, body))
            script = self.refusals.get(operation)
            planned = script.pop(0) if script else None
        if planned is not None:
            raise planned

    def _fence(self, epoch: int | None) -> None:
        """Refuse a write under any epoch but the current one."""
        if epoch != self.epoch:
            raise fenced(self.epoch)

    def ops(self) -> list[str]:
        """Every operation called, in order."""
        return [operation for operation, _ in self.calls]

    def bodies(self, operation: str) -> list[Any]:
        """Every body one operation was called with."""
        return [body for name, body in self.calls if name == operation]

    def transitions(self) -> list[tuple[str, str, int | None]]:
        """``(stage, status, attempt)`` per transition."""
        return [
            (body.stage_key, body.status, body.attempt)
            for body in self.bodies("transition")
        ]

    def plan(
        self,
        kind: str,
        when: Callable[[FakeControl], bool] | None = None,
        *,
        payload: str | None = None,
        retry_stage: bool = False,
    ) -> str:
        """Queue a control a fetch hands over once ``when(self)`` holds (default: at once)."""
        control_id = f"control-{len(self.planned) + len(self.acks()) + 1}"
        control = PendingControl.model_validate(
            {
                "id": control_id,
                "kind": kind,
                "payload": payload,
                "retryStage": retry_stage,
                "requestedAt": NOW,
                "expiresAt": NOW,
            }
        )
        self.planned.append((when or (lambda _control: True), control))
        return control_id

    def acks(self) -> list[dict[str, Any]]:
        """Every acknowledgment sent, in order."""
        return self.bodies("ack_control")

    def ack_of(self, control_id: str) -> dict[str, Any]:
        """The acknowledgment one control got."""
        return next(ack for ack in self.acks() if ack["control"] == control_id)

    def finished(self) -> FinishRunRequest | None:
        """The finish, if one was sent."""
        finishes = self.bodies("finish")
        return finishes[-1] if finishes else None

    def key(self, operation: str) -> str:
        """A fresh idempotency key."""
        with self._lock:
            self._keys += 1
            return f"test-{operation}-{self._keys}"

    # --- the execution routes ---------------------------------------------------------------

    def start(self, run: str, worker: str) -> RunStarted:
        """Increment the epoch and answer the brief."""
        self._record("start", {"run": run, "worker": worker})
        self.epoch += 1
        return RunStarted.model_validate(
            {
                "runId": run,
                "epoch": self.epoch,
                "organizationId": ORG,
                "issueNumber": ISSUE,
                "issueTitle": "Execute the pinned workflow",
                "issueBody": "Walk it node by node.",
                "labels": self.labels,
                "effort": self.effort,
                "model": "claude-sonnet-5-5",
                "branchName": self._branch(run),
                **({} if self.subject is None else {"subject": self.subject}),
                "workflow": {
                    "tag": "docs-loop",
                    "version": 1,
                    "document": self.document,
                },
                "repository": {
                    "id": "repo-1",
                    "slug": SLUG,
                    "defaultBranch": self.default_branch,
                    "ref": {"workspace": ORG, "slug": SLUG, "remote": self.remote},
                },
                "protectedPaths": self.protected_paths,
                "baseCommit": self.base_commit,
                "checkpoint": self.state,
                "status": "coding",
                "acceptance_criteria": self.acceptance_criteria,
                "started_by": self.started_by,
                "skills": self.skills,
            }
        )

    def _branch(self, run: str) -> str:
        """The run's branch: its pull request's head branch, else ``ouro/run-<run>-<issue>``."""
        pull_request = (self.subject or {}).get("pull_request")
        if pull_request is not None:
            return str(pull_request["head_branch"])
        return f"ouro/run-{run}-{ISSUE}"

    def heartbeat(self, run: str, epoch: int) -> HeartbeatAccepted:
        """Accept a heartbeat under the current epoch."""
        self._record("heartbeat", {"run": run, "epoch": epoch})
        self._fence(epoch)
        return HeartbeatAccepted(epoch=epoch, heartbeat_at=NOW)

    def checkpoint(self, run: str, body: CheckpointRequest) -> CheckpointSaved:
        """Store the state, and the base commit once."""
        del run
        self._record("checkpoint", body)
        self._fence(body.epoch)
        if body.base_commit is not None:
            if self.base_commit not in (None, body.base_commit):
                raise refusal("base_commit_mismatch")
            self.base_commit = body.base_commit
        self.state = body.state
        return CheckpointSaved(checkpoint_at=NOW)

    def finish(self, run: str, body: FinishRunRequest) -> RunFinished:
        """End the run."""
        self._record("finish", body)
        self._fence(body.epoch)
        status = {"back_to_queue": "failed"}.get(body.outcome, body.outcome)
        requeued = "queue-2" if body.outcome == "back_to_queue" else None
        return RunFinished(run_id=run, status=status, requeued_queue_item_id=requeued)

    # --- AP.1's reports ---------------------------------------------------------------------

    def transition(self, run: str, body: StageTransitionRequest) -> StageTransition:
        """Move a stage."""
        del run
        self._record("transition", body)
        self._fence(body.epoch)
        return StageTransition.model_validate(
            {
                "runStageId": "stage-1",
                "stageKey": body.stage_key,
                "stageLabel": body.stage_key,
                "position": 1,
                "attempt": body.attempt or 1,
                "status": body.status,
            }
        )

    def events(self, run: str, body: IngestEventsRequest) -> EventsAppended:
        """Append a batch, holding AP.1's ordering rule."""
        del run
        self._record("events", body)
        self._fence(body.epoch)
        hints = [event.hint for event in body.events]
        if hints[0] <= self.hint or hints != sorted(set(hints)):
            raise refusal("events_out_of_order", accepted=self.hint, offered=hints[0])
        self.hint = hints[-1]
        return EventsAppended(
            submitted=len(hints), stored=len(hints), hint=self.hint, elided=False
        )

    def files(self, run: str, body: ReportFilesRequest) -> ChangeSet:
        """Judge a change-set — ``needs_human`` as the test set it."""
        del run
        self._record("files", body)
        self._fence(body.epoch)
        return ChangeSet(
            change_set_seq=len(self.bodies("files")),
            files=len(body.files),
            additions=0,
            deletions=0,
            guardrail_checks=4,
            guardrail_failures=self.guardrail_failures,
            guardrail_warnings=self.guardrail_warnings,
            guardrail_verdicts=self.guardrail_verdicts,
            needs_human=self.needs_human,
        )

    def commits(self, run: str, body: ReportCommitsRequest) -> CommitsAppended:
        """Append commits."""
        del run
        self._record("commits", body)
        self._fence(body.epoch)
        return CommitsAppended(
            submitted=len(body.commits),
            appended=len(body.commits),
            duplicates=0,
            last_seq=len(body.commits),
        )

    def push(self, run: str, body: PushRequest) -> PushGrant:
        """Grant the push — or raise the refusal a test scripted with ``refusals``."""
        self._record("push", body)
        self._fence(body.epoch)
        # A fix run may also push its own verification branch (FQ.3, #2116).
        verification = f"ouro/run-{run}-{ISSUE}"
        branch = body.branch if body.branch == verification else self._branch(run)
        return PushGrant.model_validate(
            {
                "refspec": self.push_refspec
                or f"refs/heads/{branch}:refs/heads/{branch}",
                "remote": self.push_remote or self.remote,
                "username": "x-access-token",
                "password": PUSH_TOKEN,
            }
        )

    def push_result(self, run: str, body: PushResultRequest) -> PushRecorded:
        """Record what a push did."""
        del run
        self._record("push_result", body)
        self._fence(body.epoch)
        return PushRecorded(recorded=True)

    def build(self, run: str, body: RunBuildRequest) -> RunBuild:
        """Submit a build — the next scripted round, or a scripted refusal."""
        del run
        self._record("build", body)
        self._fence(body.epoch)
        rounds = self.build_rounds
        self._round = [
            dict(entry) for entry in (rounds.pop(0) if len(rounds) > 1 else rounds[0])
        ]
        return self._next_build(body.stage_key, body.attempt)

    def read_build(self, run: str, job: str) -> RunBuild:
        """Read the build — the round's next answer, staying on its last."""
        del run
        self._record("read_build", job)
        return self._next_build(None, None)

    def cancel_build(self, run: str, job: str, body: RunBuildCancelRequest) -> RunBuild:
        """Cancel the build: it ends ``canceled`` unless it already finished."""
        del run
        self._record("cancel_build", (job, body))
        self._fence(body.epoch)
        last = self._last_build or farm_job("waiting")
        if last["phase"] in ("succeeded", "failed"):
            return RunBuild.model_validate(last)
        cancelled = {
            **last,
            "phase": "canceled",
            "queueState": None,
            "runnerName": None,
        }
        self._round = [cancelled]
        self._last_build = cancelled
        return RunBuild.model_validate(cancelled)

    def _next_build(self, stage_key: str | None, attempt: int | None) -> RunBuild:
        """The round's next answer, stamped with the submission's stage."""
        answer = self._round.pop(0) if len(self._round) > 1 else self._round[0]
        if stage_key is not None:
            for entry in self._round:
                entry.update(stageKey=stage_key, stageAttempt=attempt)
            answer = {**answer, "stageKey": stage_key, "stageAttempt": attempt}
        self._last_build = answer
        return RunBuild.model_validate(answer)

    def pull_request(self, run: str, body: PullRequestRequest) -> PullRequestOpened:
        """Open the run's draft pull request once, then answer it — or a scripted refusal."""
        del run
        self._record("pull_request", body)
        self._fence(body.epoch)
        if self.pull_request_opened is not None:
            return self.pull_request_opened.model_copy(update={"created": False})
        self.pull_requests_created += 1
        self.pull_request_opened = PullRequestOpened(
            pull_request_id="pr-1311",
            number=42,
            url="https://github.com/acme/helios-firmware/pull/42",
            draft=self.pull_request_draft,
            created=True,
        )
        return self.pull_request_opened

    def review(self, run: str, body: ReviewRequest) -> ReviewPublished:
        """Publish a review — or answer ``review_answer``, a scripted dry-run or no-capability.

        The first call for a head commit creates the review and the summary; a later one for
        the same head leaves the review alone and edits the summary, as the host does.
        """
        del run
        self._record("review", body)
        self._fence(body.epoch)
        if self.review_answer is not None:
            return self.review_answer
        first = body.head_sha not in self.reviewed
        self.reviewed.add(body.head_sha)
        return ReviewPublished(
            published=True,
            review="created" if first else "unchanged",
            summary="created" if first and len(self.reviewed) == 1 else "edited",
            url="https://github.com/acme/helios-firmware/pull/7#issuecomment-1",
        )

    def feedback(self, run: str, body: FeedbackRequest) -> FeedbackCollected:
        """Answer the pull request's numbered feedback — ``feedback_answer``."""
        del run
        self._record("feedback", body)
        self._fence(body.epoch)
        return self.feedback_answer

    def fix_report(self, run: str, body: FixReportRequest) -> FixReported:
        """Leave the run's report — or answer ``fix_report_answer``, a scripted dry-run.

        The first call creates the one comment; a later one edits it, as the host does.
        """
        del run
        self._record("fix_report", body)
        self._fence(body.epoch)
        if self.fix_report_answer is not None:
            return self.fix_report_answer
        self.fix_reports += 1
        return FixReported(
            published=True,
            comment="created" if self.fix_reports == 1 else "edited",
            url="https://github.com/acme/helios-firmware/pull/7#issuecomment-2",
            synced=body.pushed_sha is not None,
        )

    def resources(self, run: str, body: ReportResourcesRequest) -> ResourcesReported:
        """Attribute spend."""
        del run
        self._record("resources", body)
        self._fence(body.epoch)
        return ResourcesReported(tokens_in=0, tokens_out=0, unpriced_events=0)

    def fetch_controls(self, run: str) -> ControlsFetched:
        """Hand over every planned control whose moment has come."""
        del run
        with self._lock:
            due = [(when, control) for when, control in self.planned if when(self)]
            self.planned = [entry for entry in self.planned if entry not in due]
        if due:
            self._record("fetch_controls", [control.id for _, control in due])
        return ControlsFetched(controls=[control for _, control in due])

    def ack_control(
        self,
        run: str,
        control: str,
        *,
        effect: str | None = None,
        attempt: int | None = None,
    ) -> AckedControl:
        """Record an acknowledgment."""
        self._record(
            "ack_control", {"control": control, "effect": effect, "attempt": attempt}
        )
        return AckedControl(
            id=control, run_id=run, kind="steer", state="acked", detail=effect
        )

    def claim(
        self, workspace: str, worker: str, executors: list[str] | None = None
    ) -> QueueItemClaimed | None:
        """Answer the scripted claim."""
        self._record(
            "claim", {"workspace": workspace, "worker": worker, "executors": executors}
        )
        return self.claimed

    def open_run(self, body: OpenRunRequest) -> RunOpened:
        """Answer the scripted open."""
        self._record("open_run", body)
        assert self.opened is not None
        return self.opened


# --- documents ------------------------------------------------------------------------------

_AT = {"x": 0, "y": 0}


def trigger() -> dict[str, Any]:
    """The trigger node."""
    return {
        "id": "trigger",
        "type": "trigger",
        "title": "trigger",
        "position": _AT,
        "config": {},
    }


def llm(
    node_id: str,
    *,
    max_retries: int = 0,
    touch_ci: bool = False,
    pinned: str | None = None,
    skill: str | None = None,
) -> dict[str, Any]:
    """A model stage — in skill mode, bound to ``skill``, when one is named (#2118)."""
    routing = (
        {"pinned_model": {"alias": pinned}} if pinned else {"inherit_task": "code"}
    )
    mode: dict[str, Any] = (
        {"mode": "prompt"} if skill is None else {"mode": "skill", "skill": skill}
    )
    return {
        "id": node_id,
        "type": "llm",
        "title": node_id,
        "position": _AT,
        "config": {
            **mode,
            "prompt_template": f"Do the {node_id} stage.",
            "routing": routing,
            "limits": {"max_retries": max_retries, "token_budget": 100_000},
            "permissions": {"push_fixup": False, "touch_ci": touch_ci},
        },
    }


def infra(
    node_id: str, *, pool: str | None = "pool-a", command: str | None = None
) -> dict[str, Any]:
    """An infrastructure stage — a build on ``pool`` unless a test leaves it without one."""
    config: dict[str, Any] = {}
    if pool is not None:
        config["runner_pool"] = pool
    if command is not None:
        config["command"] = command
    return {
        "id": node_id,
        "type": "infra",
        "title": node_id,
        "position": _AT,
        "config": config,
    }


def flow(node_id: str, kind: str, predicate: dict[str, Any]) -> dict[str, Any]:
    """A decision or gate."""
    return {
        "id": node_id,
        "type": "flow",
        "title": node_id,
        "position": _AT,
        "config": {"kind": kind, "predicate": predicate},
    }


def term(node_id: str, action: str) -> dict[str, Any]:
    """A terminal."""
    options = (
        {"merge_method": "squash", "delete_branch": True}
        if action == "open_pr_automerge"
        else {}
    )
    return {
        "id": node_id,
        "type": "term",
        "title": node_id,
        "position": _AT,
        "config": {"action": action, "options": options},
    }


def edge(
    source: str, target: str, kind: str = "default", **extra: Any
) -> dict[str, Any]:
    """An edge."""
    return {"from": source, "to": target, "kind": kind, **extra}


def document(
    nodes: list[dict[str, Any]], edges: list[dict[str, Any]]
) -> dict[str, Any]:
    """A DSL document."""
    return {
        "dsl_version": "1.0",
        "trigger": {"event": "ticket_queued", "conditions": {}},
        "nodes": nodes,
        "edges": edges,
    }


def chain(*nodes: dict[str, Any]) -> dict[str, Any]:
    """A straight line of nodes joined by default edges."""
    ids = [node["id"] for node in nodes]
    return document(list(nodes), [edge(a, b) for a, b in pairwise(ids)])


# --- executors ------------------------------------------------------------------------------


class Executors:
    """A factory that hands out prepared executors in order, then repeats the last."""

    def __init__(self, *executors: StageExecutor) -> None:
        """Hold the executors."""
        self.queue = list(executors)
        self.made: list[StageExecutor] = []

    def __call__(self) -> StageExecutor:
        """The next executor."""
        executor = self.queue.pop(0) if len(self.queue) > 1 else self.queue[0]
        self.made.append(executor)
        return executor


class Recording(FakeNativeExecutor):
    """A native fake that records the contexts and checkpoints it was given."""

    def __init__(self, script: Script) -> None:
        """Hold the script."""
        super().__init__(script)
        self.contexts: list[StageContext] = []
        self.resumed: list[Checkpoint] = []

    def run(self, ctx: StageContext) -> AsyncIterator[StageEvent]:
        """Record, then play."""
        self.contexts.append(ctx)
        return super().run(ctx)

    def resume(self, checkpoint: Checkpoint) -> AsyncIterator[StageEvent]:
        """Record, then resume."""
        self.resumed.append(checkpoint)
        return super().resume(checkpoint)


class Pausing(Recording):
    """Pauses at its first tool call on the first run; plays normally afterwards."""

    def run(self, ctx: StageContext) -> AsyncIterator[StageEvent]:
        """Ask for the pause before playing."""
        self.pause()
        return super().run(ctx)


class Failing(StageExecutor):
    """Says one thing and fails."""

    kind: ClassVar[ExecutorKind] = "native"

    def __init__(self, error: str = "the model call timed out") -> None:
        """Hold the error."""
        self._error = error
        self._outcome: StageOutcome | None = None

    def capabilities(self) -> ExecutorCapabilities:
        """Single-shot."""
        return ExecutorCapabilities(
            tools=False, resume=False, steer=False, provider_neutral=True
        )

    def pause(self) -> None:
        """Nothing to pause."""

    def abort(self) -> None:
        """Nothing to abort."""

    def resume(self, checkpoint: Checkpoint) -> AsyncIterator[StageEvent]:
        """Cannot resume."""
        raise NotImplementedError

    @property
    def outcome(self) -> StageOutcome | None:
        """How it ended."""
        return self._outcome

    def run(self, ctx: StageContext) -> AsyncIterator[StageEvent]:
        """Say, then fail."""
        return self._play(ctx)

    async def _play(self, ctx: StageContext) -> AsyncIterator[StageEvent]:
        """The stream."""
        yield ModelTurn(
            seq=1,
            stage_key=ctx.stage_key,
            attempt=ctx.attempt,
            ts=FAKE_TS,
            model_id=FAKE_MODEL,
            text="Trying.",
        )
        self._outcome = StageOutcome(status="failed", error=self._error)


class Blocking(Failing):
    """Says one thing, then waits until it is aborted."""

    def __init__(self) -> None:
        """Start un-aborted."""
        super().__init__()
        self.aborted = False
        self.started = asyncio.Event()

    def abort(self) -> None:
        """Record the abort."""
        self.aborted = True

    async def _play(self, ctx: StageContext) -> AsyncIterator[StageEvent]:
        """Say, then wait for the abort (at most five seconds)."""
        yield ModelTurn(
            seq=1,
            stage_key=ctx.stage_key,
            attempt=ctx.attempt,
            ts=FAKE_TS,
            model_id=FAKE_MODEL,
            text="Working.",
        )
        self.started.set()
        for _ in range(500):
            if self.aborted:
                break
            await asyncio.sleep(0.01)
        self._outcome = StageOutcome(status="aborted")


async def instant(_seconds: float) -> None:
    """A sleep that returns at once — a build's polling, without waiting."""
    await asyncio.sleep(0)


async def never(_seconds: float) -> None:
    """A heartbeat sleep that never ends: no heartbeat is sent."""
    await asyncio.Event().wait()


class Waiting(Recording):
    """A native fake that, after a chosen event, waits to be paused, aborted or steered.

    The wait (at most five seconds, or until ``until()`` holds) gives a control poller time
    to deliver a control while the attempt is still running, so a test can land one before
    the next tool boundary.
    """

    def __init__(
        self, script: Script, *, wait_after: str = "model_turn", steer: bool = False
    ) -> None:
        """Hold the script, the event kind to wait after, and whether it steers."""
        super().__init__(script)
        self.wait_after = wait_after
        self.steers = steer
        self.steered: list[str] = []
        self.until: Callable[[], bool] | None = None
        self._signalled = False

    def capabilities(self) -> ExecutorCapabilities:
        """A native tool loop that resumes, and steers when asked to."""
        return ExecutorCapabilities(
            tools=True, resume=True, steer=self.steers, provider_neutral=True
        )

    def pause(self) -> None:
        """Pause at the next boundary, and stop waiting."""
        super().pause()
        self._signalled = True

    def abort(self) -> None:
        """Abort at the next boundary, and stop waiting."""
        super().abort()
        self._signalled = True

    def steer(self, text: str) -> None:
        """Record the guidance, and stop waiting."""
        self.steered.append(text)
        self._signalled = True

    def run(self, ctx: StageContext) -> AsyncIterator[StageEvent]:
        """Play, waiting once after the chosen event."""
        return self._waiting(super().run(ctx))

    async def _waiting(
        self, stream: AsyncIterator[StageEvent]
    ) -> AsyncIterator[StageEvent]:
        """Relay the stream, holding once after the first event of the chosen kind."""
        waited = False
        async for event in stream:
            yield event
            if not waited and event.kind == self.wait_after:
                waited = True
                for _ in range(500):
                    if self._signalled or (self.until is not None and self.until()):
                        break
                    await asyncio.sleep(0.01)


async def fast(_seconds: float) -> None:
    """A heartbeat or poll sleep that returns almost at once."""
    await asyncio.sleep(0.005)
