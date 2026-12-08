import { Logger } from "@nestjs/common";

import { RouteSaveListeners } from "../routing/route.listeners";
import type { EstimationContextService } from "./estimation.context";
import type { EstimationOrchestrator } from "./estimation.orchestrator";
import type { EstimationRepository } from "./estimation.repository";
import { UnsizedBacklogEstimator } from "./estimation.unsized";

/**
 * Issues unsized for want of a route (FS.4, [#2160](https://github.com/NobuData/ouroboros/issues/2160)):
 * queued when a saved route lets a model resolve, and left alone otherwise.
 */

const VOCABULARY = { workflowTags: ["standard-fix"], modelDefaults: { default: "model" } };

/** The estimator over fakes, with the listener registry it registers with. */
function build(options: { unsized?: string[]; routed?: boolean; held?: string[] } = {}) {
  const routes = new RouteSaveListeners();
  const issues = {
    unsizedIssues: jest.fn().mockResolvedValue(options.unsized ?? ["a", "b"]),
  };
  const context = {
    forWorkspace: jest.fn().mockResolvedValue((options.routed ?? true) ? VOCABULARY : undefined),
  };
  const orchestrator = {
    enqueue: jest.fn((id: string) => !(options.held ?? []).includes(id)),
  };
  const estimator = new UnsizedBacklogEstimator(
    routes,
    context as unknown as EstimationContextService,
    issues as unknown as EstimationRepository,
    orchestrator as unknown as EstimationOrchestrator,
  );

  return { estimator, routes, issues, context, orchestrator };
}

describe("UnsizedBacklogEstimator", () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it("queues every unsized issue once a model resolves", async () => {
    const { estimator, issues, orchestrator } = build();

    await expect(estimator.estimateUnsized("org-1")).resolves.toBe(2);
    expect(issues.unsizedIssues).toHaveBeenCalledWith("org-1");
    expect(orchestrator.enqueue.mock.calls).toEqual([["a"], ["b"]]);
  });

  it("counts only what the queue took", async () => {
    const { estimator } = build({ held: ["a"] });

    await expect(estimator.estimateUnsized("org-1")).resolves.toBe(1);
  });

  it("queues nothing while no model resolves", async () => {
    const { estimator, orchestrator } = build({ routed: false });

    await expect(estimator.estimateUnsized("org-1")).resolves.toBe(0);
    expect(orchestrator.enqueue).not.toHaveBeenCalled();
  });

  it("does not resolve routing when nothing is unsized", async () => {
    const { estimator, context } = build({ unsized: [] });

    await expect(estimator.estimateUnsized("org-1")).resolves.toBe(0);
    expect(context.forWorkspace).not.toHaveBeenCalled();
  });

  it("hears a route save from module start until module stop", () => {
    const { estimator, routes, issues } = build();

    routes.emit("org-1");
    expect(issues.unsizedIssues).not.toHaveBeenCalled();

    estimator.onModuleInit();
    routes.emit("org-1");
    expect(issues.unsizedIssues).toHaveBeenCalledTimes(1);

    estimator.onModuleDestroy();
    routes.emit("org-1");
    expect(issues.unsizedIssues).toHaveBeenCalledTimes(1);
  });

  it("logs a failure instead of leaving a rejection behind", async () => {
    const error = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const { estimator, issues } = build();

    issues.unsizedIssues.mockRejectedValue(new Error("database down"));
    estimator.routesSaved("org-1");
    await new Promise((resolve) => setImmediate(resolve));

    expect(error).toHaveBeenCalled();
  });
});
