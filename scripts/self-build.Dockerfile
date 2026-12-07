# self-build.Dockerfile — the job image of the self-build pool (FQ.6, #2119).
#
# Everything scripts/self-build.sh needs to build and unit-test every module of this repository
# in one container: Node 24 with corepack (Yarn 4), Python 3.12 through uv, Go 1.24 with
# golangci-lint and shellcheck, and PostgreSQL 17 with Flyway for ouroboros-db's tests. It holds
# no source and no secrets: the runner mounts the job's checkout as the working directory.
#
#   docker build -f scripts/self-build.Dockerfile -t <your registry>/ouroboros-self-build:1 scripts
#
# Name the pushed image as the pool's image on the Build Farm page, and give the pool's `build`
# and `test` nodes the commands `scripts/self-build.sh build` and `scripts/self-build.sh test`.
#
# Jobs run as `build` (uid 10001, the uid of the published runner image), never root: PostgreSQL
# refuses to start as root, and the runner's own tests expect a user the kernel can refuse.

FROM golang:1.24-bookworm AS go
# The version ci/runner pins (.github/workflows/runner.yml). It needs a newer Go than the module
# does, so this stage alone may fetch one; the final image keeps Go 1.24.
RUN GOTOOLCHAIN=auto go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.13.2

FROM node:24-bookworm

# PostgreSQL 17 from the PostgreSQL project's own repository; Debian's is older. A JRE for Flyway.
RUN install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
      https://www.postgresql.org/media/keys/ACCC4CF8.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
      > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      postgresql-17 shellcheck make git ca-certificates default-jre-headless \
 && rm -rf /var/lib/apt/lists/*

COPY --from=go /usr/local/go /usr/local/go
COPY --from=go /go/bin/golangci-lint /usr/local/bin/golangci-lint
# The versions the engine image and the compose stack pin.
COPY --from=ghcr.io/astral-sh/uv:0.11.8 /uv /usr/local/bin/uv
COPY --from=flyway/flyway:13 /flyway /opt/flyway

RUN corepack enable \
 && ln -s /opt/flyway/flyway /usr/local/bin/flyway \
 && groupadd -g 10001 build \
 && useradd -m -u 10001 -g build build

ENV PATH=/usr/lib/postgresql/17/bin:/usr/local/go/bin:$PATH \
    UV_PYTHON=3.12 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0

USER build
WORKDIR /home/build
