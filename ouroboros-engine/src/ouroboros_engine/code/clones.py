"""The clone cache — bare mirrors of the workspace's repositories, kept with the engine.

One clone per **workspace and repository**, at
``OURO_ENGINE_CLONE_DIR/<workspace id>/<owner>__<name>.git``: two workspaces that both
enable ``acme/helios-firmware`` read through their own credential into their own clone, so one
workspace's access never answers for another's.

* **Bare.** A clone has no working tree. Nothing checks out, nothing edits; an operation reads
  objects (:class:`~ouroboros_engine.code.repo.ReadOnlyRepo`).
* **Fetched, never pushed.** This module is the only one that writes into a clone — the objects
  and the ``refs/heads/*`` / ``refs/tags/*`` a fetch brings — and it writes nothing anywhere
  else. No remote is configured in the clone and no credential is written to it: the token
  ``ouroboros-rest`` sends with a call is used for that call's fetch and dropped.
* **Refreshed when stale.** A clone fetched within ``OURO_ENGINE_CLONE_REFRESH_SECONDS`` is
  read as it is; an older one is fetched first; a ref the clone does not have yet forces one
  fetch. When a refresh fails and a clone exists, the clone is read as it was — every answer
  names the commit it was read at, so a stale read is still an exact one.
* **Serialised.** One fetch at a time per clone, across threads (a lock) and processes (an
  advisory lock file beside it).

Only ``https://`` remotes are accepted by the route; tests open a store with
``allow_local=True`` to read fixture repositories from a path.
"""

import fcntl
import re
import shutil
import threading
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from dulwich.client import (
    FetchPackResult,
    GitClient,
    HttpGitClient,
    HTTPProxyUnauthorized,
    HTTPUnauthorized,
    get_transport_and_path,
)
from dulwich.repo import Repo

from ouroboros_engine.code.git_tls import git_tls_config
from ouroboros_engine.code.repo import ReadOnlyRepo

#: ``owner/name`` — GitHub's alphabet, the locator's too.
SLUG_PATTERN = r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"

#: A workspace id — ``ouroboros-rest``'s organization id, the directory a workspace's clones
#: live under. A safe path segment: letters, digits, ``_`` and ``-``, and never ``.``/``..``.
WORKSPACE_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"

#: The user name GitHub expects beside a token over HTTPS.
TOKEN_USERNAME = "x-access-token"  # noqa: S105 — a fixed user name, not a secret

#: The file whose mtime is the clone's last successful fetch.
FETCHED_STAMP = "OURO_FETCHED"

_SLUG = re.compile(SLUG_PATTERN)
_WORKSPACE = re.compile(WORKSPACE_PATTERN)
_MIRRORED = (b"refs/heads/", b"refs/tags/")

#: A pull request's head, as a git host advertises it: ``refs/pull/<n>/head``. The one kind of
#: ref outside branches and tags a clone ever fetches, and only when named (FQ.1, #2114).
PULL_HEAD_REF = re.compile(rb"^refs/pull/[1-9][0-9]{0,9}/head$")


def pull_head_ref(number: int) -> bytes:
    """The ref a git host keeps a pull request's head commit under.

    It names the head whether the pull request's branch lives in the repository or in a fork,
    which is why a run about a pull request reads it rather than the head branch.

    Args:
        number: The pull request's number.

    Returns:
        ``refs/pull/<number>/head``.

    Raises:
        ValueError: The number is not a positive integer a host could have assigned.
    """
    ref = f"refs/pull/{number}/head".encode()
    if not PULL_HEAD_REF.fullmatch(ref):
        raise ValueError("a pull request number is a positive integer")
    return ref


class CloneError(RuntimeError):
    """A clone could not be made or refreshed."""


class RemoteAuthError(CloneError):
    """The remote refused the credential (``401``/``403``)."""


class RemoteUnreachableError(CloneError):
    """The remote could not be read — a network failure, a ``404``, a protocol error."""


