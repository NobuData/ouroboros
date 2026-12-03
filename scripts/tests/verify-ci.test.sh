#!/usr/bin/env sh
#
# verify-ci.test.sh — integration tests for scripts/verify-ci.sh.
#
# The script is run against synthetic repository trees rather than this checkout, so the
# tests pin the contract independently of the files that currently satisfy it: the
# fixture is a minimal .github/ that passes every check, and each case copies it, breaks
# exactly one thing, and asserts that the matching check — and the run — fails.
#
# No GitHub and no runner are involved, because the script under test starts nothing.
#
# Usage:
#   scripts/tests/verify-ci.test.sh   # or scripts/run-tests.sh for the suite
#
# Exit status: 0 all assertions passed / 1 at least one failed.

set -u

unset CDPATH
TEST_DIR=$(cd -- "$(dirname -- "$0")" && pwd)
SCRIPTS_DIR=$(dirname -- "$TEST_DIR")
VERIFY="$SCRIPTS_DIR/verify-ci.sh"

. "$SCRIPTS_DIR/lib/checks.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM

# A GitHub Actions expression, held in a variable so a mutation below can write one into
# a file without the test's own shell trying to expand it.
EXPR='${{ inputs.module }}'

# make_fixture DIR — write a .github/ tree, and the two documents it is cross-checked
# against, that satisfy every check.
make_fixture() {
  fixture=$1
  mkdir -p "$fixture/.github/workflows" \
    "$fixture/.github/actions/node-module" \
    "$fixture/.github/actions/scaffold-gate" \
    "$fixture/docs" \
    "$fixture/scripts"

  # The two TypeScript modules run the same shared pipeline over different directories.
  #
  # ouroboros-rest watches the data tier as well, since issue #37: its integration harness
  # starts a PostgreSQL and applies ouroboros-db's Flyway project to it, so a migration is
  # one of that module's test inputs — and its unit suite compares the harness's image pins
  # against docker-compose.yml. It watches schemas/ since #133, for the reason engine.yml
  # below does, and ouroboros-engine/openapi.yaml since #146, because its engine stub validates
  # every exchange against that document, and docs/mockups/05-workflow-code.html since #178, because
  # its Loop Checks suite reads the mockup's rows. ouroboros-ui watches two of the DSL's fixture
  # directories since #177, because its code editor suites read the symbol table and the
  # printer's golden files; the valid fixtures since #148, because its canvas suites open the
  # committed standard-fix; and since #151 the schema, the invalid fixtures, the parity file and
  # the workflows seed, because the canvas's edit rules are replayed against the parity contract
  # and a scripted docs-loop build is held to the schema. Held in a
  # variable because the two workflows are otherwise identical, and the shared template is what
  # makes that visible.
  for module in ui rest; do
    module_inputs='
      - "schemas/workflow-dsl/fixtures/code-symbols/**"
      - "schemas/workflow-dsl/fixtures/code/**"
      - "schemas/workflow-dsl/v1.json"
      - "schemas/workflow-dsl/fixtures/valid/**"
      - "schemas/workflow-dsl/fixtures/invalid/**"
      - "schemas/workflow-dsl/fixtures/expected.json"
      - "ouroboros-db/migrations/R__dev_seed_workflows.sql"'
    if [ "$module" = rest ]; then
      module_inputs='
      - "ouroboros-db/migrations/**"
      - "ouroboros-db/flyway.toml"
      - "ouroboros-db/run.sh"
      - "schemas/workflow-dsl/**"
      - "schemas/plan/**"
      - "schemas/runner-protocol/**"
      - "schemas/hil-results/**"
      - "schemas/triage/**"
      - "schemas/synthesize-findings/**"
      - "ouroboros-engine/openapi.yaml"
      - "docs/mockups/05-workflow-code.html"
      - "docker-compose.yml"'
    fi

    cat > "$fixture/.github/workflows/$module.yml" <<YAML
name: ouroboros-$module · ci

on:
  pull_request:
    branches: [main]
    paths:
      - "ouroboros-$module/**"$module_inputs
      - ".github/actions/node-module/**"
      - ".github/actions/scaffold-gate/**"
      - ".github/workflows/$module.yml"
      - "package.json"
      - "yarn.lock"
      - "turbo.json"
      - ".yarnrc.yml"
  push:
    branches: [main]
    paths:
      - "ouroboros-$module/**"$module_inputs
      - ".github/actions/node-module/**"
      - ".github/actions/scaffold-gate/**"
      - ".github/workflows/$module.yml"
      - "package.json"
      - "yarn.lock"
      - "turbo.json"
      - ".yarnrc.yml"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-$module-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  ci:
    name: ci/$module
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: ./.github/actions/node-module
        with:
          module: ouroboros-$module
          scaffolded-by: "#0"

  publish:
    name: publish/$module
    runs-on: ubuntu-latest
    needs: ci
    env:
      REGISTRY: ghcr.io/nobudata
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4

      - uses: docker/setup-buildx-action@v3

      - name: Build the image
        uses: docker/build-push-action@v6
        with:
          context: .
          file: ouroboros-$module/Dockerfile
          push: false

      - name: Name the short commit
        id: commit
        run: echo "short=\${GITHUB_SHA::7}" >> "\$GITHUB_OUTPUT"

      - name: Log in to registry
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: \${{ github.actor }}
          password: \${{ github.token }}

      - name: Push the image
        if: github.event_name != 'pull_request'
        uses: docker/build-push-action@v6
        with:
          context: .
          file: ouroboros-$module/Dockerfile
          push: true
          tags: |
            \${{ env.REGISTRY }}/ouroboros-$module:latest
            \${{ env.REGISTRY }}/ouroboros-$module:\${{ steps.commit.outputs.short }}
            \${{ env.REGISTRY }}/ouroboros-$module:\${{ github.sha }}
YAML

    # The image each of those jobs publishes. Only its presence is this script's
    # business — what is inside it is the module's own container test's.
    mkdir -p "$fixture/ouroboros-$module"
    printf 'FROM node:24-alpine\n' > "$fixture/ouroboros-$module/Dockerfile"
  done

  cat > "$fixture/.github/workflows/engine.yml" <<'YAML'
name: ouroboros-engine · ci

on:
  pull_request:
    branches: [main]
    paths:
      - "ouroboros-engine/**"
      - "schemas/workflow-dsl/**"
      - "schemas/plan/**"
      - ".github/actions/scaffold-gate/**"
      - ".github/workflows/engine.yml"
  push:
    branches: [main]
    paths:
      - "ouroboros-engine/**"
      - "schemas/workflow-dsl/**"
      - "schemas/plan/**"
      - ".github/actions/scaffold-gate/**"
      - ".github/workflows/engine.yml"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-engine-${{ github.ref }}
  cancel-in-progress: true

env:
  PYTHON_VERSION: "3.12"

jobs:
  ci:
    name: ci/engine
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Detect the scaffold
        id: gate
        uses: ./.github/actions/scaffold-gate
        with:
          module: ouroboros-engine
          manifest: pyproject.toml
          scaffolded-by: "#0"

      - name: Install uv
        if: steps.gate.outputs.scaffolded == 'true'
        uses: astral-sh/setup-uv@v9
        with:
          python-version: ${{ env.PYTHON_VERSION }}

      - name: Install dependencies
        if: steps.gate.outputs.scaffolded == 'true'
        shell: bash
        working-directory: ouroboros-engine
        run: uv sync --locked

      - name: Lint
        if: steps.gate.outputs.scaffolded == 'true'
        shell: bash
        working-directory: ouroboros-engine
        run: uv run ruff check .

      - name: Format
        if: steps.gate.outputs.scaffolded == 'true'
        shell: bash
        working-directory: ouroboros-engine
        run: uv run ruff format --check .

      - name: Test
        if: steps.gate.outputs.scaffolded == 'true'
        shell: bash
        working-directory: ouroboros-engine
        run: uv run pytest

  publish:
    name: publish/engine
    runs-on: ubuntu-latest
    needs: ci
    env:
      REGISTRY: ghcr.io/nobudata
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4

      - uses: docker/setup-buildx-action@v3

      - name: Build the image
        uses: docker/build-push-action@v6
        with:
          context: ouroboros-engine
          file: ouroboros-engine/Dockerfile
          push: false

      - name: Name the short commit
        id: commit
        run: echo "short=${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"

      - name: Log in to registry
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ github.token }}

      - name: Push the image
        if: github.event_name != 'pull_request'
        uses: docker/build-push-action@v6
        with:
          context: ouroboros-engine
          file: ouroboros-engine/Dockerfile
          push: true
          tags: |
            ${{ env.REGISTRY }}/ouroboros-engine:latest
            ${{ env.REGISTRY }}/ouroboros-engine:${{ steps.commit.outputs.short }}
            ${{ env.REGISTRY }}/ouroboros-engine:${{ github.sha }}
YAML

  # The image that job publishes — see the note beside the TypeScript modules'.
  mkdir -p "$fixture/ouroboros-engine"
  printf 'FROM python:3.12-slim\n' > "$fixture/ouroboros-engine/Dockerfile"

  cat > "$fixture/.github/workflows/db.yml" <<'YAML'
name: ouroboros-db · ci

