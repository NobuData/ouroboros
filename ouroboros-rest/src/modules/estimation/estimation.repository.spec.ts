import { recordingDatabase, type RecordingDatabase } from "../db/database.fixture";
import { UNIQUE_VIOLATION } from "../tenancy/constraints";
import { estimate, FIXTURE_ISSUE_ID, FIXTURE_WORKSPACE } from "./estimation.fixture";
import { draftEstimateRow, estimateRow, ticketEstimateRow } from "./estimation.outcome";
import {
  DRAFT_VERSION_CONSTRAINT,
  EstimationRepository,
  MAX_VERSION_ATTEMPTS,
  TICKET_VERSION_CONSTRAINT,
  VERSION_CONSTRAINT,
  isVersionCollision,
} from "./estimation.repository";
import { noRouteAttempt, startedAttempt } from "./estimation.attempt";

/**
 * The statements ([#107](https://github.com/NobuData/ouroboros/issues/107)).
 *
 * Against `recordingDatabase()` — a real Kysely over a driver that writes statements down —
 * so what is asserted is the SQL the server would receive, `$1` placeholders and schema
 * qualification included. Two things that only show up here: a missing `where`, and whether a
 * multi-statement rule really ran inside one transaction. Whether PostgreSQL *accepts* the SQL
 * is `estimation.integration-spec.ts`'s question.
 */

/** The row a stale read or an issue read answers with. */
const ROW = {
  issueId: FIXTURE_ISSUE_ID,
  organizationId: FIXTURE_WORKSPACE,
  number: 485,
  title: "I2C bus lockup after IMU sleep/wake cycle",
  body: "…",
  labels: ["bug"],
  repo: "acme-robotics/helios-firmware",
  sizingStatus: "unsized",
};

/** A `pg` rejection, in the two fields `constraints.ts` reads. */
function refusal(code: string, constraint?: string): unknown {
  return Object.assign(new Error("refused"), { code, constraint });
}

