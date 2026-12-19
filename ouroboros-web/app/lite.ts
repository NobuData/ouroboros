/**
 * Ouroboros Lite: the loop as a command-line tool, `ouro`. Everything here is in Lite today, read
 * from its README and docs. What its Order-of-Execution document plans next stays there.
 *
 * Lite is invitation only: its repository is private, so the site links nothing inside it. Every
 * way in goes through the public Ouroboros project.
 */

/** Lite's repository. Private: named in the clone command for invited users, never linked. */
export const LITE_REPO_URL = "https://github.com/NobuData/ouroboros-lite";

/** The public Ouroboros project, where an invitation to Lite is asked for. */
export const OUROBOROS_REPO_URL = "https://github.com/NobuData/ouroboros";

/** Where to contact the Ouroboros project. */
export const CONTACT_URL = `${OUROBOROS_REPO_URL}/issues/new/choose`;

/** How to get into Lite, said the same way everywhere. */
export const LITE_INVITE = "Contact us through the Ouroboros project for an invitation.";

/** One part of a working day with Lite. */
export type LiteMoment = { when: string; title: string; copy: string; cmd: string };

/** The day Lite is built for: pick in the morning, run through the day, read in the evening. */
export const LITE_DAY: readonly LiteMoment[] = [
  {
    when: "Morning",
    title: "Pick a few tickets.",
    copy: "Lite reads your repository's Order-of-Execution document, checks GitHub, and shows which tickets are done, in a pull request, need you, or are ready.",
    cmd: "ouro list --repo app --ready",
  },
  {
    when: "Day",
    title: "Do something else.",
    copy: "Each ticket is sized, cloned, enriched, implemented, reviewed, fixed and validated, one after another or up to three at once. A step that fails stops that ticket only.",
    cmd: "ouro run --repo app --next 3 --parallel 3",
  },
  {
    when: "Evening",
    title: "Read one page.",
    copy: "A few lines per ticket: the pull request, findings, fixes, validation, time and models. Only what is abnormal makes the report.",
    cmd: "ouro report",
  },
];

/** The pipeline each ticket goes through, in order. */
export const LITE_PIPELINE: readonly { step: string; does: string }[] = [
  { step: "size", does: "XS to XL, from what the ticket states; a model only when it states nothing" },
  { step: "clone", does: "a fresh work directory on a ticket-N branch, removed afterwards" },
  { step: "enrich", does: "adds the sections the ticket is missing, and classifies it" },
  { step: "implement", does: "writes the change and opens the pull request" },
  { step: "review", does: "a code review of the pull request" },
  { step: "fix", does: "fixes what the review found" },
  { step: "checks", does: "waits for the pull request's CI, and sends red checks back to be fixed" },
  { step: "validate", does: "carries out the pull request's How to test, step by step" },
];

/** The line that says Lite is used from the command line or from the page of `ouro ui`. */
export const LITE_UI_TAGLINE = "CLI or UI — you decide.";

/** One screen of `ouro ui`: a screenshot in both themes, at `/lite/ui-<file>-dark|light.png`. */
export type LiteUiShot = { file: string; title: string; caption: string; alt: string };

/** Width and height of every `ouro ui` screenshot, in pixels. */
export const LITE_UI_SHOT_SIZE = { width: 1280, height: 800 } as const;

/**
 * The screens of `ouro ui` shown on the page. The images are 1280×800 views of the screens Lite's own
 * UI tests open (`ui/e2e/` in ouroboros-lite), with their example data; the last two are scrolled.
 */
export const LITE_UI_SHOTS: readonly LiteUiShot[] = [
  {
    file: "overview",
    title: "Overview",
    caption: "What the server is doing now: the runner, the queue, and what to resume.",
    alt: "The Overview screen: a running session with four tickets, each ticket's steps, and the sessions that didn't end ok.",
  },
  {
    file: "tickets",
    title: "Tickets",
    caption: "The Order of Execution by section, with checkpoints and each ticket's status. Pick tickets, then start.",
    alt: "The Tickets screen: a repository's tickets grouped in sections with their progress, size and status, a checkpoint that is met, and a row of the OOE that couldn't be read.",
  },
  {
    file: "session",
    title: "A session",
    caption: "Every step of every ticket: its agent, model, time and result, with its checks, review and repair.",
    alt: "A session's tickets: ticket #101 with every step ok, 5 of 5 checks passed, a repaired conflict and its pull request merged; #102 at review.",
  },
  {
    file: "session-live",
    title: "The log",
    caption: "The run's own lines, live, as the terminal prints them.",
    alt: "A session's live log: the same lines ouro run prints, with times.",
  },
  {
    file: "session-parallel",
    title: "Several at once",
    caption: "Three tickets in progress, each at its own step.",
    alt: "A session with three tickets running at once: #102 at review, #103 and #104 at implement, each with its model and time.",
  },
  {
    file: "session-missing",
    title: "What this machine lacks",
    caption: "When a test step can't run here, the page says what is missing and how to fix it.",
    alt: "A ticket stopped at validate because PostgreSQL and Docker aren't running, with the commands that fix each, a Copy button, and Validate again.",
  },
];

