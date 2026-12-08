"""Which copy of its skill a skill-mode stage runs (#2118, FQ.5).

A workflow's ``llm`` stage in ``skill`` mode names a skill by slug (``config.skill``) instead
of carrying the procedure in its prompt. At run time the skill resolves, in order, to:

1. the bound repository's own ``.claude/skills/<slug>/SKILL.md``;
2. its ``.github/skills/<slug>/SKILL.md``;
3. the workspace's published Knowledge copy, which the run-start answer carries
   (:attr:`RunStarted.skills`).

The repository is read **at the run's base commit** — the commit the run checked out — not
from the working tree, so an agent that edits a SKILL.md during the run cannot change which
procedure its own later attempts follow. A run about a pull request reads the repository's
**default branch** instead of the pull request's head: the head is its author's, a fork's
included, and a SKILL.md they add or edit there must never become a trusted instruction for the
run reviewing or fixing their own pull request (#2145). The copy that runs is reported on the stage's
``active`` transition: a repository copy by its path and git blob id, a registry copy by its
version (``run_stages.skill_*``, V163).

Full discovery and import of a repository's skills into the registry is EY.1 (#1692); this
module only reads the one file a stage names.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from dulwich.errors import NotTreeError
from dulwich.object_store import tree_lookup_path
from dulwich.objects import Blob, Commit
from dulwich.repo import Repo

from ouroboros_engine.control_plane.execution import StartedSkill
from ouroboros_engine.control_plane.ingest import StageSkill
from ouroboros_engine.execution.skill_preamble import skill_preamble

#: Where a repository keeps its skills, in the order they win.
SKILL_ROOTS: tuple[str, ...] = (".claude/skills", ".github/skills")

#: A skill slug — the shape of ``skills.slug``. Also what keeps a slug from naming a path
#: outside its skill directory.
_SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")

#: A SKILL.md's leading YAML frontmatter, fenced by ``---`` lines.
_FRONTMATTER = re.compile(r"\A---\n.*?\n---\n\n?", re.DOTALL)


class SkillUnavailableError(LookupError):
    """A skill-mode stage names a skill neither the repository nor the workspace has."""


@dataclass(frozen=True)
class ResolvedSkill:
    """The procedure a skill-mode stage runs, and where it came from.

    Attributes:
        slug: The skill the stage names.
        source: ``repository`` or ``registry``.
        body: The markdown the stage follows, without frontmatter.
        path: ``repository``: the SKILL.md path in the commit.
        blob: ``repository``: its git blob id.
        version: ``registry``: the published version.
    """

    slug: str
    source: Literal["repository", "registry"]
    body: str
    path: str | None = None
    blob: str | None = None
    version: int | None = None

    def provenance(self) -> StageSkill:
        """What the stage's ``active`` transition records.

        Returns:
            The provenance, carrying only the fields its source names.
        """
        if self.source == "repository":
            return StageSkill(
                slug=self.slug, source="repository", path=self.path, blob=self.blob
            )
        return StageSkill(slug=self.slug, source="registry", version=self.version)

    def apply(self, prompt: str) -> str:
        """Put the engine's preamble and the skill before the stage's prompt.

        Args:
            prompt: The rendered prompt — the stage's template and its untrusted data.

        Returns:
            The engine's preamble (:func:`~.skill_preamble.skill_preamble`, #2157), the skill,
            delimited, then the prompt. The preamble comes first so the skill is read knowing
            what the stage can do; the skill is the workspace's or the repository's own
            instruction, so it precedes the untrusted block rather than sitting inside it.
        """
        return (
            f"{skill_preamble()}\n\n"
            f'<skill name="{self.slug}">\n{self.body.strip()}\n</skill>\n\n{prompt}'
        )


def strip_frontmatter(text: str) -> str:
    """A SKILL.md's markdown without its leading frontmatter.

    Args:
        text: The whole file.

    Returns:
        Everything after the closing ``---`` line (and one blank line), or the text as it
        was when it opens with no frontmatter.
    """
    normalised = text.replace("\r\n", "\n")
    return _FRONTMATTER.sub("", normalised, count=1)


def _repository_copy(repo: Repo, commit: str, slug: str) -> ResolvedSkill | None:
    """The repository's own copy of a skill at a commit.

    Args:
        repo: The run's repository.
        commit: The 40-hex commit to read.
        slug: A validated skill slug.

    Returns:
        The first SKILL.md under :data:`SKILL_ROOTS` that is a file, or ``None``.
    """
    found = repo[commit.encode("ascii")]
    if not isinstance(found, Commit):
        return None
    for root in SKILL_ROOTS:
        path = f"{root}/{slug}/SKILL.md"
        try:
            _, blob_id = tree_lookup_path(
                repo.object_store.__getitem__, found.tree, path.encode()
            )
        except (KeyError, NotTreeError):
            continue
        blob = repo[blob_id]
        if not isinstance(blob, Blob):
            continue
        text = blob.as_raw_string().decode("utf-8", errors="replace")
        return ResolvedSkill(
            slug=slug,
            source="repository",
            body=strip_frontmatter(text),
            path=path,
            blob=blob_id.decode("ascii"),
        )
    return None


def resolve_skill(
    repo: Repo, commit: str, slug: str, registry: Sequence[StartedSkill]
) -> ResolvedSkill:
    """The copy of a skill a stage runs: the repository's own, else the workspace's.

    Args:
        repo: The run's repository.
        commit: The commit to read: the run's base commit, or the default branch's for a run
            about a pull request — never the pull request's head.
        slug: The skill the stage names.
        registry: The workspace's published copies, from the run-start answer.

    Returns:
        The resolved skill.

    Raises:
        SkillUnavailableError: The slug is not a skill slug, or neither the repository nor
            the workspace has the skill.
    """
    if not _SLUG.fullmatch(slug) or len(slug) > 128:
        raise SkillUnavailableError(f"`{slug}` is not a skill slug")
    own = _repository_copy(repo, commit, slug)
    if own is not None:
        return own
    for skill in registry:
        if skill.slug == slug:
            return ResolvedSkill(
                slug=slug, source="registry", body=skill.body, version=skill.version
            )
    raise SkillUnavailableError(
        f"the skill `{slug}` is in neither the repository "
        f"({' or '.join(f'{root}/{slug}/SKILL.md' for root in SKILL_ROOTS)}) "
        "nor the workspace's Knowledge registry as a published, enabled skill"
    )
