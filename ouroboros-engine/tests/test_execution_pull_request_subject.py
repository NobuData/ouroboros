"""A run whose subject is an existing pull request (FQ.1, #2114).

Such a run checks out the pull request's head commit on its head branch instead of cutting a
branch of its own, and may push to that branch and to nothing else. The "host" is the fixture
repository on disk, reached through the same dulwich transport the engine uses for https — so a
push that is let through really moves a ref there, and a refused one is shown to have opened no
connection and moved none.

The pull request is ``#7``. Its head commit is on no mirrored branch unless a test puts it on
one: ``refs/pull/7/head`` is the only name it has, which is exactly a fork's pull request.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest
from dulwich.index import commit_tree
from dulwich.object_store import iter_tree_contents
from dulwich.objects import Blob, Commit
from dulwich.repo import Repo

from code_fixtures import AUTHOR, SeededRepo, build_repo
from execution_fakes import ISSUE, RUN, FakeControl, chain, llm, term, trigger
from ouroboros_engine.code.clones import (
    PULL_HEAD_REF,
    CloneStore,
    RepositoryRef,
    pull_head_ref,
)
from ouroboros_engine.control_plane.execution import (
    PUSH_REFUSALS,
    RunStarted,
    StartedPullRequest,
)
from ouroboros_engine.control_plane.ingest import (
    OpenRunRequest,
    PullRequestReference,
    QueueItemClaimed,
    QueueItemLease,
    TicketReference,
    WorkflowPin,
)
from ouroboros_engine.execution.publisher import (
    Publisher,
    PublishError,
    PublishRun,
    check_refspec,
)
from ouroboros_engine.execution.reporter import RunReporter
from ouroboros_engine.execution.stage import render_prompt
from ouroboros_engine.execution.workspace import (
    RunSpec,
    RunWorkspace,
    RunWorkspaces,
    WorkspaceConflictError,
    WorkspaceError,
)
from ouroboros_engine.workflows.validate import validate_workflow_document
from test_execution_publisher import (
    IDENTITY,
    STARTER,
    CountingTransport,
    host_refs,
    interpreter,
    writes,
)

PR = 7
HEAD_BRANCH = "feature/watchdog"
HEAD_REF = f"refs/heads/{HEAD_BRANCH}".encode()
PULL_REF = b"refs/pull/7/head"
RUN_BRANCH = f"ouro/run-{RUN}-{ISSUE}"
REPOSITORY = "acme/helios-firmware"
PR_URL = f"https://github.com/{REPOSITORY}/pull/{PR}"
WORKSPACE = "org-acme"

#: A workflow about pull requests that writes one file and hands the work to review.
DOC = chain(trigger(), llm("fix-code"), term("done", "open_pr_automerge"))


def pull_head(seeded: SeededRepo, *, on_branch: bool, number: int = PR) -> str:
    """Give the host a pull request: one commit on ``c3``, named by ``refs/pull/<n>/head``.

    Args:
        seeded: The host.
        on_branch: Also put it on ``feature/watchdog`` — a pull request of the repository's
            own. ``False`` leaves the commit on no branch at all, as a fork's is.
        number: The pull request's number.

    Returns:
        The head commit's id.
    """
    with Repo(str(seeded.path)) as host:
        parent = host[seeded.sha("c3").encode()]
        assert isinstance(parent, Commit)
        entries = [
            (entry.path, entry.sha, entry.mode)
            for entry in iter_tree_contents(host.object_store, parent.tree)
        ]
        blob = Blob.from_string(b"watchdog: kick every 200 ms\n")
        host.object_store.add_object(blob)
        entries.append((b"src/watchdog.c", blob.id, 0o100644))
        commit = Commit()
        commit.tree = commit_tree(host.object_store, entries)
        commit.parents = [parent.id]
        commit.author = commit.committer = AUTHOR
        commit.author_time = commit.commit_time = 1_780_000_000 + number
        commit.author_timezone = commit.commit_timezone = 0
        commit.message = f"Tighten the watchdog (#{number})\n".encode()
        host.object_store.add_object(commit)
        host.refs[f"refs/pull/{number}/head".encode()] = commit.id
        if on_branch:
            host.refs[HEAD_REF] = commit.id
        return commit.id.decode()


def subject(*, fork: bool = False, pull_request: bool = True) -> dict[str, Any]:
    """The run's subject, as ``start`` answers it."""
    return {
        "type": "pull_request",
        "number": PR,
        "pull_request": {
            "number": PR,
            "url": PR_URL,
            "head_branch": HEAD_BRANCH,
            "base_branch": "main",
            "head_repository": f"a-contributor/{REPOSITORY.split('/')[1]}"
            if fork
            else REPOSITORY,
            "fork": fork,
        }
        if pull_request
        else None,
    }