on:
  pull_request:
    branches: [main]
    paths:
      - "ouroboros-db/**"
      - "docker-compose.yml"
      - ".env.example"
      - ".github/workflows/db.yml"
      - "ouroboros-rest/src/auth/**"
      - "ouroboros-rest/package.json"
      - "schemas/workflow-dsl/v1.json"
      - "ouroboros-engine/src/ouroboros_engine/analysis/**"
      - "ouroboros-engine/uv.lock"
  push:
    branches: [main]
    paths:
      - "ouroboros-db/**"
      - "docker-compose.yml"
      - ".env.example"
      - ".github/workflows/db.yml"
      - "ouroboros-rest/src/auth/**"
      - "ouroboros-rest/package.json"
      - "schemas/workflow-dsl/v1.json"
      - "ouroboros-engine/src/ouroboros_engine/analysis/**"
      - "ouroboros-engine/uv.lock"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-db-${{ github.ref }}
  cancel-in-progress: true

jobs:
  ci:
    name: ci/db
    runs-on: ubuntu-latest

    services:
      postgres:
        image: postgres:17-alpine
        env:
          POSTGRES_USER: ouroboros
          POSTGRES_PASSWORD: ouroboros
          POSTGRES_DB: ouroboros
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U ouroboros -d ouroboros"
          --health-interval 2s
          --health-timeout 3s
          --health-retries 30

    steps:
      - uses: actions/checkout@v4

      - name: Install Node 24
        uses: actions/setup-node@v4
        with:
          node-version: "24"

      - name: Enable corepack (Yarn 4)
        run: corepack enable

      - name: Install dependencies
        run: yarn install --immutable

      - name: Build the service whose auth configuration decides the schema
        run: yarn workspace ouroboros-rest build

      - name: Migration & data-tier contract
        run: scripts/verify-dev-env.sh

      - name: Point the migration commands at that database
        run: |
          {
            echo "OURO_DB_HOST=localhost"
            echo "OURO_DB_PORT=5432"
            echo "OURO_DB_NAME=ouroboros"
            echo "OURO_DB_USER=ouroboros"
            echo "OURO_DB_PASSWORD=ouroboros"
            echo "OURO_DB_SCHEMA=ouroboros"
            echo "PGPASSWORD=ouroboros"
            echo "SEED_DB_NAME=ouroboros_seed"
            echo "POSTGRES_IMAGE=postgres:17-alpine"
          } >> "$GITHUB_ENV"

      - name: Migrate a clean database
        run: ouroboros-db/scripts/migrate

      - name: Validate the applied migrations
        run: ouroboros-db/scripts/validate

      - name: Assert what the schema enforces
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/constraints.sql

      - name: Assert the applied schema still satisfies BetterAuth
        run: ouroboros-db/scripts/betterauth-schema.mjs --applied

      - name: Assert the committed snapshot still describes what BetterAuth expects
        run: ouroboros-db/scripts/betterauth-schema.mjs --check

      - name: Seed a second database
        run: ouroboros-db/scripts/migrate --config flyway.seed.toml

      - name: Assert what the seed put there
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/seed.sql

      - name: Assert every seeded workflow definition still validates against the DSL schema
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/lib/seeded-definitions.sql > seeded.json
          ouroboros-db/scripts/workflow-dsl-drift.mjs seeded.json

      - name: Assert the planning invariants against the seeded database, and that they go red
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/planning-invariants.sql
          ouroboros-db/tests/verify-planning-invariants.sh --runner docker

      - name: Assert the analyzer invariants against the seeded database, and that they go red
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/analyzer-invariants.sql
          ouroboros-db/tests/verify-analyzer-invariants.sh --runner docker

      - name: Assert the settings invariants against the seeded database, and that they go red
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/settings-invariants.sql
          ouroboros-db/tests/verify-settings-invariants.sh --runner docker

      - name: Assert the inbox invariants against the seeded database, and that they go red
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/inbox-invariants.sql
          ouroboros-db/tests/verify-inbox-invariants.sh --runner docker

      - name: Assert the chat invariants against the seeded database, and that they go red
        run: |
          docker run --rm --network=host "$POSTGRES_IMAGE" \
            psql -v ON_ERROR_STOP=1 -f /tests/chat-invariants.sql
          ouroboros-db/tests/verify-chat-invariants.sh --runner docker

      - name: Install uv
        uses: astral-sh/setup-uv@v9.0.0

      - name: Prepare the engine the rediscovery runs
        working-directory: ouroboros-engine
        run: uv sync --locked

      - name: Assert the change-point analyzer rediscovers the seeded findings
        run: ouroboros-db/tests/verify-analyzer-rediscovery.sh --runner docker

  publish:
    name: publish/db
    runs-on: ubuntu-latest
    needs: ci
    env:
      REGISTRY: ghcr.io/nobudata
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4

      - uses: docker/setup-buildx-action@v3

      - name: Build the image
        uses: docker/build-push-action@v6
        with:
          context: ouroboros-db
          file: ouroboros-db/Dockerfile
          push: false
          load: true
          tags: ouroboros-db:ci

      - name: Name the short commit
        id: commit
        run: echo "short=${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"

      - name: Log in to registry
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ github.token }}

      - name: Push the image
        if: github.event_name != 'pull_request'
        uses: docker/build-push-action@v6
        with:
          context: ouroboros-db
          file: ouroboros-db/Dockerfile
          push: true
          tags: |
            ${{ env.REGISTRY }}/ouroboros-db:latest
            ${{ env.REGISTRY }}/ouroboros-db:${{ steps.commit.outputs.short }}
            ${{ env.REGISTRY }}/ouroboros-db:${{ github.sha }}
YAML

  # The image that job publishes. Only its presence is this script's business — what is
  # inside it is scripts/verify-dev-env.sh's, and the tests for that are its own suite.
  mkdir -p "$fixture/ouroboros-db"
  printf 'FROM flyway/flyway:13-alpine\n' > "$fixture/ouroboros-db/Dockerfile"

  # The Go agent's workflow (#243). It is the one module without a publish job — its
  # artefact is a binary for somebody else's machine — and its second job is the
  # cross-compile matrix instead, then the release (#248): a read-only package job and a
  # release job that alone may write. It is also ungated, like ci/db: the module was
  # scaffolded by the pull request that added this workflow.
  cat > "$fixture/.github/workflows/runner.yml" <<'YAML'
name: ouroboros-runner · ci

on:
  pull_request:
    branches: [main]
    paths:
      - "ouroboros-runner/**"
      - "schemas/runner-protocol/**"
      - "docs/RUNNER_PROTOCOL.md"
      - "scripts/verify-runner-protocol.sh"
      - ".github/workflows/runner.yml"
  push:
    branches: [main]
    paths:
      - "ouroboros-runner/**"
      - "schemas/runner-protocol/**"
      - "docs/RUNNER_PROTOCOL.md"
      - "scripts/verify-runner-protocol.sh"
      - ".github/workflows/runner.yml"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-runner-${{ github.ref }}
  cancel-in-progress: true

env:
  GO_VERSION: "1.24"
  GOLANGCI_LINT_VERSION: "v2.13.2"
  SHELLCHECK_VERSION: "v0.10.0"
  SHELLCHECK_SHA256: "6c881ab0698e4e6ea235245f22832860544f17ba386442fe7e9d629f8cbedf87"

