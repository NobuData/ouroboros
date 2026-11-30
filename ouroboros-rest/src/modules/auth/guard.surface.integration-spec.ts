import { API_BASE_PATH } from "../../application";
import { ApiHarness, ORGS, type Method, type Person } from "../../testing/harness.fixture";
import { bodyOf } from "../../testing/integration.fixture";
import type { ErrorEnvelope } from "../errors/error.envelope";
import { AUTH_ERRORS } from "./auth.errors";
import { INTERNAL_KEY_HEADER } from "../engine/engine.contract";
import {
  INTERNAL_SURFACE,
  routeTable,
  SHIPPED_PUBLIC_SURFACE,
  type Route,
} from "./route.table.fixture";

/**
 * **The public surface, enumerated — as answers.**
 *
 * [#715](https://github.com/NobuData/ouroboros/issues/715)'s last bullet: *guard coverage —
 * the route-table enumeration #703 introduces, run here against the real app.*
 *
 * `guard.surface.spec.ts` walks the same table and reads the exemption **metadata**. That is
 * the cheap half and it runs on save, and it is not the whole claim: a guard that read the
 * right metadata and then let everybody through would satisfy it completely. What it cannot
 * do is send a request, because it starts no database — every authenticated route in this
 * service reads one to answer, so the furthest a request gets there is the pool.
 *
 * This one sends the request. Every route the application registered, over a socket, against
 * a migrated PostgreSQL, in both directions:
 *
 *   * **With no session**, every protected route must answer `401` — and answer it in this
 *     service's envelope, because a stranger's experience of the boundary is the envelope
 *     rather than the status line.
 *   * **With a session**, every one of them must answer something else. Without that half,
 *     a guard that refused everything would pass the first.
 *   * **The five exempt routes** must answer without a session, which is the failure mode
 *     that takes a healthy service off the network: a probe behind authentication reports
 *     the service unhealthy the moment authentication is what is broken.
 *
 * The list is `SHIPPED_PUBLIC_SURFACE` and the walk is `route.table.fixture.ts`, shared with
 * the unit suite — one written-down specification, asked two different questions. A route
 * added later is in both without anybody adding a test to either.
 *
 * ```bash
 * yarn test:integration
 * ```
 */

/**
 * A value for each path parameter the tenancy routes take.
 *
 * They only have to be *well-formed*, never to exist. A guard runs before the validation pipe
 * and long before a handler, so a protected route refuses a stranger whatever these say — and
 * for a signed-in caller the assertion is only *not 401*, which a `404` satisfies.
 *
 * They are well-formed anyway, and deliberately: a `422` and a `401` are both "not 200", so a
 * malformed id would let the signed-in half pass for the wrong reason — the pipe refusing
 * rather than the guard admitting.
 */