@pytest.fixture
def seeded(tmp_path: Path) -> SeededRepo:
    """The fixture repository — the run's remote, and the host it pushes to."""
    return build_repo(tmp_path / "remote" / "helios-firmware.git")


@pytest.fixture
def clones(tmp_path: Path) -> CloneStore:
    """A clone cache reading local remotes."""
    return CloneStore(tmp_path / "clones", allow_local=True)


@pytest.fixture
def workspaces(tmp_path: Path, clones: CloneStore) -> RunWorkspaces:
    """Run trees over the clone store."""
    return RunWorkspaces(
        tmp_path / "runs",
        clones,
        max_bytes=64 * 1024 * 1024,
        idle_seconds=3600.0,
        disk_free=lambda _path: 1024 * 1024 * 1024,
    )


def _ref(seeded: SeededRepo) -> RepositoryRef:
    return RepositoryRef(WORKSPACE, REPOSITORY, str(seeded.path))


def _spec(seeded: SeededRepo, head: str, branch: str | None = HEAD_BRANCH) -> RunSpec:
    return RunSpec(
        run=RUN,
        issue_number=PR,
        base_commit=head,
        repository=_ref(seeded),
        head_branch=branch,
        fetch_refs=(pull_head_ref(PR),),
    )


# --- the clone: a pull request's head is fetched only when named ------------------------------


def test_a_clone_mirrors_no_pull_request_ref_unless_one_is_named(
    clones: CloneStore, seeded: SeededRepo
) -> None:
    head = pull_head(seeded, on_branch=False)

    opened = clones.open(_ref(seeded))
    opened.repo.close()

    with Repo(str(clones.path_of(_ref(seeded)))) as mirror:
        assert PULL_REF not in mirror.refs
        assert head.encode() not in mirror.object_store, "left on the remote"


def test_a_named_pull_request_head_is_fetched_even_when_it_is_on_no_branch(
    clones: CloneStore, seeded: SeededRepo
) -> None:
    head = pull_head(seeded, on_branch=False)
    other = pull_head(seeded, on_branch=False, number=8)

    opened = clones.open(_ref(seeded), extra_refs=(pull_head_ref(PR),))
    try:
        assert opened.repo.resolve(PULL_REF.decode()) == head
    finally:
        opened.repo.close()

    with Repo(str(clones.path_of(_ref(seeded)))) as mirror:
        assert mirror.refs[PULL_REF] == head.encode()
        assert b"refs/pull/8/head" not in mirror.refs, "only the one that was named"
        assert other.encode() not in mirror.object_store
        assert HEAD_REF not in mirror.refs, "a fork's branch is not the repository's"


def test_a_later_fetch_that_names_no_pull_request_keeps_the_head_it_has(
    clones: CloneStore, seeded: SeededRepo
) -> None:
    head = pull_head(seeded, on_branch=False)
    clones.open(_ref(seeded), extra_refs=(pull_head_ref(PR),)).repo.close()

    clones.open(_ref(seeded), force=True).repo.close()

    with Repo(str(clones.path_of(_ref(seeded)))) as mirror:
        assert mirror.refs[PULL_REF] == head.encode()