jobs:
  ci:
    name: ci/runner
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Install Go
        uses: actions/setup-go@v5
        with:
          go-version: ${{ env.GO_VERSION }}
          cache-dependency-path: ouroboros-runner/go.mod

      - name: Install golangci-lint
        shell: bash
        run: |
          set -euo pipefail
          go install "github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$GOLANGCI_LINT_VERSION"

      - name: Install
        shell: bash
        working-directory: ouroboros-runner
        run: make install

      - name: Format
        shell: bash
        working-directory: ouroboros-runner
        run: make format

      - name: Lint
        shell: bash
        working-directory: ouroboros-runner
        run: make lint

      - name: Typecheck
        shell: bash
        working-directory: ouroboros-runner
        run: make typecheck

      - name: Test
        shell: bash
        working-directory: ouroboros-runner
        run: make test

      - name: Verify the protocol contract
        shell: bash
        run: scripts/verify-runner-protocol.sh

      - name: Build
        shell: bash
        working-directory: ouroboros-runner
        run: make build

  cross:
    name: cross/runner (${{ matrix.target }})
    runs-on: ubuntu-latest
    needs: ci
    strategy:
      fail-fast: false
      matrix:
        target:
          - linux/x86_64
          - linux/arm64
          - darwin/arm64
    steps:
      - uses: actions/checkout@v4

      - name: Install Go
        uses: actions/setup-go@v5
        with:
          go-version: ${{ env.GO_VERSION }}
          cache-dependency-path: ouroboros-runner/go.mod

      - name: Cross-compile
        shell: bash
        working-directory: ouroboros-runner
        env:
          TARGET: ${{ matrix.target }}
        run: make cross TARGETS="${TARGET/x86_64/amd64}"

  package:
    name: package/runner
    runs-on: ubuntu-latest
    needs: ci
    steps:
      - uses: actions/checkout@v4

      - name: Package the release
        shell: bash
        working-directory: ouroboros-runner
        run: make release

      - name: Verify the checksums
        shell: bash
        working-directory: ouroboros-runner
        run: |
          set -euo pipefail
          cd "dist/$(cat VERSION)"
          sha256sum -c SHA256SUMS

      - uses: actions/upload-artifact@v4
        with:
          name: ouroboros-runner-release
          path: ouroboros-runner/dist/

  release:
    name: release/runner
    runs-on: ubuntu-latest
    needs: [ci, cross, package]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    permissions:
      contents: write
      packages: write
    steps:
      - uses: actions/checkout@v4

      - uses: actions/download-artifact@v4
        with:
          name: ouroboros-runner-release
          path: ouroboros-runner/dist

      - name: Publish the release
        shell: bash
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          set -euo pipefail
          tag="ouroboros-runner-v$(cat ouroboros-runner/VERSION)"
          if gh release view "$tag" >/dev/null 2>&1; then exit 0; fi
          gh release create "$tag" ouroboros-runner/dist/*/*

      - name: Log in to registry
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ github.token }}

      - name: Publish the image
        env:
          REGISTRY: ghcr.io/nobudata
        run: |
          set -euo pipefail
          version=$(cat ouroboros-runner/VERSION)
          image="$REGISTRY/ouroboros-runner:v$version"
          if docker buildx imagetools inspect "$image" >/dev/null 2>&1; then exit 0; fi
          docker buildx build --push --tag "$image" "ouroboros-runner/dist/$version"
YAML

  # What that workflow's steps are cross-checked against: the module's manifest, the verbs
  # CI calls, and the README that names the three targets. No Dockerfile — this is the one
  # module that ships a binary rather than an image, which is the whole reason it has no
  # publish job for the checks to look for.
  mkdir -p "$fixture/ouroboros-runner"
  printf 'module github.com/NobuData/ouroboros/ouroboros-runner\n\ngo 1.24\n' \
    > "$fixture/ouroboros-runner/go.mod"
  cat > "$fixture/ouroboros-runner/Makefile" <<'MAKE'
install:
	go mod download

format:
	gofmt -l .

lint:
	golangci-lint run ./...
	shellcheck -x install.sh tests/*.sh

typecheck:
	go vet ./...

test:
	go test -race ./...

build:
	go build ./cmd/ouroboros-runner

cross:
	echo cross

release:
	echo release
MAKE
  printf '#!/bin/sh\n' > "$fixture/ouroboros-runner/install.sh"
  cat > "$fixture/ouroboros-runner/README.md" <<'DOC'
# ouroboros-runner

Targets: linux/x86_64, linux/arm64, darwin/arm64.
DOC

  # The contract's own check has to exist and be executable, because ci/runner runs it.
  printf '#!/bin/sh\nexit 0\n' > "$fixture/scripts/verify-runner-protocol.sh"
  chmod +x "$fixture/scripts/verify-runner-protocol.sh"

  # The development stack, present because ci/db's whole purpose is to migrate the
  # PostgreSQL it pins — so the pin is cross-checked against this file rather than
  # written down twice and trusted.
  cat > "$fixture/docker-compose.yml" <<'YAML'
name: ouroboros

services:
  db:
    image: postgres:17-alpine
YAML

  # The override that runs the published images in the development stack (#57).
  {
    printf 'services:\n'
    for service in engine rest ui; do
      printf '  %s:\n    image: ghcr.io/nobudata/ouroboros-%s:${OURO_VERSION:-latest}\n' "$service" "$service"
      printf '    build: !reset null\n'
    done
  } > "$fixture/docker-compose.ghcr.yml"

  # The stack release, which reads and re-tags what the publish jobs push (#1610).
  cat > "$fixture/.github/workflows/release.yml" <<'YAML'
name: ouroboros · stack release

on:
  push:
    tags:
      - "v*"

permissions:
  contents: read

concurrency:
  group: release
  cancel-in-progress: false

jobs:
  release:
    name: release
    runs-on: ubuntu-latest
    permissions:
      packages: write
    env:
      REGISTRY: ghcr.io/nobudata
    steps:
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
YAML

  # The marketing site's own pipeline. It is in the fixture because the routing checks
  # are only meaningful against every workflow the repository has, not only the four.
  cat > "$fixture/.github/workflows/docker-publish.yml" <<'YAML'
name: ouroboros-web · build & publish

on:
  push:
    branches: [main]
    paths:
      - "ouroboros-web/**"
      - ".github/workflows/docker-publish.yml"
  pull_request:
    branches: [main]
    paths:
      - "ouroboros-web/**"
  workflow_dispatch:

jobs:
  build:
    name: Yarn build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
YAML

  # The documentation site (#1168): the shared TypeScript pipeline over ouroboros-docs, watching
  # its own directory, the brand sources it keeps copies of, the files its reference checks
  # read, and the pipeline it runs — but not the Yarn workspace, which it is not part of.
  for event in pull_request push; do
    printf '  %s:\n    branches: [main]\n    paths:\n' "$event"
    for path in "ouroboros-docs/**" "docs/design/tokens.css" "docs/brand/**" \
      "docs/mockups/assets/logo-lockup.png" "docs/mockups/assets/logo-mark.png" \
      "ouroboros-ui/public/favicon.ico" "ouroboros-ui/public/favicon-32-light.png" \
      "ouroboros-ui/public/favicon-32-dark.png" "ouroboros-ui/public/apple-touch-icon.png" \
      ".env.example" "ouroboros-runner/cmd/ouroboros-runner/main.go" \
      "ouroboros-runner/install.sh" "ouroboros-ui/app/**/page.tsx" ".github/actions/node-module/**" \
      ".github/actions/scaffold-gate/**" ".github/workflows/docs.yml"; do
      printf '      - "%s"\n' "$path"
    done
  done > "$work/docs-paths"
  {
    printf 'name: ouroboros-docs · ci\n\non:\n'
    cat "$work/docs-paths"
    cat <<'YAML'
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-docs-${{ github.ref }}
  cancel-in-progress: true

jobs:
  ci:
    name: ci/docs
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: ./.github/actions/node-module
        with:
          module: ouroboros-docs
          scaffolded-by: "#1164"

      - name: Build the image
        uses: docker/build-push-action@v6
        with:
          context: ouroboros-docs
          push: false
          load: true
          tags: ouroboros-docs:smoke

      - name: Smoke-test the image
        working-directory: ouroboros-docs
        run: scripts/smoke-image.sh ouroboros-docs:smoke

  publish:
    name: publish/docs
    runs-on: ubuntu-latest
    needs: ci
    if: github.event_name != 'pull_request'
    env:
      REGISTRY: ghcr.io/nobudata
      IMAGE: ouroboros-docs
    permissions:
      contents: read
      packages: write
    steps:
      - name: Log in to registry
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ github.token }}

      - name: Build and push the image
        uses: docker/build-push-action@v6
        with:
          context: ouroboros-docs
          push: true
          tags: |
            ${{ env.REGISTRY }}/${{ env.IMAGE }}:latest
            ${{ env.REGISTRY }}/${{ env.IMAGE }}:${{ steps.meta.outputs.short }}
            ${{ env.REGISTRY }}/${{ env.IMAGE }}:${{ github.sha }}
            ${{ env.REGISTRY }}/${{ env.IMAGE }}:${{ steps.meta.outputs.version }}
YAML
  } > "$fixture/.github/workflows/docs.yml"
  mkdir -p "$fixture/ouroboros-docs"
  cat > "$fixture/ouroboros-docs/package.json" <<'JSON'
{
  "name": "ouroboros-docs",
  "scripts": {
    "lint": "eslint . && stylelint \"src/**/*.css\" && markdownlint-cli2"
  }
}
JSON

  cat > "$fixture/.github/actions/node-module/action.yml" <<'YAML'
name: TypeScript module checks
description: Install and check one TypeScript module.

inputs:
  module:
    description: Module directory.
    required: true
  scaffolded-by:
    description: Issue that lands the scaffold.
    required: true
  node-version:
    description: Node major every TypeScript module builds on.
    default: "24"

runs:
  using: composite
  steps:
    - name: Detect the scaffold
      id: gate
      uses: ./.github/actions/scaffold-gate
      with:
        module: ${{ inputs.module }}
        manifest: package.json
        scaffolded-by: ${{ inputs.scaffolded-by }}

    - name: Install Node
      if: steps.gate.outputs.scaffolded == 'true'
      uses: actions/setup-node@v4
      with:
        node-version: ${{ inputs.node-version }}

    - name: Enable corepack (Yarn 4)
      if: steps.gate.outputs.scaffolded == 'true'
      shell: bash
      run: corepack enable

    - name: Install dependencies
      if: steps.gate.outputs.scaffolded == 'true'
      shell: bash
      working-directory: ${{ inputs.module }}
      run: yarn install --immutable

    - name: Lint
      if: steps.gate.outputs.scaffolded == 'true'
      shell: bash
      working-directory: ${{ inputs.module }}
      run: yarn lint

    - name: Typecheck
      if: steps.gate.outputs.scaffolded == 'true'
      shell: bash
      working-directory: ${{ inputs.module }}
      run: yarn typecheck

    - name: Test
      if: steps.gate.outputs.scaffolded == 'true'
      shell: bash
      working-directory: ${{ inputs.module }}
      run: yarn test

    - name: Build
      if: steps.gate.outputs.scaffolded == 'true'
      shell: bash
      working-directory: ${{ inputs.module }}
      run: yarn build
YAML

  cat > "$fixture/.github/actions/scaffold-gate/action.yml" <<'YAML'
