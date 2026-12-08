"""The workflow interpreter — a run's pinned document, walked over the control plane.

#160, ``docs/DECISION_EXECUTION_ENGINE.md`` decision **A** (the working prototype is
``docs/prototypes/execution-engine/engine.py``). :meth:`Interpreter.execute` takes one live
run from ``ouroboros-rest`` and walks its pinned workflow version node by node:

==================== =======================================================================
node                 what happens
==================== =======================================================================
trigger              follow its default edge
llm                  an attempt on a registered executor (``active`` → ``succeeded`` |
                     ``failed``), its events reported as they arrive, the change-set read
                     from the working tree at the end; retried while ``max_retries`` allows
infra                the run branch is pushed (DI.2), then the job runs on the farm (AJ.3,
                     #265): ``active`` while it waits, is offered, accepted and runs —
                     each phase written to the transcript — then ``succeeded`` on exit 0
                     (its check passes) or ``failed``: a non-zero exit records a failed
                     check and goes to the gate that requires it; no runner, no pool, or a
                     farm refusal finishes the run ``failed``, saying why
flow ``decision``    the first ``branch`` edge whose condition holds (paths, labels, effort,
                     source), else the default edge
flow ``gate``        passes → the default edge; fails → its ``loop`` edge, bounded by the
                     loop target's ``max_retries``; undecidable → the run fails, saying why.
                     ``require`` is judged on this round's checks — build exit codes and
                     succeeded model stages — with ccache results as evidence
term                 ``open_pr_automerge`` and ``needs_review`` → the run branch is pushed
                     (DI.2), its draft pull request opened (DI.3), then ``review`` and
                     ``needs_human`` (whose Needs-you card links the pull request, #1837)
                     respectively; ``back_to_queue`` → ``back_to_queue``
==================== =======================================================================

**It keeps nothing it cannot lose** (A.1). The position is checkpointed to the control plane
after every stage boundary (:mod:`~ouroboros_engine.execution.state`), the tree is
checkpointed locally on the run branch (DI.1), and every write carries the epoch ``start``
answered (:mod:`~ouroboros_engine.execution.reporter`). A worker whose heartbeat or write is
refused ``fenced`` or ``run_not_executable`` aborts its executor and stops writing; the run
is the next worker's.

**Resume** (A.5): a run restarted mid-stage with a paused attempt's executor checkpoint —
or a running attempt's live one (:meth:`~ouroboros_engine.execution.spi.StageExecutor.live_checkpoint`,
stored after every tool result) — on an executor that can resume, is resumed once. Otherwise — or when the resume is refused —
the interrupted attempt is marked ``failed`` and one fresh attempt (the next number) starts;
a native single-shot stage is thereby simply re-run.

**Controls** (#315, AP.4): a person's ``pause``, ``resume``, ``abort`` and ``steer`` are fetched
while a stage runs (:mod:`~ouroboros_engine.execution.poller`), when an attempt ends, between
stages and before every finish, and applied at safe boundaries
(:mod:`~ouroboros_engine.execution.controls`). A pause holds the run — heartbeating — until a
resume continues the same attempt; an abort keeps the tree and its branch, acknowledges, and
stops without ``/finish`` (the control plane marks the run ``canceled`` at the ack). Because
controls are polled before every finish, an attempt that failed on the facade's budget
refusal goes down the abort path the facade filed, not ``failed``.

**Guardrails at tool boundaries** (#315): after every ``file_change`` the whole change-set is
reported, so the console's Changes card moves as the work happens. An answer with
``needsHuman`` (a ``block``-mode failure) stops the executor at that boundary, fails the
stage and finishes the run ``needs_human`` with the failures rendered
(:mod:`~ouroboros_engine.execution.guardrails`); ``warn``-mode failures do not halt.

The interpreter performs no I/O of its own: the control plane, the clone store, the run
workspaces, the executor registry and the sleep between heartbeats are all handed to it.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

from pydantic import ValidationError

from ouroboros_engine.code.clones import (
    CloneError,
    CloneStore,
    RepositoryRef,
    pull_head_ref,
)
from ouroboros_engine.code.repo import RefNotFoundError
from ouroboros_engine.control_plane.client import ControlPlaneError
from ouroboros_engine.control_plane.execution import (
    DRY_RUN_PUSH,
    FinishOutcome,
    FixCounts,
    FixResolution,
    ReviewCounts,
    ReviewFinding,
    ReviewPublished,
    RunStarted,
)
from ouroboros_engine.control_plane.ingest import ChangeSet, StageReturn
from ouroboros_engine.control_plane.transport import TransportError
from ouroboros_engine.execution import fixes
from ouroboros_engine.execution.build import BuildSettings, BuildWatcher, command_argv
from ouroboros_engine.execution.checks import CheckResult, bound_tail
from ouroboros_engine.execution.controls import Controls, RunAborted, Running
from ouroboros_engine.execution.events import ModelTurn, StageEvent
from ouroboros_engine.execution.facts import Judgement, TicketFacts, judge
from ouroboros_engine.execution.graph import WorkflowGraph
from ouroboros_engine.execution.guardrails import halt_reason
from ouroboros_engine.execution.heartbeat import Heartbeat, Sleep
from ouroboros_engine.execution.poller import ControlPoller
from ouroboros_engine.execution.publisher import Publisher, PublishError, PublishRun
from ouroboros_engine.execution.registry import ExecutorRegistry
from ouroboros_engine.execution.reporter import RunControl, RunLostError, RunReporter
from ouroboros_engine.execution.review import (
    OUTPUT_CONTRACT,
    FindingsError,
    ReviewDiff,
    Severity,
    admit,
    merge_base,
    parse_findings,
    pull_request_diff,
    review_data,
)
from ouroboros_engine.execution.skill_preamble import open_question
from ouroboros_engine.execution.skills import (
    ResolvedSkill,
    SkillUnavailableError,
    resolve_skill,
)
from ouroboros_engine.execution.spi import (
    Checkpoint,
    ExecutorCapabilityError,
    StageContext,
    StageExecutor,
    StageOutcome,
)
from ouroboros_engine.execution.stage import (
    drive,
    render_prompt,
    stage_model,
    stage_policy,
    with_failed_checks,
    with_notes,
)
from ouroboros_engine.execution.state import ExecutionState, edge_id
from ouroboros_engine.execution.workspace import (
    RunSpec,
    RunWorkspace,
    RunWorkspaces,
    WorkspaceError,
)
from ouroboros_engine.workflows.dsl import (
    ChecksPredicate,
    FlowConfig,
    InfraConfig,
    LlmConfig,
    TermConfig,
    WorkflowNode,
)
from ouroboros_engine.workflows.infra import infra_kind
from ouroboros_engine.workflows.validate import validate_workflow_document

_log = logging.getLogger(__name__)

#: The highest attempt number AP.1 accepts.
MAX_ATTEMPT = 11


@dataclass
class _Run:
    """One execution's working set.

    Attributes:
        started: What ``start`` answered.
        state: Where the walk stands.
        reporter: The epoch-fenced writes.
        graph: The pinned document, once validated.
        workspace: The open working tree, until it is closed or finished.
        executor: The attempt running now, so a lost heartbeat can abort it.
        returned_from: The gate return the next attempt reports, after a loop.
        failed_checks: The failing checks (name, evidence, log tail) the next attempt's prompt
            carries after a gate return (#1816); consumed by that attempt.
        controls: A person's controls: pending, and how they are claimed and acked.
        halt: The change-set answer that stopped the running stage for a person.
        reviewing: Whether the workflow ends at a ``post_review`` terminal (FQ.2, #2115): its
            model stages read the pull request's diff and answer with findings.
        review_diff: What the pull request changes, once fetched.
        skill_commit: The commit skill-mode stages read the repository's skills at, once
            resolved — the default branch's for a run about a pull request, never its head.
        turns: What the model has said in the attempt running now — where a review's
            findings and a fix run's resolutions are read from.
        fixing: Whether the workflow ends at a ``push_fixes`` terminal (FQ.3, #2116): its
            model stages work through the pull request's feedback and answer per item.
        nothing_to_fix: The attempt running now was given no item it may act on, so no
            model ran for it.
        push_held: Why a push was held back without failing the run — dry-run on a pull
            request that is not a draft (#2116) — or ``None``.
    """

    started: RunStarted
    state: ExecutionState
    reporter: RunReporter
    controls: Controls
    graph: WorkflowGraph | None = None
    workspace: RunWorkspace | None = None
    executor: StageExecutor | None = None
    returned_from: StageReturn | None = field(default=None)
    failed_checks: list[tuple[str, str, tuple[str, ...]]] = field(default_factory=list)
    halt: ChangeSet | None = None
    reviewing: bool = False
    review_diff: ReviewDiff | None = None
    skill_commit: str | None = None
    turns: list[ModelTurn] = field(default_factory=list)
    fixing: bool = False
    nothing_to_fix: bool = False
    push_held: str | None = None

    def lose(self, code: str) -> None:
        """The run is no longer this worker's: stop writing and abort the attempt.

        Args:
            code: ``fenced`` or ``run_not_executable``.
        """
        self.reporter.mark_lost(code)
        if self.executor is not None:
            self.executor.abort()


def repository_ref(started: RunStarted) -> RepositoryRef:
    """The clone reference ``start`` answered, as the clone store takes it.

    Args:
        started: The execution brief.

    Returns:
        The reference, carrying this call's credential.
    """
    ref = started.repository.ref
    return RepositoryRef(
        workspace=ref.workspace, slug=ref.slug, remote=ref.remote, token=ref.token
    )


class Interpreter:
    """Executes live runs, one :meth:`execute` call per run."""

    def __init__(
        self,
        control: RunControl,
        clones: CloneStore,
        workspaces: RunWorkspaces,
        registry: ExecutorRegistry,
        *,
        worker: str,
        heartbeat_seconds: float = 5.0,
        sleep: Sleep = asyncio.sleep,
        poll_sleep: Sleep | None = None,
        publisher: Publisher | None = None,
        build: BuildSettings | None = None,
        build_sleep: Sleep | None = None,
    ) -> None:
        """Hold the collaborators.

        Args:
            control: The control plane.
            clones: The clone cache a new run's base commit is resolved in.
            workspaces: The run working trees.
            registry: The stage executors this process can run.
            worker: This worker's name, sent on ``start``.
            heartbeat_seconds: ``OURO_ENGINE_HEARTBEAT_SECONDS``.
            sleep: Waits between heartbeats.
            poll_sleep: Waits between control fetches (same cadence); ``sleep`` unless a
                test separates the two.
            publisher: Pushes the run branch before each build stage and at the pull
                request terminal (DI.2, #1310). ``None`` publishes nothing — the tree is
                kept at ``review`` as before; the engine's composition root always sets it.
            build: How a build stage's farm job is watched (AJ.3, #265) — the poll cadence
                and the no-runner grace window; the defaults unless a test shortens them.
            build_sleep: Waits between reads of a build; ``poll_sleep`` unless a test
                separates the two.
        """
        self._control = control
        self._clones = clones
        self._workspaces = workspaces
        self._registry = registry
        self._worker = worker
        self._heartbeat_seconds = heartbeat_seconds
        self._sleep = sleep
        self._poll_sleep = poll_sleep or sleep
        self._publisher = publisher
        self._build = build or BuildSettings()
        self._build_sleep = build_sleep or self._poll_sleep

    async def execute(self, run_id: str) -> None:
        """Take a run and walk it until it finishes, parks, or is lost.

        Never raises for what a run can meet: a refused start is logged; a run this worker
        loses stops silently; an unreachable control plane stops it for the supervisor to
        resubmit; anything else finishes the run ``failed`` with the reason.

        Args:
            run_id: ``runs.id``.
        """
        try:
            started = await asyncio.to_thread(self._control.start, run_id, self._worker)
        except (ControlPlaneError, TransportError) as refused:
            _log.warning("run %s not started: %s", run_id, refused)
            return
        state = ExecutionState.from_json(started.checkpoint)
        reporter = RunReporter(self._control, run_id, started.epoch, seq=state.seq)
        run = _Run(
            started=started,
            state=state,
            reporter=reporter,
            controls=Controls(
                self._control,
                reporter,
                interval=self._heartbeat_seconds,
                sleep=self._poll_sleep,
            ),
        )
        heartbeat = Heartbeat(
            self._control,
            run_id,
            started.epoch,
            interval=self._heartbeat_seconds,
            sleep=self._sleep,
            on_lost=run.lose,
        )
        beating = asyncio.create_task(heartbeat.run())
        try:
            await self._execute(run)
        except RunAborted as aborted:
            await self._aborted(run, aborted)
        except RunLostError as lost:
            _log.warning("run %s stopped: %s", run_id, lost.code)
        except TransportError as unreachable:
            _log.warning(
                "run %s paused, control plane unreachable: %s", run_id, unreachable
            )
        finally:
            beating.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await beating
            if run.executor is not None:
                run.executor.abort()
            if run.workspace is not None:
                workspace, run.workspace = run.workspace, None
                await asyncio.to_thread(workspace.close)

    async def _execute(self, run: _Run) -> None:
        """Validate the pin, prepare the tree, and walk — failing the run on what breaks.

        Args:
            run: The execution.
        """
        verdict = validate_workflow_document(run.started.workflow.document)
        if verdict.document is None:
            codes = ", ".join(str(error.code) for error in verdict.errors[:3])
            await self._end(
                run,
                "failed",
                f"The pinned workflow version does not validate ({codes}).",
            )
            return
        run.graph = WorkflowGraph(verdict.document)
        pull_request = run.started.pull_request
        if run.started.on_pull_request and pull_request is None:
            # The mirror row is gone: there is no head branch to check out, and cutting a
            # branch of the run's own would be a different run than the one that was queued.
            await self._end(
                run,
                "failed",
                f"Pull request #{run.started.issue_number} is no longer mirrored, so its "
                "head branch cannot be checked out.",
            )
            return
        run.reviewing = any(
            isinstance(node.config, TermConfig) and node.config.action == "post_review"
            for node in verdict.document.nodes
        )
        if run.reviewing and pull_request is None:
            # Nothing to diff and nowhere to post: a review workflow queued on an issue is a
            # misconfigured trigger, said once here instead of at the terminal.
            await self._end(
                run,
                "failed",
                "This workflow ends at a `post_review` terminal, which reviews a pull "
                "request, and this run is about an issue. Give its trigger the "
                "`pull_request` subject.",
            )
            return
        run.fixing = any(
            isinstance(node.config, TermConfig) and node.config.action == "push_fixes"
            for node in verdict.document.nodes
        )
        if run.fixing and (pull_request is None or run.reviewing):
            # No feedback to collect and no branch to push to — or two readings of what the
            # model stages are for. Said once here instead of at the terminal.
            await self._end(
                run,
                "failed",
                "This workflow ends at a `push_fixes` terminal, which fixes a pull request, "
                + (
                    "and this run is about an issue. Give its trigger the `pull_request` "
                    "subject."
                    if pull_request is None
                    else "and also at a `post_review` terminal: a run either reviews a pull "
                    "request or fixes it."
                ),
            )
            return
        try:
            base_commit = run.started.base_commit or await self._base_commit(run)
            run.workspace = await asyncio.to_thread(
                self._workspaces.open,
                RunSpec(
                    run=run.started.run_id,
                    issue_number=run.started.issue_number,
                    base_commit=base_commit,
                    repository=repository_ref(run.started),
                    head_branch=None
                    if pull_request is None
                    else pull_request.head_branch,
                    fetch_refs=()
                    if pull_request is None
                    else (pull_head_ref(pull_request.number),),
                ),
            )
            await self._walk(run)
        except (RunLostError, TransportError, RunAborted):
            raise
        except (CloneError, RefNotFoundError, WorkspaceError) as broken:
            await self._end(run, "failed", f"The run's working tree failed: {broken}")
        except ControlPlaneError as refused:
            await self._end(
                run, "failed", f"ouroboros-rest refused a report: {refused.code}."
            )
        except Exception as error:
            _log.exception("run %s failed in the engine", run.started.run_id)
            await self._end(
                run, "failed", f"The engine failed: {type(error).__name__}."
            )

    async def _base_commit(self, run: _Run) -> str:
        """Resolve a new run's base commit and store it before any tree is made.

        Args:
            run: The execution.

        Returns:
            The default branch's commit, 40-hex — or, for a run about a pull request (FQ.1,
            #2114), that pull request's head commit as the host has it now.
        """
        ref = repository_ref(run.started)
        pull_request = run.started.pull_request
        # ``refs/pull/<n>/head`` names the head whether the branch is in the repository or in
        # a fork, and is fetched by name: a clone mirrors only branches and tags otherwise.
        extra = () if pull_request is None else (pull_head_ref(pull_request.number),)
        branch = (
            run.started.repository.default_branch or "HEAD"
            if pull_request is None
            else extra[0].decode("ascii")
        )

        def resolve() -> str:
            """Open the clone and read the branch's commit.

            Returns:
                The commit id.
            """
            # Forced for a pull request: its head is whatever was pushed last, and a clone
            # still inside its refresh window would answer a commit the head has moved off.
            opened = self._clones.open(
                ref, force=pull_request is not None, extra_refs=extra
            )
            try:
                return opened.repo.resolve(branch)
            finally:
                opened.repo.close()

        commit = await asyncio.to_thread(resolve)
        await run.reporter.checkpoint(run.state.to_json(), base_commit=commit)
        return commit

    async def _skill_commit(self, run: _Run) -> str:
        """The commit a skill-mode stage reads the repository's SKILL.md at, once per execution.

        A run about an issue reads its own base commit. A run about a pull request reads the
        repository's default branch instead: the pull request's head is its author's — a fork's
        included — and a SKILL.md they add or edit there would otherwise be followed as trusted
        instructions by the run reviewing or fixing their own pull request.

        Args:
            run: The execution, with its tree open.

        Returns:
            The 40-hex commit.
        """
        if run.skill_commit is not None:
            return run.skill_commit
        workspace = run.workspace
        assert workspace is not None  # noqa: S101
        if run.started.pull_request is None:
            run.skill_commit = workspace.spec.base_commit
            return run.skill_commit
        branch = run.started.repository.default_branch or "HEAD"

        def resolve() -> str:
            """Read the default branch's commit from the mirror.

            Returns:
                The commit id.
            """
            opened = self._clones.open(repository_ref(run.started))
            try:
                return opened.repo.resolve(branch)
            finally:
                opened.repo.close()

        run.skill_commit = await asyncio.to_thread(resolve)
        return run.skill_commit

    async def _save(self, run: _Run) -> None:
        """Checkpoint the walk's state to the control plane.

        Args:
            run: The execution.
        """
        run.state.seq = run.reporter.seq
        await run.reporter.checkpoint(run.state.to_json())

    async def _walk(self, run: _Run) -> None:
        """Walk from the checkpointed position, or the trigger, until a node stops it.

        Args:
            run: The execution, with its graph and workspace ready.
        """
        assert run.graph is not None  # noqa: S101 - set by _execute before the walk
        position: str | None = run.state.position or run.graph.trigger().id
        while position is not None:
            node = run.graph.node(position)
            if node is None:
                await self._end(
                    run,
                    "failed",
                    f"The checkpoint names `{position}`, which the pinned workflow lacks.",
                )
                return
            await self._boundary(run, f"before {node.id}")
            following = await self._step(run, node)
            if following is None:
                return
            run.state.move_to(following)
            await self._save(run)
            position = following

    async def _step(self, run: _Run, node: WorkflowNode) -> str | None:
        """Execute one node.

        Args:
            run: The execution.
            node: The node.

        Returns:
            The node to go to next, or ``None`` when the walk stops here.
        """
        config = node.config
        if isinstance(config, LlmConfig):
            return await self._llm(run, node, config)
        if isinstance(config, InfraConfig):
            return await self._infra(run, node, config)
        if isinstance(config, FlowConfig):
            if config.kind == "gate":
                return await self._gate(run, node, config)
            return await self._decision(run, node)
        if isinstance(config, TermConfig):
            await self._term(run, node, config)
            return None
        return await self._forward(run, node)

    async def _forward(self, run: _Run, node: WorkflowNode) -> str | None:
        """Follow a node's default edge, failing the run when it has none.

        Args:
            run: The execution.
            node: The node.

        Returns:
            The target, or ``None`` after failing the run.
        """
        assert run.graph is not None  # noqa: S101
        following = run.graph.default_next(node.id)
        if following is None:
            await self._end(
                run, "failed", f"`{node.id}` has no default edge to follow.", node.id
            )
        return following

    async def _changed_paths(self, run: _Run) -> list[str]:
        """The paths the run has changed so far.

        Args:
            run: The execution.

        Returns:
            Tree-relative paths.
        """
        assert run.workspace is not None  # noqa: S101
        files = await asyncio.to_thread(run.workspace.changes)
        return [file.path for file in files]

    # --- model stages ----------------------------------------------------------------------

    async def _llm(
        self, run: _Run, node: WorkflowNode, config: LlmConfig
    ) -> str | None:
        """Run a model stage to completion, retrying within its bound.

        After each attempt, in order: a person's abort wins; then a guardrail halt; then a
        pause (held when a person asked for it, parked otherwise); then the change-set is
        reported and the attempt succeeds or fails. A correction round runs the stage again
        as the next attempt whichever way the attempt ended.

        Args:
            run: The execution.
            node: The stage.
            config: Its config.

        Returns:
            The next node after success, or ``None`` when the walk stops.

        Raises:
            RunAborted: A person aborted the run.
        """
        kind = self._registry.default_kind()
        if kind is None:
            await self._end(
                run, "failed", "No stage executor is registered (no_executor).", node.id
            )
            return None
        limit = config.limits.max_retries + 1
        if run.state.mid_stage(node.id):
            attempt = run.state.attempt or 1
            outcome = await self._resume(run, kind, attempt)
            if outcome is None:
                await run.reporter.transition(
                    node.id, "failed", attempt, tolerate_invalid=True
                )
                attempt += 1
                if attempt > MAX_ATTEMPT:
                    await self._exhausted(run, node, attempt - 1, "was interrupted")
                    return None
                outcome = await self._attempt(run, node, config, kind, attempt)
        else:
            attempt = run.state.attempts.get(node.id, 0) + 1
            if attempt > limit:
                await self._exhausted(run, node, limit, "was entered again")
                return None
            outcome = await self._attempt(run, node, config, kind, attempt)

        while True:
            if run.controls.abort is not None:
                raise RunAborted(run.controls.abort)
            if run.halt is not None:
                await self._halt(run, node, attempt, run.halt)
                return None
            if outcome.status == "aborted":
                return None
            if outcome.status == "paused":
                checkpoint = outcome.checkpoint
                run.state.executor_checkpoint = (
                    None if checkpoint is None else checkpoint.model_dump(mode="json")
                )
                await self._save(run)
                if run.controls.pause is None:
                    return None
                await self._hold(run, f"{node.id} attempt {attempt}")
                resumed = await self._resume(run, kind, attempt)
                if resumed is not None:
                    outcome = resumed
                    continue
                outcome = StageOutcome(
                    status="failed", error="the paused attempt could not be resumed"
                )
            else:
                assert run.workspace is not None  # noqa: S101
                files = await asyncio.to_thread(run.workspace.changes)
                change_set = await run.reporter.files(files)
                if change_set.needs_human:
                    await self._halt(run, node, attempt, change_set)
                    return None
                question = self._question(run, config, outcome, bool(files))
                if question is not None:
                    await self._ask(run, node, attempt, question)
                    return None
            if run.reviewing and outcome.status == "completed":
                outcome = await self._collect_review(run, node, config, attempt)
            if run.fixing and outcome.status == "completed":
                outcome = await self._collect_fixes(run, node, config, attempt)
            correction = bool(run.controls.corrections)
            if outcome.status == "completed":
                assert run.workspace is not None  # noqa: S101
                await asyncio.to_thread(run.workspace.checkpoint, node.id, attempt)
                await run.reporter.transition(node.id, "succeeded", attempt)
                run.state.checks[node.id] = CheckResult(passed=True)
                if run.nothing_to_fix:
                    # Nothing was changed, so there is nothing to build or test: straight
                    # to the terminal, which reports the list as it stands.
                    return self._fix_terminal(run)
                if not correction or attempt >= min(limit, MAX_ATTEMPT):
                    return await self._forward(run, node)
            else:
                await run.reporter.transition(node.id, "failed", attempt)
                if attempt >= min(limit, MAX_ATTEMPT):
                    await self._exhausted(run, node, attempt, _why(outcome))
                    return None
            attempt += 1
            await self._boundary(run, f"before {node.id} attempt {attempt}")
            outcome = await self._attempt(run, node, config, kind, attempt)

    async def _halt(
        self, run: _Run, node: WorkflowNode, attempt: int, change_set: ChangeSet
    ) -> None:
        """Stop the stage for a person: the guardrails blocked its change-set.

        Args:
            run: The execution.
            node: The stage.
            attempt: The attempt that was stopped.
            change_set: The answer that flagged it.
        """
        await run.reporter.transition(node.id, "failed", attempt, tolerate_invalid=True)
        await self._end(run, "needs_human", halt_reason(change_set), node.id)

    @staticmethod
    def _question(
        run: _Run, config: LlmConfig, outcome: StageOutcome, changed: bool
    ) -> str | None:
        """The open question a skill-mode stage handed to a person instead of a change (#2157).

        The engine's preamble (:mod:`~ouroboros_engine.execution.skill_preamble`) tells a
        skill-mode stage to make no edits and end with an ``OPEN QUESTION:`` line when it
        cannot go on without a person. A review run is left out: it never edits, and its
        answer is read by its own output contract.

        Args:
            run: The execution, with the attempt's model turns.
            config: The stage's config.
            outcome: How the attempt ended.
            changed: Whether the working tree differs from the run's base commit.

        Returns:
            The question, or ``None`` when the stage is not in skill mode, did not complete,
            changed something, or asked nothing.
        """
        if (
            config.mode != "skill"
            or outcome.status != "completed"
            or changed
            or run.reviewing
        ):
            return None
        return open_question(run.turns)

    async def _ask(
        self, run: _Run, node: WorkflowNode, attempt: int, question: str
    ) -> None:
        """Stop the run for a person: the stage asked a question and changed nothing (#2157).

        The question is written to the transcript whole and leads the finish reason, which
        becomes the Needs-you card's — so the run ends ``needs_human`` with it rather than
        building a branch with nothing pushed (``build_branch_unpublished``).

        Args:
            run: The execution.
            node: The stage.
            attempt: The attempt that asked.
            question: What it asked.
        """
        await run.reporter.note(
            node.id,
            attempt,
            f"Open question for a person: {question}",
            payload={"openQuestion": question},
        )
        await run.reporter.transition(node.id, "failed", attempt, tolerate_invalid=True)
        await self._end(
            run,
            "needs_human",
            f"Stage `{node.id}` asks, and changed nothing: {question}",
            node.id,
        )

    async def _attempt(
        self,
        run: _Run,
        node: WorkflowNode,
        config: LlmConfig,
        kind: str,
        attempt: int,
    ) -> StageOutcome:
        """Start one fresh attempt and drive it to its outcome.

        The steering notes waiting for an attempt are appended to its prompt, after the
        untrusted block, and each steer is acknowledged with this attempt's number.

        Args:
            run: The execution.
            node: The stage.
            config: Its config.
            kind: The executor kind.
            attempt: The attempt number.

        Returns:
            How the attempt ended.
        """
        assert run.workspace is not None  # noqa: S101
        run.state.attempts[node.id] = attempt
        run.state.stage_key = node.id
        run.state.attempt = attempt
        run.state.executor_checkpoint = None
        await self._save(run)
        returned_from, run.returned_from = run.returned_from, None
        started = run.started
        skill: ResolvedSkill | None = None
        unavailable: str | None = None
        if config.mode == "skill" and config.skill is not None:
            try:
                skill = await asyncio.to_thread(
                    resolve_skill,
                    run.workspace.git,
                    await self._skill_commit(run),
                    config.skill,
                    started.skills,
                )
            except SkillUnavailableError as missing:
                unavailable = str(missing)
        await run.reporter.transition(
            node.id,
            "active",
            attempt,
            returned_from=returned_from,
            skill=None if skill is None else skill.provenance(),
        )
        if unavailable is not None:
            # No model runs without the procedure the stage is bound to.
            await run.reporter.note(node.id, attempt, f"Not run: {unavailable}.")
            return StageOutcome(status="failed", error=unavailable)
        failed_checks, run.failed_checks = run.failed_checks, []
        instructions = data = None
        if run.reviewing:
            diff = await self._review_diff(run, node.id, attempt)
            instructions, data = OUTPUT_CONTRACT, review_data(diff)
        run.turns = []
        run.nothing_to_fix = False
        if run.fixing:
            collected = await self._feedback(run, node.id, attempt)
            if not any(fixes.actionable(item) for item in collected["items"]):
                # Every item is an untrusted author's, or there is none: no model runs.
                run.nothing_to_fix = True
                return StageOutcome(status="completed")
            instructions = fixes.OUTPUT_CONTRACT
            data = fixes.feedback_data(
                collected["items"],
                {int(number): note for number, note in collected["applied"].items()},
                collected["omitted"],
            )
        prompt = render_prompt(
            config,
            started.issue_number,
            started.issue_title,
            started.issue_body,
            started.acceptance_criteria,
            started.pull_request,
            instructions=instructions,
            data=data,
        )
        if skill is not None:
            prompt = skill.apply(prompt)
        context = StageContext(
            run_id=started.run_id,
            stage_key=node.id,
            attempt=attempt,
            prompt=with_notes(
                with_failed_checks(prompt, failed_checks),
                await run.controls.notes_for(attempt),
            ),
            model=stage_model(config, started.model, started.task_models),
            policy=stage_policy(
                config, str(run.workspace.path), started.protected_paths
            ),
        )
        if failed_checks:
            await run.reporter.note(
                node.id,
                attempt,
                "Retry prompt carries the failing check output: "
                + ", ".join(f"`{name}`" for name, _, _ in failed_checks)
                + ".",
                payload={"failedChecks": [name for name, _, _ in failed_checks]},
            )
        executor = self._registry.create(kind)
        return await self._drive(run, executor, executor.run(context))

    async def _resume(self, run: _Run, kind: str, attempt: int) -> StageOutcome | None:
        """Resume an attempt from its executor checkpoint, once.

        Serves both an attempt interrupted by a lost worker and one a person paused and
        resumed. Steers that arrived while it was held are handed to an executor that
        steers before it continues.

        Args:
            run: The execution, whose state records the attempt.
            kind: The executor kind.
            attempt: The attempt being continued.

        Returns:
            The resumed attempt's outcome, or ``None`` when there is nothing to resume, the
            executor cannot, or it refused the checkpoint — a fresh attempt follows.
        """
        stored = run.state.executor_checkpoint
        if stored is None:
            return None
        executor = self._registry.create(kind)
        capabilities = executor.capabilities()
        if not capabilities.resume:
            return None
        try:
            checkpoint = Checkpoint.model_validate(stored)
        except ValidationError:
            _log.warning("run %s: unreadable executor checkpoint", run.started.run_id)
            return None
        try:
            stream = executor.resume(checkpoint)
        except ExecutorCapabilityError as refused:
            _log.warning("run %s: resume refused (%s)", run.started.run_id, refused)
            return None
        if capabilities.steer:
            await run.controls.deliver(executor, attempt)
        return await self._drive(run, executor, stream)

    async def _drive(
        self,
        run: _Run,
        executor: StageExecutor,
        stream: AsyncIterator[StageEvent],
    ) -> StageOutcome:
        """Run an executor's stream with controls polled and the change-set reported.

        The executor is visible to the heartbeat (a lost run aborts it) and to a
        :class:`~ouroboros_engine.execution.poller.ControlPoller` while it runs. Each file
        boundary reports the change-set; a ``needsHuman`` answer stops the executor (an
        internal abort, recorded in ``run.halt``). The attempt's end is a boundary too: the
        controls are fetched once more before the caller decides what follows.

        Args:
            run: The execution.
            executor: The attempt's executor.
            stream: What :meth:`~StageExecutor.run` or :meth:`~StageExecutor.resume`
                returned.

        Returns:
            The outcome.

        Raises:
            RunLostError: The run was lost before, while or after the attempt ran.
        """
        if run.reporter.lost is not None:
            raise RunLostError(run.reporter.lost)
        run.executor = executor
        stage_key, attempt = run.state.stage_key or "", run.state.attempt or 1
        running = Running(executor, stage_key, attempt, _limit(run, stage_key))

        async def store(checkpoint: Checkpoint) -> None:
            """Persist the attempt's live checkpoint in the run checkpoint.

            Args:
                checkpoint: What the executor answered.
            """
            await run.reporter.flush()
            run.state.executor_checkpoint = checkpoint.model_dump(mode="json")
            await self._save(run)

        async def report_files() -> None:
            """Report the change-set at a tool boundary; halt on a block failure."""
            if run.halt is not None:
                return
            assert run.workspace is not None  # noqa: S101
            files = await asyncio.to_thread(run.workspace.changes)
            change_set = await run.reporter.files(files)
            if change_set.needs_human:
                run.halt = change_set
                executor.abort()

        async def heard() -> AsyncIterator[StageEvent]:
            """The executor's stream, with each model turn kept for a review to read.

            Yields:
                Every event, unchanged.
            """
            async for event in stream:
                if isinstance(event, ModelTurn):
                    run.turns.append(event)
                yield event

        try:
            async with ControlPoller(run.controls, running):
                outcome = await drive(
                    executor, heard(), run.reporter, store, report_files
                )
        finally:
            run.executor = None
        if run.reporter.lost is not None:
            raise RunLostError(run.reporter.lost)
        await run.controls.poll(
            Running(executor, stage_key, attempt, running.limit, live=False)
        )
        return outcome

    async def _boundary(self, run: _Run, where: str) -> None:
        """A safe boundary outside an attempt: apply controls, hold on a pause.

        Args:
            run: The execution.
            where: The boundary, for the acknowledgments.

        Raises:
            RunAborted: A person aborted the run.
        """
        await run.controls.poll()
        if run.controls.abort is not None:
            raise RunAborted(run.controls.abort)
        if run.controls.pause is not None:
            await self._hold(run, where)

    async def _hold(self, run: _Run, where: str) -> None:
        """Hold for the pending pause until a resume.

        Args:
            run: The execution.
            where: The boundary.

        Raises:
            RunAborted: An abort arrived instead.
        """
        await run.reporter.flush()
        if not await run.controls.hold(where) and run.controls.abort is not None:
            raise RunAborted(run.controls.abort)

    async def _aborted(self, run: _Run, aborted: RunAborted) -> None:
        """End an aborted run: keep the tree on its branch, acknowledge, and stop.

        No ``/finish``: the acknowledgment is what closes the run ``canceled``. The tree is
        committed (a local checkpoint, never reported) and later closed — not finished — so
        the branch keeps the work until the sweeper's idle rule reclaims it.

        Args:
            run: The execution.
            aborted: The abort.
        """
        if run.executor is not None:
            run.executor.abort()
        with contextlib.suppress(RunLostError, ControlPlaneError, TransportError):
            await run.reporter.flush()
        if run.workspace is not None:
            try:
                await asyncio.to_thread(
                    run.workspace.checkpoint, run.state.stage_key or "aborted"
                )
            except WorkspaceError as broken:
                _log.warning(
                    "run %s: abort checkpoint failed: %s", run.started.run_id, broken
                )
        if await run.controls.ack(aborted.control):
            _log.info("run %s aborted; its branch is kept", run.started.run_id)

    async def _exhausted(
        self, run: _Run, node: WorkflowNode, attempts: int, why: str
    ) -> None:
        """Fail the run: a stage has no attempt left.

        Args:
            run: The execution.
            node: The stage.
            attempts: How many attempts it used.
            why: What the last one did, as a clause.
        """
        await self._end(
            run,
            "failed",
            f"Stage `{node.id}` {why}, and its {attempts} attempt(s) are exhausted.",
            node.id,
        )

    # --- infrastructure, forks and terminals -----------------------------------------------

    async def _infra(
        self, run: _Run, node: WorkflowNode, config: InfraConfig
    ) -> str | None:
        """Run a build stage on the farm and record its check (AJ.3, #265).

        The run branch is pushed first (DI.2), and the commit the host now holds is what the
        runner checks out. A stage restarted mid-attempt resubmits the same attempt, which the
        control plane answers with the job it already created.

        Args:
            run: The execution.
            node: The stage.
            config: Its pool and command.

        Returns:
            The default edge after a passing build; the gate that decides on a failing one;
            ``None`` when the run was finished here.

        Raises:
            RunAborted: A person aborted the run while the job was live.
        """
        # A fix run builds on a branch of its own, so an unverified commit never reaches the
        # pull request (FQ.3, #2116); every other run builds the one branch it pushes.
        if not await self._publish(run, node.id, verification=run.fixing):
            return None
        if run.fixing and run.push_held is not None:
            # Dry-run held the push back, so there is no commit on the host to build and
            # nothing this run may push later either: straight to the terminal, which says so.
            return self._fix_terminal(run)
        resumed = run.state.mid_stage(node.id)
        attempt = (
            (run.state.attempt or 1)
            if resumed
            else run.state.attempts.get(node.id, 0) + 1
        )
        run.state.attempts[node.id] = attempt
        run.state.stage_key = node.id
        run.state.attempt = attempt
        run.state.checks.pop(node.id, None)
        await self._save(run)
        await run.reporter.transition(
            node.id,
            "active",
            attempt,
            returned_from=run.returned_from,
            tolerate_invalid=resumed,
        )
        run.returned_from = None

        refusal, command = self._build_inputs(run, node, config)
        if refusal is not None:
            return await self._infra_failed(run, node, attempt, refusal)
        assert run.workspace is not None  # noqa: S101
        commit = await asyncio.to_thread(run.workspace.published)
        if commit is None:
            return await self._infra_failed(
                run,
                node,
                attempt,
                f"build_branch_unpublished: stage `{node.id}` builds the run's pushed "
                "branch, and nothing has been pushed."
                + (f" {run.push_held}" if run.push_held else ""),
            )

        outcome = await BuildWatcher(
            run.reporter, self._build_sleep, self._build, lambda: self._stopping(run)
        ).run(node.id, attempt, config.runner_pool or "", commit, command)
        if outcome.kind == "stopped" and run.controls.abort is not None:
            raise RunAborted(run.controls.abort)
        job = outcome.job
        if outcome.kind == "refused" or job is None:
            return await self._infra_failed(run, node, attempt, outcome.reason)
        if job.phase == "canceled":
            return await self._infra_failed(
                run,
                node,
                attempt,
                f"Build #{job.number} was cancelled on the farm before it finished.",
            )

        passed = job.phase == "succeeded"
        run.state.checks[node.id] = CheckResult(
            passed=passed,
            failure=None
            if passed
            else ("failed_tests" if infra_kind(node) == "test" else "failed_build"),
            exit_code=job.exit_code,
            job_number=job.number,
            ccache_hit_rate_pct=None if job.ccache is None else job.ccache.hit_rate_pct,
            log_tail=bound_tail(job.log_tail) if not passed else (),
        )
        await run.reporter.transition(
            node.id, "succeeded" if passed else "failed", attempt
        )
        if passed:
            return await self._forward(run, node)
        gate = _deciding_gate(run, node.id)
        if gate is None:
            await self._end(
                run,
                "failed",
                f"Build #{job.number} of `{node.id}` failed (exit {job.exit_code}), and no "
                "gate after it decides on its result.",
                node.id,
            )
            return None
        return gate

    def _build_inputs(
        self, run: _Run, node: WorkflowNode, config: InfraConfig
    ) -> tuple[str | None, list[str] | None]:
        """What a build stage submits, or why it cannot submit anything.

        Args:
            run: The execution.
            node: The stage.
            config: Its pool and command.

        Returns:
            ``(refusal, argv)`` — a refusal sentence and no argv, or no refusal and the argv
            (``None`` for the pool's default command).
        """
        del run
        if config.runner_pool is None:
            return (
                f"build_pool_required: stage `{node.id}` names no runner pool. A live build "
                "runs on a named pool — set the stage's Runner pool.",
                None,
            )
        try:
            return None, command_argv(config.command)
        except ValueError as unsplittable:
            return (
                f"build_command_invalid: stage `{node.id}`'s command cannot be split into "
                f"arguments ({unsplittable}).",
                None,
            )

    async def _infra_failed(
        self, run: _Run, node: WorkflowNode, attempt: int, reason: str
    ) -> None:
        """Fail a build stage that never produced a result, and the run with it.

        Args:
            run: The execution.
            node: The stage.
            attempt: Its attempt.
            reason: The sentence the run ends with.
        """
        await run.reporter.transition(node.id, "failed", attempt)
        await self._end(run, "failed", reason[:500], node.id)

    async def _stopping(self, run: _Run) -> bool:
        """Poll the controls between reads of a build: has a person aborted the run?

        Args:
            run: The execution.

        Returns:
            ``True`` when an abort is pending.
        """
        await run.controls.poll()
        return run.controls.abort is not None

    async def _decision(self, run: _Run, node: WorkflowNode) -> str | None:
        """Take the first branch whose condition holds, else the default edge.

        A condition the run cannot judge is not taken (see
        :mod:`~ouroboros_engine.execution.facts`).

        Args:
            run: The execution.
            node: The decision.

        Returns:
            The target, or ``None`` after failing the run.
        """
        assert run.graph is not None  # noqa: S101
        changed = await self._changed_paths(run)
        for edge in run.graph.outgoing(node.id, "branch"):
            if (
                edge.condition is not None
                and judge(edge.condition, changed, _facts(run)).holds
            ):
                return edge.to
        return await self._forward(run, node)

    async def _pass(self, run: _Run, node: WorkflowNode) -> str | None:
        """Leave a gate that held: its pass ``branch`` edge, else its default edge.

        The workflow language draws a gate's pass as either: a plain ``default`` edge, or — as
        ``standard-fix`` and the live slice do — a ``branch`` edge labelled *pass* whose
        condition says so (``checks all_passed``). The first branch whose condition holds is
        taken, judged with the run's checks as the gate was (DI.6, #1321); with none, the
        default edge, and with neither the run fails as before.

        Args:
            run: The execution.
            node: The gate, which held.

        Returns:
            The target, or ``None`` after failing the run.
        """
        assert run.graph is not None  # noqa: S101
        changed = await self._changed_paths(run)
        for edge in run.graph.outgoing(node.id, "branch"):
            if (
                edge.condition is not None
                and judge(edge.condition, changed, _facts(run), run.state.checks).holds
            ):
                return edge.to
        return await self._forward(run, node)

    async def _gate(
        self, run: _Run, node: WorkflowNode, config: FlowConfig
    ) -> str | None:
        """Pass a gate, loop back from it, or fail the run at it.

        Args:
            run: The execution.
            node: The gate.
            config: Its config.

        Returns:
            The next node, or ``None`` after failing the run.
        """
        assert run.graph is not None  # noqa: S101
        judgement = judge(
            config.predicate,
            await self._changed_paths(run),
            _facts(run),
            run.state.checks,
        )
        if isinstance(config.predicate, ChecksPredicate):
            await self._report_gate(run, node, judgement)
        if judgement.holds is None:
            await self._end(
                run,
                "failed",
                f"Gate `{node.id}` cannot be decided: {judgement.clause}.",
                node.id,
            )
            return None
        if judgement.holds:
            return await self._pass(run, node)
        loop = run.graph.loop_edge(node.id)
        if loop is None:
            await self._end(
                run,
                "failed",
                f"Gate `{node.id}` did not pass: {judgement.clause}.",
                node.id,
            )
            return None
        target = run.graph.node(loop.to)
        if target is not None and isinstance(target.config, LlmConfig):
            limit = target.config.limits.max_retries + 1
            if run.state.attempts.get(target.id, 0) >= limit:
                await self._end(
                    run,
                    "failed",
                    f"Gate `{node.id}` did not pass ({judgement.clause}), and "
                    f"`{target.id}` has used all {limit} attempt(s).",
                    node.id,
                )
                return None
        key = edge_id(loop.from_, loop.to)
        run.state.loop_rounds[key] = run.state.loop_rounds.get(key, 0) + 1
        run.returned_from = StageReturn(
            stage_key=node.id, kind="gate", reason=judgement.failure or "gate_rejected"
        )
        run.failed_checks = [
            (name, result.describe(name), result.log_tail)
            for name, result in run.state.checks.items()
            if not result.passed
        ]
        # A new round: its builds are what the gate decides on next, never this round's.
        run.state.checks.clear()
        return loop.to

    async def _report_gate(
        self, run: _Run, node: WorkflowNode, judgement: Judgement
    ) -> None:
        """Write a ``require`` gate's verdict and its evidence to the transcript.

        The exit codes and ccache results the gate decided on, so the console shows *why* the
        loop went back — or on.

        Args:
            run: The execution.
            node: The gate.
            judgement: Its verdict.
        """
        verdict = {True: "passed", False: "did not pass", None: "cannot be decided"}[
            judgement.holds
        ]
        await run.reporter.note(
            node.id,
            1,
            f"Gate `{node.id}` {verdict}: {judgement.clause}.",
            actor="gate",
            payload={
                "kind": "gate",
                "holds": judgement.holds,
                "checks": {
                    name: result.to_json(with_tail=False)
                    for name, result in run.state.checks.items()
                },
            },
        )

    async def _term(self, run: _Run, node: WorkflowNode, config: TermConfig) -> None:
        """End the run the way its terminal says.

        Args:
            run: The execution.
            node: The terminal.
            config: Its config.
        """
        if config.action == "open_pr_automerge":
            await self._finish_with_pull_request(
                run,
                node,
                "review",
                f"The workflow reached `{node.id}`; the branch is ready for its pull "
                "request.",
                f"The workflow reached `{node.id}`",
            )
            return
        if config.action == "post_review":
            await self._post_review(run, node)
            return
        if config.action == "push_fixes":
            await self._push_fixes(run, node)
            return
        if config.action == "needs_review":
            await self._finish_with_pull_request(
                run,
                node,
                "needs_human",
                f"The workflow ended at `{node.id}`: a person reviews the run.",
                f"The workflow ended at `{node.id}` for a person's review",
            )
            return
        await self._end(
            run,
            "back_to_queue",
            f"The workflow ended at `{node.id}`: the ticket goes back to the queue.",
            node.id,
        )

    # --- a review run (FQ.2, #2115) ---------------------------------------------------------

    async def _review_diff(self, run: _Run, stage_key: str, attempt: int) -> ReviewDiff:
        """What the pull request changes — the review's ``fetch``, done once per execution.

        The head is the commit the tree was checked out at; it is compared against where it
        left its base branch, as the host's own *Files changed* does, so commits that landed
        on the base branch since are not reviewed as if the pull request had removed them.

        Args:
            run: The execution, about a pull request.
            stage_key: The model stage about to read the diff.
            attempt: Its attempt.

        Returns:
            The diff.

        Raises:
            RefNotFoundError: The mirror has no such base branch.
        """
        if run.review_diff is not None:
            return run.review_diff
        workspace, pull_request = run.workspace, run.started.pull_request
        assert workspace is not None and pull_request is not None  # noqa: S101
        head = workspace.spec.base_commit

        def fetch() -> ReviewDiff:
            """Resolve the base branch in the mirror and diff the head against it.

            Returns:
                The diff.
            """
            opened = self._clones.open(repository_ref(run.started))
            try:
                tip = opened.repo.resolve(pull_request.base_branch)
            finally:
                opened.repo.close()
            repo = workspace.git
            return pull_request_diff(repo, merge_base(repo, tip, head), head)

        diff = await asyncio.to_thread(fetch)
        run.review_diff = diff
        await run.reporter.note(
            stage_key,
            attempt,
            f"Fetched pull request #{pull_request.number} at {head[:7]}: "
            f"{len(diff.files)} changed file{'' if len(diff.files) == 1 else 's'} "
            f"(+{diff.additions} -{diff.deletions}) against {pull_request.base_branch} "
            f"({diff.base[:7]}).",
            payload={
                "fetch": {
                    "headSha": diff.head,
                    "baseSha": diff.base,
                    "files": len(diff.files),
                    "additions": diff.additions,
                    "deletions": diff.deletions,
                }
            },
        )
        return diff

    async def _collect_review(
        self, run: _Run, node: WorkflowNode, config: LlmConfig, attempt: int
    ) -> StageOutcome:
        """Read a completed review attempt's findings and keep the ones the diff anchors.

        The findings are written to the transcript here, whether or not anything is posted
        later — under dry-run this entry is where a person reads them — and stored in the
        run's state for the ``post_review`` terminal.

        Args:
            run: The execution.
            node: The model stage that just completed.
            config: Its config, for the alias when no model turn named a model.
            attempt: The attempt.

        Returns:
            ``completed``; ``failed`` when the answer holds no readable findings, so the
            stage's own retry bound decides what follows.
        """
        try:
            findings = parse_findings([turn.text for turn in run.turns])
        except FindingsError as unread:
            await run.reporter.note(
                node.id, attempt, f"The review's answer could not be used: {unread}."
            )
            return StageOutcome(
                status="failed",
                error=f"the review's findings could not be read: {unread}",
            )
        diff = await self._review_diff(run, node.id, attempt)
        admitted = admit(findings, diff.commentable())
        started = run.started
        model = next(
            (turn.model_id for turn in reversed(run.turns) if turn.model_id),
            stage_model(config, started.model, started.task_models),
        )
        kept = [finding.model_dump(exclude_none=True) for finding in admitted.findings]
        counts = admitted.counts()
        run.state.review = {
            "head_sha": diff.head,
            "stage_key": node.id,
            "attempt": attempt,
            "model": model,
            "dropped": admitted.dropped,
            "findings": kept,
        }
        await run.reporter.note(
            node.id,
            attempt,
            _findings_sentence(counts, admitted.dropped),
            payload={
                "review": {
                    "headSha": diff.head,
                    "counts": counts,
                    "dropped": admitted.dropped,
                    "findings": kept,
                }
            },
        )
        return StageOutcome(status="completed")

    async def _post_review(self, run: _Run, node: WorkflowNode) -> None:
        """Publish the run's findings and finish — the ``post_review`` terminal.

        ``ouroboros-rest`` posts one comment-only review and one summary comment — under
        dry-run too (#2146) — or nothing when the source cannot post inline reviews; either
        way the run finishes ``review`` with its findings counted, which
        is what the terminal's ``chain`` reads. Nothing is pushed and no pull
        request is opened: the tree is abandoned.

        Args:
            run: The execution.
            node: The terminal.
        """
        review = run.state.review
        pull_request = run.started.pull_request
        if review is None or pull_request is None:
            await self._end(
                run,
                "failed",
                f"`{node.id}` posts a review, and no model stage before it reported "
                "findings.",
                node.id,
            )
            return
        await self._before_finish(run, node.id)
        findings = [ReviewFinding.model_validate(found) for found in review["findings"]]
        counts = ReviewCounts(
            **{
                severity: sum(1 for found in findings if found.severity == severity)
                for severity in ("critical", "suggestion", "nit")
            }
        )
        outcome: FinishOutcome = "review"
        try:
            published = await run.reporter.review(
                review["head_sha"], review["model"], findings, review["dropped"]
            )
            said = _published_sentence(
                published, pull_request.number, review["head_sha"]
            )
        except ControlPlaneError as refused:
            outcome = "failed"
            said = f"The review could not be posted: {_refusal_text(refused)}"
        await run.reporter.note(review["stage_key"], review["attempt"], said)
        await run.reporter.finish(
            outcome,
            f"The workflow reached `{node.id}`. {said}",
            node.id,
            findings=counts if outcome == "review" else None,
        )
        if run.workspace is not None:
            workspace, run.workspace = run.workspace, None
            await asyncio.to_thread(workspace.finish, "abandoned")

    # --- a fix run (FQ.3, #2116) ------------------------------------------------------------

    def _fix_terminal(self, run: _Run) -> str:
        """The ``push_fixes`` terminal of a fix run's workflow.

        Args:
            run: The execution, with its graph.

        Returns:
            The terminal's node id — the first in document order, when there are several.
        """
        assert run.graph is not None  # noqa: S101
        return next(
            node.id
            for node in run.graph.document.nodes
            if isinstance(node.config, TermConfig)
            and node.config.action == "push_fixes"
        )

    async def _feedback(
        self, run: _Run, stage_key: str, attempt: int
    ) -> dict[str, Any]:
        """The pull request's feedback — the fix run's ``collect``, done once per run.

        ``ouroboros-rest`` reads the description, the review comments and the conversation
        and answers one numbered list, each item tiered by its author's trust. The list is
        kept in the run's state, so a later attempt — after a failed build, or on another
        worker — works through the same numbers. Suggested diffs that still apply are put
        into the working tree here, once, as written.

        Args:
            run: The execution, about a pull request.
            stage_key: The model stage about to read the list.
            attempt: Its attempt.

        Returns:
            The run's fix state: the items, what was applied, and how many did not fit.

        Raises:
            ControlPlaneError: ``ouroboros-rest`` refused the read.
        """
        if run.state.fixes is not None:
            return run.state.fixes
        workspace, pull_request = run.workspace, run.started.pull_request
        assert workspace is not None and pull_request is not None  # noqa: S101
        collected = await run.reporter.feedback()
        items = [item.model_dump() for item in collected.items]
        applied = await asyncio.to_thread(
            fixes.apply_suggestions, workspace.path, items
        )
        run.state.fixes = {
            "round": collected.round,
            "omitted": collected.omitted,
            "items": items,
            "applied": {str(number): note for number, note in applied.items()},
        }
        await self._save(run)
        untrusted = sum(1 for item in items if not fixes.actionable(item))
        await run.reporter.note(
            stage_key,
            attempt,
            f"Collected {len(items)} item{'' if len(items) == 1 else 's'} of feedback on "
            f"pull request #{pull_request.number} (fix round {collected.round}): "
            f"{len(items) - untrusted} to work through, {untrusted} by an untrusted author "
            f"and not acted on, {len(applied)} suggested "
            f"change{'' if len(applied) == 1 else 's'} applied as written."
            + (
                f" {collected.omitted} older comments did not fit in the list."
                if collected.omitted
                else ""
            ),
            payload={
                "feedback": {
                    "round": collected.round,
                    "omitted": collected.omitted,
                    "applied": sorted(applied),
                    "items": [
                        {
                            key: item[key]
                            for key in (
                                "number",
                                "source",
                                "author",
                                "trust",
                                "path",
                                "line",
                                "outdated",
                                "body",
                            )
                        }
                        for item in items
                    ],
                }
            },
        )
        return run.state.fixes

    async def _collect_fixes(
        self, run: _Run, node: WorkflowNode, config: LlmConfig, attempt: int
    ) -> StageOutcome:
        """Read a completed fix attempt's resolutions and give every item one outcome.

        The outcomes are written to the transcript here, whether or not anything is posted
        later — under dry-run this entry is where a person reads them — and stored in the
        run's state for the ``push_fixes`` terminal.

        Args:
            run: The execution.
            node: The model stage that just completed.
            config: Its config, for the alias when no model turn named a model.
            attempt: The attempt.

        Returns:
            ``completed``; ``failed`` when the answer holds no readable resolutions, so the
            stage's own retry bound decides what follows.
        """
        state = run.state.fixes
        assert state is not None  # noqa: S101 - _attempt collected before the model ran
        resolutions: list[fixes.Resolution] = []
        if not run.nothing_to_fix:
            try:
                resolutions = fixes.parse_resolutions([turn.text for turn in run.turns])
            except fixes.ResolutionsError as unread:
                await run.reporter.note(
                    node.id, attempt, f"The run's answer could not be used: {unread}."
                )
                return StageOutcome(
                    status="failed",
                    error=f"the fix resolutions could not be read: {unread}",
                )
        started = run.started
        applied = {int(number): note for number, note in state["applied"].items()}
        settled = fixes.settle(state["items"], applied, resolutions)
        counts = fixes.count(settled)
        state.update(
            stage_key=node.id,
            attempt=attempt,
            model=next(
                (turn.model_id for turn in reversed(run.turns) if turn.model_id),
                stage_model(config, started.model, started.task_models),
            ),
            settled=settled,
        )
        await run.reporter.note(
            node.id,
            attempt,
            (
                "No item of the feedback may be acted on, so no model ran: "
                if run.nothing_to_fix
                else "The fix round accounted for every item: "
            )
            + fixes.counts_sentence(counts)
            + ".",
            payload={"fixes": {"counts": counts, "resolutions": settled}},
        )
        return StageOutcome(status="completed")

    async def _push_fixes(self, run: _Run, node: WorkflowNode) -> None:
        """Push the run's fixes, report per item, and finish — the ``push_fixes`` terminal.

        One push to the pull request's own head branch, through the same publisher and the
        same grant every run's push takes — never forced, and held back under dry-run unless
        the pull request is a draft. Then ``ouroboros-rest`` leaves one comment listing every
        item as fixed, declined, needing a person or not acted on — or nothing, under
        dry-run. The pull request is never closed and its branch never deleted: neither call
        exists on this path.

        The run finishes ``needs_human`` when an item needs a person — which files the
        Needs-you card — and ``review`` otherwise, with its items counted and whether it
        pushed, which is what the terminal's ``chain`` reads.

        Args:
            run: The execution.
            node: The terminal.
        """
        state = run.state.fixes
        pull_request = run.started.pull_request
        if state is None or "settled" not in state or pull_request is None:
            await self._end(
                run,
                "failed",
                f"`{node.id}` pushes a fix round, and no model stage before it worked "
                "through the pull request's feedback.",
                node.id,
            )
            return
        assert run.workspace is not None  # noqa: S101
        await self._before_finish(run, node.id)
        await asyncio.to_thread(run.workspace.checkpoint, node.id)
        # A run whose build stages published to its verification branch promotes exactly
        # those commits; one with no build stage pushes straight to the pull request.
        verified = run.push_held is None and run.workspace.published() is not None
        if run.push_held is None and not await self._publish(
            run, node.id, promote=verified
        ):
            return
        pushed = (
            run.workspace.published()
            if self._publisher is not None and run.push_held is None
            else None
        )
        settled: list[dict[str, Any]] = state["settled"]
        counts = fixes.count(settled)
        said = (
            f"pushed {pushed[:7]} to pull request #{pull_request.number}"
            if pushed is not None
            else f"nothing was pushed to pull request #{pull_request.number}"
            + (" (held back by dry-run)" if run.push_held else "")
        )
        outcome: FinishOutcome = "needs_human" if counts["needs_person"] else "review"
        try:
            reported = await run.reporter.fix_report(
                pushed,
                state["model"],
                [FixResolution.model_validate(entry) for entry in settled],
                state["omitted"],
            )
            said += "; " + (
                "its report was posted as one comment"
                if reported.published
                else "no comment was posted — the outcomes are in this transcript"
            )
        except ControlPlaneError as refused:
            outcome = "failed"
            said += f"; the fix report could not be posted: {_refusal_text(refused)}"
        await run.reporter.note(
            state["stage_key"], state["attempt"], f"{said[0].upper()}{said[1:]}."
        )
        waiting = [
            str(entry["number"])
            for entry in settled
            if entry["outcome"] == "needs_person"
        ]
        lead = (
            f"{len(waiting)} item{'' if len(waiting) == 1 else 's'} of the feedback on pull "
            f"request #{pull_request.number} need{'s' if len(waiting) == 1 else ''} a person "
            f"(#{', #'.join(waiting)}). "
            if waiting and outcome != "failed"
            else ""
        )
        await run.reporter.finish(
            outcome,
            f"{lead}The workflow reached `{node.id}`: {fixes.counts_sentence(counts)}; {said}.",
            node.id,
            fixes=FixCounts(**counts) if outcome != "failed" else None,
            pushed=(pushed is not None) if outcome != "failed" else None,
        )
        workspace, run.workspace = run.workspace, None
        await asyncio.to_thread(
            workspace.finish, "pushed" if pushed is not None else "abandoned"
        )

    async def _finish_with_pull_request(
        self,
        run: _Run,
        node: WorkflowNode,
        outcome: FinishOutcome,
        unpublished: str,
        lead: str,
    ) -> None:
        """Push the run branch, open its draft pull request, then finish the run (DI.2, DI.3).

        Both terminals that hand the work to review end here: ``open_pr_automerge`` finishes
        ``review``, ``needs_review`` finishes ``needs_human`` — whose Needs-you card then
        links the pull request (#1837). Without a publisher nothing reaches the host, the run
        finishes with ``unpublished`` as its reason, and the tree is kept. A refused push or pull
        request finishes the run ``failed`` instead, keeping the tree.

        Args:
            run: The execution.
            node: The terminal.
            outcome: How the run ends once its pull request is open.
            unpublished: The reason when there is no publisher.
            lead: The reason's first clause; ``; <the pull request>.`` follows it.
        """
        assert run.workspace is not None  # noqa: S101
        await self._before_finish(run, node.id)
        await asyncio.to_thread(run.workspace.checkpoint, node.id)
        if not await self._publish(run, node.id):
            return
        reason = unpublished
        pull_request = run.started.pull_request
        if self._publisher is not None and pull_request is not None:
            # A run about a pull request opens none (FQ.1, #2114): what it had to say is on
            # that pull request's own branch now, or — for a review, or a fork — nowhere new.
            pushed = run.workspace.published() is not None
            reason = (
                f"{lead}; {'pushed to' if pushed else 'nothing was pushed to'} pull request "
                f"#{pull_request.number}: {pull_request.url}."
                + (" The push was held back by dry-run." if run.push_held else "")
            )
        elif self._publisher is not None:
            opened = await self._open_pull_request(run, node.id)
            if opened is None:
                return
            reason = f"{lead}; {opened}."
        await run.reporter.finish(outcome, reason, node.id)
        if self._publisher is not None and run.workspace.published() is not None:
            workspace, run.workspace = run.workspace, None
            await asyncio.to_thread(workspace.finish, "pushed")

    async def _publish(
        self,
        run: _Run,
        stage_key: str,
        *,
        verification: bool = False,
        promote: bool = False,
    ) -> bool:
        """Push the run branch, when there is a publisher and something new to push (DI.2).

        A refusal — here or by ``ouroboros-rest`` — or a host failure finishes the run
        ``failed`` with the reason and **keeps the tree**: it is closed, not abandoned, so a
        restarted run publishes the same checkpoints again.

        One refusal is not a failure: ``dry_run_push`` (FQ.3, #2116) — the repository is in
        dry-run and the pull request is not a draft. The push is held back, the reason is
        kept on the run, and the walk goes on with nothing pushed.

        Args:
            run: The execution.
            stage_key: The stage the publish happens at.
            verification: Push to the fix run's own verification branch instead of the pull
                request's head branch — what its build stages build.
            promote: After publishing to the verification branch, push the same commits to
                the pull request's head branch — the fix terminal's one push there.

        Returns:
            ``True`` to go on; ``False`` when the run was finished.
        """
        if self._publisher is None:
            return True
        assert run.workspace is not None  # noqa: S101
        try:
            await self._publisher.publish(
                run.workspace,
                _publish_run(run, verification=verification or promote),
                run.reporter,
            )
            if promote:
                await self._publisher.promote(
                    run.workspace, _publish_run(run), run.reporter
                )
        except PublishError as failed:
            if failed.code == DRY_RUN_PUSH and run.started.pull_request is not None:
                # Dry-run allows a push only to a draft pull request (#2116). Held back, not
                # failed: the run finishes with nothing pushed and says so.
                run.push_held = failed.reason
                return True
            await self._before_finish(run, stage_key)
            await run.reporter.finish("failed", failed.reason[:500], stage_key)
            workspace, run.workspace = run.workspace, None
            await asyncio.to_thread(workspace.close)
            return False
        return True

    async def _open_pull_request(self, run: _Run, stage_key: str) -> str | None:
        """Open the run branch's draft pull request, after the branch was pushed (DI.3).

        Called only with a publisher: without one nothing reached the host to open a pull
        request from, and the run finishes as before. ``ouroboros-rest``
        composes and opens the pull request, always as a draft, and answers the one already
        open for the run when there is one — so a resumed terminal asks again and opens no
        second pull request.

        A refusal (``not_pushed``, ``pr_source_unavailable``, ``draft_refused``,
        ``pr_create_failed``, or anything else) finishes the run ``failed`` with the code and
        the host's message, and **keeps the tree**, as a failed publish does. ``fenced`` and
        ``run_not_executable`` raise :class:`RunLostError` and take the stop path.

        Args:
            run: The execution.
            stage_key: The terminal the pull request is opened at.

        Returns:
            The clause naming the pull request for the finish reason, or ``None`` when
            the run was finished ``failed``.
        """
        try:
            opened = await run.reporter.open_pull_request()
        except ControlPlaneError as refused:
            return await self._pull_request_failed(
                run,
                stage_key,
                f"ouroboros-rest refused the draft pull request ({refused.code}): "
                f"{_refusal_text(refused)}",
            )
        if not opened.draft:
            return await self._pull_request_failed(
                run,
                stage_key,
                f"ouroboros-rest answered pull request #{opened.number} as not a draft: "
                f"{opened.url}",
            )
        state = "opened" if opened.created else "already open"
        return f"draft pull request #{opened.number} {state}: {opened.url}"

    async def _pull_request_failed(
        self, run: _Run, stage_key: str, reason: str
    ) -> None:
        """Finish the run ``failed`` over its pull request, keeping the tree (DI.3).

        Args:
            run: The execution.
            stage_key: The terminal.
            reason: Why, naming the cause and the host's message.

        """
        _log.warning("run %s: %s", run.started.run_id, reason)
        await run.reporter.finish("failed", reason[:500], stage_key)
        assert run.workspace is not None  # noqa: S101
        workspace, run.workspace = run.workspace, None
        await asyncio.to_thread(workspace.close)

    async def _end(
        self,
        run: _Run,
        outcome: FinishOutcome,
        reason: str,
        stage_key: str | None = None,
    ) -> None:
        """Finish the run, then abandon its tree (every outcome but ``review``).

        Controls are polled first (:meth:`_before_finish`), so an abort waiting in the queue
        — a budget breach's, say — ends the run instead.

        Args:
            run: The execution.
            outcome: How it ends.
            reason: One sentence.
            stage_key: The stage it ended at.
        """
        await self._before_finish(run, stage_key)
        await run.reporter.finish(outcome, reason, stage_key)
        if run.workspace is not None:
            workspace, run.workspace = run.workspace, None
            await asyncio.to_thread(workspace.finish, "abandoned")

    async def _before_finish(self, run: _Run, stage_key: str | None) -> None:
        """The boundary before every finish: controls first, then unclaimed steers acked.

        Args:
            run: The execution.
            stage_key: The stage the run ends at.

        Raises:
            RunAborted: A person — or the facade, on a budget breach — aborted the run.
        """
        await self._boundary(
            run, f"before the run finishes at {stage_key or 'its start'}"
        )
        await run.controls.settle()


def verification_branch(started: RunStarted) -> str:
    """The branch a fix run builds on before anything reaches its pull request (FQ.3, #2116).

    Args:
        started: What ``start`` answered.

    Returns:
        ``ouro/run-<run>-<pull request number>`` — a run branch like any other run's, which
        the control plane grants to this run and to no other.
    """
    return f"ouro/run-{started.run_id}-{started.issue_number}"


def _publish_run(run: _Run, *, verification: bool = False) -> PublishRun:
    """What the branch publisher writes about this run.

    Args:
        run: The execution, with its graph.
        verification: Publish to the run's own verification branch rather than to the
            pull request's head branch.

    Returns:
        The issue, the branch, the pin, the alias per model stage and the co-author.
    """
    assert run.graph is not None  # noqa: S101
    started = run.started
    aliases = {
        node.id: stage_model(node.config, started.model, started.task_models)
        for node in run.graph.document.nodes
        if isinstance(node.config, LlmConfig)
    }
    pull_request = started.pull_request
    if verification and pull_request is not None:
        return PublishRun(
            run_id=started.run_id,
            issue_number=started.issue_number,
            issue_title=started.issue_title,
            branch=verification_branch(started),
            # A run branch, held to the ``ouro/run-`` rule — but still refused for a fork,
            # whose pull request could never receive what was verified.
            pull_request=False,
            fork=pull_request.fork,
            workflow_tag=started.workflow.tag,
            workflow_version=started.workflow.version,
            default_alias=started.model,
            aliases=aliases,
            started_by=started.started_by,
        )
    return PublishRun(
        run_id=started.run_id,
        issue_number=started.issue_number,
        issue_title=started.issue_title,
        # The pull request's head branch for a run about one — the control plane's word for
        # it, and the branch the tree was checked out on. Never a generated name.
        branch=pull_request.head_branch
        if pull_request is not None
        else started.branch_name or f"ouro/run-{started.run_id}-{started.issue_number}",
        pull_request=pull_request is not None,
        fork=pull_request is not None and pull_request.fork,
        workflow_tag=started.workflow.tag,
        workflow_version=started.workflow.version,
        default_alias=started.model,
        aliases=aliases,
        started_by=started.started_by,
    )


def _findings_sentence(
    counts: dict[str, int] | dict[Severity, int], dropped: int
) -> str:
    """A review's findings, as one transcript sentence.

    Args:
        counts: The kept findings by severity.
        dropped: How many were left out.

    Returns:
        ``The review found 1 critical, 2 suggestions and 0 nits.``, with the dropped count
        when there is one.
    """
    said = (
        f"The review found {counts['critical']} critical, "
        f"{counts['suggestion']} suggestion{'' if counts['suggestion'] == 1 else 's'} and "
        f"{counts['nit']} nit{'' if counts['nit'] == 1 else 's'}."
    )
    if dropped:
        said += (
            f" {dropped} more {'was' if dropped == 1 else 'were'} left out: a finding needs "
            "a line the diff shows, and a review has a size limit."
        )
    return said


def _published_sentence(published: ReviewPublished, number: int, head: str) -> str:
    """What became of a review on the host, as one sentence.

    Args:
        published: The control plane's answer.
        number: The pull request.
        head: The head commit reviewed.

    Returns:
        The sentence a transcript entry and the finish reason both carry.
    """
    if not published.published:
        return (
            f"Nothing was posted to pull request #{number}: its source cannot post inline "
            "reviews. The findings are in this transcript."
        )
    where = "" if published.url is None else f": {published.url}"
    if published.review == "unchanged":
        return (
            f"Pull request #{number} already had a review of {head[:7]}, so no comment "
            f"was posted again and the summary was brought up to date{where}."
        )
    return f"Posted one review and its summary on pull request #{number}{where}."


def _refusal_text(refused: ControlPlaneError) -> str:
    """A refusal's sentence, followed by what its details name — the host's message or url.

    Args:
        refused: The control plane's refusal.

    Returns:
        ``<message>`` or ``<message> (<key>: <value>, …)`` over the scalar details.
    """
    named = ", ".join(
        f"{key}: {value}"
        for key, value in refused.details.items()
        if isinstance(value, str | int | float) and not isinstance(value, bool)
    )
    return f"{refused} ({named})" if named else str(refused)


def _limit(run: _Run, stage_key: str) -> int:
    """The most attempts a stage may make.

    Args:
        run: The execution, with its graph.
        stage_key: The stage.

    Returns:
        Its ``max_retries`` + 1, capped at :data:`MAX_ATTEMPT`; :data:`MAX_ATTEMPT` for a
        node that is not a model stage.
    """
    node = run.graph.node(stage_key) if run.graph is not None else None
    if node is None or not isinstance(node.config, LlmConfig):
        return MAX_ATTEMPT
    return min(node.config.limits.max_retries + 1, MAX_ATTEMPT)


def _deciding_gate(run: _Run, stage_key: str) -> str | None:
    """The gate that decides on a failed build: where the run goes instead of onwards.

    Walks forward along default and branch edges from the stage and stops at the first gate
    whose ``checks`` predicate names it — or names no check, meaning every one. The stages in
    between are not run: a failed build's tests and review would be judged on a tree that
    does not build. The gate then loops back along its ``onFail`` edge.

    Args:
        run: The execution, with its graph.
        stage_key: The failed build stage.

    Returns:
        The gate's node id, or ``None`` when no gate downstream decides on this stage.
    """
    assert run.graph is not None  # noqa: S101
    graph = run.graph
    queue = [
        edge.to
        for kind in ("default", "branch")
        for edge in graph.outgoing(stage_key, kind)
    ]
    seen: set[str] = {stage_key}
    while queue:
        current = queue.pop(0)
        if current in seen:
            continue
        seen.add(current)
        node = graph.node(current)
        if node is None:
            continue
        config = node.config
        if (
            isinstance(config, FlowConfig)
            and config.kind == "gate"
            and isinstance(config.predicate, ChecksPredicate)
            and (config.predicate.names is None or stage_key in config.predicate.names)
        ):
            return node.id
        queue.extend(
            edge.to
            for kind in ("default", "branch")
            for edge in graph.outgoing(current, kind)
        )
    return None


def _facts(run: _Run) -> TicketFacts:
    """The ticket facts the brief carried.

    Args:
        run: The execution.

    Returns:
        Its labels and effort.
    """
    return TicketFacts(labels=tuple(run.started.labels), effort=run.started.effort)


def _why(outcome: StageOutcome) -> str:
    """What a failed or halted attempt did, as a clause.

    Args:
        outcome: The attempt's outcome.

    Returns:
        The clause, naming the policy verdict or the error.
    """
    if outcome.status == "halted" and outcome.verdict is not None:
        verdict = outcome.verdict
        return f"was halted by the tool policy ({verdict.rule}: {verdict.reason})"
    return f"failed ({outcome.error or 'no error was given'})"