def test_a_forced_fetch_follows_a_pull_request_head_that_moved(
    clones: CloneStore, seeded: SeededRepo
) -> None:
    pull_head(seeded, on_branch=False)
    clones.open(_ref(seeded), extra_refs=(pull_head_ref(PR),)).repo.close()
    with Repo(str(seeded.path)) as host:
        host.refs[PULL_REF] = seeded.sha("c7").encode()

    opened = clones.open(_ref(seeded), force=True, extra_refs=(pull_head_ref(PR),))
    try:
        assert opened.repo.resolve(PULL_REF.decode()) == seeded.sha("c7")
    finally:
        opened.repo.close()


@pytest.mark.parametrize(
    "ref",
    [
        b"refs/heads/main",
        b"refs/pull/7/merge",
        b"refs/pull/0/head",
        b"refs/pull/7/head/x",
        b"refs/pull/*/head",
        b"refs/notes/commits",
    ],
)
def test_nothing_but_a_pull_request_head_may_be_fetched_by_name(
    clones: CloneStore, seeded: SeededRepo, ref: bytes
) -> None:
    with pytest.raises(ValueError, match="pull request's head"):
        clones.open(_ref(seeded), extra_refs=(ref,))


def test_the_pull_request_head_ref_is_built_from_a_positive_number_only() -> None:
    assert pull_head_ref(7) == PULL_REF
    assert PULL_HEAD_REF.fullmatch(pull_head_ref(2_147_483_647))
    for number in (0, -1):
        with pytest.raises(ValueError, match="positive"):
            pull_head_ref(number)


# --- the tree: checked out at the head commit, on the head branch -----------------------------


@pytest.mark.parametrize("on_branch", [True, False], ids=["same-repository", "fork"])
def test_the_tree_is_checked_out_at_the_pull_request_head_on_its_head_branch(
    workspaces: RunWorkspaces, seeded: SeededRepo, on_branch: bool
) -> None:
    head = pull_head(seeded, on_branch=on_branch)

    with workspaces.open(_spec(seeded, head)) as workspace:
        with Repo(str(workspace.path)) as tree:
            assert tree.refs.get_symrefs()[b"HEAD"] == HEAD_REF
            assert not any(
                name.startswith(b"refs/heads/ouro/") for name in tree.refs.as_dict()
            ), "no branch was cut for the run"
        assert workspace.head == head
        assert workspace.spec.branch == HEAD_BRANCH
        assert (
            (workspace.path / "src" / "watchdog.c").read_text().startswith("watchdog")
        )
        assert workspace.changes() == []


def test_a_fresh_mirror_finds_a_fork_head_by_the_ref_the_spec_names(
    workspaces: RunWorkspaces, clones: CloneStore, seeded: SeededRepo
) -> None:
    # A restart on a worker whose mirror has never seen the pull request: the base commit is
    # known, and only ``refs/pull/7/head`` leads to it.
    head = pull_head(seeded, on_branch=False)
    clones.open(_ref(seeded)).repo.close()

    with workspaces.open(_spec(seeded, head)) as workspace:
        assert workspace.head == head


def test_an_issue_run_still_cuts_its_own_branch(
    workspaces: RunWorkspaces, seeded: SeededRepo
) -> None:
    spec = RunSpec(RUN, ISSUE, seeded.sha("c3"), _ref(seeded))

    with workspaces.open(spec) as workspace:
        with Repo(str(workspace.path)) as tree:
            assert (
                tree.refs.get_symrefs()[b"HEAD"] == f"refs/heads/{RUN_BRANCH}".encode()
            )
        assert spec.branch == RUN_BRANCH


@pytest.mark.parametrize(
    "branch",
    [
        "",
        " feature/x",
        "-rf",
        "/abs",
        "a..b",
        "a b",
        "a:b",
        "x.lock",
        "a//b",
        "tip@{1}",
        "x/",
    ],
)
def test_a_head_branch_that_is_not_a_branch_name_is_refused(
    workspaces: RunWorkspaces, seeded: SeededRepo, branch: str
) -> None:
    head = pull_head(seeded, on_branch=True)

    with pytest.raises(WorkspaceError, match="head branch"):
        workspaces.open(_spec(seeded, head, branch))

    assert not workspaces.path_of(RUN).exists()