name: Scaffold gate
description: Report whether a module has been scaffolded yet.

inputs:
  module:
    description: Module directory.
    required: true
  manifest:
    description: File whose presence means the module is scaffolded.
    required: true
  scaffolded-by:
    description: Issue that lands the scaffold.
    required: true

outputs:
  scaffolded:
    description: "\"true\" when the manifest is present."
    value: ${{ steps.detect.outputs.scaffolded }}

runs:
  using: composite
  steps:
    - id: detect
      shell: bash
      env:
        MODULE: ${{ inputs.module }}
        MANIFEST: ${{ inputs.manifest }}
        SCAFFOLDED_BY: ${{ inputs.scaffolded-by }}
      run: |
        set -euo pipefail
        if [ -f "$MODULE/$MANIFEST" ]; then
          echo "scaffolded=true" >> "$GITHUB_OUTPUT"
        else
          echo "scaffolded=false" >> "$GITHUB_OUTPUT"
          echo "::notice::$MODULE waits for $SCAFFOLDED_BY"
        fi
YAML

  cat > "$fixture/docs/CONVENTIONS.md" <<'DOC'
# Fixture conventions

TypeScript modules run on Node 24; the engine runs on Python 3.12; the agent is built with
Go 1.24.

```
ouroboros-ui/**     ─▶ ci/ui
ouroboros-rest/**   ─▶ ci/rest
ouroboros-engine/** ─▶ ci/engine
ouroboros-db/**     ─▶ ci/db
ouroboros-runner/** ─▶ ci/runner
ouroboros-docs/**   ─▶ ci/docs
```
DOC

  cat > "$fixture/README.md" <<'DOC'
# Fixture

A pull request touching `ouroboros-ui/` runs `ci/ui` and nothing else.
DOC
}

# run_verify DIR [ARG...] — run the script, leaving combined output in $out and the exit
# status in $status.
run_verify() {
  out=$("$VERIFY" --root "$@" 2>&1)
  status=$?
}

# check_break DESCRIPTION PATTERN MUTATION — build a fresh fixture in $root, apply the
# MUTATION snippet to it, and assert the run fails reporting PATTERN.
check_break() {
  description=$1
  pattern=$2
  mutation=$3

  root="$work/case"
  rm -rf "$root"
  make_fixture "$root"
  eval "$mutation"

  run_verify "$root"
  # PATTERN matches anywhere in the failing line, because most descriptions open with
  # the workflow they are about — which is context the case does not need to restate.
  if [ "$status" -ne 0 ] && printf '%s\n' "$out" | grep -Eq -- "^  FAIL .*$pattern"; then
    pass "$description"
  else
    fail "$description (status $status, no FAIL matching /$pattern/)"
  fi
}

printf '\nverify-ci.sh\n\n'

# ---------------------------------------------------------------------------
# The passing baseline
# ---------------------------------------------------------------------------

printf 'A conforming tree\n'

good="$work/good"
make_fixture "$good"
run_verify "$good"
check_equals 0 "$status" 'a conforming tree passes'
check_matches "$out" '0 failed' 'a conforming tree reports no failures'
check_matches "$out" 'CI workflows' 'the report names what it checked'

# ---------------------------------------------------------------------------
# Workflow files
# ---------------------------------------------------------------------------

printf '\nMissing workflows\n'

for module in ui rest engine db runner docs; do
  check_break "a missing $module workflow is reported" \
    "workflows/$module\.yml exists" \
    "rm \"\$root/.github/workflows/$module.yml\""
done

check_break 'a missing scaffold gate is reported' \
  'scaffold-gate/action\.yml exists' \
  'rm -r "$root/.github/actions/scaffold-gate"'

check_break 'a workflow whose on: block does not parse is reported' \
  'parseable .on:. block' \
  'sed -i "s|^    paths:|    paths-ignore:|" "$root/.github/workflows/ui.yml"'

# ---------------------------------------------------------------------------
# Status checks
# ---------------------------------------------------------------------------

printf '\nStatus check violations\n'

check_break 'a renamed job is reported — it renames the status check' \
  'reports as ci/ui' \
  'sed -i "s|name: ci/ui|name: build|" "$root/.github/workflows/ui.yml"'

check_break 'a workflow that does not restrict its token is reported' \
  'declares its token permissions' \
  'sed -i "/^permissions:$/d" "$root/.github/workflows/rest.yml"'

check_break 'a workflow asking for write access is reported' \
  'no more than read access' \
  'sed -i "s|^  contents: read$|  contents: write|" "$root/.github/workflows/engine.yml"'

check_break 'a workflow that never cancels superseded runs is reported' \
  'cancels superseded runs' \
  'sed -i "/cancel-in-progress/d" "$root/.github/workflows/db.yml"'

check_break 'an action pinned to a branch is reported' \
  'pins every action to a release' \
  'sed -i "s|actions/checkout@v4|actions/checkout@main|" "$root/.github/workflows/ui.yml"'

# ---------------------------------------------------------------------------
# Path filters and routing
# ---------------------------------------------------------------------------

printf '\nPath filter violations\n'

check_break 'an unfiltered pull_request is reported' \
  'ui\.yml filters pull_request by path' \
  'sed -i "0,/^    paths:$/{/^    paths:$/d}" "$root/.github/workflows/ui.yml" &&
   sed -i "0,/^      - \"ouroboros-ui/{/^      - \"ouroboros-ui/d}" "$root/.github/workflows/ui.yml"'

check_break 'a workflow that stopped watching its own module is reported' \
  'watches ouroboros-engine/ on push' \
  'sed -i "0,/^      - \"ouroboros-engine/!{/^      - \"ouroboros-engine/d}" "$root/.github/workflows/engine.yml"'

check_break 'a workflow that does not watch its own file is reported' \
  'rest\.yml watches itself' \
  'sed -i "/workflows\/rest.yml\"$/d" "$root/.github/workflows/rest.yml"'

printf '\nRouting violations\n'

check_break 'one module workflow reaching into another is reported' \
  'ouroboros-rest/src/main\.ts runs rest\.yml' \
  'sed -i "s|      - \"ouroboros-ui/\*\*\"|      - \"ouroboros-ui/**\"\n      - \"ouroboros-rest/**\"|" "$root/.github/workflows/ui.yml"'

check_break 'a module workflow triggered by documentation is reported' \
  'docs/CONVENTIONS\.md runs no workflow' \
  'sed -i "s|      - \"ouroboros-ui/\*\*\"|      - \"ouroboros-ui/**\"\n      - \"docs/**\"|" "$root/.github/workflows/ui.yml"'

check_break 'a shared pipeline only one module watches is reported' \
  'node-module/action\.yml runs docs\.yml rest\.yml ui\.yml' \
  'sed -i "/actions\/node-module\/\*\*/d" "$root/.github/workflows/rest.yml"'

# #1168: ci/docs and what feeds it.
check_break 'a docs workflow that stops watching the tokens it copies is reported' \
  'docs/design/tokens\.css runs docs\.yml' \
  'sed -i "/docs\/design\/tokens\.css/d" "$root/.github/workflows/docs.yml"'

check_break 'a docs workflow that stops watching the UI routes is reported' \
  'ouroboros-ui/app/\(app\)/dashboard/page\.tsx runs docs\.yml ui\.yml' \
  'sed -i "/ouroboros-ui\/app\/\*\*\/page\.tsx/d" "$root/.github/workflows/docs.yml"'

check_break 'a docs workflow watching all of ouroboros-ui is reported' \
  'manifest\.webmanifest runs ui\.yml' \
  'sed -i "s|      - \"ouroboros-docs/\*\*\"|      - \"ouroboros-docs/**\"\n      - \"ouroboros-ui/**\"|" "$root/.github/workflows/docs.yml"'

check_break 'a docs workflow that stops watching .env.example is reported' \
  '\.env\.example runs db\.yml docs\.yml' \
  'sed -i "/\.env\.example/d" "$root/.github/workflows/docs.yml"'

check_break 'a docs workflow that stops watching the runner installer is reported' \
  'install\.sh runs docs\.yml runner\.yml' \
  'sed -i "/ouroboros-runner\/install\.sh/d" "$root/.github/workflows/docs.yml"'

check_break 'a docs workflow that no longer smoke-tests its image is reported' \
  'smoke-tests it before anything is published' \
  'sed -i "/run: scripts\/smoke-image.sh/d" "$root/.github/workflows/docs.yml"'

# publish/docs (#1207): the PR guard, the gate and the registry are each what makes a tag
# trustworthy, so losing any one of them is reported.
check_break 'a docs publish job that runs on pull requests is reported' \
  'publish/docs never runs on a pull request' \
  "sed -i \"/^    if: github.event_name != 'pull_request'\$/d\" \"\$root/.github/workflows/docs.yml\""

check_break 'a docs publish job that does not wait for ci/docs is reported' \
  'nothing is published until ci/docs has passed' \
  'sed -i "/^    needs: ci$/d" "$root/.github/workflows/docs.yml"'

check_break 'a docs image pushed to another registry is reported' \
  'it publishes to GHCR' \
  'sed -i "s|REGISTRY: ghcr.io/nobudata|REGISTRY: registry.example.com|" "$root/.github/workflows/docs.yml"'

