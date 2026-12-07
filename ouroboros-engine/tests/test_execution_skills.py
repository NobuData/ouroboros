"""Which copy of its skill a skill-mode stage runs (#2118, FQ.5).

The resolver over the real fixture repository, then the interpreter: the repository's own
SKILL.md wins and is reported by path and blob id, the workspace's registry copy is the
fallback, and a stage with neither runs no model.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest
from dulwich.objects import Blob
from dulwich.repo import Repo

from code_fixtures import SeededRepo, add_commit, build_repo
from execution_fakes import (
    RUN,
    Executors,
    FakeControl,
    Recording,
    chain,
    llm,
    never,
    term,
    trigger,
)
from ouroboros_engine.code.clones import CloneStore
from ouroboros_engine.control_plane.execution import StartedSkill
from ouroboros_engine.execution.interpreter import Interpreter
from ouroboros_engine.execution.registry import ExecutorRegistry
from ouroboros_engine.execution.skills import (
    SkillUnavailableError,
    resolve_skill,
    strip_frontmatter,
)
from ouroboros_engine.execution.workspace import RunWorkspaces
from stage_executor_fakes import Say, Script

MB = 1024 * 1024

CLAUDE_SKILL = b"---\nname: implement\ndescription: Ours.\n---\n\n# Implement\n\nThe repository's procedure.\n"
GITHUB_SKILL = b"---\nname: implement\n---\n\n# Implement (github)\n"
REGISTRY = [StartedSkill(slug="implement", version=4, body="# Implement\n\nShipped.\n")]


@pytest.fixture
def seeded(tmp_path: Path) -> SeededRepo:
    """The fixture repository."""
    return build_repo(tmp_path / "remote" / "helios-firmware.git")


def _at(seeded: SeededRepo, changes: dict[str, bytes]) -> tuple[Repo, str]:
    """A commit carrying ``changes``, and the repository to read it from."""
    commit = add_commit(seeded, "Add skills", "2026-09-01", changes)
    return Repo(str(seeded.path)), commit


# --- the resolver ---------------------------------------------------------------------------


def test_the_repositorys_claude_skill_wins_and_is_named_by_path_and_blob(
    seeded: SeededRepo,
) -> None:
    repo, commit = _at(
        seeded,
        {
            ".claude/skills/implement/SKILL.md": CLAUDE_SKILL,
            ".github/skills/implement/SKILL.md": GITHUB_SKILL,
        },
    )

    skill = resolve_skill(repo, commit, "implement", REGISTRY)

    assert skill.source == "repository"
    assert skill.path == ".claude/skills/implement/SKILL.md"
    assert skill.blob == Blob.from_string(CLAUDE_SKILL).id.decode()
    assert skill.body == "# Implement\n\nThe repository's procedure.\n"
    assert skill.provenance().model_dump(by_alias=True, exclude_none=True) == {
        "slug": "implement",
        "source": "repository",
        "path": ".claude/skills/implement/SKILL.md",
        "blob": skill.blob,
    }


def test_a_github_skill_is_used_when_there_is_no_claude_one(seeded: SeededRepo) -> None:
    repo, commit = _at(seeded, {".github/skills/implement/SKILL.md": GITHUB_SKILL})

    skill = resolve_skill(repo, commit, "implement", REGISTRY)

    assert skill.path == ".github/skills/implement/SKILL.md"
    assert skill.body == "# Implement (github)\n"


def test_the_registry_copy_runs_when_the_repository_has_none(
    seeded: SeededRepo,
) -> None:
    repo = Repo(str(seeded.path))

    skill = resolve_skill(repo, seeded.sha("c7"), "implement", REGISTRY)

    assert (skill.source, skill.version, skill.path, skill.blob) == (
        "registry",
        4,
        None,
        None,
    )
    assert skill.provenance().model_dump(exclude_none=True) == {
        "slug": "implement",
        "source": "registry",
        "version": 4,
    }


def test_a_skill_nobody_has_is_unavailable(seeded: SeededRepo) -> None:
    with pytest.raises(SkillUnavailableError, match="code-review"):
        resolve_skill(Repo(str(seeded.path)), seeded.sha("c7"), "code-review", REGISTRY)


@pytest.mark.parametrize("slug", ["../implement", "Implement", "a/b", "", "-x"])
def test_a_slug_that_could_name_another_path_is_refused(
    seeded: SeededRepo, slug: str
) -> None:
    with pytest.raises(SkillUnavailableError, match="not a skill slug"):
        resolve_skill(Repo(str(seeded.path)), seeded.sha("c7"), slug, REGISTRY)


def test_frontmatter_is_stripped_and_a_bare_body_is_kept() -> None:
    assert strip_frontmatter("---\nname: x\n---\n\n# Body\n") == "# Body\n"
    assert strip_frontmatter("---\r\nname: x\r\n---\r\n# Body\r\n") == "# Body\n"
    assert strip_frontmatter("# Body\n") == "# Body\n"


# --- the interpreter ------------------------------------------------------------------------


class Bench:
    """One interpreter over a fake control plane and the fixture repository."""

    def __init__(self, tmp_path: Path, seeded: SeededRepo, doc: dict[str, Any]) -> None:
        """Build it over ``doc``, with one native executor that says it is done."""
        clones = CloneStore(tmp_path / "clones", allow_local=True)
        workspaces = RunWorkspaces(
            tmp_path / "runs", clones, max_bytes=64 * MB, disk_free=lambda _p: 1024 * MB
        )
        self.control = FakeControl(doc, remote=str(seeded.path))
        self.executor = Recording(Script([Say("Done.")]))
        registry = ExecutorRegistry()
        registry.register("native", Executors(self.executor))
        self.interpreter = Interpreter(
            self.control,
            clones,
            workspaces,
            registry,
            worker="engine-test",
            heartbeat_seconds=5,
            sleep=never,
            poll_sleep=never,
        )

    def run(self) -> FakeControl:
        """Execute the run to its end."""
        asyncio.run(self.interpreter.execute(RUN))
        return self.control


SKILLED = chain(
    trigger(), llm("implement", skill="implement"), term("done", "back_to_queue")
)


def _active(control: FakeControl) -> Any:
    """The first ``active`` transition's body."""
    return next(b for b in control.bodies("transition") if b.status == "active")


