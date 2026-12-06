import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

import { QueuePullRequestBody } from "./run.dto";

/** The body of `POST /api/v1/pull-requests/queue` (FQ.1, #2114): its shape, field by field. */

/** The properties a body fails on. */
async function failed(body: Record<string, unknown>): Promise<string[]> {
  const errors = await validate(plainToInstance(QueuePullRequestBody, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  return errors.map((error) => error.property).toSorted();
}

const PR_ID = "5eed007c-0000-4000-8000-000000000514";
const REPO_ID = "9f1c0a5e-0f6d-4a1b-9d5e-2b8f3c7a4e10";

describe("the queue-a-pull-request body", () => {
  it.each<[string, Record<string, unknown>]>([
    ["a pull request id", { pullRequestId: PR_ID, workflow: "code-review" }],
    ["a repository and a number", { repositoryId: REPO_ID, number: 514, workflow: "fix-code" }],
  ])("accepts %s with a workflow", async (_what, body) => {
    await expect(failed(body)).resolves.toEqual([]);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ["no workflow", { pullRequestId: PR_ID }, ["workflow"]],
    [
      "a workflow that is not a slug",
      { pullRequestId: PR_ID, workflow: "Code Review" },
      ["workflow"],
    ],
    [
      "an id that is not a uuid",
      { pullRequestId: "514", workflow: "code-review" },
      ["pullRequestId"],
    ],
    [
      "a repository that is not a uuid",
      { repositoryId: "helios", number: 514, workflow: "code-review" },
      ["repositoryId"],
    ],
    ["number zero", { repositoryId: REPO_ID, number: 0, workflow: "code-review" }, ["number"]],
    [
      "a fractional number",
      { repositoryId: REPO_ID, number: 5.5, workflow: "code-review" },
      ["number"],
    ],
    [
      "a number sent as text",
      { repositoryId: REPO_ID, number: "514", workflow: "code-review" },
      ["number"],
    ],
    [
      "a field it does not define",
      { pullRequestId: PR_ID, workflow: "code-review", force: true },
      ["force"],
    ],
  ])("refuses %s", async (_what, body, properties) => {
    await expect(failed(body)).resolves.toEqual(properties);
  });
});
