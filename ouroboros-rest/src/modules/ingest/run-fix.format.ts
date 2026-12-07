/**
 * A fix run's two texts, as pure functions — FQ.3
 * ([#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * ```
 * consolidate(entries)   what was written on the pull request  →  the numbered list a run works through
 * reportBody(facts)      what the run did with each item       →  the one comment it leaves
 * ```
 *
 * **The list is consolidated here, not by a model.** Which comments exist, who wrote each and
 * whether that author may ask for a change are facts, and a list a model assembled could leave one
 * out or promote one. So the list is built from the host's own answer: every entry numbered,
 * tiered by {@link trustOf}, and bounded. A model only ever sees it as data.
 *
 * **An untrusted item has no body.** It keeps its number, author and location — it is *listed* —
 * and its text is dropped here, so nothing downstream can put it in a prompt by mistake.
 *
 * **What Ouroboros published is not feedback.** A review's header, its summary comment and an
 * earlier round's report all carry a comment marker; one written by a trusted author is left out.
 * A marker typed by anybody else is just text, and the comment is tiered like any other.
 *
 * The same facts always compose the same report, so a resumed terminal edits its comment to the
 * text it already has.
 */

import {
  prCommentKeyOf,
  type PrFeedbackEntry,
  type PrFeedbackSource,
} from "../ticket-sources/ticket-source.pr";
import { trustOf, type FeedbackTrust } from "./run-fix.trust";

/** The most items one fix run works through. Past it the newest are kept and the rest counted. */
export const MAX_FEEDBACK_ITEMS = 50;

/** The longest body one item carries; a longer one is cut and says so. */
export const MAX_ITEM_BODY_LENGTH = 4000;

/**
 * How large the list may be, as JSON. It rides in the run's checkpoint between the fix stage and
 * the terminal — beside every item's resolution note — and a checkpoint is bounded (64 KiB).
 */
export const MAX_FEEDBACK_BYTES = 24_000;

/** What closes a body that was cut to {@link MAX_ITEM_BODY_LENGTH}. */
export const BODY_CUT_NOTE = "\n\n[… cut: the comment is longer than a fix run reads]";

/** One numbered thing a fix run has to account for. */
export interface FeedbackItem {
  /** Its number in the list, from 1 — what a resolution and the report name it by. */
  readonly number: number;
  /** Where it was written. */
  readonly source: PrFeedbackSource;
  /** The author's login, or `null` when the host names none. */
  readonly author: string | null;
  /** Whether the author's feedback is acted on. */
  readonly trust: FeedbackTrust;
  /** The file an inline comment sits in, else `null`. */
  readonly path: string | null;
  /** The line at the pull request's current head, or `null` (not inline, or outdated). */
  readonly line: number | null;
  /** The first line of a multi-line inline comment, else `null`. */
  readonly start_line: number | null;
  /** An inline comment whose code has changed since it was written. */
  readonly outdated: boolean;
  /** The Markdown — `null` for an untrusted item, whose text is not passed on. */
  readonly body: string | null;
  /**
   * The text of the comment's `suggestion` block — what its line(s) should become — or `null`.
   * Only on a trusted inline item the host can still place.
   */
  readonly suggestion: string | null;
}

/** The list, and what did not fit in it. */
export interface ConsolidatedFeedback {
  /** The items, numbered from 1: the description first, then oldest first. */
  readonly items: readonly FeedbackItem[];
  /** How many entries were left out by {@link MAX_FEEDBACK_ITEMS} or {@link MAX_FEEDBACK_BYTES}. */
  readonly omitted: number;
}