check_break 'a docs image without its version tag is reported' \
  'it is tagged .*version' \
  'sed -i "/steps.meta.outputs.version }}$/d" "$root/.github/workflows/docs.yml"'

check_break 'the web pipeline watching the docs is reported' \
  'docker-publish\.yml does not watch the docs' \
  'sed -i "s|      - \"ouroboros-web/\*\*\"|      - \"ouroboros-web/**\"\n      - \"ouroboros-docs/**\"|" "$root/.github/workflows/docker-publish.yml"'

check_break 'a docs workflow watching the workspace it is not part of is reported' \
  'does not watch the workspace.s yarn\.lock' \
  'sed -i "s|      - \".env.example\"|      - \".env.example\"\n      - \"yarn.lock\"|" "$root/.github/workflows/docs.yml"'

check_break 'a docs lint that skips the pages is reported' \
  'lints its code, stylesheets and pages' \
  'sed -i "s| \&\& markdownlint-cli2||" "$root/ouroboros-docs/package.json"'

check_break 'a docs workflow that leaves the shared pipeline is reported' \
  'docs\.yml runs the shared TypeScript pipeline' \
  'sed -i "s|uses: ./.github/actions/node-module|uses: actions/setup-node@v4|" "$root/.github/workflows/docs.yml"'

check_break 'a docs workflow with a Node pin of its own is reported' \
  'docs\.yml takes the shared Node pin' \
  'sed -i "s|          module: ouroboros-docs|          module: ouroboros-docs\n          node-version: \"22\"|" "$root/.github/workflows/docs.yml"'

# #37: ouroboros-rest's integration harness migrates with ouroboros-db's Flyway project,
# so a module that stops watching it tests against a schema its own pull requests never
# see change.
check_break 'a rest workflow that stops watching the migrations is reported' \
  'migrations/V001__tenants\.sql runs db\.yml rest\.yml' \
  'sed -i "/ouroboros-db\/migrations\/\*\*/d" "$root/.github/workflows/rest.yml"'

check_break 'a rest workflow that stops watching the image pins is reported' \
  'docker-compose\.yml runs db\.yml rest\.yml' \
  'sed -i "/^      - \"docker-compose.yml\"$/d" "$root/.github/workflows/rest.yml"'

# #133: the workflow DSL is one published schema with two validators over it, and neither
# module owns it. A half that stops watching it is a half whose validator can drift from the
# contract — and from the other validator — with no check saying so, which is the one failure
# mode the shared-fixture design exists to prevent.
# The glob is `schemas/workflow-dsl/**` rather than `schemas/**` since #243 put a third
# contract in that directory that neither of these modules reads — so dropping it is now
# dropping a named contract rather than a wildcard.
check_break 'a rest workflow that stops watching the shared schemas is reported' \
  'schemas/workflow-dsl/v1\.json runs db\.yml engine\.yml rest\.yml' \
  'sed -i "/^      - \"schemas\/workflow-dsl\/\*\*\"$/d" "$root/.github/workflows/rest.yml"'

check_break 'an engine workflow that stops watching the shared schemas is reported' \
  'schemas/workflow-dsl/v1\.json runs db\.yml engine\.yml rest\.yml' \
  'sed -i "/^      - \"schemas\/workflow-dsl\/\*\*\"$/d" "$root/.github/workflows/engine.yml"'

# …and the plan contract is the other one they are both readers of (#277). It was reached
# by the wildcard before and is named now, so it needs a case of its own: a filter that
# names one contract and forgets the other is exactly the mistake the narrowing invites.
check_break 'a rest workflow that stops watching the plan contract is reported' \
  'schemas/plan/v0\.json runs engine\.yml rest\.yml' \
  'sed -i "/^      - \"schemas\/plan\/\*\*\"$/d" "$root/.github/workflows/rest.yml"'

# …and the runner protocol, since AH.3 (#251) made the gateway's codec its second
# implementation. A rest workflow that stopped watching it would leave the TypeScript parity
# suite green against fixtures it never re-read.
check_break 'a rest workflow that stops watching the runner protocol is reported' \
  'schemas/runner-protocol/v1\.json runs rest\.yml runner\.yml' \
  'sed -i "/^      - \"schemas\/runner-protocol\/\*\*\"$/d" "$root/.github/workflows/rest.yml"'

# …and the two contracts ci/rest alone reads: the HIL results schema its parser embeds (#329),
# and the triage contract its unit suite drift-checks (#332). Each is one glob, so forgetting it
# leaves the reader's suite green against a document it never re-read.
check_break 'a rest workflow that stops watching the HIL results contract is reported' \
  'schemas/hil-results/v1\.json runs rest\.yml' \
  'sed -i "/^      - \"schemas\/hil-results\/\*\*\"$/d" "$root/.github/workflows/rest.yml"'

check_break 'a rest workflow that stops watching the triage contract is reported' \
  'schemas/triage/v0\.json runs rest\.yml' \
  'sed -i "/^      - \"schemas\/triage\/\*\*\"$/d" "$root/.github/workflows/rest.yml"'

check_break 'a rest workflow that stops watching the synthesize-findings contract is reported' \
  'schemas/synthesize-findings/v0\.json runs rest\.yml' \
  'sed -i "/^      - \"schemas\/synthesize-findings\/\*\*\"$/d" "$root/.github/workflows/rest.yml"'

check_break 'an engine workflow that stops watching the plan contract is reported' \
  'schemas/plan/v0\.json runs engine\.yml rest\.yml' \
  'sed -i "/^      - \"schemas\/plan\/\*\*\"$/d" "$root/.github/workflows/engine.yml"'

# The runner protocol is the third. Its readers are ci/runner and — since AH.3 (#251) —
# ci/rest, but not ci/engine: a wildcard restored on the engine workflow would queue a suite
# for a contract that module cannot be affected by, which is the failure the narrowing fixed.
# (It was the rest workflow this case broke until #251 made that module a reader.)
check_break 'an engine workflow that watches every contract wholesale is reported' \
  'schemas/runner-protocol/v1\.json runs rest\.yml runner\.yml' \
  'sed -i "s|^      - \"schemas/plan/\*\*\"$|      - \"schemas/**\"|" "$root/.github/workflows/engine.yml"'

check_break 'a runner workflow that stops watching the protocol contract is reported' \
  'schemas/runner-protocol/v1\.json runs rest\.yml runner\.yml' \
  'sed -i "/^      - \"schemas\/runner-protocol\/\*\*\"$/d" "$root/.github/workflows/runner.yml"'

check_break 'a runner workflow that stops watching the protocol document is reported' \
  'docs/RUNNER_PROTOCOL\.md runs runner\.yml' \
  'sed -i "/^      - \"docs\/RUNNER_PROTOCOL\.md\"$/d" "$root/.github/workflows/runner.yml"'

check_break 'a runner workflow that stops watching the contract checker is reported' \
  'scripts/verify-runner-protocol\.sh runs runner\.yml' \
  'sed -i "/^      - \"scripts\/verify-runner-protocol\.sh\"$/d" "$root/.github/workflows/runner.yml"'

# #137: ci/db validates every seeded workflow definition against that schema, so a db
# workflow blind to it merges the one schema change that leaves the seeds behind without the
# check that exists to catch it.
check_break 'a db workflow blind to the DSL schema is reported' \
  'schemas/workflow-dsl/v1\.json runs db\.yml engine\.yml rest\.yml' \
  'sed -i "/schemas\/workflow-dsl\/v1.json/d" "$root/.github/workflows/db.yml"'

# The workspace root, #13. A module that stops watching the lockfile it installs from
# builds green against a resolution nobody asked for.
check_break 'a module that stops watching the workspace lockfile is reported' \
  'yarn\.lock runs rest\.yml ui\.yml' \
  'sed -i "/^      - \"yarn.lock\"$/d" "$root/.github/workflows/ui.yml"'

check_break 'a module that stops watching the task graph is reported' \
  'watches turbo\.json on push' \
  'sed -i "0,/^      - \"turbo.json\"$/!{/^      - \"turbo.json\"$/d}" "$root/.github/workflows/rest.yml"'

check_break 'an unfiltered workflow added alongside is reported' \
  'runs no workflow' \
  'printf "on:\n  pull_request:\n    branches: [main]\n" > "$root/.github/workflows/everything.yml"'

# ---------------------------------------------------------------------------
# Toolchain pins
# ---------------------------------------------------------------------------

printf '\nToolchain pin violations\n'

check_break 'a Node version other than 24 is reported' \
  'pins Node 24' \
  'sed -i "s|default: \"24\"|default: \"22\"|" "$root/.github/actions/node-module/action.yml"'

check_break 'a module pinning its own Node version is reported' \
  'ui\.yml takes the shared Node pin' \
  'sed -i "s|          module: ouroboros-ui|          node-version: \"22\"\n          module: ouroboros-ui|" "$root/.github/workflows/ui.yml"'

check_break 'a Python version other than 3.12 is reported' \
  'pins Python 3\.12' \
  'sed -i "s|PYTHON_VERSION: \"3.12\"|PYTHON_VERSION: \"3.11\"|" "$root/.github/workflows/engine.yml"'

check_break 'a pin the conventions do not document is reported' \
  'documents the Python pin' \
  'sed -i "s|Python 3.12|Python 3.13|" "$root/docs/CONVENTIONS.md"'

