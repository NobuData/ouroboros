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
    copy: "Each ticket is sized, cloned, enriched, implemented, reviewed, fixed and validated, one after another. A step that fails stops that ticket only.",
    cmd: "ouro run --repo app --next 3",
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
  { step: "validate", does: "carries out the pull request's How to test, step by step" },
];

/** The line that says the command line and the page of `ouro ui` do the same work. */
export const LITE_UI_TAGLINE = "CLI or UI — you decide, the functionality is identical.";

/** One screen of `ouro ui`: a screenshot in both themes, at `/lite/ui-<file>-dark|light.png`. */
export type LiteUiShot = { file: string; title: string; caption: string; alt: string };

/** Width and height of every `ouro ui` screenshot, in pixels. */
export const LITE_UI_SHOT_SIZE = { width: 1280, height: 800 } as const;

/**
 * The screens of `ouro ui` shown on the page. The images are the top 1280×800 of the screenshots
 * Lite's own UI tests take (`ui/e2e/screenshots/` in ouroboros-lite).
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
    caption: "The Order of Execution with each ticket's status. Pick tickets, then start.",
    alt: "The Tickets screen: a repository's eleven tickets with their size and status, and a row of the OOE that couldn't be read.",
  },
  {
    file: "session",
    title: "A session",
    caption: "Every step of every ticket: its agent, model, time and result.",
    alt: "A session's tickets: ticket #101 with implement, review, fix and validate all ok and its pull request merged; #102 at review.",
  },
  {
    file: "session-live",
    title: "The log",
    caption: "The run's own lines, live, as the terminal prints them.",
    alt: "A session's live log: the same lines ouro run prints, with times.",
  },
];

/** One feature of Lite, with the section of the /lite page that covers it. */
export type LiteFeature = { title: string; copy: string; tags: string[]; href: string };

/** What Lite does today. */
export const LITE_FEATURES: readonly LiteFeature[] = [
  {
    title: "Your order, from a document",
    copy: "One markdown table in your repository says what comes next. Lite reads it, and --next N takes the next ready tickets after asking.",
    tags: ["docs/OOE.md", "ouro list", "--next"],
    href: "/lite#order",
  },
  {
    title: "Sized before it starts",
    copy: "Every ticket gets a level of effort, XS to XL, and the size picks the model for each step set to by-size.",
    tags: ["level of effort", "by-size models"],
    href: "/lite#pipeline",
  },
  {
    title: "Reviewed, fixed and validated",
    copy: "After implement, the pull request goes through a comment-only code review, a fix round, and validation of its How to test. The review and each test step's verdict are posted on the pull request.",
    tags: ["code-review", "fix-code", "validate"],
    href: "/lite#pipeline",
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
    copy: "The report keeps what is abnormal and drops the noise, and lists what needs you with the command to run next.",
    tags: ["ouro report", "needs you"],
    href: "/lite#report",
  },
  {
    title: "Merges only when you say so",
    copy: "Lite opens pull requests. It merges one only when you write merge after the ticket, and only a ticket that passed validation.",
    tags: ["never by an agent", "your call"],
    href: "/lite#merge",
  },
  {
    title: "On a server, from your laptop",
    copy: "ouro serve puts the same engine behind a REST API with a bearer token, in a Docker image you can host. ouro --remote lists, runs and reports from the laptop.",
    tags: ["ouro serve", "--remote", "docker"],
    href: "/lite#server",
  },
];

/** A command of `ouro`, with what it does. */
export const LITE_COMMANDS: readonly { cmd: string; does: string }[] = [
  { cmd: "ouro init", does: "Write a first, commented config" },
  { cmd: "ouro doctor", does: "Check the tools, sign-ins, config and OOE, with the fix for each" },
  { cmd: "ouro list", does: "The OOE's tickets and their status" },
  { cmd: "ouro run", does: "The pipeline, one ticket at a time" },
  { cmd: "ouro status --watch", does: "What the run is doing now, from another terminal" },
  { cmd: "ouro report", does: "The day's summary" },
  { cmd: "ouro format", does: "Rewrite an OOE's ticket tables, with no model" },
  { cmd: "ouro alias", does: "Short names for repositories" },
  { cmd: "ouro config", does: "List, get and set the config, checked before it is written" },
  { cmd: "ouro serve", does: "The REST API, on a server" },
  { cmd: "ouro remote", does: "Save a server, then run commands on it" },
  { cmd: "ouro ui", does: "The same work in your browser, on this machine only" },
];