describe("EstimationRepository", () => {
  let database: RecordingDatabase;
  let repository: EstimationRepository;

  beforeEach(() => {
    database = recordingDatabase();
    repository = new EstimationRepository(database.service);
  });

  describe("the Ollama connection an estimate defaults to (#123)", () => {
    it("reads the workspace's first enabled, unpaused Ollama connection, by name", async () => {
      database.answers({ rows: [{ id: "5eed000c-0000-4000-8000-000000000005" }] });

      await expect(repository.ollamaConnection("org-estimation")).resolves.toBe(
        "5eed000c-0000-4000-8000-000000000005",
      );

      const [statement] = database.statements;
      expect(statement.sql).toContain('from "ouroboros"."provider_connections"');
      expect(statement.sql).toContain('order by "display_name"');
      expect(statement.parameters).toEqual(
        expect.arrayContaining(["org-estimation", "ollama", true, "paused"]),
      );
    });

    it("answers undefined for a workspace with none", async () => {
      database.answers({ rows: [] });

      await expect(repository.ollamaConnection("org-estimation")).resolves.toBeUndefined();
    });
  });

  describe("reading one issue", () => {
    it("joins the repository and its organisation to build `owner/name`", async () => {
      database.answers({ rows: [ROW] });

      await repository.issue(FIXTURE_ISSUE_ID);

      const [sql] = database.sql();
      expect(sql).toContain('from "ouroboros"."github_issues"');
      expect(sql).toContain('inner join "ouroboros"."github_repos"');
      expect(sql).toContain('inner join "ouroboros"."github_orgs"');
      // `owner/name` is the one shape the L.1 contract's `issue.repo` accepts, and it is built
      // in the statement so the read stays one round trip.
      expect(sql).toContain("|| '/' ||");
      expect(database.statements[0]?.parameters).toEqual([FIXTURE_ISSUE_ID]);
    });

    it("answers undefined for an issue that is gone", async () => {
      // Ordinary rather than exceptional: the sync hands work over after committing, and a
      // repository that left scope in between takes its issues with it.
      await expect(repository.issue(FIXTURE_ISSUE_ID)).resolves.toBeUndefined();
    });
  });

  describe("reading one issue in a workspace", () => {
    it("scopes the read in the statement rather than comparing afterwards", async () => {
      // L.4 (#108)'s *cross-org id → 404*. A predicate rather than a comparison the caller
      // makes on the row it got back: an id belonging to another workspace has to come back as
      // *nothing*, because nothing is what a `404` is honest about.
      database.answers({ rows: [ROW] });

      await repository.issueIn(FIXTURE_WORKSPACE, FIXTURE_ISSUE_ID);

      const [sql] = database.sql();

      expect(sql).toContain('"ouroboros"."github_issues"."id" = $1');
      expect(sql).toContain('"ouroboros"."github_issues"."organization_id" = $2');
      expect(database.statements[0]?.parameters).toEqual([FIXTURE_ISSUE_ID, FIXTURE_WORKSPACE]);
    });

    it("reads exactly what the unscoped one does, and one predicate more", async () => {
      // The two share a builder so *what an estimate is built from* has one answer. Compared
      // rather than described, because a select that drifted would be a re-estimate that sent
      // the engine a different request from the sync's.
      database.answers({ rows: [ROW] }, { rows: [ROW] });

      await repository.issue(FIXTURE_ISSUE_ID);
      await repository.issueIn(FIXTURE_WORKSPACE, FIXTURE_ISSUE_ID);

      const [unscoped, scoped] = database.sql();

      expect(scoped).toContain(unscoped.slice(0, unscoped.indexOf(" where ")));
    });

    it("answers undefined for another workspace's issue", async () => {
      await expect(
        repository.issueIn(FIXTURE_WORKSPACE, FIXTURE_ISSUE_ID),
      ).resolves.toBeUndefined();
    });
  });

  describe("counting a workspace's backlog", () => {
    it("takes both numbers in one pass, so they describe one instant", async () => {
      database.answers({ rows: [{ total: "9", estimating: "2" }] });

      await expect(repository.backlogCounts(FIXTURE_WORKSPACE)).resolves.toEqual({
        total: 9,
        estimating: 2,
      });

      const [sql] = database.sql();

      expect(sql).toContain("filter");
      expect(database.sql()).toHaveLength(1);
      expect(database.statements[0]?.parameters).toEqual(["estimating", FIXTURE_WORKSPACE]);
    });

    it("reads zeros for a workspace that mirrors nothing", async () => {
      // `count()` over no rows is a row holding zeros, and a workspace with an empty backlog is
      // a state to render rather than a failure.
      database.answers({ rows: [{ total: "0", estimating: "0" }] });

      await expect(repository.backlogCounts(FIXTURE_WORKSPACE)).resolves.toEqual({
        total: 0,
        estimating: 0,
      });
    });

    it("scopes to the workspace", async () => {
      database.answers({ rows: [{ total: "0", estimating: "0" }] });

      await repository.backlogCounts(FIXTURE_WORKSPACE);

      expect(database.sql()[0]).toContain('"organization_id" = $2');
    });
  });

  describe("reading what has no estimate (#2160)", () => {
    it("reads the workspace's unsized issues, oldest first", async () => {
      database.answers({ rows: [{ id: FIXTURE_ISSUE_ID }] });

      await expect(repository.unsizedIssues(FIXTURE_WORKSPACE)).resolves.toEqual([
        FIXTURE_ISSUE_ID,
      ]);

      expect(database.statements[0]?.sql).toBe(
        'select "id" from "ouroboros"."github_issues" ' +
          'where "organization_id" = $1 and "sizing_status" = $2 order by "number" asc',
      );
      expect(database.statements[0]?.parameters).toEqual([FIXTURE_WORKSPACE, "unsized"]);
    });
  });

  describe("claiming a whole backlog", () => {
    it("scopes and claims in one statement, and returns what it took", async () => {
      // The whole of L.4's *touches only non-`estimating` rows*: with the scope and the write
      // in one statement, no row can be read as eligible and claimed by somebody else's
      // request a moment later — and `returning id` makes the count a fact rather than an
      // estimate of one.
      database.answers({ rows: [{ id: FIXTURE_ISSUE_ID }] });

      await expect(repository.claimBacklog(FIXTURE_WORKSPACE)).resolves.toEqual([FIXTURE_ISSUE_ID]);

      expect(database.sql()).toHaveLength(1);
      expect(database.statements[0]?.sql).toBe(
        'update "ouroboros"."github_issues" set "sizing_status" = $1, "estimation_attempt" = $2 ' +
          'where "organization_id" = $3 and "sizing_status" != $4 returning "id"',
      );
      expect(database.statements[0]?.parameters).toEqual([
        "estimating",
        null,
        FIXTURE_WORKSPACE,
        "estimating",
      ]);
    });

    it("answers an empty list when everything is already in flight", async () => {
      // Which is what makes a double-fire a 409 rather than a second fan-out.
      await expect(repository.claimBacklog(FIXTURE_WORKSPACE)).resolves.toEqual([]);
    });
  });

  describe("claiming", () => {
    it("writes `estimating` against the issue, unconditionally", async () => {
      // Unconditional on purpose: the recovery sweep's whole job is to re-claim rows that are
      // *already* `estimating`, and a claim that refused one would make recovery impossible.
      database.answers({ numAffectedRows: 1n });

      await expect(repository.claim(FIXTURE_ISSUE_ID)).resolves.toBe(true);

      // Written out whole rather than matched loosely, because what makes this claim
      // unconditional is the `where` clause having exactly one predicate in it — and a
      // `toContain` cannot say that a second one is absent.
      expect(database.statements[0]?.sql).toBe(
        'update "ouroboros"."github_issues" set "sizing_status" = $1, "estimation_attempt" = $2 ' +
          'where "id" = $3',
      );
      // The last estimation's record goes with the request (#2207): the issue now reads queued.
      expect(database.statements[0]?.parameters).toEqual(["estimating", null, FIXTURE_ISSUE_ID]);
    });

    it("answers false when the row is gone", async () => {
      await expect(repository.claim(FIXTURE_ISSUE_ID)).resolves.toBe(false);
    });
  });

  describe("the estimation record (#2207)", () => {
    const RECORD = startedAttempt(new Date("2026-12-09T15:00:00.000Z"));

    it("begins an estimation with its record, unconditionally", async () => {
      database.answers({ numAffectedRows: 1n });

      await expect(repository.begin(FIXTURE_ISSUE_ID, RECORD)).resolves.toBe(true);

      expect(database.statements[0]?.sql).toBe(
        'update "ouroboros"."github_issues" set "sizing_status" = $1, "estimation_attempt" = $2 ' +
          'where "id" = $3',
      );
      expect(database.statements[0]?.parameters).toEqual([
        "estimating",
        JSON.stringify(RECORD),
        FIXTURE_ISSUE_ID,
      ]);
    });

    it("notes progress without moving the status", async () => {
      await repository.note(FIXTURE_ISSUE_ID, RECORD);

      expect(database.statements[0]?.sql).toBe(
        'update "ouroboros"."github_issues" set "estimation_attempt" = $1 where "id" = $2',
      );
    });

    it("releases only a row still estimating back to unsized, and records why either way", async () => {
      const record = noRouteAttempt(new Date("2026-12-09T15:00:00.000Z"));
      await repository.release(FIXTURE_ISSUE_ID, record);

      expect(database.statements[0]?.sql).toBe(
        'update "ouroboros"."github_issues" set "sizing_status" = case when sizing_status = ' +
          "'estimating' then 'unsized' else sizing_status end, \"estimation_attempt\" = $1 " +
          'where "id" = $2',
      );
      expect(database.statements[0]?.parameters).toEqual([
        JSON.stringify(record),
        FIXTURE_ISSUE_ID,
      ]);
    });

    it("settles with the record when one is given, and leaves it alone when not", async () => {
      await repository.settle(FIXTURE_ISSUE_ID, "needs_human", RECORD);
      await repository.settle(FIXTURE_ISSUE_ID, "needs_human");

      expect(database.statements[0]?.parameters).toEqual([
        "needs_human",
        JSON.stringify(RECORD),
        FIXTURE_ISSUE_ID,
      ]);
      expect(database.statements[1]?.sql).toBe(
        'update "ouroboros"."github_issues" set "sizing_status" = $1 where "id" = $2',
      );
    });

    it("claims a selected issue again once it has been estimating for over two minutes", async () => {
      const now = new Date("2026-12-09T15:10:00.000Z");
      await repository.claimSelected(FIXTURE_WORKSPACE, [FIXTURE_ISSUE_ID], now);

      expect(database.statements[0]?.sql).toContain(
        'and ("sizing_status" != $5 or "updated_at" < $6)',
      );
      expect(database.statements[0]?.parameters).toContainEqual(
        new Date("2026-12-09T15:08:00.000Z"),
      );
    });
  });

  describe("settling without an estimate", () => {
    it("moves the status and writes no estimate row at all", async () => {
      // The failure path. `issue_estimates` has no nullable effort and no "unknown", so a row
      // invented here would put an effort chip on an issue nothing sized.
      database.answers({ numAffectedRows: 1n });

      await expect(repository.settle(FIXTURE_ISSUE_ID, "needs_human")).resolves.toBe(true);

      expect(database.sql()).toHaveLength(1);
      expect(database.sql()[0]).toContain('update "ouroboros"."github_issues"');
      expect(database.sql().join(" ")).not.toContain("issue_estimates");
    });
  });

  describe("persisting", () => {
    /** Answer the version read, the insert and the status update of one successful attempt. */
    function successfulAttempt(highest: number | null) {
      database.answers({ rows: [{ highest }] }, {}, { numAffectedRows: 1n });
    }

    it("writes the estimate and moves the status inside one transaction", async () => {
      successfulAttempt(null);

      await repository.persist(FIXTURE_ISSUE_ID, "sized", (version) =>
        estimateRow(FIXTURE_ISSUE_ID, version, estimate(), new Date()),
      );

      // There is no instant in which an issue reads `sized` and its newest estimate is the
      // previous one — which is the acceptance criterion about provenance, seen from the side
      // that could have broken it.
      const sql = database.sql();
      expect(sql[0]).toBe("begin");
      expect(sql[1]).toContain('select max("version")');
      expect(sql[2]).toContain('insert into "ouroboros"."issue_estimates"');
      expect(sql[3]).toContain('update "ouroboros"."github_issues" set "sizing_status"');
      expect(sql[4]).toBe("commit");
    });

    it("asks for version 1 when the issue has no estimate yet", async () => {
      // `max()` over no rows is one row holding null, not an empty result.
      successfulAttempt(null);

      await expect(
        repository.persist(FIXTURE_ISSUE_ID, "sized", (version) =>
          estimateRow(FIXTURE_ISSUE_ID, version, estimate(), new Date()),
        ),
      ).resolves.toBe(1);
    });

    it("asks for the next version above the highest stored", async () => {
      successfulAttempt(4);

      await expect(
        repository.persist(FIXTURE_ISSUE_ID, "sized", (version) =>
          estimateRow(FIXTURE_ISSUE_ID, version, estimate(), new Date()),
        ),
      ).resolves.toBe(5);
    });

    it("reads the highest version inside the transaction, not before it", async () => {
      // A number read outside would be a number that was true a moment ago, and the whole
      // retry below rests on the read and the write being one atomic guess.
      successfulAttempt(1);

      await repository.persist(FIXTURE_ISSUE_ID, "sized", (version) =>
        estimateRow(FIXTURE_ISSUE_ID, version, estimate(), new Date()),
      );

      expect(database.sql().indexOf("begin")).toBeLessThan(
        database.sql().findIndex((sql) => sql.includes('select max("version")')),
      );
    });

    it("retries with a fresh version when another writer took it first", async () => {
      // V026 is emphatic that this is the writer's case to handle: two callers re-estimating
      // one issue collide on `issue_estimates_issue_version_key`, "which is a retry rather
      // than a corruption". This is the acceptance criterion about concurrent estimation.
      const asked: number[] = [];

      database.answers({ rows: [{ highest: 1 }] });
      database.answers({ rows: [{ highest: 2 }] }, {}, { numAffectedRows: 1n });

      let first = true;
      const version = await repository.persist(FIXTURE_ISSUE_ID, "sized", (next) => {
        asked.push(next);

        if (first) {
          first = false;
          throw refusal(UNIQUE_VIOLATION, VERSION_CONSTRAINT);
        }

        return estimateRow(FIXTURE_ISSUE_ID, next, estimate(), new Date());
      });

      expect(asked).toEqual([2, 3]);
      expect(version).toBe(3);
      expect(database.sql()).toContain("rollback");
    });

    it("gives up after a bounded number of collisions rather than spinning", async () => {
      for (let attempt = 0; attempt < MAX_VERSION_ATTEMPTS; attempt += 1) {
        database.answers({ rows: [{ highest: attempt }] });
      }

      await expect(
        repository.persist(FIXTURE_ISSUE_ID, "sized", () => {
          throw refusal(UNIQUE_VIOLATION, VERSION_CONSTRAINT);
        }),
      ).rejects.toMatchObject({ constraint: VERSION_CONSTRAINT });
    });

    it("does not retry a failure that would fail identically every time", async () => {
      // A check violation is an estimator producing something V026 forbids. Retrying it would
      // turn a clear failure into a slow one, and would keep the row `estimating` for longer.
      database.answers({ rows: [{ highest: null }] });

      await expect(
        repository.persist(FIXTURE_ISSUE_ID, "sized", () => {
          throw refusal("23514", "issue_estimates_breakdown_shape");
        }),
      ).rejects.toMatchObject({ code: "23514" });

      expect(database.sql().filter((sql) => sql === "begin")).toHaveLength(1);
    });
  });

  describe("the stale read", () => {
    it("selects only rows claimed before the cutoff, oldest first, bounded", async () => {
      const cutoff = new Date("2026-09-10T09:00:00.000Z");
      database.answers({ rows: [{ id: FIXTURE_ISSUE_ID }] });

      await expect(repository.staleIssues(cutoff, 50)).resolves.toEqual([FIXTURE_ISSUE_ID]);

      const [statement] = database.statements;
      expect(statement?.sql).toContain('"sizing_status" = $1');
      expect(statement?.sql).toContain('"updated_at" < $2');
      expect(statement?.sql).toContain('order by "updated_at" asc');
      expect(statement?.sql).toContain("limit");
      // The cutoff is the caller's clock rather than the statement's `now()`, so a spec can
      // state the boundary instead of waiting for it.
      expect(statement?.parameters).toEqual(["estimating", cutoff, 50]);
    });

    it("selects ids and joins nothing — the payload is re-read when the work starts", async () => {
      // Minutes may pass in the queue, and the title, the labels and the status may all have
      // moved by then. Two joins here would fetch a copy that is thrown away.
      await repository.staleIssues(new Date(), 50);

      expect(database.sql()[0]).not.toContain("inner join");
      expect(database.sql()[0]).toContain('select "id" from "ouroboros"."github_issues"');
    });
  });
});

