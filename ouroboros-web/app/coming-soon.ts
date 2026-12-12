/**
 * What is not in the application yet. The landing page describes only what ships; every
 * feature that does not is named here and nowhere else on the site. When a feature ships,
 * delete its entry here in the same change that adds it to the landing page.
 */

const ISSUES = "https://github.com/NobuData/ouroboros/issues";

/** Ouroboros Lite's issues: its OOE (docs/OOE.md) lists the epics below, one parent issue each. */
const LITE_ISSUES = "https://github.com/NobuData/ouroboros-lite/issues";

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
      { title: "Second-model review gate", copy: "An independent model reads the diff and votes; a disagreement blocks the merge.", href: `${ISSUES}/371` },
      { title: "Automatic merge, earned per repository", copy: "An autonomy ladder from draft to auto-merge, promoted on evidence and demoted on regression.", href: `${ISSUES}/1853` },
      { title: "Spend budgets that stop a run", copy: "Budgets per workspace and run, enforced before the model is called.", href: `${ISSUES}/1480` },
      { title: "Sandboxed agent stages on your runners", copy: "Agent stages in a hardened container with no network except an allow-listed proxy.", href: `${ISSUES}/1305` },
      { title: "Trigger trust", copy: "Text from authors without repository permission is treated as data and cannot start a run.", href: `${ISSUES}/1344` },
      { title: "More executors", copy: "A provider-neutral tool loop, and CLI harnesses for other coding agents.", href: `${ISSUES}/1309` },
      { title: "Windows and Intel-Mac runners", copy: "Runner builds and an installer for both.", href: `${ISSUES}/1856` },
      { title: "Concurrent runs", copy: "Several live runs at once on one repository and pool, each with its own branch and pull request.", href: `${ISSUES}/1857` },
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
      { title: "Take over a run in your IDE", copy: "Hand a paused run to your editor and back, instead of checking out its branch by hand.", href: `${ISSUES}/316` },
      { title: "Telemetry export", copy: "Runs as OpenTelemetry traces and metrics.", href: `${ISSUES}/1633` },
      { title: "More skill workflows", copy: "Roadmap and issue-filing workflows, and planning the order in which queued issues run.", href: `${ISSUES}/2117` },
    ],
  },
  {
    id: "lite-next",
    title: "Next in Ouroboros Lite",
    lede: "Lite's Order of Execution: a remote run that is the same as a local one, and sessions you start on a server and walk away from. Ticketed and in order; none of it is in Lite today.",
    items: [
      { title: "Client and server agree", copy: "ouro --remote … status served, and a server whose API the client can't speak refused, naming the upgrade.", href: `${LITE_ISSUES}/155` },
      { title: "A remote run prints what a local one prints", copy: "The same lines, streams, live step timer, --verbose output and exit code, checked by a test that diffs the two.", href: `${LITE_ISSUES}/156` },
      { title: "Every flag, remotely", copy: "--next with --yes, status --watch, and the settings the server runs with, secrets hidden.", href: `${LITE_ISSUES}/157` },
      { title: "Reconnect, re-attach, cancel", copy: "A dropped connection resumes without lost or doubled lines; re-attach after closing the laptop; stop a server's run from the laptop.", href: `${LITE_ISSUES}/158` },
      { title: "Sessions: start it and walk away", copy: "Start work on the server and return at once; every session's times, log and per-ticket results kept, read back and resumed after a restart.", href: `${LITE_ISSUES}/160` },
      { title: "Session videos on your laptop", copy: "Demos and the day's video kept in a mounted directory, local disk or NFS and SMB, and downloaded to the laptop, resumable and checked.", href: `${LITE_ISSUES}/161` },
      { title: "Server credentials you set", copy: "The server's token from an environment variable or a Docker secret, and the config and token in a mounted directory of their own.", href: `${LITE_ISSUES}/197` },
      { title: "One real day, walked away from", copy: "A local–remote parity table for every command and flag, and a day started from the laptop, read back the next day.", href: `${LITE_ISSUES}/159` },
    ],
  },
];

/** The pricing statement, in full. There is no price yet, and the page says only that. */
export const PRICING_NOTE =
  "Pricing is coming soon. Ouroboros is Apache-2.0 licensed and you can host it yourself today.";
