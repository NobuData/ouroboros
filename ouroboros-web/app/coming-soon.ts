/**
 * What is not in the application yet. The landing page describes only what ships; every
 * feature that does not is named here and nowhere else on the site. When a feature ships,
 * delete its entry here in the same change that adds it to the landing page.
 */

const ISSUES = "https://github.com/NobuData/ouroboros/issues";

/** One feature that is not in the application yet. */
export type SoonItem = {
  /** What it is, in a few words. */
  title: string;
  /** One sentence on what it will do. */
  copy: string;
  /** The GitHub issue or epic that tracks it, when one exists. */
  href?: string;
};

/** A group of upcoming features. */
export type SoonGroup = { id: string; title: string; lede: string; items: readonly SoonItem[] };

/** The groups, nearest first. */
export const SOON_GROUPS: readonly SoonGroup[] = [
  {
    id: "next",
    title: "In progress for the first full release",
    lede: "Being built now. None of it is in the application today.",
    items: [
      { title: "Code review on every loop pull request", copy: "A review with suggested diffs is posted as soon as the loop opens its pull request.", href: `${ISSUES}/2115` },
      { title: "Fixes that follow the review", copy: "When the review finds something, a fix round runs on the same branch without anyone starting it.", href: `${ISSUES}/2116` },
      { title: "Second-model review gate", copy: "An independent model reads the diff and votes; a disagreement blocks the merge.", href: `${ISSUES}/371` },
      { title: "Automatic merge, earned per repository", copy: "An autonomy ladder from draft to auto-merge, promoted on evidence and demoted on regression.", href: `${ISSUES}/1853` },
      { title: "Spend budgets that stop a run", copy: "Budgets per workspace and run, enforced before the model is called.", href: `${ISSUES}/1480` },
      { title: "Sandboxed agent stages on your runners", copy: "Agent stages in a hardened container with no network except an allow-listed proxy.", href: `${ISSUES}/1305` },
      { title: "Trigger trust", copy: "Text from authors without repository permission is treated as data and cannot start a run.", href: `${ISSUES}/1344` },
      { title: "More executors", copy: "A provider-neutral tool loop, and CLI harnesses for other coding agents.", href: `${ISSUES}/1309` },
      { title: "Windows and Intel-Mac runners", copy: "Runner builds and an installer for both.", href: `${ISSUES}/1856` },
      { title: "Concurrent, best-of-n and coordinator runs", copy: "Several runs at once on one repository, competing attempts, and runs that plan child runs.", href: `${ISSUES}/1857` },
      { title: "A published success rate", copy: "A reference benchmark with enough runs to state a rate, failures included.", href: `${ISSUES}/1329` },
    ],
  },
  {
    id: "later",
    title: "After that",
    lede: "Filed and planned, with no date.",
    items: [
      { title: "GitHub App and webhook intake", copy: "Events instead of polling.", href: `${ISSUES}/1628` },
      { title: "Jira, Linear and GitLab", copy: "Ticket sources beyond GitHub.", href: `${ISSUES}/131` },
      { title: "Event, schedule and alert triggers", copy: "Runs started by something other than a person.", href: `${ISSUES}/1632` },
      { title: "MCP client and server", copy: "Customer tools for agents, and Ouroboros as a tool for other agents.", href: `${ISSUES}/1629` },
      { title: "Single sign-on", copy: "SAML and OIDC through your identity provider.", href: `${ISSUES}/722` },
      { title: "KMS-backed key custody", copy: "Credential wrapping keys held in your cloud KMS.", href: `${ISSUES}/236` },
      { title: "Telemetry export", copy: "Runs as OpenTelemetry traces and metrics.", href: `${ISSUES}/1633` },
      { title: "More skill workflows", copy: "Roadmap and issue-filing workflows, and planning the order in which queued issues run.", href: `${ISSUES}/2117` },
    ],
  },
];

/** The pricing statement, in full. There is no price yet, and the page says only that. */
export const PRICING_NOTE =
  "Pricing is coming soon. Ouroboros is Apache-2.0 licensed and you can host it yourself today.";