# The Go pin has to move in two files at once, and that is the point of asserting both: it
# is a FLOOR. A workflow built with something newer than go.mod declares would let a
# construct from a later language version land in a module that claims to compile with 1.24,
# and the failure would be somebody else's `go build` on a machine we cannot see.
check_break 'a Go version other than the declared floor is reported' \
  'pins Go 1\.24' \
  'sed -i "s|GO_VERSION: \"1.24\"|GO_VERSION: \"1.25\"|" "$root/.github/workflows/runner.yml"'

check_break 'a module whose go.mod has drifted from the pin is reported' \
  'declares the same floor' \
  'sed -i "s|^go 1.24$|go 1.25|" "$root/ouroboros-runner/go.mod"'

check_break 'a linter pinned to a moving target is reported' \
  'pins golangci-lint to a release' \
  'sed -i "s|GOLANGCI_LINT_VERSION: \"v2.13.2\"|GOLANGCI_LINT_VERSION: \"latest\"|" "$root/.github/workflows/runner.yml"'

# A download piped into a shell is a third party's next commit running in this repository —
# the same objection docs/CONVENTIONS.md § 9 rule 4 makes to an action pinned to a branch.
check_break 'installing a tool by piping a download into a shell is reported' \
  'installs nothing by piping a download into a shell' \
  'sed -i "s|          go install .*|          curl -sSfL https://example.invalid/install.sh \| sh|" "$root/.github/workflows/runner.yml"'

check_break 'a Go pin the conventions do not document is reported' \
  'documents the Go pin' \
  'sed -i "s|Go 1.24|Go 1.23|" "$root/docs/CONVENTIONS.md"'

# ---------------------------------------------------------------------------
# Scaffold gating
# ---------------------------------------------------------------------------

printf '\nScaffold gating violations\n'

check_break 'a gate that reports nothing is reported' \
  'reports whether the module is scaffolded' \
  'sed -i "/^  scaffolded:$/d" "$root/.github/actions/scaffold-gate/action.yml"'

check_break 'an input interpolated into the gate script is reported' \
  'never splices an input into its script' \
  'printf "%s\n" "          echo $EXPR" >> "$root/.github/actions/scaffold-gate/action.yml"'

check_break 'a TypeScript step that skips the gate is reported' \
  'every TypeScript step waits for the scaffold' \
  'sed -i "/- name: Lint/{n;d}" "$root/.github/actions/node-module/action.yml"'

# Into the `ci:` job, which is the only job the gate governs — appending to the file would
# now land the step in `publish:`, where a scaffold condition would be wrong rather than
# missing. That the publish job needs no gate is what the conforming fixture already says.
check_break 'an engine step added without the gate is reported' \
  'every engine step waits for the scaffold' \
  'sed -i "s|^  publish:$|      - name: Extra\n        run: true\n\n  publish:|" "$root/.github/workflows/engine.yml"'

check_break 'a pipeline that activates on the wrong manifest is reported' \
  'activates on a package\.json' \
  'sed -i "s|manifest: package.json|manifest: yarn.lock|" "$root/.github/actions/node-module/action.yml"'

check_break 'gating the database, whose migrations already exist, is reported' \
  'db\.yml is not gated' \
  'sed -i "s|      - name: Migration|      - uses: ./.github/actions/scaffold-gate\n      - name: Migration|" "$root/.github/workflows/db.yml"'

# …and the same for the agent, for a sharper version of the reason: a gate whose condition
# is true on every run is one nobody would notice becoming always false.
check_break 'gating the agent, whose module already exists, is reported' \
  'runner\.yml is not gated' \
  'sed -i "s|      - name: Install$|      - uses: ./.github/actions/scaffold-gate\n      - name: Install|" "$root/.github/workflows/runner.yml"'

# ---------------------------------------------------------------------------
# Module pipelines
# ---------------------------------------------------------------------------

printf '\nPipeline violations\n'

check_break 'a TypeScript pipeline that skips typecheck is reported' \
  'runs yarn typecheck' \
  'sed -i "s|run: yarn typecheck|run: yarn lint|" "$root/.github/actions/node-module/action.yml"'

check_break 'a mutable install is reported' \
  'runs yarn install --immutable' \
  'sed -i "s|yarn install --immutable|yarn install|" "$root/.github/actions/node-module/action.yml"'

check_break 'a module that does not run the shared pipeline is reported' \
  'rest\.yml runs the shared TypeScript pipeline' \
  'sed -i "s|uses: ./.github/actions/node-module|uses: actions/setup-node@v4|" "$root/.github/workflows/rest.yml"'

check_break 'an engine pipeline that never checks formatting is reported' \
  'runs uv run ruff format --check' \
  'sed -i "s|run: uv run ruff format --check .|run: uv run ruff check .|" "$root/.github/workflows/engine.yml"'

check_break 'an engine install that may refresh the lockfile is reported' \
  'runs uv sync --locked' \
  'sed -i "s|uv sync --locked|uv sync|" "$root/.github/workflows/engine.yml"'

check_break 'a database workflow that asserts nothing is reported' \
  'asserts the migration and data-tier contract' \
  'sed -i "s|run: scripts/verify-dev-env.sh|run: true|" "$root/.github/workflows/db.yml"'

# The Go module's verbs, one case per verb, because the whole bargain of the Makefile is
# that CI calls the same thing a developer does. A `go test -race` written into the workflow
# instead would be a second definition of what testing this module means, and the one CI
# used would be the one nobody could run.
for runner_verb in install format lint typecheck test build; do
  check_break "a runner pipeline that skips make $runner_verb is reported" \
    "runs make $runner_verb" \
    "sed -i \"s|run: make $runner_verb\$|run: true|\" \"\$root/.github/workflows/runner.yml\""
done

check_break 'a runner pipeline that runs go directly is reported' \
  'runs them from the module directory' \
  'sed -i "/working-directory: ouroboros-runner/d" "$root/.github/workflows/runner.yml"'

check_break 'a make test without the race detector is reported' \
  'carries the race detector' \
  'sed -i "s|go test -race ./...|go test ./...|" "$root/ouroboros-runner/Makefile"'

# The contract's own check. Without it the document, the schema and the fixtures can stop
# describing the same protocol with every suite on both sides still green — which is the one
# failure the whole three-file arrangement exists to prevent.
check_break 'a runner pipeline that never verifies the protocol contract is reported' \
  'verifies the protocol contract' \
  'sed -i "s|run: scripts/verify-runner-protocol.sh|run: true|" "$root/.github/workflows/runner.yml"'

check_break 'a protocol checker nobody can execute is reported' \
  'verify-runner-protocol\.sh is executable' \
  'chmod -x "$root/scripts/verify-runner-protocol.sh"'

# ---------------------------------------------------------------------------
# The runner's cross-compile matrix (#243)
# ---------------------------------------------------------------------------

# The agent is the one module whose artefact is a binary, so its second job builds rather
# than publishes. Each case removes one part of that and asserts the run says which — a
# matrix that quietly stops covering a target is a target that breaks on the release which
# first needs it, and internal/telemetry has a build-tagged file per platform.

printf '\nCross-compile matrix violations\n'

check_break 'a runner workflow with no cross-compile job is reported' \
  'carries a cross-compile job' \
  'sed -i "/^  cross:$/,\$d" "$root/.github/workflows/runner.yml"'

check_break 'a matrix job whose checks are not named for their target is reported' \
  'reports as a check named for it' \
  'sed -i "s|    name: cross/runner (\${{ matrix.target }})|    name: cross/runner|" "$root/.github/workflows/runner.yml"'

check_break 'a cross build that does not wait for ci/runner is reported' \
  'until ci/runner has passed' \
  'sed -i "/^    needs: ci$/d" "$root/.github/workflows/runner.yml"'

check_break 'a matrix that cancels its siblings is reported' \
  'does not cancel its siblings' \
  'sed -i "s|      fail-fast: false|      fail-fast: true|" "$root/.github/workflows/runner.yml"'

for runner_target in linux/x86_64 linux/arm64 darwin/arm64; do
  check_break "a matrix that stops building $runner_target is reported" \
    "builds $runner_target" \
    "sed -i \"s|          - $runner_target\$||\" \"\$root/.github/workflows/runner.yml\""
done

check_break 'a target the module README does not name is reported' \
  'README\.md names darwin/arm64' \
  'sed -i "s|darwin/arm64||" "$root/ouroboros-runner/README.md"'

check_break 'a cross build that bypasses the module Makefile is reported' \
  'cross-compiles through the module Makefile' \
  'sed -i "s|run: make cross TARGETS=.*|run: go build ./...|" "$root/.github/workflows/runner.yml"'

check_break 'a Makefile with no cross verb is reported' \
  'defines that verb' \
  'sed -i "/^cross:$/,+1d" "$root/ouroboros-runner/Makefile"'

# ---------------------------------------------------------------------------
# The runner's release (#248)
# ---------------------------------------------------------------------------

# The one job in the repository that may write, and what keeps it that way: each case widens
# or loosens one part of it and asserts the run says which.

printf '\nRunner release violations\n'

check_break 'a write permission granted to the whole workflow is reported' \
  'grants no write to every job at once' \
  'sed -i "s|^  contents: read$|  contents: write|" "$root/.github/workflows/runner.yml"'

check_break 'a second job granted write is reported' \
  'the only grant of write in runner.yml' \
  'sed -i "/^    name: package\/runner$/a\\    permissions:\\n      contents: write" "$root/.github/workflows/runner.yml"'