def test_a_tree_made_on_one_head_branch_is_not_reopened_on_another(
    workspaces: RunWorkspaces, seeded: SeededRepo
) -> None:
    head = pull_head(seeded, on_branch=True)
    workspaces.open(_spec(seeded, head)).close()

    with pytest.raises(WorkspaceConflictError):
        workspaces.open(_spec(seeded, head, "feature/other"))
    with pytest.raises(WorkspaceConflictError):
        workspaces.open(_spec(seeded, head, None))


# --- the push: that pull request's head branch, and no other ref ------------------------------


class PullRequestRun:
    """A run about pull request #7: its tree on the head branch, a reporter and a publisher."""

    def __init__(
        self, seeded: SeededRepo, workspaces: RunWorkspaces, *, fork: bool = False
    ) -> None:
        """Give the host the pull request, open the tree at its head and take the run."""
        self.seeded = seeded
        self.head = pull_head(seeded, on_branch=not fork)
        self.control = FakeControl({}, remote=str(seeded.path))
        self.control.subject = subject(fork=fork)
        started = self.control.start(RUN, "engine-test")
        self.reporter = RunReporter(self.control, RUN, started.epoch)
        self.workspace: RunWorkspace = workspaces.open(_spec(seeded, self.head))
        self.transport = CountingTransport()
        self.publisher = Publisher(IDENTITY, self.transport)
        self.run = PublishRun(
            run_id=RUN,
            issue_number=PR,
            issue_title="Tighten the watchdog",
            branch=HEAD_BRANCH,
            workflow_tag="fix-code",
            workflow_version=1,
            default_alias="claude-sonnet-5-5",
            aliases={},
            started_by=STARTER,
            pull_request=True,
            fork=fork,
        )

    def edit(self, path: str, text: str) -> None:
        """Write a file and checkpoint it as one stage attempt."""
        target = self.workspace.path / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)
        self.workspace.checkpoint("fix-code", 1)

    def publish(self) -> Any:
        """Publish."""
        return asyncio.run(
            self.publisher.publish(self.workspace, self.run, self.reporter)
        )


@pytest.fixture
def run(seeded: SeededRepo, workspaces: RunWorkspaces):
    """A run about a pull request of the repository's own."""
    made = PullRequestRun(seeded, workspaces)
    yield made
    made.workspace.close()


def test_one_commit_is_pushed_to_the_pull_request_branch_and_to_nothing_else(
    run: PullRequestRun,
) -> None:
    before = host_refs(run.seeded)
    run.edit("src/watchdog.c", "watchdog: kick every 100 ms\n")

    published = run.publish()

    after = host_refs(run.seeded)
    assert published is not None and published.commits == 1
    assert after[HEAD_REF] == published.head.encode()
    with Repo(str(run.seeded.path)) as host:
        pushed = host[after[HEAD_REF]]
        assert isinstance(pushed, Commit)
        assert pushed.parents == [run.head.encode()], (
            "on top of the pull request's head"
        )
        assert f"(#{PR})" in pushed.message.decode()
    moved = {name for name in before | after if before.get(name) != after.get(name)}
    assert moved == {HEAD_REF}, "no other ref on the host moved or appeared"
    assert not any(name.startswith(b"refs/heads/ouro/") for name in after)
    assert len(run.transport.calls) == 1
    (asked,) = run.control.bodies("push")
    assert asked.branch == HEAD_BRANCH and not asked.force