/** A `suggestion` block: a fence of three or more backticks tagged `suggestion`. */
const SUGGESTION = /(`{3,})suggestion[ \t]*\r?\n([\s\S]*?)\r?\n?\1[ \t]*(?:\r?\n|$)/;

/**
 * The replacement text a comment suggests.
 *
 * @param body - The comment's Markdown.
 * @returns What is inside its first `suggestion` block — possibly empty, which deletes the line —
 *   or `null` when it has none.
 */
export function suggestionOf(body: string): string | null {
  const found = SUGGESTION.exec(body);

  return found === null ? null : (found[2] ?? "");
}

/**
 * Whether an entry is something Ouroboros itself published rather than feedback.
 *
 * @param entry - The entry.
 * @returns `true` for a review's own text or a conversation comment that carries a comment marker
 *   and whose author is trusted. An inline comment is never one: a review's findings are exactly
 *   what a fix run is for.
 */
export function isOwnPublication(entry: PrFeedbackEntry): boolean {
  return (
    (entry.source === "review" || entry.source === "conversation") &&
    trustOf(entry.association) === "trusted" &&
    prCommentKeyOf(entry.body) !== null
  );
}

/**
 * One entry as an unnumbered item.
 *
 * @param entry - The entry.
 * @returns The item, its body cut to the limit or — for an untrusted author — dropped.
 */
function itemOf(entry: PrFeedbackEntry): Omit<FeedbackItem, "number"> {
  const trust = trustOf(entry.association);
  const acted = trust === "trusted";
  const body =
    entry.body.length > MAX_ITEM_BODY_LENGTH
      ? entry.body.slice(0, MAX_ITEM_BODY_LENGTH) + BODY_CUT_NOTE
      : entry.body;

  return {
    source: entry.source,
    author: entry.author,
    trust,
    path: entry.path,
    line: entry.line,
    start_line: entry.startLine,
    outdated: entry.outdated,
    body: acted ? body : null,
    suggestion:
      acted && entry.source === "inline" && entry.line !== null ? suggestionOf(entry.body) : null,
  };
}

/**
 * Turn what was written on a pull request into the numbered list a fix run works through.
 *
 * @param entries - `listFeedback`'s answer, in its order (the description first, then oldest first).
 * @returns The items in that same order. When there are more than fit, the description and the
 *   **newest** entries are kept — the latest review is what a round is for — and the rest counted.
 */
export function consolidate(entries: readonly PrFeedbackEntry[]): ConsolidatedFeedback {
  const candidates = entries.filter((entry) => !isOwnPublication(entry)).map(itemOf);
  const kept = new Set<number>();
  let spent = 0;

  /**
   * Keep one candidate when the limits still allow it.
   *
   * @param index - Its position in `candidates`.
   */
  const admit = (index: number): void => {
    const candidate = candidates[index];

    if (candidate === undefined || kept.has(index)) {
      return;
    }

    const size = Buffer.byteLength(JSON.stringify(candidate), "utf8");

    if (kept.size < MAX_FEEDBACK_ITEMS && spent + size <= MAX_FEEDBACK_BYTES) {
      kept.add(index);
      spent += size;
    }
  };

  admit(candidates.findIndex((candidate) => candidate.source === "description"));

  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    admit(index);
  }

  const items = candidates
    .filter((_, index) => kept.has(index))
    .map((candidate, index) => ({ number: index + 1, ...candidate }));

  return { items, omitted: candidates.length - items.length };
}

/** What became of one item. `untrusted` is never a model's answer: the list decides it. */
export const FIX_OUTCOMES = ["fixed", "declined", "needs_person", "untrusted"] as const;

/** One of {@link FIX_OUTCOMES}. */
export type FixOutcome = (typeof FIX_OUTCOMES)[number];

/** How many items ended each way. */
export type FixCounts = Readonly<Record<FixOutcome, number>>;

/** How the report names each outcome. */
export const FIX_OUTCOME_LABELS: Readonly<Record<FixOutcome, string>> = {
  fixed: "Fixed",
  declined: "Declined",
  needs_person: "Needs a person",
  untrusted: "Not acted on",
};

/** What the report says of every untrusted item, in place of a note. */
export const UNTRUSTED_NOTE =
  "its author is not trusted to direct changes on this repository, so it was left for a person.";

/** The longest note the report prints for one item. */
export const MAX_NOTE_LENGTH = 500;

/** One item with what became of it — what the report lists. */
export interface FixResolution {
  /** The item's number in the list. */
  readonly number: number;
  /** Where it was written. */
  readonly source: PrFeedbackSource;
  /** Its author's login, or `null`. */
  readonly author: string | null;
  /** The file, for an inline item. */
  readonly path: string | null;
  /** The line, for an inline item the host can still place. */
  readonly line: number | null;
  /** What became of it. */
  readonly outcome: FixOutcome;
  /** What was done, or why not. Absent for an untrusted item. */
  readonly note?: string | undefined;
}

/** Everything the report is composed from. */
export interface FixReportFacts {
  /** The items and their outcomes, in list order. */
  readonly resolutions: readonly FixResolution[];
  /** How many entries the list left out. */
  readonly omitted: number;
  /** The commit pushed to the pull request's branch, 40-hex — or `null` when nothing was pushed. */
  readonly pushedSha: string | null;
  /** `runs.workflow_tag`. */
  readonly workflowTag: string;
  /** `runs.workflow_version_pin`, or null for a run with no pin. */
  readonly workflowVersion: number | null;
  /** The model that made the changes, as the run recorded it. */
  readonly model: string;
}

/**
 * Count resolutions by outcome.
 *
 * @param resolutions - The resolutions.
 * @returns Every outcome with its count, zero included.
 */
export function countFixes(resolutions: readonly Pick<FixResolution, "outcome">[]): FixCounts {
  const counts: Record<FixOutcome, number> = {
    fixed: 0,
    declined: 0,
    needs_person: 0,
    untrusted: 0,
  };

  for (const resolution of resolutions) {
    counts[resolution.outcome] += 1;
  }

  return counts;
}

/**
 * The counts as a phrase — `3 fixed, 1 declined, 0 needing a person, 1 not acted on`.
 *
 * @param counts - The items by outcome.
 * @returns The phrase.
 */
export function fixCountsPhrase(counts: FixCounts): string {
  return [
    `${String(counts.fixed)} fixed`,
    `${String(counts.declined)} declined`,
    `${String(counts.needs_person)} needing a person`,
    `${String(counts.untrusted)} not acted on`,
  ].join(", ");
}

/**
 * Text as one line that cannot open Markdown of its own or notify anybody.
 *
 * @param text - A model's note, or a login.
 * @returns The text on one line, with backticks and `@` taken out, cut to {@link MAX_NOTE_LENGTH}.
 */
function plain(text: string): string {
  const line = text.replace(/\s+/g, " ").replaceAll("`", "'").replaceAll("@", "").trim();

  return line.length > MAX_NOTE_LENGTH ? `${line.slice(0, MAX_NOTE_LENGTH - 1)}…` : line;
}

