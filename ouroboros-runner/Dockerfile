# The runner image (#1844): the released binary in a small runtime, for operators who run
# workers in containers.
#
# It is NOT built from source. The build context is a release directory — what `make release`
# writes to dist/<VERSION>/ — so the bytes in the image are the bytes SHA256SUMS covers and
# the ones the binary release publishes:
#
#   make release
#   docker buildx build --platform linux/amd64,linux/arm64 \
#     -f Dockerfile -t ouroboros-runner:$(cat VERSION) dist/$(cat VERSION)
#
# Behaviour an operator relies on:
#   * State lives on the VOLUME /var/lib/ouroboros-runner. `enroll` writes the identity there
#     and `run` reads it, so a restarted container keeps its identity and never re-enrolls.
#   * Enrollment comes from the environment: OURO_RUNNER_SERVER and OURO_RUNNER_TOKEN.
#   * The container executor needs a Docker or Podman daemon. The image carries none; mount the
#     host socket at /var/run/docker.sock, where the agent looks for it, and the runner uses it.
#     Without the mount the agent says it has no container executor and declines those jobs.
#   * The agent dials out and listens on nothing, so the image EXPOSEs nothing.
FROM alpine:3.21

ARG TARGETARCH

# git: the agent checks out each job's repository at its pinned commit when git is on PATH.
# ca-certificates: it verifies the control plane against the system's roots by default.
RUN apk add --no-cache git ca-certificates \
 && addgroup -S -g 10001 runner \
 && adduser -S -u 10001 -G runner -h /var/lib/ouroboros-runner runner \
 && install -d -o runner -g runner -m 0700 /var/lib/ouroboros-runner

COPY --chmod=0755 ouroboros-runner-linux-${TARGETARCH} /usr/local/bin/ouroboros-runner

ENV OURO_RUNNER_STATE_DIR=/var/lib/ouroboros-runner
VOLUME /var/lib/ouroboros-runner
USER runner
WORKDIR /var/lib/ouroboros-runner

ENTRYPOINT ["ouroboros-runner"]
CMD ["run"]