@pytest.mark.parametrize(
    "refspec",
    [
        f"+{HEAD_REF.decode()}:{HEAD_REF.decode()}",
        f"refs/heads/{RUN_BRANCH}:refs/heads/{RUN_BRANCH}",
        "refs/heads/main:refs/heads/main",
        f"{HEAD_REF.decode()}:refs/heads/main",
        f"refs/heads/main:{HEAD_REF.decode()}",
        "refs/heads/feature/other:refs/heads/feature/other",
        f"{HEAD_REF.decode()}:{HEAD_REF.decode()} refs/heads/main:refs/heads/main",
        f"{HEAD_REF.decode()}:refs/tags/v9",
        f"{HEAD_REF.decode()}:refs/pull/7/head",
        HEAD_REF.decode(),
    ],
)
def test_a_push_to_any_other_ref_is_refused_before_a_connection_is_opened(
    run: PullRequestRun, refspec: str
) -> None:
    run.edit("src/watchdog.c", "watchdog: kick every 100 ms\n")
    run.control.push_refspec = refspec
    before = host_refs(run.seeded)

    with pytest.raises(PublishError):
        run.publish()

    assert run.transport.calls == [], "no connection was opened"
    assert host_refs(run.seeded) == before, "nothing on the host moved"
    assert run.workspace.published() is None


def test_the_branch_is_never_forced_when_the_pull_request_head_moved_on(
    run: PullRequestRun,
) -> None:
    # Somebody pushed to the pull request after the run checked it out: c7 is not an
    # ancestor of what the run would push.
    with Repo(str(run.seeded.path)) as host:
        host.refs[HEAD_REF] = run.seeded.sha("c7").encode()
    run.edit("src/watchdog.c", "watchdog: kick every 100 ms\n")

    with pytest.raises(PublishError) as refused:
        run.publish()

    assert "never force-pushed" in refused.value.reason
    assert host_refs(run.seeded)[HEAD_REF] == run.seeded.sha("c7").encode()


def test_a_fork_pull_request_is_never_pushed_to_and_nothing_is_asked(
    seeded: SeededRepo, workspaces: RunWorkspaces
) -> None:
    run = PullRequestRun(seeded, workspaces, fork=True)
    try:
        run.edit("src/watchdog.c", "watchdog: kick every 100 ms\n")
        before = host_refs(seeded)

        with pytest.raises(PublishError) as refused:
            run.publish()

        assert refused.value.code == "fork_pull_request"
        assert "read-only" in refused.value.reason and f"#{PR}" in refused.value.reason
        assert "push" not in run.control.ops(), "the control plane was not asked"
        assert run.transport.calls == []
        assert host_refs(seeded) == before
        assert len(run.workspace.unpublished_checkpoints()) == 1, "the work is kept"
    finally:
        run.workspace.close()


def test_a_fork_pull_request_with_nothing_to_push_is_simply_reviewed(
    seeded: SeededRepo, workspaces: RunWorkspaces
) -> None:
    run = PullRequestRun(seeded, workspaces, fork=True)
    try:
        assert run.publish() is None
        assert run.transport.calls == []
    finally:
        run.workspace.close()


def test_check_refspec_allows_a_named_branch_only_for_a_pull_request_run() -> None:
    spec = f"{HEAD_REF.decode()}:{HEAD_REF.decode()}"

    assert check_refspec(spec, HEAD_BRANCH, pull_request=True) == HEAD_REF
    with pytest.raises(PublishError, match="run branch"):
        check_refspec(spec, HEAD_BRANCH)
    with pytest.raises(PublishError, match="force"):
        check_refspec(f"+{spec}", HEAD_BRANCH, pull_request=True)
    with pytest.raises(PublishError, match="not the run's branch"):
        check_refspec("refs/heads/main:refs/heads/main", HEAD_BRANCH, pull_request=True)
    with pytest.raises(PublishError, match="more than one"):
        check_refspec(f"{spec} {spec}", HEAD_BRANCH, pull_request=True)


def test_the_control_plane_refusal_of_a_fork_is_one_the_engine_knows() -> None:
    assert "fork_pull_request" in PUSH_REFUSALS


# --- the whole run ------------------------------------------------------------------------