describe("EstimationRepository — ticket drafts (AL.4, #280)", () => {
  /** A draft's id. */
  const DRAFT_ID = "d2800000-0000-0000-0000-0000000000d3";

  let database: RecordingDatabase;
  let repository: EstimationRepository;

  beforeEach(() => {
    database = recordingDatabase();
    repository = new EstimationRepository(database.service);
  });

  it("reads a draft through its batch, which carries the workspace", async () => {
    database.answers({
      rows: [
        {
          draftId: DRAFT_ID,
          batchId: "b",
          organizationId: FIXTURE_WORKSPACE,
          localKey: "OTA-3",
          title: "Rollback",
          body: null,
        },
      ],
    });

    await expect(repository.draft(DRAFT_ID)).resolves.toMatchObject({ localKey: "OTA-3" });

    const [sql] = database.sql();
    expect(sql).toContain('from "ouroboros"."ticket_drafts"');
    expect(sql).toContain('inner join "ouroboros"."draft_batches"');
    expect(database.statements[0]?.parameters).toEqual([DRAFT_ID]);
  });

  it("answers undefined for a draft regenerated away", async () => {
    await expect(repository.draft(DRAFT_ID)).resolves.toBeUndefined();
  });

  it("versions a draft's estimate against the draft, and moves no status", async () => {
    database.answers({ rows: [{ highest: 2 }] }, {});

    await expect(
      repository.persistDraft(DRAFT_ID, (version) =>
        draftEstimateRow(DRAFT_ID, version, estimate(), new Date()),
      ),
    ).resolves.toBe(3);

    const sql = database.sql();
    expect(sql[0]).toBe("begin");
    expect(sql[1]).toContain('where "draft_id" = $1');
    expect(sql[2]).toContain('insert into "ouroboros"."issue_estimates"');
    expect(sql[3]).toBe("commit");
    expect(sql.join(" ")).not.toContain("sizing_status");
  });

  it("retries a collision on the draft's own version key", async () => {
    database.answers({ rows: [{ highest: 1 }] });
    database.answers({ rows: [{ highest: 2 }] }, {});

    let first = true;
    const version = await repository.persistDraft(DRAFT_ID, (next) => {
      if (first) {
        first = false;
        throw refusal(UNIQUE_VIOLATION, DRAFT_VERSION_CONSTRAINT);
      }

      return draftEstimateRow(DRAFT_ID, next, estimate(), new Date());
    });

    expect(version).toBe(3);
  });

  it("does not retry anything else", async () => {
    database.answers({ rows: [{ highest: 1 }] });

    await expect(
      repository.persistDraft(DRAFT_ID, () => {
        throw refusal("23514", "issue_estimates_one_subject");
      }),
    ).rejects.toThrow("refused");
  });
});