check_break 'a packaging job granted write is reported as not read-only' \
  'packaging is read-only' \
  'sed -i "/^    name: package\/runner$/a\\    permissions:\\n      contents: write" "$root/.github/workflows/runner.yml"'

check_break 'a release published from a pull request is reported' \
  'published from a push to main and nothing else' \
  'sed -i "/^    if: github.event_name == .push. && github.ref == .refs\/heads\/main.$/d" "$root/.github/workflows/runner.yml"'

check_break 'a release that does not wait for every cross target is reported' \
  'every cross target and the package have passed' \
  'sed -i "s|^    needs: \[ci, cross, package\]$|    needs: [ci, package]|" "$root/.github/workflows/runner.yml"'

check_break 'a release that rebuilds rather than publishing the package is reported' \
  'publishes the packaged bytes rather than rebuilding them' \
  'sed -i "s|uses: actions/download-artifact@v4|run: make release|" "$root/.github/workflows/runner.yml"'

check_break 'a release that would replace an existing one is reported' \
  'never replaces a release that exists' \
  'sed -i "/gh release view/d" "$root/.github/workflows/runner.yml"'

check_break 'a package whose checksums are not verified is reported' \
  'checksums are verified before it is uploaded' \
  'sed -i "/sha256sum -c SHA256SUMS/d" "$root/.github/workflows/runner.yml"'

check_break 'a package job that does not wait for ci/runner is reported' \
  'nothing is packaged until ci/runner has passed' \
  'sed -i "/^    name: package\/runner$/,/^    steps:$/{/^    needs: ci$/d}" "$root/.github/workflows/runner.yml"'

check_break 'no package job at all is reported' \
  'reporting as package/runner' \
  'sed -i "s|^  package:$|  bundle:|" "$root/.github/workflows/runner.yml"'

check_break 'a Makefile with no release verb is reported' \
  'defines the release verb' \
  'sed -i "/^release:$/,+1d" "$root/ouroboros-runner/Makefile"'

check_break 'an installer nobody lints is reported' \
  'lints install.sh with shellcheck' \
  'sed -i "/shellcheck/d" "$root/ouroboros-runner/Makefile"'

check_break 'a module with no installer is reported' \
  'ships an installer' \
  'rm "$root/ouroboros-runner/install.sh"'

check_break 'a shellcheck with no pinned digest is reported' \
  "that release's digest" \
  'sed -i "/^  SHELLCHECK_SHA256:/d" "$root/.github/workflows/runner.yml"'

check_break 'a shellcheck on no pinned release is reported' \
  'pins shellcheck to a release' \
  'sed -i "s|^  SHELLCHECK_VERSION: .*|  SHELLCHECK_VERSION: latest|" "$root/.github/workflows/runner.yml"'

# ---------------------------------------------------------------------------
# The database's live pass (#24)
# ---------------------------------------------------------------------------

# Each of these removes one step of the pass and asserts the run says which. A live pass
# that quietly stops running is the failure mode worth testing for: the job still reports
# green, and it is green about the half of the contract that a file read already covered.

printf '\nLive migration pass violations\n'

check_break 'a database workflow with no database is reported' \
  'starts a database to migrate' \
  'sed -i "/^    services:$/d" "$root/.github/workflows/db.yml"'

check_break 'a healthcheck that probes as the OS user is reported' \
  'names the role and database' \
  'sed -i "s|pg_isready -U ouroboros -d ouroboros|pg_isready|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never applies the migrations is reported' \
  'migrates a clean database' \
  'sed -i "s|^        run: ouroboros-db/scripts/migrate$|        run: true|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never validates what it applied is reported' \
  'validates what it applied' \
  'sed -i "s|^        run: ouroboros-db/scripts/validate$|        run: true|" "$root/.github/workflows/db.yml"'

# The behavioural half. Dropping it leaves a job that proves the migrations *apply* and
# says nothing about what the schema they leave behind refuses.
check_break 'a pass that never asserts the constraints is reported' \
  'asserts what the schema enforces' \
  'sed -i "s|/tests/constraints.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a seeded leg migrated without the overlay is reported' \
  'dev-seed overlay' \
  'sed -i "s| --config flyway.seed.toml||" "$root/.github/workflows/db.yml"'

check_break 'a pass that never asserts the seed is reported' \
  'what the seed put there' \
  'sed -i "s|/tests/seed.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

# The drift check (#710), both halves and the toolchain they need. Each is dropped on its
# own, because a job that runs one of the two is the failure worth naming: the applied
# check alone passes every day until an upgrade lands, and the snapshot check alone can be
# satisfied by a snapshot no database was ever compared against.
check_break 'a pass that never checks the applied schema against BetterAuth is reported' \
  'applied schema still satisfies BetterAuth' \
  'sed -i "/betterauth-schema.mjs --applied/d" "$root/.github/workflows/db.yml"'

check_break 'a pass that never checks the snapshot for drift is reported' \
  'snapshot still describes what BetterAuth expects' \
  'sed -i "/betterauth-schema.mjs --check/d" "$root/.github/workflows/db.yml"'

# The workflow schema drift check (#137), both halves dropped on their own: a query nobody
# hands to the verb validates nothing, and a verb with no query reads no rows.
check_break 'a pass that never reads the seeded workflow definitions is reported' \
  'reads every seeded workflow definition' \
  'sed -i "s|/tests/lib/seeded-definitions.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never validates the seeded workflow definitions is reported' \
  'validates every seeded workflow definition against the DSL schema' \
  'sed -i "/workflow-dsl-drift.mjs/d" "$root/.github/workflows/db.yml"'

# The planning invariants (#276), each half dropped on its own: a suite nobody runs asserts
# nothing, and one never shown a planted cycle cannot be told apart from one asserting nothing.
check_break 'a pass that never asserts the planning invariants is reported' \
  'asserts the planning invariants against the seeded database' \
  'sed -i "s|/tests/planning-invariants.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never plants bad planning rows is reported' \
  'plants bad planning rows' \
  'sed -i "/verify-planning-invariants.sh/d" "$root/.github/workflows/db.yml"'

# The Build Analyzer's (#509): both invariant halves, the engine environment the rediscovery needs,
# the rediscovery itself, and the two filters that carry the analyzer's own changes into ci/db.
check_break 'a pass that never asserts the analyzer invariants is reported' \
  'asserts the analyzer invariants against the seeded database' \
  'sed -i "s|/tests/analyzer-invariants.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never plants bad analysis rows is reported' \
  'plants bad analysis rows' \
  'sed -i "/verify-analyzer-invariants.sh/d" "$root/.github/workflows/db.yml"'

# The Settings page's (#484): both invariant halves, each dropped on its own.
check_break 'a pass that never asserts the settings invariants is reported' \
  'asserts the settings invariants against the seeded database' \
  'sed -i "s|/tests/settings-invariants.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never plants bad settings rows is reported' \
  'plants bad settings rows' \
  'sed -i "/verify-settings-invariants.sh/d" "$root/.github/workflows/db.yml"'

# The Needs-You inbox's (#460): both invariant halves, each dropped on its own.
check_break 'a pass that never asserts the inbox invariants is reported' \
  'asserts the inbox invariants against the seeded database' \
  'sed -i "s|/tests/inbox-invariants.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never plants bad inbox rows is reported' \
  'plants bad inbox rows' \
  'sed -i "/verify-inbox-invariants.sh/d" "$root/.github/workflows/db.yml"'

# Mockup 19's chat seed (#534): both invariant halves, each dropped on its own.
check_break 'a pass that never asserts the chat invariants is reported' \
  'asserts the chat invariants against the seeded database' \
  'sed -i "s|/tests/chat-invariants.sql|/tests/nothing.sql|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never plants bad chat rows is reported' \
  'plants bad chat rows' \
  'sed -i "/verify-chat-invariants.sh/d" "$root/.github/workflows/db.yml"'

check_break 'a rediscovery with no engine environment under it is reported' \
  'prepares the engine environment the rediscovery runs in' \
  'sed -i "s|^        run: uv sync --locked$|        run: true|" "$root/.github/workflows/db.yml"'

check_break 'a pass that never runs the analyzer over the seeded corpus is reported' \
  'runs the change-point analyzer over the seeded corpus' \
  'sed -i "/verify-analyzer-rediscovery.sh/d" "$root/.github/workflows/db.yml"'

check_break 'a db workflow blind to the analyzer it rediscovers with is reported' \
  'runs db.yml engine.yml' \
  'sed -i "/ouroboros_engine\/analysis/d" "$root/.github/workflows/db.yml"'

check_break 'a db workflow blind to the lock pinning the analyzer'"'"'s numerics is reported' \
  'ouroboros-engine/uv.lock runs db.yml engine.yml' \
  'sed -i "/ouroboros-engine\/uv.lock/d" "$root/.github/workflows/db.yml"'

check_break 'a drift check with no workspace installed under it is reported' \
  'installs the workspace' \
  'sed -i "s|^        run: yarn install --immutable$|        run: true|" "$root/.github/workflows/db.yml"'

check_break 'a drift check with no auth configuration built for it is reported' \
  'builds the auth configuration' \
  'sed -i "s|^        run: yarn workspace ouroboros-rest build$|        run: true|" "$root/.github/workflows/db.yml"'