const PARAMETERS: Readonly<Record<string, string>> = {
  // 32 characters, which is `ORGANIZATION_ID_PATTERN`'s other shape — see
  // `organizations.integration-spec.ts` for why this is not a uuid.
  orgId: "a".repeat(32),
  domainId: "9f1c0a5e-0f6d-4a1b-9d5e-2b8f3c7a4e10",
  login: "acme-robotics",
  name: "ouroboros",
  // `GET /api/v1/runs/:id` (#71). A well-formed uuid, so the guard's answer — not the
  // pipe's 422 — is what this suite observes.
  id: "4d2a8b31-7c65-4e0a-9f38-1b6c2d5e7a94",
  // `PUT /api/v1/routing/routes/:taskKind` (#195). Lower-case kebab, which is the shape
  // `task_kinds.name` is constrained to — so the pipe would let it through and whatever this
  // suite sees is the guard's answer.
  taskKind: "implement",
  // `GET /api/v1/registry/import/:connectionId/candidates` (#587). A well-formed uuid, for the
  // reason above: the pipe refuses anything else, and a `422` would let the signed-in half
  // pass without the guard having admitted anything.
  connectionId: "6f1d2c3b-4a59-4e87-9c10-2d3e4f5a6b70",
  // `GET /api/v1/workflows/:slug/code` (#167). Lower-case kebab, which is `workflows_slug_format`,
  // so the pipe lets it through and what this suite sees is the guard's answer.
  slug: "standard-fix",
  // `POST /internal/runs/:id/controls/:controlId/ack` (#306). A well-formed uuid, so a worker
  // holding the key reaches the handler rather than the pipe's 422.
  controlId: "c0000000-0000-4000-8000-000000000001",
  // `POST /api/v1/inbox/items/:id/actions/:actionId` (#462). A declared action id's shape, so the
  // pipe lets it through and what this suite sees is the guard's answer.
  actionId: "allow_once",
  // `POST /api/v1/test-runs/:id/cases/:caseId/classify` (#332). A well-formed uuid, so the
  // guard's answer — not the pipe's 422 — is what this suite observes.
  caseId: "5eed0035-0000-4000-8000-000000000001",
  // `GET /api/v1/flakes/cases/:caseKey` (#331). 64 lowercase hex digits — V051's case key shape —
  // so the pipe lets it through and what this suite sees is the guard's answer.
  caseKey: "c".repeat(64),
  // The planning surface's four (#272, #274, #280). Uuids everywhere but `:key`, which is a
  // draft's key within its batch and is free text to the router. **These were missing**: AL.4
  // landed `/planning/…` routes without revisiting this list, so every walk of the table threw
  // here and both assertions below have been failing since. Added with #250 because that ticket
  // is what noticed — a suite that cannot enumerate the routes cannot say anything about the
  // two it added.
  batch: "2f6b1c04-5d83-4a17-9e20-3c4d5e6f7a81",
  epic: "8a1b2c3d-4e5f-4061-9273-84950a1b2c3d",
  key: "ah-2-enrollment",
  source: "5d4c3b2a-1908-4f76-8e5d-4c3b2a190807",
  // `DELETE /api/v1/farm/runners/:runnerId/certificate` (#250). A well-formed uuid, for the
  // reason above: `ParseUUIDPipe` refuses anything else, and a `422` would let the signed-in
  // half pass without the guard having admitted anything.
  runnerId: "9c4ab7f0-2d31-4e55-8a0b-6f1c2d3e4a5b",
  // `POST /api/v1/pull-requests/:id/criteria/:criterionId/verify` and
  // `DELETE …/evidence/:evidenceId` (#359). Well-formed uuids, so the guard's answer — not the
  // pipe's 422 — is what this suite observes.
  criterionId: "5eed003e-0000-4000-8000-000000005141",
  evidenceId: "5eed003f-0000-4000-8000-000000051411",
  // `POST /api/v1/pull-requests/:id/thread/:entryId/resolve` (#368). **This was missing**: the
  // route landed without an entry here, so every walk of the table threw. Added with #369, whose
  // `PATCH …/merge-plan` this suite could not otherwise be shown to cover.
  entryId: "5eed0040-0000-4000-8000-000000005144",
  // `GET /runner/:version/:file` (#248). A release version and one of the five file names a
  // release holds, so what a stranger gets is the route's own answer — `404` from a suite that
  // configures no releases directory — rather than a refusal of the shape.
  version: "0.5.0",
  file: "SHA256SUMS",
  // `GET /api/v1/onboarding/detection/scans/:scanSeq` (#384). **This was missing**: the route
  // landed without an entry here, so every walk of the table threw. Added with #386, whose two
  // onboarding routes this suite could not otherwise be shown to cover. A positive whole number,
  // so the pipe lets it through and what this suite sees is the guard's answer.
  scanSeq: "1",
  // `/api/v1/facts/:factId…` and `DELETE …/anchors/:anchorId` (#411). Well-formed uuids — the
  // seed's legacy-timer fact and its anchor — so the guard's answer, not the pipe's 422, is what
  // this suite observes.
  factId: "5eed0044-0000-4000-8000-000000000005",
  anchorId: "5eed0045-0000-4000-8000-000000000005",
  // `POST /api/v1/knowledge/playbooks/from-run/:runId` (#415). A well-formed uuid. The entry was
  // missing, and this walk throws on the first parameter it cannot fill — so it is added with
  // #440's, whose routes the walk could not otherwise reach.
  runId: "4d2a8b31-7c65-4e0a-9f38-1b6c2d5e7a94",
  // `/api/v1/insights/digest/unsubscribe/:token` (#440). Shaped like a token and carried by no
  // send — so the public route answers its own `404` page rather than the session guard's 401.
  // `/api/v1/inbox/answer/:token` (#463) reads it as no action token and answers its own `404`.
  token: `ouro_unsub_${"A".repeat(43)}`,
  // `PATCH`/`DELETE /api/v1/settings/members/:memberId` (#485). A BetterAuth member id is free
  // text to the router, so any word reaches the guard.
  memberId: "member-1",
  // `POST /api/v1/settings/webhooks/:id/deliveries/:deliveryId/redeliver` (#487). A uuid, as
  // `ParseUUIDPipe` requires — but the guard answers before any pipe runs.
  deliveryId: "5eed0077-0000-4000-8000-000000000006",
  // `/api/v1/research/competitors/:competitorId/watches/:watchId` (#616). Well-formed uuids. The
  // entries were missing, and this walk throws on the first parameter it cannot fill — so they
  // are added with #618's, whose routes the walk could not otherwise reach.
  competitorId: "5eed0094-0000-4000-8000-000000000001",
  watchId: "5eed0094-0000-4000-8000-000000000011",
  // `/api/v1/research/document-imports/:importId` (#618). A well-formed uuid no workspace holds.
  importId: "5eed009a-0000-4000-8000-0000000000ff",
  // `/api/v1/research/investigations/:investigationId/{brief,sources,brief/export}` (#621). A
  // well-formed uuid no workspace holds.
  investigationId: "5eed0084-0000-4000-8000-0000000000ff",
  itemId: "5eed0096-0000-4000-8000-0000000000ff",
  // `…/roadmap/suggestions/:suggestionId/{apply,dismiss}` (#624). A well-formed uuid no document holds.
  suggestionId: "5eed0097-0000-4000-8000-0000000000ff",
  // `POST /api/v1/admin/accounts/:userId/{approve,deny}` (account approval). An id no account
  // holds; the session guard answers before the service could look.
  userId: "5eed009d-0000-4000-8000-0000000000ff",
  // `DELETE /api/v1/admin/preapproved-emails/:email` (account approval). A well-formed address.
  email: "nobody@example.test",
  // `GET`/`PATCH /api/v1/settings/notifications/:kind`. A core route kind, so what this
  // suite sees is the guard's answer rather than the service's unknown-kind refusal. Missing
  // until #2084, so every walk of the table threw here.
  kind: "daily_digest",
  // `/internal/runs/:id/builds/:jobId{,/cancel}` (#265). A well-formed uuid no build holds.
  // Missing until #2084, for the same reason.
  jobId: "5eed00a0-0000-4000-8000-0000000000ff",
  // `/api/v1/workflows/:id/dry-runs/:dryRunId…` and the Copilot's
  // `…/sessions/:sessionId/messages/:messageId/answers`. Well-formed uuids no workspace holds, as
  // `ParseUUIDPipe` requires. Missing until #2084.
  dryRunId: "5eed00a1-0000-4000-8000-0000000000ff",
  sessionId: "5eed00a2-0000-4000-8000-0000000000ff",
  messageId: "5eed00a3-0000-4000-8000-0000000000ff",
  // `POST /internal/research/tools/:slug/:op`. An operation the web tool has, so the key — not
  // the router — is what this suite sees answer. Missing until #2084.
  op: "search",
};

