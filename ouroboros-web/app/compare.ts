/**
 * The feature matrix: what Ouroboros provides today beside what other products document.
 *
 * Two rules keep it honest. The Ouroboros column states only what is in the application now;
 * anything else is `soon` and is described on the Coming soon page, nowhere else. The other
 * columns record what each vendor's public documentation (`COMPARE_SOURCES`) showed on
 * `COMPARE_AS_OF`; `none` means "not found in that documentation", never "proven absent".
 * Re-read the vendors' documentation and move `COMPARE_AS_OF` before changing a competitor cell.
 */

/** The date the competitor columns were read. */
export const COMPARE_AS_OF = "8 December 2026";

/** A competitor cell: documented, partial (preview, beta or one tier), not found, or not assessed. */
export type Mark = "yes" | "partial" | "none" | "unknown";

/** The Ouroboros cell: in the application today, or on the Coming soon page. */
export type OwnMark = "yes" | "soon";

/** The products compared, in column order. */
export const COMPETITORS = [
  "Devin", "Cursor", "GitHub Copilot", "Claude Code", "Codex", "Factory", "Linear",
] as const;

/** One compared product. */
export type Competitor = (typeof COMPETITORS)[number];

/**
 * The documentation each column was read from on `COMPARE_AS_OF`. Cursor's documentation now
 * redirects to docs.grok.com/build, which still documents its Cloud Agents and Bugbot.
 */
export const COMPARE_SOURCES: Readonly<Record<Competitor, string>> = {
  Devin: "https://docs.devin.ai",
  Cursor: "https://docs.grok.com/build",
  "GitHub Copilot": "https://docs.github.com/en/copilot",
  "Claude Code": "https://code.claude.com/docs",
  Codex: "https://learn.chatgpt.com/docs",
  Factory: "https://docs.factory.com",
  Linear: "https://linear.app/docs",
};

/** One capability row. `others` follows the order of `COMPETITORS`. */
export type CompareRow = { capability: string; note?: string; ours: OwnMark; others: readonly Mark[] };

const Y: Mark = "yes", P: Mark = "partial", N: Mark = "none";

/** The rows: where Ouroboros leads first, then parity, then what it does not have yet. */
export const COMPARE_ROWS: readonly CompareRow[] = [
  { capability: "Control plane you host yourself", note: "UI, gateway, engine and database on your infrastructure", ours: "yes", others: [N, N, N, N, N, P, N] },
  { capability: "Issues sized before a run starts", ours: "yes", others: [N, N, N, N, N, N, N] },
  { capability: "Test results from your own hardware rigs", ours: "yes", others: [N, N, N, N, N, N, N] },
  { capability: "Visual workflow builder with a code DSL", ours: "yes", others: [N, P, P, N, N, N, N] },
  { capability: "A different model per workflow stage", ours: "yes", others: [N, P, N, P, P, P, P] },
  { capability: "Acceptance criteria mapped to evidence, with merge gates", ours: "yes", others: [P, P, P, P, N, P, N] },
  { capability: "Inbox for decisions that need a person", ours: "yes", others: [P, N, P, P, P, N, P] },
  { capability: "Your own keys, any provider", note: "Anthropic, OpenAI-compatible endpoints, Ollama", ours: "yes", others: [N, P, P, P, Y, Y, P] },
  { capability: "Builds and tests on your own machines", ours: "yes", others: [P, Y, Y, Y, Y, Y, N] },
  { capability: "Issue to pull request, run by an agent", note: "Ouroboros opens a draft; a person merges", ours: "yes", others: [Y, Y, Y, Y, Y, Y, Y] },
  { capability: "Skills and repository knowledge", ours: "yes", others: [Y, Y, Y, Y, Y, Y, Y] },
  { capability: "AI code review on the pull request", note: "Ouroboros: the shipped Implement workflow chains a review and a fix round", ours: "yes", others: [Y, Y, Y, Y, Y, Y, P] },
  { capability: "Policy-gated automatic merge", ours: "soon", others: [Y, N, P, P, N, N, N] },
  { capability: "Spend budgets with hard stops", ours: "soon", others: [Y, Y, Y, Y, P, P, Y] },
  { capability: "Event, schedule and alert triggers", ours: "soon", others: [Y, Y, Y, P, Y, Y, Y] },
  { capability: "Intake from Jira, Linear or GitLab", ours: "soon", others: [Y, Y, Y, P, P, Y, Y] },
  { capability: "MCP client or server", ours: "soon", others: [Y, Y, Y, Y, Y, Y, Y] },
  { capability: "Single sign-on", ours: "soon", others: [Y, Y, Y, Y, Y, Y, P] },
];