/** One feature of Lite, with the section of the /lite page that covers it. */
export type LiteFeature = { title: string; copy: string; tags: string[]; href: string };

/** What Lite does today. */
export const LITE_FEATURES: readonly LiteFeature[] = [
  {
    title: "Your order, from a document",
    copy: "Markdown tables in your repository say what comes next, in sections with checkpoints. --next N takes the next ready tickets after asking, and stops at a checkpoint that isn't met.",
    tags: ["docs/OOE.md", "sections", "checkpoints"],
    href: "/lite#order",
  },
  {
    title: "Sized before it starts",
    copy: "Every ticket gets a level of effort, XS to XL, and the size picks the model for each step set to by-size.",
    tags: ["level of effort", "by-size models"],
    href: "/lite#pipeline",
  },
  {
    title: "Up to three tickets at once",
    copy: "Tickets marked parallel run side by side, each in its own work directory. One that depends on another waits for it.",
    tags: ["--parallel", "after #N"],
    href: "/lite#parallel",
  },
  {
    title: "Red goes back to be fixed",
    copy: "Failed CI checks, a conflict with main, a validation the pull request broke: each is sent back to be fixed, a set number of times, then validated again.",
    tags: ["ci", "repair", "validate-fix"],
    href: "/lite#recover",
  },
  {
    title: "Claude or open-source models",
    copy: "Every step runs through the Claude CLI, on an Anthropic model or on an open-source model served by Ollama, local or remote. Chosen per step.",
    tags: ["claude", "ollama", "per step"],
    href: "/lite#models",
  },
  {
    title: "A narrated demo of every ticket",
    copy: "Validation is recorded and turned into a video of at most one minute, with captions and a local voice, then joined into the day's video.",
    tags: ["demo video", "captions", "day video"],
    href: "/lite#demos",
  },
  {
    title: "One page at the end of the day",
    copy: "The report keeps what is abnormal and drops the noise. ouro stats counts over months: which model gets which size right the first time.",
    tags: ["ouro report", "ouro stats", "needs you"],
    href: "/lite#report",
  },
  {
    title: "Runs while you're away",
    copy: "Start at 22:00. Wait out a usage limit and go on by itself. Get a notification or a webhook when the run ends.",
    tags: ["--at", "usage limits", "notify"],
    href: "/lite#away",
  },
  {
    title: "Reviews, its own and yours",
    copy: "Its findings are checked before they are posted, and ranked P0 to P3. When people review the pull request, one command answers every comment.",
    tags: ["P0–P3", "--feedback", "security-review"],
    href: "/lite#review",
  },
  {
    title: "Merges only when you say so",
    copy: "Lite opens pull requests. It merges only the tickets you mark, only after they pass validation, and never over a red check.",
    tags: ["merge", "--auto-merge", "your call"],
    href: "/lite#merge",
  },
  {
    title: "Secrets stopped at the push",
    copy: "Every push a step makes is scanned first, and a token or key in it refuses the push. Turn on the sandbox, and each step runs in a container of its own.",
    tags: ["secrets scan", "sandbox"],
    href: "/lite#safety",
  },
  {
    title: "On a server, from your laptop or GitHub",
    copy: "ouro serve puts the same engine behind a REST API. Drive it with ouro --remote or the page, or label an issue ouro:run.",
    tags: ["ouro serve", "--remote", "ouro:run"],
    href: "/lite#server",
  },
];

/** A command of `ouro`, with what it does. */
export const LITE_COMMANDS: readonly { cmd: string; does: string }[] = [
  { cmd: "ouro init", does: "Write a first, commented config" },
  { cmd: "ouro doctor", does: "Check this machine, and what each repository lacks, with the fix for each" },
  { cmd: "ouro list", does: "The OOE's tickets and their status, by section" },
  { cmd: "ouro run", does: "The pipeline, one ticket at a time or up to three at once" },
  { cmd: "ouro status --watch", does: "What the run is doing now, from another terminal" },
  { cmd: "ouro report", does: "The day's summary" },
  { cmd: "ouro stats", does: "First-pass rate, time and tokens by model, size or step" },
  { cmd: "ouro follow-ups", does: "Failures older than the pull request, listed or filed as issues" },
  { cmd: "ouro format", does: "Rewrite an OOE's ticket tables, with no model" },
  { cmd: "ouro alias", does: "Short names for repositories" },
  { cmd: "ouro config", does: "List, get and set the config, checked before it is written" },
  { cmd: "ouro secrets scan", does: "Look for secrets in the commits a push would send" },
  { cmd: "ouro notify test", does: "Send a test message through the channels you turned on" },
  { cmd: "ouro serve", does: "The REST API, on a server" },
  { cmd: "ouro remote", does: "Save a server, then run commands on it" },
  { cmd: "ouro ui", does: "The same work in your browser, on this machine only" },
];