describe("EstimationRepository — canonical tickets (AL.5, #281)", () => {
  /** A ticket's id. */
  const TICKET_ID = "5eed001d-0000-4000-8000-000000000588";

  let database: RecordingDatabase;
  let repository: EstimationRepository;

  beforeEach(() => {
    database = recordingDatabase();
    repository = new EstimationRepository(database.service);
  });

  it("reads a ticket with its source's kind and name, joined inside the ticket's workspace", async () => {
    database.answers({ rows: [{ ticketId: TICKET_ID, externalKey: "#588" }] });

    await expect(repository.ticket(TICKET_ID)).resolves.toMatchObject({ externalKey: "#588" });

    const [sql] = database.sql();
    expect(sql).toContain('from "ouroboros"."tickets" as "t"');
    // The credential-free view: an estimation read has no business near a sealed token.
    expect(sql).toContain('inner join "ouroboros"."ticket_sources_public" as "s"');
    expect(sql).toContain('"s"."organization_id" = "t"."organization_id"');
    expect(sql).not.toContain("credentials");
    expect(database.statements[0]?.parameters).toEqual([TICKET_ID]);
  });

  it("answers undefined for a ticket that is gone", async () => {
    await expect(repository.ticket(TICKET_ID)).resolves.toBeUndefined();
  });

  it("claims a ticket unconditionally, and answers false when it is gone", async () => {
    database.answers({ numAffectedRows: 1n });

    await expect(repository.claimTicket(TICKET_ID)).resolves.toBe(true);
    await expect(repository.claimTicket(TICKET_ID)).resolves.toBe(false);

    const [sql] = database.sql();
    expect(sql).toBe('update "ouroboros"."tickets" set "sizing_status" = $1 where "id" = $2');
    expect(database.statements[0]?.parameters).toEqual(["estimating", TICKET_ID]);
  });

  it("versions the estimate against the ticket and moves its status, in one transaction", async () => {
    database.answers({ rows: [{ highest: 1 }] }, {}, {});

    await expect(
      repository.persistTicket(TICKET_ID, "sized", (version) =>
        ticketEstimateRow(TICKET_ID, version, estimate(), new Date()),
      ),
    ).resolves.toBe(2);

    const sql = database.sql();
    expect(sql[0]).toBe("begin");
    expect(sql[1]).toContain('where "ticket_id" = $1');
    expect(sql[2]).toContain('insert into "ouroboros"."issue_estimates"');
    expect(sql[3]).toContain('update "ouroboros"."tickets" set "sizing_status" = $1');
    expect(sql[4]).toBe("commit");
    expect(database.statements[3]?.parameters).toEqual(["sized", TICKET_ID]);
  });

  it("retries a collision on the ticket's own version key", async () => {
    database.answers({ rows: [{ highest: 1 }] });
    database.answers({ rows: [{ highest: 2 }] }, {}, {});

    let first = true;
    const version = await repository.persistTicket(TICKET_ID, "sized", (next) => {
      if (first) {
        first = false;
        throw refusal(UNIQUE_VIOLATION, TICKET_VERSION_CONSTRAINT);
      }

      return ticketEstimateRow(TICKET_ID, next, estimate(), new Date());
    });

    expect(version).toBe(3);
  });

  it("does not retry anything else", async () => {
    database.answers({ rows: [{ highest: 1 }] });

    await expect(
      repository.persistTicket(TICKET_ID, "sized", () => {
        throw refusal("23514", "issue_estimates_one_subject");
      }),
    ).rejects.toThrow("refused");
  });

  it("settles a ticket without writing an estimate", async () => {
    database.answers({ numAffectedRows: 1n });

    await expect(repository.settleTicket(TICKET_ID, "needs_human")).resolves.toBe(true);

    const sql = database.sql();
    expect(sql).toHaveLength(1);
    expect(sql[0]).toContain('update "ouroboros"."tickets"');
    expect(database.statements[0]?.parameters).toEqual(["needs_human", TICKET_ID]);
  });

  it("reads stranded tickets: estimating, claimed before the cutoff, oldest first, bounded", async () => {
    const cutoff = new Date("2026-09-17T02:00:00.000Z");
    database.answers({ rows: [{ id: "a" }, { id: "b" }] });

    await expect(repository.staleTickets(cutoff, 50)).resolves.toEqual(["a", "b"]);

    const [sql] = database.sql();
    expect(sql).toBe(
      'select "id" from "ouroboros"."tickets" where "sizing_status" = $1 and "updated_at" < $2 ' +
        'order by "updated_at" asc limit $3',
    );
    expect(database.statements[0]?.parameters).toEqual(["estimating", cutoff, 50]);
  });
});

describe("isVersionCollision", () => {
  it("is true only for a unique violation on a version key", () => {
    expect(isVersionCollision(refusal(UNIQUE_VIOLATION, VERSION_CONSTRAINT))).toBe(true);
    expect(isVersionCollision(refusal(UNIQUE_VIOLATION, DRAFT_VERSION_CONSTRAINT))).toBe(true);
    expect(isVersionCollision(refusal(UNIQUE_VIOLATION, TICKET_VERSION_CONSTRAINT))).toBe(true);
  });

  it.each([
    ["another table's unique key", refusal(UNIQUE_VIOLATION, "github_issues_repo_number_key")],
    ["a check violation", refusal("23514", "issue_estimates_effort")],
    ["a foreign-key violation", refusal("23503", VERSION_CONSTRAINT)],
    ["something that is not a database failure", new Error("nope")],
    ["a thrown string", "23505"],
  ])("is false for %s", (_what, error) => {
    expect(isVersionCollision(error)).toBe(false);
  });
});