def _engine(seeded: SeededRepo, workspaces: RunWorkspaces, **subject_options: Any):
    """An interpreter with a publisher, over a pull-request run that writes one file."""
    transport = CountingTransport()
    stage = writes("docs/watchdog.md")
    engine, control = interpreter(seeded, workspaces, DOC, transport, stage)
    control.subject = subject(**subject_options)
    return engine, control, transport, stage


def test_a_run_checks_out_the_head_pushes_one_commit_and_opens_no_pull_request(
    seeded: SeededRepo, workspaces: RunWorkspaces
) -> None:
    head = pull_head(seeded, on_branch=True)
    before = host_refs(seeded)
    engine, control, transport, stage = _engine(seeded, workspaces)

    asyncio.run(engine.execute(RUN))

    # The base commit the run recorded is the pull request's head, not the default branch's.
    based = [
        body.base_commit for body in control.bodies("checkpoint") if body.base_commit
    ]
    assert based == [head]
    assert stage.contexts[0].prompt.count(f"Pull request #{PR}:") == 1
    assert f"Head branch (checked out): {HEAD_BRANCH}" in stage.contexts[0].prompt

    after = host_refs(seeded)
    moved = {name for name in before | after if before.get(name) != after.get(name)}
    assert moved == {HEAD_REF}
    with Repo(str(seeded.path)) as host:
        pushed = host[after[HEAD_REF]]
        assert isinstance(pushed, Commit) and pushed.parents == [head.encode()]
    assert len(transport.calls) == 1

    assert "pull_request" not in control.ops(), "it opens no pull request of its own"
    finished = control.finished()
    assert finished is not None and finished.outcome == "review"
    assert f"pushed to pull request #{PR}: {PR_URL}" in finished.reason


def test_a_run_on_a_fork_pull_request_reads_it_and_fails_only_when_it_tries_to_push(
    seeded: SeededRepo, workspaces: RunWorkspaces
) -> None:
    head = pull_head(seeded, on_branch=False)
    before = host_refs(seeded)
    engine, control, transport, stage = _engine(seeded, workspaces, fork=True)

    asyncio.run(engine.execute(RUN))

    based = [
        body.base_commit for body in control.bodies("checkpoint") if body.base_commit
    ]
    assert based == [head], "the fork's head was checked out"
    assert "read-only" in stage.contexts[0].prompt
    finished = control.finished()
    assert finished is not None and finished.outcome == "failed"
    assert "fork" in finished.reason and "read-only" in finished.reason
    assert "push" not in control.ops() and transport.calls == []
    assert host_refs(seeded) == before
    assert (workspaces.path_of(RUN) / "tree" / "docs" / "watchdog.md").is_file()


def test_a_run_whose_pull_request_is_no_longer_mirrored_fails_before_any_tree_is_made(
    seeded: SeededRepo, workspaces: RunWorkspaces
) -> None:
    pull_head(seeded, on_branch=True)
    engine, control, transport, _ = _engine(seeded, workspaces, pull_request=False)

    asyncio.run(engine.execute(RUN))

    finished = control.finished()
    assert finished is not None and finished.outcome == "failed"
    assert "no longer mirrored" in finished.reason
    assert not workspaces.path_of(RUN).exists()
    assert transport.calls == []


def test_an_issue_run_is_unchanged_it_cuts_its_branch_and_opens_its_draft(
    seeded: SeededRepo, workspaces: RunWorkspaces
) -> None:
    transport = CountingTransport()
    stage = writes("docs/guide.md")
    engine, control = interpreter(seeded, workspaces, DOC, transport, stage)

    asyncio.run(engine.execute(RUN))

    assert f"refs/heads/{RUN_BRANCH}".encode() in host_refs(seeded)
    assert stage.contexts[0].prompt.count(f"Issue #{ISSUE}:") == 1
    assert "pull_request" in control.ops()
    finished = control.finished()
    assert finished is not None and "draft pull request #42 opened" in finished.reason


# --- the contract's models ----------------------------------------------------------------


def _started(**extra: Any) -> RunStarted:
    control = FakeControl(DOC, remote="/nowhere")
    control.subject = extra.pop("subject", None)
    return control.start(RUN, "engine-test")