def test_a_skill_mode_stage_runs_the_repositorys_copy_and_reports_it(
    tmp_path: Path, seeded: SeededRepo
) -> None:
    add_commit(
        seeded,
        "Add skill",
        "2026-09-01",
        {".claude/skills/implement/SKILL.md": CLAUDE_SKILL},
    )
    bench = Bench(tmp_path, seeded, SKILLED)
    bench.control.skills = [{"slug": "implement", "version": 4, "body": "Shipped."}]

    control = bench.run()

    prompt = bench.executor.contexts[0].prompt
    assert prompt.startswith('<skill name="implement">\n# Implement')
    assert "The repository's procedure." in prompt
    assert "Shipped." not in prompt
    assert prompt.index("</skill>") < prompt.index("Do the implement stage.")
    skill = _active(control).skill
    assert (skill.source, skill.path) == (
        "repository",
        ".claude/skills/implement/SKILL.md",
    )
    assert skill.blob == Blob.from_string(CLAUDE_SKILL).id.decode()


def test_a_skill_mode_stage_falls_back_to_the_registry_copy(
    tmp_path: Path, seeded: SeededRepo
) -> None:
    bench = Bench(tmp_path, seeded, SKILLED)
    bench.control.skills = [{"slug": "implement", "version": 4, "body": "Shipped."}]

    control = bench.run()

    assert bench.executor.contexts[0].prompt.startswith(
        '<skill name="implement">\nShipped.\n</skill>'
    )
    skill = _active(control).skill
    assert (skill.source, skill.version) == ("registry", 4)


def test_a_stage_whose_skill_nobody_has_runs_no_model_and_fails(
    tmp_path: Path, seeded: SeededRepo
) -> None:
    bench = Bench(tmp_path, seeded, SKILLED)

    control = bench.run()

    assert bench.executor.contexts == []
    assert _active(control).skill is None
    assert ("implement", "failed", 1) in control.transitions()
    assert control.bodies("finish")[-1].outcome == "failed"


def test_a_prompt_mode_stage_reports_no_skill(
    tmp_path: Path, seeded: SeededRepo
) -> None:
    doc = chain(trigger(), llm("implement"), term("done", "back_to_queue"))
    bench = Bench(tmp_path, seeded, doc)

    control = bench.run()

    assert _active(control).skill is None
    assert not bench.executor.contexts[0].prompt.startswith("<skill")
