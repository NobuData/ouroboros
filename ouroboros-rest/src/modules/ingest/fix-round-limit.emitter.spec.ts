import { recordingDatabase, type RecordingDatabase } from "../db/database.fixture";
import { registryHarness, type RegistryHarness } from "../decisions/decision.store.fixture";
import { renderDecision } from "../decisions/decision.templates";
import type { PublishedDecisionKind } from "../decisions/decision.types";
import { DecisionSourceWatcher } from "../decisions/decision.watchers";
import {
  FIX_ROUND_LIMIT_KIND,
  FIX_ROUND_LIMIT_PLANE,
  FixRoundLimitEmitter,
  MAX_FIX_ROUNDS,
  fixRoundLimitEmission,
} from "./fix-round-limit.emitter";

/**
 * The fix-round limit's card (FQ.3, [#2116](https://github.com/NobuData/ouroboros/issues/2116)):
 * *"the round limit stops a fourth automatic round and raises a decision."*
 */

const ORG = "acme-robotics";
const RUN = "0a1b2c3d-0000-4000-8000-000000001853";
const PR = "0a1b2c3d-0000-4000-8000-000000000514";

/** The kind as V162 declares it. */
const DECLARED: PublishedDecisionKind = {
  kindId: FIX_ROUND_LIMIT_KIND,
  version: 1,
  severityDefault: "warn",
  questionTemplate: "Continue fixing after {limit} automatic fix rounds?",
  whyTemplate:
    "{subject}: the latest review found {findings}, and {workflow} has already run {rounds} times on this pull request, so no further round was started. Run it again from the pull request, fix what is left by hand, or close the pull request.",
  payloadSchema: {
    type: "object",
    properties: {
      subject: { type: "string", minLength: 1, maxLength: 120 },
      workflow: { type: "string", minLength: 1, maxLength: 64 },
      rounds: { type: "integer", minimum: 1 },
      limit: { type: "integer", minimum: 1 },
      findings: { type: "string", minLength: 1, maxLength: 120 },
    },
    required: ["subject", "workflow", "rounds", "limit", "findings"],
    additionalProperties: false,
  },
  actions: [
    {
      id: "open_verification",
      label: "Open pull request →",
      style: "primary",
      required_role: "viewer",
      consequence_text: "Opens the pull request; nothing is decided.",
      takes_note: false,
      handler_binding: "navigate.pr_verification",
    },
    {
      id: "acknowledge",
      label: "Acknowledge",
      style: "ghost",
      required_role: "member",
      consequence_text:
        "Marks the card as seen. No fix round is started and the pull request is not changed.",
      takes_note: false,
      handler_binding: "pr.acknowledge_round_limit",
    },
  ],
  resolutionSemantics: { answered_by: ["acknowledge"], closes_source: [], auto_resolvable: false },
  refShape: { required: ["pr"], optional: ["run"], tags: [] },
  escalationWindow: "00:30:00",
  mergeClass: false,
};

const FACTS = {
  organizationId: ORG,
  pullRequestId: PR,
  pullRequestNumber: 514,
  title: "Tighten the watchdog",
  workflow: "fix-code",
  rounds: 3,
  findings: "1 critical, 2 suggestions, 0 nits",
  run: { type: "run" as const, id: RUN, label: "loop #1853" },
};

const LIMITED = {
  organizationId: ORG,
  pullRequestId: PR,
  runId: RUN,
  workflow: "fix-code",
  rounds: 3,
  findings: "1 critical, 2 suggestions, 0 nits",
};

let harness: RegistryHarness;
let database: RecordingDatabase;

/** Queue the emitter's reads: the pull request, then the run and no ticket. */
function rows(pullRequest = true): void {
  database.answers(
    { rows: pullRequest ? [{ external_number: 514, title: "Tighten the watchdog" }] : [] },
    {
      rows: [
        {
          id: RUN,
          organization_id: ORG,
          loop_seq: 1853,
          issue_title: "Tighten the watchdog",
          stage_label: "Post the review",
        },
      ],
    },
    { rows: [] },
  );
}

beforeEach(() => {
  harness = registryHarness();
  harness.store.kinds.push(DECLARED);
  database = recordingDatabase();
});

describe("fix_round_limit", () => {
  it("allows three fix rounds with no person in between", () => {
    expect(MAX_FIX_ROUNDS).toBe(3);
  });

  it("composes its card from the pull request, the workflow, its rounds and the findings", () => {
    const emission = fixRoundLimitEmission(FACTS);

    expect(emission.key).toEqual({ plane: FIX_ROUND_LIMIT_PLANE, sourceRef: `pr:${PR}` });
    expect(emission.refs).toEqual([{ type: "pr", id: PR, label: "PR #514" }, FACTS.run]);
    expect(renderDecision(DECLARED, emission.payload)).toEqual({
      question: "Continue fixing after 3 automatic fix rounds?",
      why: "Tighten the watchdog: the latest review found 1 critical, 2 suggestions, 0 nits, and fix-code has already run 3 times on this pull request, so no further round was started. Run it again from the pull request, fix what is left by hand, or close the pull request.",
      tags: [],
    });
  });

  it("names the pull request alone when the review run is gone", () => {
    expect(fixRoundLimitEmission({ ...FACTS, run: undefined }).refs).toEqual([
      { type: "pr", id: PR, label: "PR #514" },
    ]);
  });

  it("files one card for the pull request, linking it and the review run", async () => {
    const emitter = new FixRoundLimitEmitter(database.service, harness.registry);

    rows();

    expect((await emitter.reached(LIMITED))?.status).toBe("filed");
    expect(harness.store.items).toHaveLength(1);
    expect(harness.store.items[0]).toMatchObject({
      kindId: "fix_round_limit",
      severity: "warn",
      refs: [
        { type: "pr", id: PR, label: "PR #514" },
        { type: "run", id: RUN, label: "loop #1853" },
      ],
    });
  });

  it("keeps one card per pull request when a later review meets the limit again", async () => {
    const emitter = new FixRoundLimitEmitter(database.service, harness.registry);

    rows();
    await emitter.reached(LIMITED);
    rows();
    await emitter.reached({ ...LIMITED, rounds: 4 });

    expect(harness.store.items).toHaveLength(1);
  });

  it("reads the pull request from the run's own workspace, and files nothing when it is gone", async () => {
    const emitter = new FixRoundLimitEmitter(database.service, harness.registry);

    rows(false);

    expect(await emitter.reached(LIMITED)).toBeNull();
    expect(harness.store.items).toEqual([]);
    expect(database.statements[0]?.sql).toContain('"pull_requests"');
    expect(database.statements[0]?.parameters).toEqual(expect.arrayContaining([PR, ORG]));
  });

  it("is settled by the pull request merging or closing on its host", () => {
    const watcher = new DecisionSourceWatcher(harness.store.asRepository(), harness.registry);
    const register = jest.spyOn(watcher, "register");
    const emitter = new FixRoundLimitEmitter(database.service, harness.registry, watcher);

    emitter.onModuleInit();

    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({ name: "pr-settled", kinds: [FIX_ROUND_LIMIT_KIND] }),
    );
    emitter.onModuleDestroy();
  });
});