# The routing half of the same feature. A drift check that never runs when the library
# version moves is the one arrangement that reads as passing while proving nothing, so the
# filters that carry ouroboros-rest's two schema-deciding paths into ci/db are asserted
# the same way the steps are.
check_break 'a db workflow blind to the auth configuration is reported' \
  'runs db.yml rest.yml' \
  'sed -i "/ouroboros-rest\/src\/auth/d" "$root/.github/workflows/db.yml"'

check_break 'a db workflow blind to the manifest that pins better-auth is reported' \
  'runs db.yml rest.yml' \
  'sed -i "/ouroboros-rest\/package.json/d" "$root/.github/workflows/db.yml"'

# The pin, in all three places it has to agree. CI proving a PostgreSQL nobody develops
# against is worth less than the minute it costs.
check_break 'a service container drifting from the stack pin is reported' \
  'migrates the PostgreSQL the development stack pins' \
  'sed -i "s|^        image: postgres:17-alpine$|        image: postgres:16-alpine|" "$root/.github/workflows/db.yml"'

check_break 'an assertion client drifting from the stack pin is reported' \
  'from that same image' \
  'sed -i "s|POSTGRES_IMAGE=postgres:17-alpine|POSTGRES_IMAGE=postgres:16-alpine|" "$root/.github/workflows/db.yml"'

# The regression that produced this check: OURO_DB_* in job scope is the last word in
# run.sh'"'"'s precedence, so it silently redirects the tooling suite the same job runs two
# steps earlier — which exists to test that precedence — at this workflow.
check_break 'connection parameters declared job-wide are reported' \
  'out of the tooling tests' \
  'sed -i "s|^    steps:$|    env:\n      OURO_DB_HOST: localhost\n\n    steps:|" "$root/.github/workflows/db.yml"'

check_break 'a development stack that pins no PostgreSQL at all is reported' \
  'the compose stack pins a PostgreSQL version' \
  'sed -i "s|^    image: postgres:17-alpine$|    image: postgres|" "$root/docker-compose.yml"'

# ---------------------------------------------------------------------------
# The published images
# ---------------------------------------------------------------------------

# An image is its module in the form something other than a laptop runs, so the two things
# worth breaking are the order — nothing ships that ci/<module> has not proved — and the
# rule that a pull request builds it without a credential. Everything else about an image
# is scripts/verify-dev-env.sh'"'"'s subject, or its module'"'"'s own container test'"'"'s,
# and is broken in those suites.
#
# db.yml is the workflow most of these break, because it is the one with the longest-
# standing publish job; the cases that break another module are the ones that would pass
# against a check written for db.yml alone.

printf '\nPublished image violations\n'

check_break 'a module with no image to publish is reported' \
  'an image to publish' \
  'rm "$root/ouroboros-db/Dockerfile"'

check_break 'a workflow that publishes nothing is reported' \
  'db\.yml publishes it' \
  'sed -i "s|^  publish:$|  x-publish:|" "$root/.github/workflows/db.yml"'

# The same, one module over. Without it the loop could be checking db.yml four times.
check_break 'a TypeScript module that publishes nothing is reported' \
  'ui\.yml publishes it' \
  'sed -i "s|^  publish:$|  x-publish:|" "$root/.github/workflows/ui.yml"'

check_break 'an engine image published without waiting for ci/engine is reported' \
  'until ci/engine has passed' \
  'sed -i "/^    needs: ci$/d" "$root/.github/workflows/engine.yml"'

check_break 'a publish job under another name is reported' \
  'reports as publish/db' \
  'sed -i "s|^    name: publish/db$|    name: images|" "$root/.github/workflows/db.yml"'

# The one that matters most: without `needs: ci`, a tag moves for a schema whose
# migrations were never applied to anything.
check_break 'an image published without waiting for ci/db is reported' \
  'until ci/db has passed' \
  'sed -i "/^    needs: ci$/d" "$root/.github/workflows/db.yml"'

check_break 'a build of some other Dockerfile is reported' \
  'builds that Dockerfile' \
  'sed -i "s|file: ouroboros-db/Dockerfile|file: Dockerfile|" "$root/.github/workflows/db.yml"'

check_break 'a build context of the whole repository is reported' \
  'db\.yml builds it from ouroboros-db' \
  'sed -i "s|^          context: ouroboros-db$|          context: .|" "$root/.github/workflows/db.yml"'

# The mirror of it, and the reason the context is checked per module rather than pinned to
# the module directory for all four: ouroboros-rest is a Yarn workspace, so the root *is*
# its context and a module-directory build could not run an immutable install at all.
check_break 'a workspace image built from its own directory is reported' \
  'rest\.yml builds it from \.' \
  'sed -i "s|^          context: \.$|          context: ouroboros-rest|" "$root/.github/workflows/rest.yml"'

# A fork'"'"'s pull request carries no secrets, so a credentialed step that runs on one
# cannot succeed — and on any pull request it would move a tag nobody has merged.
check_break 'a push that is not held back on a pull request is reported' \
  'stop on a pull request' \
  'sed -i "/^      - name: Push the image$/{n;/if:/d;}" "$root/.github/workflows/db.yml"'

check_break 'a login that is not held back on a pull request is reported' \
  'stop on a pull request' \
  'sed -i "/^      - name: Log in to registry$/{n;/if:/d;}" "$root/.github/workflows/db.yml"'

# The other half of that rule: the build itself must *not* be gated, or a broken
# Dockerfile is a merge failure instead of a pull request failure.
check_break 'an image never built on a pull request is reported' \
  'on a pull request too' \
  'sed -i "s|^          push: false$|          push: true|" "$root/.github/workflows/db.yml"'

check_break 'an image published without an immutable tag is reported' \
  'cannot move' \
  'sed -i "/ouroboros-db:\${{ github.sha }}/d" "$root/.github/workflows/db.yml"'

check_break 'an image published without the short commit tag is reported' \
  'and with the short commit' \
  'sed -i "/ouroboros-ui:\${{ steps.commit.outputs.short }}/d" "$root/.github/workflows/ui.yml"'

check_break 'a short commit that is never computed is reported' \
  'rest\.yml names the short commit' \
  'sed -i "/GITHUB_SHA::7/d" "$root/.github/workflows/rest.yml"'

check_break 'an image published to another registry is reported' \
  'db\.yml publishes to GHCR' \
  'sed -i "s|REGISTRY: ghcr.io/nobudata|REGISTRY: registry.example.com|" "$root/.github/workflows/db.yml"'

check_break 'a login to another registry is reported' \
  'db\.yml logs in to GHCR' \
  'sed -i "s|^          registry: .*$|          registry: registry.example.com|" "$root/.github/workflows/db.yml"'

check_break 'a publish job that may not push packages is reported' \
  "engine\.yml's publish job may push packages" \
  'sed -i "/^      packages: write$/d" "$root/.github/workflows/engine.yml"'

check_break 'a publish job holding a registry secret is reported' \
  'holds no repository secret' \
  'sed -i "s|password: .*github.token.*$|password: \${{ secrets.DOCKER_PASSWORD }}|" "$root/.github/workflows/db.yml"'

check_break 'a stack release reading another registry is reported' \
  'release\.yml reads the images from GHCR' \
  'sed -i "s|REGISTRY: ghcr.io/nobudata|REGISTRY: registry.example.com|" "$root/.github/workflows/release.yml"'

check_break 'an override that pulls some other image is reported' \
  'pulls ouroboros-rest' \
  'sed -i "s|nobudata/ouroboros-rest|elsewhere/ouroboros-rest|" "$root/docker-compose.ghcr.yml"'

check_break 'an override that can still build locally is reported' \
  'builds none of the three locally' \
  'sed -i "0,/build: !reset null/{/build: !reset null/d}" "$root/docker-compose.ghcr.yml"'

# ---------------------------------------------------------------------------
# Documentation
# ---------------------------------------------------------------------------

printf '\nDocumentation violations\n'

check_break 'a status check the conventions never mention is reported' \
  'documents the ci/engine check' \
  'sed -i "/ci\/engine/d" "$root/docs/CONVENTIONS.md"'

check_break 'conventions that never mention ci/docs are reported' \
  'documents the ci/docs check' \
  'sed -i "/ci\/docs/d" "$root/docs/CONVENTIONS.md"'

check_break 'a README that never names the checks is reported' \
  'README\.md names the status checks' \
  'sed -i "s|ci/ui|the UI check|" "$root/README.md"'

# ---------------------------------------------------------------------------
# Command line
# ---------------------------------------------------------------------------

printf '\nCommand line\n'

out=$("$VERIFY" --help 2>&1)
status=$?
check_equals 0 "$status" '--help exits zero'
check_matches "$out" 'Usage:' '--help prints the usage'

out=$("$VERIFY" --nonsense 2>&1)
status=$?
check_equals 2 "$status" 'an unknown argument exits 2'

out=$("$VERIFY" --root 2>&1)
status=$?
check_equals 2 "$status" '--root without a directory exits 2'

# ---------------------------------------------------------------------------
# This repository
# ---------------------------------------------------------------------------

printf '\nThis checkout\n'

REPO_ROOT=$(dirname -- "$SCRIPTS_DIR")
run_verify "$REPO_ROOT"
check_equals 0 "$status" 'the committed tree satisfies every check'

check_summary