class RemoteRefusedError(CloneError):
    """The remote is not one this store reads from (not ``https://``, or carries userinfo)."""


@dataclass(frozen=True)
class RepositoryRef:
    """Which repository, for which workspace, from where, with what.

    Attributes:
        workspace: The workspace's uuid — the clone's directory.
        slug: ``owner/name``.
        remote: The fetch URL — ``https://github.com/owner/name.git``.
        token: The credential for this call, or ``None`` for a public remote. Never stored.
    """

    workspace: str
    slug: str
    remote: str
    token: str | None = None

    def __repr__(self) -> str:
        """A representation that never prints the token.

        Returns:
            The ref without its credential.
        """
        held = "set" if self.token else "none"
        return (
            f"RepositoryRef({self.workspace}, {self.slug}, {self.remote}, token={held})"
        )


@dataclass(frozen=True)
class OpenedClone:
    """A clone ready to read.

    Attributes:
        repo: The read-only view.
        fetched_at: Unix seconds of the last successful fetch.
        stale: ``True`` when a refresh was due and failed, so the clone was read as it was.
        fetched: ``True`` when this open fetched — a ref still missing will not appear by
            fetching again.
    """

    repo: ReadOnlyRepo
    fetched_at: float
    stale: bool
    fetched: bool


class CloneStore:
    """Bare clones under one root directory."""

    def __init__(
        self,
        root: Path,
        *,
        refresh_seconds: float = 300.0,
        timeout_seconds: float = 120.0,
        allow_local: bool = False,
        ca_file: Path | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        """Configure the store. Nothing is created until a clone is first opened.

        Args:
            root: ``OURO_ENGINE_CLONE_DIR``.
            refresh_seconds: How long a fetch stays fresh.
            timeout_seconds: The socket timeout of one fetch.
            allow_local: Accept a filesystem path as a remote — tests only.
            ca_file: ``OURO_ENGINE_GIT_CA_FILE`` — a private CA bundle every ``https://``
                fetch verifies against, or ``None`` for the system's trust store.
            clock: The time source, for freshness.
        """
        self.root = root
        self.refresh_seconds = refresh_seconds
        self.timeout_seconds = timeout_seconds
        self.allow_local = allow_local
        self.ca_file = ca_file
        self._clock = clock
        self._locks: dict[Path, threading.Lock] = {}
        self._locks_guard = threading.Lock()

    def path_of(self, repository: RepositoryRef) -> Path:
        """Where a repository's clone lives.

        Args:
            repository: The repository.

        Returns:
            ``root/<workspace>/<owner>__<name>.git``.

        Raises:
            RemoteRefusedError: The workspace or slug is malformed.
        """
        if not _WORKSPACE.fullmatch(repository.workspace):
            raise RemoteRefusedError("the workspace must be an organization id")
        if not _SLUG.fullmatch(repository.slug) or ".." in repository.slug:
            raise RemoteRefusedError("the repository must be owner/name")
        owner, name = repository.slug.split("/")
        return self.root / repository.workspace / f"{owner}__{name}.git"

    def open(
        self,
        repository: RepositoryRef,
        *,
        force: bool = False,
        extra_refs: Sequence[bytes] = (),
    ) -> OpenedClone:
        """A clone to read, made or refreshed first when it needs to be.

        Args:
            repository: The repository and this call's credential.
            force: Fetch even when the clone is fresh — a ref it did not have was asked for.
            extra_refs: Pull-request heads (``refs/pull/<n>/head``) to fetch and keep beside
                the branches and tags, when the remote advertises them. Anything else is
                refused: a clone mirrors branches and tags, and a named pull request's head.

        Raises:
            ValueError: ``extra_refs`` names something that is not a pull request's head.

        Returns:
            The opened clone.

        Raises:
            RemoteRefusedError: The remote is not an accepted URL.
            RemoteAuthError: The first fetch was refused the credential.
            RemoteUnreachableError: The first fetch failed otherwise.
        """
        self._check_remote(repository.remote)
        extra = tuple(extra_refs)
        if any(not PULL_HEAD_REF.fullmatch(ref) for ref in extra):
            raise ValueError("only a pull request's head ref may be fetched by name")
        path = self.path_of(repository)
        with self._locked(path):
            if not (path / FETCHED_STAMP).exists():
                self._first_clone(repository, path, extra)
                return OpenedClone(
                    ReadOnlyRepo(Repo(str(path))), self._stamp(path), False, True
                )
            fetched_at = self._stamp(path)
            stale = fetched = False
            if force or self._clock() - fetched_at >= self.refresh_seconds:
                try:
                    self._fetch_into(repository, path, extra)
                    fetched_at = self._stamp(path)
                    fetched = True
                except CloneError:
                    stale = True
            return OpenedClone(
                ReadOnlyRepo(Repo(str(path))), fetched_at, stale, fetched
            )

    def _first_clone(
        self, repository: RepositoryRef, path: Path, extra_refs: tuple[bytes, ...] = ()
    ) -> None:
        """Make a clone, removing what was made when the fetch fails.

        Args:
            repository: The repository.
            path: Where it goes.
            extra_refs: Pull-request heads to fetch beside the branches and tags.

        Raises:
            CloneError: The fetch failed; nothing is left behind.
        """
        if path.exists():
            shutil.rmtree(path)  # a clone whose first fetch never finished
        path.parent.mkdir(parents=True, exist_ok=True)
        Repo.init_bare(str(path), mkdir=True)
        try:
            self._fetch_into(repository, path, extra_refs)
        except BaseException:
            shutil.rmtree(path, ignore_errors=True)
            raise

    def _fetch_into(
        self, repository: RepositoryRef, path: Path, extra_refs: tuple[bytes, ...] = ()
    ) -> None:
        """Fetch branches and tags and mirror them into the clone's refs.

        Args:
            repository: The repository and its credential.
            path: The clone.
            extra_refs: Pull-request heads to fetch and keep too, where advertised.

        Raises:
            RemoteAuthError: The credential was refused.
            RemoteUnreachableError: Anything else went wrong on the way.
        """
        with Repo(str(path)) as repo:
            client, remote_path = self._client(repository)
            try:
                result: FetchPackResult = client.fetch(
                    remote_path,
                    repo,
                    determine_wants=lambda refs, depth=None: _wanted(
                        refs, depth, extra_refs
                    ),
                )
            except (HTTPUnauthorized, HTTPProxyUnauthorized) as error:
                raise RemoteAuthError("the remote refused the credential") from error
            except Exception as error:
                if _status_of(error) in {401, 403}:
                    raise RemoteAuthError(
                        "the remote refused the credential"
                    ) from error
                raise RemoteUnreachableError("the remote could not be read") from error
            _mirror_refs(repo, result.refs, result.symrefs, extra_refs)
        (path / FETCHED_STAMP).write_text(f"{self._clock():.0f}\n", encoding="ascii")

    def _client(self, repository: RepositoryRef) -> tuple[GitClient, str]:
        """The transport for a remote.

        Args:
            repository: The repository and its credential.

        Returns:
            The client and the path to fetch from it.
        """
        if repository.remote.startswith("https://"):
            parts = urlsplit(repository.remote)
            client = HttpGitClient(
                f"https://{parts.netloc}",
                config=git_tls_config(self.ca_file),
                username=TOKEN_USERNAME if repository.token else None,
                password=repository.token,
                timeout=self.timeout_seconds,
                quiet=True,
            )
            return client, parts.path
        return get_transport_and_path(repository.remote, quiet=True)

    def _check_remote(self, remote: str) -> None:
        """Refuse a remote this store does not read from.

        Args:
            remote: The fetch URL.

        Raises:
            RemoteRefusedError: Not ``https://`` (or, with ``allow_local``, an existing local
                path), or credentials written into the URL.
        """
        if remote.startswith("https://"):
            parts = urlsplit(remote)
            if parts.username or parts.password or not parts.hostname:
                raise RemoteRefusedError("the remote must be https://host/owner/name")
            return
        if self.allow_local and Path(remote).is_dir():
            return
        raise RemoteRefusedError("the remote must be https://host/owner/name")

    def _stamp(self, path: Path) -> float:
        """When the clone was last fetched.

        Args:
            path: The clone.

        Returns:
            Unix seconds; ``0`` when it never was.
        """
        try:
            return float((path / FETCHED_STAMP).read_text(encoding="ascii").strip())
        except (OSError, ValueError):
            return 0.0

    @contextmanager
    def _locked(self, path: Path) -> Iterator[None]:
        """Hold the clone's lock — in this process, and across processes.

        Args:
            path: The clone.

        Yields:
            Nothing; the lock is held for the ``with`` body.
        """
        with self._locks_guard:
            lock = self._locks.setdefault(path, threading.Lock())
        with lock:
            path.parent.mkdir(parents=True, exist_ok=True)
            lock_file = path.parent / f"{path.name}.lock"
            with lock_file.open("a") as handle:
                fcntl.flock(handle, fcntl.LOCK_EX)
                try:
                    yield
                finally:
                    fcntl.flock(handle, fcntl.LOCK_UN)


def _wanted(
    refs: Mapping[bytes, bytes],
    depth: int | None = None,
    extra_refs: Sequence[bytes] = (),
) -> list[bytes]:
    """Which advertised objects to fetch: branch and tag tips, and any named extra ref.

    Args:
        refs: What the remote advertised.
        depth: Unused — clones are never shallow.
        extra_refs: Pull-request heads asked for by name.

    Returns:
        The ids of every branch and tag, and of each named extra ref the remote advertises
        (every other ``refs/pull/*`` and the like is left on the remote).
    """
    del depth
    return sorted(
        {
            sha
            for name, sha in refs.items()
            if (name.startswith(_MIRRORED) or name in extra_refs)
            and not name.endswith(b"^{}")
            and sha
        }
    )


def _mirror_refs(
    repo: Repo,
    advertised: Mapping[bytes, bytes],
    symrefs: Mapping[bytes, bytes],
    extra_refs: Sequence[bytes] = (),
) -> None:
    """Make the clone's branches and tags the remote's, and record any named extra ref.

    A named pull-request head is written under its own name and never pruned here: pruning
    follows what a fetch *asked* for, and a later fetch that names no pull request did not ask.

    Args:
        repo: The clone.
        advertised: The remote's refs, as fetched.
        symrefs: The remote's symbolic refs — ``HEAD`` among them.
        extra_refs: Pull-request heads asked for by name.
    """
    for name in extra_refs:
        sha = advertised.get(name)
        if sha:
            repo.refs[name] = sha
    wanted = {
        name: sha
        for name, sha in advertised.items()
        if name.startswith(_MIRRORED) and not name.endswith(b"^{}") and sha
    }
    for name in list(repo.refs.keys()):
        if name.startswith(_MIRRORED) and name not in wanted:
            del repo.refs[name]
    for name, sha in wanted.items():
        repo.refs[name] = sha
    head = symrefs.get(b"HEAD")
    if head is not None and head in wanted:
        repo.refs.set_symbolic_ref(b"HEAD", head)


def _status_of(error: BaseException) -> int | None:
    """The HTTP status a dulwich protocol error reports in its message, if any.

    Args:
        error: What the fetch raised.

    Returns:
        The status, or ``None``.
    """
    match = re.search(r"\b(4\d\d|5\d\d)\b", str(error))
    return int(match.group(1)) if match else None