/**
 * A route's path with every `:name` replaced by something a client could really have sent.
 *
 * @param path - The path as the router declares it.
 * @returns The path to request.
 * @throws {Error} When the route takes a parameter this file has no value for — which is a
 *   route added without this list being revisited, and is worth failing on rather than
 *   requesting `/api/v1/orgs/:newThing/…` and reading whatever comes back.
 */
function withParameters(path: string): string {
  return path.replaceAll(/:([^/]+)/g, (_match, parameter: string) => {
    const value = PARAMETERS[parameter];

    if (value === undefined) {
      throw new Error(
        `No test value for the path parameter :${parameter} in ${path}. Add one to ` +
          "PARAMETERS in guard.surface.integration-spec.ts.",
      );
    }

    return value;
  });
}

/** A body that will get past no validator, and is not meant to — see {@link PARAMETERS}. */
const NOTHING = {};

/** The verbs the harness can send, which every route in the table has to be one of. */
const SENDABLE: readonly Method[] = ["get", "post", "put", "patch", "delete"];

describe("what the guard actually answers, for every route in the table", () => {
  let api: ApiHarness;
  let routes: Route[];
  let person: Person;

  beforeAll(async () => {
    api = await ApiHarness.start();
    routes = routeTable(api.nest);
    person = await api.signUp();
  });

  afterAll(() => api.close());

  // No `truncate` between tests. The person signed in above has to survive the whole file,
  // and nothing below writes a row it does not immediately forget: every request is either
  // refused before a handler runs or answered by a read.

  /**
   * Send one route's request.
   *
   * @param route - Which.
   * @param as - Whose browser, or `undefined` for a stranger.
   * @returns The response.
   */
  async function call(route: Route, as?: Person): Promise<{ status: number; body: unknown }> {
    const method = route.method.toLowerCase();

    if (!SENDABLE.includes(method as Method)) {
      // A verb the harness cannot send is a route this file would silently skip, and a
      // silently skipped route is exactly the hole the enumeration exists to close.
      throw new Error(
        `${route.signature} uses ${route.method}, which src/testing/harness.fixture.ts's ` +
          "`Method` does not cover. Widen it rather than leaving the route unasserted.",
      );
    }

    const path = withParameters(route.path);
    const send =
      as === undefined ? api.anonymous(method as Method, path) : api.as(as)(method as Method, path);

    return method === "get" || method === "delete" ? send : send.send(NOTHING);
  }

  it("walked the whole route table, not a corner of it", () => {
    // A walk that silently found nothing would make every assertion below vacuously true. The
    // floor is the one `guard.surface.spec.ts` carries, for the reason it gives there — a
    // number that has to move *down* is a route that stopped existing, and deserves a look.
    expect(routes.length).toBeGreaterThanOrEqual(16);
    expect(routes.filter((route) => route.anonymous)).not.toHaveLength(0);
    expect(routes.filter((route) => !route.anonymous)).not.toHaveLength(0);
  });

  it("agrees with the metadata the unit suite reads", () => {
    // The same assertion `guard.surface.spec.ts` makes, restated against an application built
    // over a real database. It is not redundant: this one is built by `createApplication` with
    // a pool that connects, and a module that only registers a controller when it can reach
    // the database would show up as a difference between the two lists.
    expect(
      routes.filter((route) => route.anonymous && !route.internal).map((route) => route.signature),
    ).toEqual(SHIPPED_PUBLIC_SURFACE);
    expect(routes.filter((route) => route.internal).map((route) => route.signature)).toEqual(
      INTERNAL_SURFACE,
    );
  });

  describe("a browser with no session", () => {
    it("is refused by every route that is not on the list", async () => {
      // One test rather than `it.each`, because the useful failure names *which* routes let a
      // stranger through — a list, at once — rather than one red row per run.
      const admitted: string[] = [];

      for (const route of routes.filter((each) => !each.anonymous)) {
        const { status } = await call(route);

        if (status !== 401) {
          admitted.push(`${route.signature} → ${status}`);
        }
      }

      expect(admitted).toEqual([]);
    });

    it("is refused in this service's envelope, not the library's", async () => {
      // The boundary a stranger meets is `error.filter.ts`'s shape, and `details` is empty
      // because a request that was never authenticated has nothing to be told about its
      // fields. It is asserted on one route rather than on all of them: the envelope is the
      // filter's, and the filter is the same object for every route above.
      const response = await api.anonymous("get", ORGS).expect(401);

      expect(bodyOf<ErrorEnvelope>(response)).toEqual({
        code: AUTH_ERRORS.unauthenticated,
        message: expect.any(String) as string,
        details: {},
      });
    });

    it("is refused before the validation pipe, so it learns nothing about the shape", async () => {
      // A guard runs before a pipe. Without that ordering a malformed body would be a `422`
      // that told somebody with no session which fields exist.
      const response = await api
        .anonymous("post", `${ORGS}/${PARAMETERS.orgId}/github-orgs`)
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ nonsense: true }));

      expect(response.status).toBe(401);
    });

    it("is let through by every route that is on it", async () => {
      // The other failure mode, and the expensive one: a probe that closes takes every replica
      // off the network. `not 401` rather than `200`, because two of the five answer something
      // else on purpose — `/health/ready` is a `503` when a dependency is down, and
      // `POST /auth/discover` with no body is a `422` from the pipe that runs *after* the
      // guard, which is the assertion rather than a compromise.
      //
      // The internal routes are excluded, and that exclusion is #224's whole point: they are
      // `anonymous` because their caller holds no session, and a stranger must get `401` from
      // every one of them. The section below is where that is asserted.
      //
      // And "not the session guard's `401`" rather than "not `401`": a route on the list may still
      // refuse a caller that lacks *its own* credential — the artifact upload answers a request
      // with no upload token `401 farm_artifact_upload_refused` (#330) — and that refusal is the
      // route's, not the session guard's. What must never happen is the session guard refusing it.
      const refused: string[] = [];

      for (const route of routes.filter((each) => each.anonymous && !each.internal)) {
        const response = await call(route);

        if (
          response.status === 401 &&
          (response.body as Partial<ErrorEnvelope>).code === AUTH_ERRORS.unauthenticated
        ) {
          refused.push(route.signature);
        }
      }

      expect(refused).toEqual([]);
    });

    it("is refused by every route on the engine-facing surface", async () => {
      // The category a browser can never reach, whatever it holds. A cookie is not a shared
      // secret, so the answer is the same `401` a stranger gets — and it is the *guard's*,
      // which is why this runs against a real database where a handler could otherwise have
      // answered something.
      const admitted: string[] = [];

      for (const route of routes.filter((each) => each.internal)) {
        const { status } = await call(route);

        if (status !== 401) {
          admitted.push(`${route.signature} → ${status}`);
        }
      }

      expect(admitted).toEqual([]);
    });
  });

  describe("a worker carrying the internal key", () => {
    it("is admitted by every route on the engine-facing surface", async () => {
      // Without this the section above would pass against a guard that refused everything,
      // which is the shape of every over-corrected authentication bug — and the internal
      // surface is the one where nobody would notice for a while, because its caller is a
      // background process rather than a person looking at a screen.
      //
      // `not 401` is again the honest claim: past the guard, the lease route answers `422`
      // to the empty body this file sends and the proxy answers the `501` it documents.
      const refused: string[] = [];

      for (const route of routes.filter((each) => each.internal)) {
        const response = await api
          .anonymous(route.method.toLowerCase() as Method, withParameters(route.path))
          .set(INTERNAL_KEY_HEADER, api.configuration.engineSharedSecret)
          .send(NOTHING);

        if (response.status === 401) {
          refused.push(route.signature);
        }
      }

      expect(refused).toEqual([]);
    });
  });

  describe("a browser carrying a session", () => {
    it("is admitted by every protected route", async () => {
      // Without this the suite above would pass against a guard that refused everything, which
      // is the shape of every over-corrected authentication bug.
      //
      // `not 401` is the honest claim: what these routes then answer is a `404` for a
      // workspace that does not exist, a `422` for a body this test did not bother to compose,
      // or a `200` — and which one is the subject of the suites that own those routes, not of
      // this one. What matters here is that the guard is no longer the thing refusing.
      const refused: string[] = [];

      for (const route of routes.filter((each) => !each.anonymous)) {
        const { status } = await call(route, person);

        if (status === 401) {
          refused.push(route.signature);
        }
      }

      expect(refused).toEqual([]);
    });

    it("reaches a handler, and not merely the far side of the guard", async () => {
      // The end of the chain, spelled out once on a route that answers with rows: past the
      // authentication guard, past the tenant middleware, into a query and back through the
      // serialiser. Every `not 401` above is worth what this one assertion says it is worth.
      const response = await api.as(person)("get", ORGS).expect(200);

      expect(bodyOf<{ items: unknown[]; total: number }>(response).total).toBe(1);
    });
  });

  describe("the routes BetterAuth serves, which are in no table at all", () => {
    it("answers its own liveness without a session, from ahead of Nest's router", async () => {
      // `route.table.fixture.ts` says why these are absent from the enumeration: the library
      // registers one handler on the HTTP adapter, ahead of the router, so `/api/auth/*` never
      // reaches the table this file walks. That makes it worth one assertion here — the guard
      // is not what is answering, and the mount is real.
      await api.anonymous("get", "/api/auth/ok").expect(200);
    });

    it("refuses its session route nothing rather than answering null", async () => {
      // The library's own answer for a stranger is `200 null`, not `401`, and it has to be:
      // it is what the login screen calls on load to find out whether anybody is signed in.
      const response = await api.anonymous("get", "/api/auth/get-session").expect(200);

      expect(response.body).toBeNull();
    });

    it("answers the same route with a session, which is who is signed in", async () => {
      const response = await api.as(person)("get", "/api/auth/get-session").expect(200);

      expect(bodyOf<{ user: { id: string } }>(response).user.id).toBe(person.id);
    });
  });

  describe("the heartbeat, which is the one route with no dependency at all", () => {
    it("answers a stranger", async () => {
      await api.anonymous("get", API_BASE_PATH).expect(200);
    });
  });
});
