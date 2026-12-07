# Deploying Ouroboros on a single host

A runbook for taking a clean VM to a working GitHub login on your own domain, using the
published images. It is the short, ordered version; the facts behind each step live in the
operator documentation (`ouroboros-docs/docs/administration/`), which this file never
contradicts. [`HOSTING.md`](../HOSTING.md) is the engineering reference for hostnames and
per-container configuration.

`app.example.com` is the placeholder domain throughout.

## 0. What you need

| Item | Notes |
|---|---|
| A Linux host | Docker Engine with Compose 2.24 or newer; ports 80/443 open to the internet. |
| A DNS name | `app.example.com` pointing at the host. Add `farm.example.com` only for a build farm. |
| A TLS certificate | For `app.example.com` (a public CA, or your own). |
| A GitHub OAuth app | **Authorization callback URL:** `https://app.example.com/api/auth/callback/github`. Note the client id and secret. |
| A release to run | A stack release such as `v0.1.0` (see [Releases](../ouroboros-docs/docs/administration/releases.mdx)), or `latest`. |

## 1. Lay out the deployment

Follow [Deploying with Docker Compose](../ouroboros-docs/docs/administration/deploy/compose.mdx)
to create the deployment directory: `compose.yml`, `.env`, `proxy/` and `searxng/settings.yml`.
That `compose.yml` pulls `ouroboros-db`, `-engine`, `-rest` and `-ui` from `registry.apiome.dev`
under one `OURO_VERSION`. The registry needs a login: run `docker login registry.apiome.dev` on the
host first, with the credentials from whoever provides your Ouroboros images.

## 2. Production environment checklist

Fill `.env` and confirm each line before first start.

- [ ] **Every secret is generated** (`openssl rand -base64 32`): `OURO_DB_PASSWORD`,
      `OURO_ENGINE_SHARED_SECRET`, `BETTER_AUTH_SECRET`, `OURO_VAULT_MASTER_KEY`. None is a value
      from a repository `.env.example`.
- [ ] **`OURO_VAULT_MASTER_KEY` is copied somewhere other than this host and its backups.**
      Losing it loses every stored provider credential.
- [ ] **Four addresses are exactly `https://app.example.com`** — `BETTER_AUTH_URL`,
      `OURO_UI_URL` and `OURO_CORS_ORIGINS` on `rest`, and the OAuth app's callback
      (`…/api/auth/callback/github`). `BETTER_AUTH_URL` is *not* REST's address here.
- [ ] **`OURO_GITHUB_CLIENT_ID` / `OURO_GITHUB_CLIENT_SECRET`** are the OAuth app's.
- [ ] **No development bypass.** The email-and-password sign-in exists only on a non-production
      build, and the published images are production builds. The migration job runs without the
      development seed unless you name the seed on its command line; never do.
- [ ] **Only the proxy publishes a port** (`443`). No `ports:` on `db`, `engine`, `rest`, `ui`.
- [ ] **`.env` is not in a repository** and is readable only by the account running compose.

## 3. TLS and the reverse proxy

TLS is terminated at the nginx `proxy` service of the compose file.

1. Put the certificate and key in `proxy/certs/` as `app.example.com.pem` and `.key`.
2. Create `proxy/app.conf` from [The application host](../ouroboros-docs/docs/administration/deploy/app-host.mdx).
   It proxies **everything** to `ui:3000` and nothing to `rest:4000` — proxying `/api/` to REST
   would expose `/internal/*`.
3. The site must be `https://`: the session cookie is `__Secure-`, which browsers accept only
   from a secure origin.
4. With a build farm, add the gateway from
   [The farm gateway](../ouroboros-docs/docs/administration/deploy/farm-gateway.mdx). Without
   one, remove the `farm.conf` mount and the four `OURO_FARM_*` variables.

Using an existing proxy (Caddy, Traefik, a cloud load balancer) is fine if it forwards
`Host` and `X-Forwarded-Proto: https` to `ui:3000` and routes no other service.

## 4. Bring it up

```bash
docker compose pull
docker compose up -d --wait
docker compose ps        # every service healthy; migrate exited (0)
```

Then open `https://app.example.com` and choose **Continue with GitHub**. A first sign-in with no
workspace creates a personal one; that is the working login. Work through the
[Go-live checklist](../ouroboros-docs/docs/administration/deploy/checklist.mdx) before
inviting anyone.

## 5. Backups

A complete backup is three things; see
[Operations § Backups](../ouroboros-docs/docs/administration/operations.mdx#backups).

| What | How |
|---|---|
| PostgreSQL `ouroboros` | Nightly dump, stored off the host (below). |
| `OURO_VAULT_MASTER_KEY` | With your other production secrets, never beside the dumps. |
| Artifact store | The `ouroboros-artifacts` volume (or the S3 bucket in `OURO_ARTIFACT_STORE`). |

```bash
# Backup (run from the deployment directory; schedule it with cron or a systemd timer)
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" --format=custom ouroboros' \
  > ouroboros-$(date -u +%F).dump
```

### Restore

```bash
docker compose stop ui rest engine
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" ouroboros && createdb -U "$POSTGRES_USER" ouroboros'
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" --dbname=ouroboros' < ouroboros-<date>.dump
docker compose run --rm migrate      # brings an older dump's schema up to the running version
docker compose up -d --wait          # with the SAME OURO_VAULT_MASTER_KEY as the backup
```

Rehearse a restore on a scratch host before you need it. A restore brings back everything the
dump held, including workspaces deleted since.

## 6. Upgrading and migrations

1. **Back up** (§ 5). Migrations only move forward.
2. Read the new release's **Operator notes** on [Releases](../ouroboros-docs/docs/administration/releases.mdx).
3. Set `OURO_VERSION` in `.env` to the new release.
4. `docker compose pull && docker compose up -d --wait`. A changed `ouroboros-db` image re-runs
   `migrate` before `rest` starts; check `docker compose ps` shows it `exited (0)`.
5. Confirm `curl -s https://app.example.com/api/v1 | jq -r .release` reports the new release.

**Rolling back** means restoring the pre-upgrade backup (§ 5), then setting `OURO_VERSION` back.
There are no down-migrations, and an older `ouroboros-db` image applies nothing to a newer schema.
`docker compose run --rm migrate info` shows what is applied and pending.

## 7. Accepting the deployment

Once the stack is up and two runners are online, prove it end to end with one live run: a
planned build failure, a runner stopped mid-job, and a draft pull request. The procedure is
[Your first live run](../ouroboros-docs/docs/administration/deploy/first-live-run.mdx); the script
is `scripts/live-slice-acceptance.sh --rc1` ([`docs/acceptance/README.md`](acceptance/README.md)).
The release it records is the checkpoint the next upgrade (§ 6) starts from.

A deployment that develops this repository itself has one more acceptance: the three skill
workflows run as a chain on a self-build pool. The procedure is
[Developing Ouroboros with Ouroboros](../ouroboros-docs/docs/administration/deploy/overview.mdx#developing-ouroboros-with-ouroboros);
the script is `scripts/skill-chain-acceptance.sh` ([`docs/acceptance/README.md`](acceptance/README.md)).

## 8. Troubleshooting

[Operations § Troubleshooting](../ouroboros-docs/docs/administration/operations.mdx#troubleshooting)
and the "What can go wrong" list on the compose page cover the failures seen in practice.