/** How the report names where an item was written, when it is not on a line. */
const SOURCE_PLACES: Readonly<Record<PrFeedbackSource, string>> = {
  description: "the description",
  review: "a review",
  inline: "a review comment",
  conversation: "the conversation",
};

/**
 * Who wrote an item and where — `` `alice` on `src/app.py:12` ``.
 *
 * A login is printed as code, never as a mention: a report must not notify the people it lists.
 *
 * @param resolution - The item.
 * @returns The phrase.
 */
function origin(resolution: FixResolution): string {
  const who = resolution.author === null ? "an unnamed author" : `\`${plain(resolution.author)}\``;
  const where =
    resolution.path === null
      ? SOURCE_PLACES[resolution.source]
      : `\`${plain(resolution.path)}${resolution.line === null ? "" : `:${String(resolution.line)}`}\``;

  return `${who} on ${where}`;
}

/**
 * One line of the report.
 *
 * @param resolution - The item and its outcome.
 * @returns `N. **Outcome** · who on where — note`.
 */
function reportLine(resolution: FixResolution): string {
  const note = resolution.outcome === "untrusted" ? UNTRUSTED_NOTE : plain(resolution.note ?? "");
  const head = `${String(resolution.number)}. **${FIX_OUTCOME_LABELS[resolution.outcome]}** · ${origin(resolution)}`;

  return note === "" ? head : `${head} — ${note}`;
}

/**
 * How a run names its workflow — `fix-code@v3`, or the bare tag without a pin.
 *
 * @param facts - The run's tag and pin.
 * @returns The name.
 */
function workflowName(facts: Pick<FixReportFacts, "workflowTag" | "workflowVersion">): string {
  return facts.workflowVersion === null
    ? facts.workflowTag
    : `${facts.workflowTag}@v${String(facts.workflowVersion)}`;
}

/**
 * The comment a fix run leaves: every item, what became of it, and who did the work.
 *
 * @param facts - The resolutions and the run's attribution.
 * @returns The Markdown.
 */
export function reportBody(facts: FixReportFacts): string {
  const lines = [
    "### Ouroboros fix round",
    "",
    `${fixCountsPhrase(countFixes(facts.resolutions))}.`,
    "",
  ];

  if (facts.resolutions.length === 0) {
    lines.push("There was no feedback on this pull request to act on.", "");
  } else {
    lines.push(...facts.resolutions.map(reportLine), "");
  }

  if (facts.omitted > 0) {
    lines.push(
      `${String(facts.omitted)} older comment${facts.omitted === 1 ? " was" : "s were"} not read: ` +
        "a fix round works through a bounded list, newest first.",
      "",
    );
  }

  lines.push(
    (facts.pushedSha === null
      ? "Nothing was pushed to this pull request's branch. "
      : `Pushed \`${facts.pushedSha.slice(0, 7)}\` to this pull request's branch. `) +
      `Applied by workflow \`${workflowName(facts)}\` with model ` +
      `\`${facts.model.replaceAll("`", "")}\`. The pull request was not closed and its branch ` +
      "was not deleted.",
  );

  return lines.join("\n");
}

/** The prefix of the key a fix run's report is published under. */
export const FIX_REPORT_KEY_PREFIX = "fix-code";

/**
 * The key one run's report carries — one comment per run, edited in place when a resumed
 * terminal reports again, and a new comment for every later round.
 *
 * @param runId - The run.
 * @returns `fix-code:<run id>`.
 */
export function fixReportKey(runId: string): string {
  return `${FIX_REPORT_KEY_PREFIX}:${runId}`;
}