def test_a_start_that_names_no_subject_is_an_issue_run() -> None:
    started = _started()

    assert started.subject is None
    assert not started.on_pull_request and started.pull_request is None


def test_a_start_names_the_pull_request_and_treats_an_unstated_fork_as_one() -> None:
    started = _started(subject=subject())

    assert started.on_pull_request
    assert started.pull_request == StartedPullRequest(
        number=PR,
        url=PR_URL,
        head_branch=HEAD_BRANCH,
        base_branch="main",
        head_repository=REPOSITORY,
        fork=False,
    )
    # A control plane that leaves ``fork`` out is not vouching for the branch.
    unstated = StartedPullRequest(
        number=PR, url=PR_URL, head_branch=HEAD_BRANCH, base_branch="main"
    )
    assert unstated.fork is True


def test_a_pull_request_run_whose_mirror_row_is_gone_is_still_a_pull_request_run() -> (
    None
):
    started = _started(subject=subject(pull_request=False))

    assert started.on_pull_request and started.pull_request is None


def test_the_prompt_names_the_pull_request_inside_the_untrusted_block() -> None:
    (node,) = [
        node
        for node in validate_workflow_document(DOC).document.nodes  # type: ignore[union-attr]
        if node.id == "fix-code"
    ]
    pull_request = StartedPullRequest(
        number=PR, url=PR_URL, head_branch=HEAD_BRANCH, base_branch="main", fork=False
    )

    prompt = render_prompt(
        node.config, PR, "Tighten the watchdog", None, (), pull_request
    )

    block = prompt[prompt.index("<") :]
    assert f"Pull request #{PR}: Tighten the watchdog" in block
    assert "Base branch: main" in block
    assert "Issue #" not in prompt and "read-only" not in prompt


_LEASE = QueueItemLease(id="q-1", claim_token="t-1")
_PIN = WorkflowPin(tag="fix-code", version=1)


def test_an_open_names_a_ticket_or_a_pull_request_never_both_or_neither() -> None:
    ticket = TicketReference(source="s-1", external_key="#482")
    pull_request = PullRequestReference(source="s-1", number=PR)
    common: dict[str, Any] = {
        "idempotency_key": "k-00000001",
        "repository": "r-1",
        "workflow": _PIN,
        "model": "coder-max",
    }

    on_pr = OpenRunRequest(**common, pull_request=pull_request, queue_item=_LEASE)
    body = on_pr.model_dump(by_alias=True, exclude_none=True)
    assert (
        body["pullRequest"] == {"source": "s-1", "number": PR} and "ticket" not in body
    )
    assert "pullRequest" not in OpenRunRequest(**common, ticket=ticket).model_dump(
        by_alias=True, exclude_none=True
    )

    with pytest.raises(ValueError, match="not both"):
        OpenRunRequest(
            **common, ticket=ticket, pull_request=pull_request, queue_item=_LEASE
        )
    with pytest.raises(ValueError, match="not both"):
        OpenRunRequest(**common)
    with pytest.raises(ValueError, match="queue item"):
        OpenRunRequest(**common, pull_request=pull_request)


def test_a_claim_answers_the_pull_request_to_open_the_run_on() -> None:
    claimed = QueueItemClaimed.model_validate(
        {
            "id": "q-1",
            "claimToken": "t-1",
            "expiresAt": "2026-12-06T12:00:00.000Z",
            "organizationId": WORKSPACE,
            "repository": "r-1",
            "issueNumber": PR,
            "issueTitle": "Tighten the watchdog",
            "subject": "pull_request",
            "workflow": {"tag": "fix-code", "version": 1},
            "playbookId": None,
            "ticket": None,
            "pullRequest": {"source": "s-1", "number": PR},
            "model": "coder-max",
        }
    )

    assert claimed.subject == "pull_request" and claimed.ticket is None
    assert claimed.pull_request is not None
    assert claimed.pull_request.reference() == PullRequestReference(
        source="s-1", number=PR
    )
