import { defineLoop, route, trigger, llm, postReview } from "@ouroboros/sdk";

export default defineLoop("code-review", {
  dsl: "1.0",
  trigger: {
    on: "issue.queued",
    subject: "pull_request",
  },
  stages: [
    trigger("start", {
      title: "Pull request queued",
      next: "analyze",
    }),
    llm("analyze", {
      title: "Analyze the diff",
      description: "Correctness, security, project standards, quality and performance.",
      model: route.task("review"),
      retries: 1,
      tokenBudget: 400_000,
      permissions: { pushFixup: false, touchCi: false },
      prompt: `Review this pull request. Read the diff below and the changed files in the working tree, and report only problems in what the pull request changes: correctness, security, the project standards in AGENTS.md, quality and performance. For each finding say what is wrong and why, and give replacement text when a concrete fix fits on the commented line. Do not edit any file.`,
      next: "publish",
    }),
    postReview("publish", {
      title: "Post the review",
      chain: "fix-code",
    }),
  ],
});

// Round-trips with the visual canvas: every node on the graph is one
// stage call above, and `onFail` is the declared back-edge that
// closes the loop. Publishing writes the next version for both editors.

// @ouroboros/layout v1 — generated; the canvas owns these lines
// node start 0 0
// node analyze 240 0
// node publish 480 0
// edge start analyze
// edge analyze publish
