import { defineLoop, route, trigger, llm, infra, gate, pushFixes } from "@ouroboros/sdk";

export default defineLoop("fix-code", {
  dsl: "1.0",
  trigger: {
    on: "issue.queued",
    subject: "pull_request",
  },
  stages: [
    trigger("start", {
      title: "Pull request queued",
      next: "fix",
    }),
    llm("fix", {
      title: "Apply the feedback",
      description: "Works through the collected review comments, one numbered item at a time.",
      model: route.task("implement"),
      retries: 2,
      tokenBudget: 400_000,
      permissions: { pushFixup: true, touchCi: false },
      prompt: `Apply the review feedback on this pull request. The numbered list below is every request collected from its description, its review comments and its conversation. Change only what an item requires, on the checked-out branch; do not refactor around it. Decline an item that is wrong, with the reason. When an item is ambiguous or contradicts another item or the code, do not guess: mark it as needing a person. Never commit credentials or tokens.`,
      next: "build",
    }),
    infra("build", {
      title: "Build",
      next: "test",
    }),
    infra("test", {
      title: "Run test suite",
      next: "checks-green",
    }),
    gate("checks-green", {
      title: "Checks green?",
      description: "Holds until build and test pass; a failure returns to the fix stage.",
      require: ["build", "test"],
      branches: [
        { to: "publish", when: (i) => i.checks.allPassed() },
      ],
      onFail: "fix",
    }), // the loop bites its tail
    pushFixes("publish", {
      title: "Push the fixes",
      chain: "code-review",
    }),
  ],
});

// Round-trips with the visual canvas: every node on the graph is one
// stage call above, and `onFail` is the declared back-edge that
// closes the loop. Publishing writes the next version for both editors.

// @ouroboros/layout v1 — generated; the canvas owns these lines
// node start 0 0
// node fix 240 0
// node build 480 0
// node test 720 0
// node checks-green 720 200
// node publish 480 200
// edge start fix
// edge fix build
// edge build test
// edge test checks-green
// edge checks-green publish "pass →"
// edge checks-green fix "fail ↺"
