import { Reflector } from "@nestjs/core";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";

import { document } from "../../../openapi/specification";
import { FIXTURE_USER } from "../../auth/principal.fixture";
import type { Organization } from "../../db/schema";
import { CONTRIBUTORS, REQUIRED_ROLES } from "../../tenancy/roles.guard";
import {
  runWithTenantContext,
  setTenantContext,
  type ActiveMembership,
} from "../../tenancy/tenant.context";
import { TENANT_OPTIONAL } from "../../tenancy/tenant.decorators";
import { PageController } from "../page/page.controller";
import { PullRequestRunController } from "./run.controller";
import { PULL_REQUEST_RUN_ERRORS } from "./run.errors";
import { PullRequestRunsModule } from "./run.module";
import type { PullRequestRunService } from "./run.service";

/**
 * The thinnest layer of FQ.1 (#2114), held to its decorations and its delegation — the rules are
 * in `run.service.spec.ts`. What only this file can see: the workspace comes from the guard,
 * queueing is `member+` exactly as queueing issues is, and the route is published.
 */

const TENANT: Organization = {
  id: "acme-robotics-id",
  name: "Acme Robotics",
  slug: "acme-robotics",
  logo: null,
  createdAt: new Date("2026-08-01T00:00:00Z"),
  metadata: null,
};

const MEMBERSHIP: ActiveMembership = { tenant: TENANT, roles: ["member"] };

const BODY = { pullRequestId: "5eed007c-0000-4000-8000-000000000514", workflow: "code-review" };

describe("the pull request run controller", () => {
  let runs: jest.Mocked<PullRequestRunService>;
  let controller: PullRequestRunController;
  let reflector: Reflector;

  beforeEach(() => {
    runs = {
      queuePullRequest: jest.fn().mockResolvedValue({ item: {}, pullRequest: {} }),
    } as unknown as jest.Mocked<PullRequestRunService>;

    controller = new PullRequestRunController(runs);
    reflector = new Reflector();
  });

  it("hands the service the workspace the guard established, and the body as sent", async () => {
    await controller.queuePullRequest(MEMBERSHIP, BODY);

    // No signed-in person in this context: nobody to confirm the item.
    expect(runs.queuePullRequest).toHaveBeenCalledWith("acme-robotics-id", BODY, undefined);
  });

  it("names the signed-in person and their roles, who may confirm the item", async () => {
    await runWithTenantContext(async () => {
      setTenantContext({ user: FIXTURE_USER, membership: MEMBERSHIP });

      await controller.queuePullRequest(MEMBERSHIP, BODY);
    });

    expect(runs.queuePullRequest).toHaveBeenCalledWith("acme-robotics-id", BODY, {
      userId: FIXTURE_USER.id,
      roles: ["member"],
    });
  });

  it("requires a workspace, by saying nothing", () => {
    expect(reflector.get<boolean>(TENANT_OPTIONAL, PullRequestRunController)).toBeUndefined();
    expect(reflector.get<boolean>(TENANT_OPTIONAL, controller.queuePullRequest)).toBeUndefined();
  });

  it("names `member+`, the role queueing issues names", () => {
    expect(reflector.get<string[]>(REQUIRED_ROLES, controller.queuePullRequest)).toEqual([
      ...CONTRIBUTORS,
    ]);
  });

  it("is a `POST` on a literal segment under the pull requests prefix", () => {
    // Nest's method enum: 0 is GET and 1 is POST.
    expect(Reflect.getMetadata(PATH_METADATA, PullRequestRunController)).toBe("pull-requests");
    expect(Reflect.getMetadata(PATH_METADATA, controller.queuePullRequest)).toBe("queue");
    expect(Reflect.getMetadata(METHOD_METADATA, controller.queuePullRequest)).toBe(1);
  });

  it("cannot be shadowed by the page's bare parameter, which is a `GET`", () => {
    expect(Reflect.getMetadata(PATH_METADATA, PageController.prototype.page)).toBe(":id");
    expect(Reflect.getMetadata(METHOD_METADATA, PageController.prototype.page)).toBe(0);
  });

  it("lives in a module of its own, where the PR plane meets the queue", () => {
    const controllers = Reflect.getMetadata("controllers", PullRequestRunsModule) as unknown[];

    expect(controllers).toEqual([PullRequestRunController]);
  });

  it("is published, answers a created body, and names every refusal it can make", () => {
    const published = document().paths["/api/v1/pull-requests/queue"];
    const text = JSON.stringify(published?.post?.responses ?? {});

    expect(Object.keys(published ?? {})).toEqual(["post"]);
    expect(Object.keys(published?.post?.responses ?? {})).toContain("201");
    for (const code of [...Object.values(PULL_REQUEST_RUN_ERRORS), "queue_workflow_unknown"]) {
      expect(text).toContain(code);
    }
  });
});
