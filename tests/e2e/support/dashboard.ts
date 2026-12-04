/**
 * What mockup 02 renders against the development seed — the dashboard leg's expectations.
 *
 * `support/seed.ts` is *who exists*; this is **what the dashboard says about them**, and it
 * is a second file for the same reason the seed migration is
 * ([`R__dev_seed_dashboard.sql`](../../../ouroboros-db/migrations/R__dev_seed_dashboard.sql)
 * is *what the loop has done*, and it changes on different days from *who exists*).
 *
 * Every figure below is a **join of two things this suite does not own**: a row the seed
 * writes, and the words `ouroboros-ui/app/dashboard/view.ts` renders it with. `3` is the
 * three non-terminal `runs`; `1 coding · 1 building · 1 in review` is what `loopsLiveStat`
 * composes from their statuses; `9h 40m` is `durationOfMinutes` over a `sum(est_minutes)`
 * of 580. Between the row and the string sit the aggregate endpoint's arithmetic
 * ([#70](https://github.com/NobuData/ouroboros/issues/70)) and nine cards' worth of
 * formatting — which is the whole of what the dashboard leg is for, and none of which any
 * module's own tests can see end to end.
 *
 * **It is written down rather than derived, exactly as `support/seed.ts` argues.** A suite
 * that computed `27` by counting the seed's `merged` rows would agree with a broken
 * aggregate as happily as with a working one; a suite that read the figures off the page
 * would agree with anything at all. These are literals, so a seed that changes and a
 * formatter that changes both break this file, and somebody has to look at both.
 *
 * ### Where each block comes from
 *
 * | Block | Rows | Rendered by |
 * |---|---|---|
 * | {@link SEEDED_STATS} | `runs`, `queue_items`, `token_usage_daily` | `view.ts` `statRow` |
 * | {@link SEEDED_ACTIVE_LOOPS} | the three non-terminal `runs` | `active-loops-card.tsx` |
 * | {@link expectedMergedStat}, {@link expectedPulse} | the payload's windowed metrics | `view.ts` `mergedStat`, `pulseMeters` |
 * | {@link SEEDED_QUEUE} | `queue_items` positions 1–5 | `queue-card.tsx` |
 * | {@link EMPTY_STATES} | *no rows at all* | every card's zero state (#86) |
 *
 * ### What is deliberately absent
 *
 * Three things the page draws are **not** here, because they are not reproducible from a
 * seed whose timestamps are relative to `now()`:
 *
 *   * the greeting's daypart, which is the reader's own clock (decision F7);
 *   * the *Elapsed* column, which counts from `started_at` and is a second older by the time
 *     it is read;
 *   * the subline's *"merged N since midnight UTC"*, whose N depends on the hour the stack
 *     came up — the seed's own header says the same of the mockup's "this morning";
 *   * the **windowed metrics** — *PRs merged · 7d* with its delta, and all three pulse meters.
 *     Since [#437](https://github.com/NobuData/ouroboros/issues/437) they are
 *     `MetricsService` windows of **whole UTC days**, while the seed's timestamps are seconds
 *     before `now()`; how many seeded runs fall inside *the last seven UTC days* therefore
 *     moves with the hour the stack came up (#2025 saw `21` and `95%` at 11:00 UTC where the
 *     mockup draws `27` and `92%`).
 *
 * The leg asserts the *shape* of the first three instead, which is the honest assertion: see
 * `specs/dashboard.spec.ts`. The windowed metrics are asserted against the **payload** the
 * page was drawn from ({@link dashboardPayload}), exactly as `support/insights.ts` does for the
 * same service — PostgreSQL to payload is `ouroboros-rest`'s `dashboard.integration-spec.ts`,
 * which pins the dashboard to the Insights page's figures; payload to page is this leg.
 */

import type { BrowserContext } from "@playwright/test";

import { requestAs } from "./rest";

/** One tile of the stat row, as {@link SEEDED_STATS} names it. */
interface SeededStat {
  /** The tile's caption — its accessible name, and how a spec addresses it. */
  readonly label: string;
  /** The figure, exactly as drawn. */
  readonly value: string;
  /** The line under the figure. */
  readonly detail: string;
}

/**
 * The three stat tiles whose figures the seed fixes, in the order the mockup's columns take
 * them.
 *
 * The captions are the mockup's copy and the figures are the seed's; the pairing is what a
 * reader actually sees, so it is written as one table rather than as two lists that have to
 * be zipped by eye. The fourth tile, {@link MERGED_STAT_LABEL}, is a windowed metric and is
 * read from the payload instead — see this file's header.
 */
export const SEEDED_STATS: readonly SeededStat[] = [
  {
    label: "Loops live",
    // The three non-terminal runs. The subline is the run table's own arithmetic rather than
    // the mockup's sentence — decision F.5 settled that disagreement in favour of the table,
    // so this reads `1 coding · 1 building · 1 in review` where the mockup drew `2 coding ·
    // 1 in review`.
    value: "3",
    detail: "1 coding · 1 building · 1 in review",
  },
  {
    label: "Queued issues",
    // Twelve `queue_items`, of which eleven carry an estimate summing to 580 minutes. The
    // twelfth (#496) is deliberately unestimated, so this figure also proves the `sum`
    // skipped a null instead of counting it as a zero.
    value: "12",
    detail: "est. 9h 40m of autonomous work",
  },
  {
    label: "Token spend · today",
    // 4.2M tokens over eighteen events and four providers, of which three (the local `ollama`
    // ones) carry no price — which is what the `≈` means and why the cost is a floor. Sixteen
    // since #302, and the same 4.2M: the console seed needed `#482`'s own spend to be four
    // rows it could sum for mockup 10's Resources card, so the dashboard seed's one
    // 900 000-token event gave up 212 000 of them and its attribution. Eighteen since #356,
    // which took 72 000 more for mockup 12's Spend card. The card prints a total, a cost and a
    // provider count, and none of the three moved.
    value: "4.2M",
    detail: "≈ $18.60 across 4 providers",
  },
];

/** The caption of the stat row's windowed tile — read from the payload, not the seed. */
export const MERGED_STAT_LABEL = "PRs merged · 7d";

/** How many tiles the stat row draws: the fixed three, and {@link MERGED_STAT_LABEL}. */
export const STAT_TILE_COUNT = SEEDED_STATS.length + 1;

/**
 * The parts of `GET /api/v1/dashboard` this leg compares the page with.
 *
 * Only the windowed metrics: everything else on the page is fixed by the seed and written
 * down above. A figure is `null` when the window holds no row of the asked origin (DJ.2).
 */
export interface DashboardPayload {
  readonly stats: {
    readonly merged7d: { readonly count: number | null; readonly deltaVsPrior: number | null };
  };
  readonly pulse: {
    /** A fraction, `0`–`1`. */
    readonly mergeRate: number | null;
    /** The median cycle, in seconds. */
    readonly avgCycleSeconds: number | null;
    readonly interventions7d: number | null;
  };
}

/**
 * The dashboard's payload, read as the signed-in person in their selected workspace.
 *
 * @param context - The browser context whose session reads it.
 * @param origin - The data origin the page was asked for — the leg reads `seeded`.
 * @returns The payload.
 * @throws {Error} If the service answered no body.
 */
export async function dashboardPayload(
  context: BrowserContext,
  origin: string,
): Promise<DashboardPayload> {
  const payload = await requestAs<DashboardPayload>(
    context,
    "GET",
    `/api/v1/dashboard?origin=${origin}`,
    null,
    "reading the dashboard",
  );

  if (payload === null) throw new Error("GET /api/v1/dashboard answered no body");
  return payload;
}

/**
 * What the *PRs merged · 7d* tile draws for a week that merged something.
 *
 * `mergedStat` in `app/dashboard/view.ts`: the count, over the signed delta — an arrow that
 * points the way the week moved, or *Level with last week* when it did not.
 *
 * @param merged - The payload's `stats.merged7d`, with a count.
 * @returns The figure and the line under it.
 */
export function expectedMergedStat(merged: { count: number; deltaVsPrior: number | null }): {
  readonly value: string;
  readonly detail: string;
} {
  const change = merged.deltaVsPrior ?? 0;
  const detail =
    change === 0
      ? "Level with last week"
      : `${change > 0 ? "▲" : "▼"} ${Math.abs(change)} vs last week`;

  return { value: String(merged.count), detail };
}

/** One row of the *Active loops* table, as {@link SEEDED_ACTIVE_LOOPS} names it. */
interface SeededLoop {
  /** The issue cell's number, with its hash — as the cell draws it. */
  readonly issue: string;
  /** The issue's title, beside the number in the same cell. */
  readonly title: string;
  /** The *Workflow* tag. */
  readonly workflowTag: string;
  /** The *Model* chip, which is an opaque identifier and is drawn, never parsed. */
  readonly model: string;
  /** The caption over the stage meter — the workflow's own word, then its position. */
  readonly stage: string;
  /**
   * How full the stage meter is drawn, as the `--ou-meter-fill` percentage.
   *
   * `stagePercent` rounds **down** (`app/dashboard/view.ts`), so `4/6` is `66%` and not
   * `67%`: a bar is a claim about work that has finished. `6/6` is the only one of the three
   * that reaches `100%`, which is the property that rounding exists to protect.
   */
  readonly meter: string;
  /** The *Status* pill's word. */
  readonly status: string;
}

/**
 * The three runs in flight, in the order the endpoint sorts them.
 *
 * **Lifecycle order** — coding, building, review — which is `array_position` over
 * `ACTIVE_RUN_STATUSES` in `ouroboros-rest`'s dashboard repository rather than the order the
 * seed happens to insert them in. Asserting the order is therefore asserting the sort, which
 * is a property no fixture-based test of the card can see.
 */
export const SEEDED_ACTIVE_LOOPS: readonly SeededLoop[] = [
  {
    issue: "#482",
    title: "Fix flaky CAN-bus telemetry test",
    workflowTag: "standard-fix",
    model: "claude-fable-5",
    stage: "Implementing · 4/6",
    meter: "66%",
    status: "coding",
  },
  {
    issue: "#479",
    title: "Add OTA rollback on failed checksum",
    workflowTag: "feature-loop",
    model: "claude-sonnet-5",
    stage: "Build farm · 5/7",
    meter: "71%",
    status: "building",
  },
  {
    issue: "#476",
    title: "Bump MQTT client, migrate deprecated API",
    workflowTag: "deps-refresh",
    model: "ollama/qwen3-coder",
    stage: "Self-review · 6/6",
    meter: "100%",
    status: "review",
  },
];

/** The window every pulse meter is measured over, printed beside each caption (#437). */
export const PULSE_WINDOW = "7 days";

/**
 * The cycle time a full bar stands for, in seconds — `CYCLE_TIME_TARGET_SECONDS` in
 * `app/dashboard/view.ts`, a denominator **this product chose** rather than one the service
 * reports.
 */
const CYCLE_TIME_TARGET_SECONDS = 30 * 60;

/** The interventions a full bar stands for — `INTERVENTION_BUDGET_7D` in `view.ts`. */
const INTERVENTION_BUDGET_7D = 25;

/** One meter of the *Loop pulse* card, as {@link expectedPulse} describes it. */
export interface PulseExpectation {
  /** The row's caption, which is also the bar's accessible name. */
  readonly label: string;
  /** The figure, as the mono treatment draws it. */
  readonly value: string;
  /** How full the bar is, as `aria-valuenow` reports it — a whole percentage of the track. */
  readonly fill: number;
}

/**
 * A ratio as the whole percentage a pulse bar is drawn to, clamped to its track.
 *
 * @param part - The figure.
 * @param whole - What a full bar stands for.
 * @returns `0`–`100`.
 */
function percentOf(part: number, whole: number): number {
  return Math.min(100, Math.max(0, Math.round((part / whole) * 100)));
}

/**
 * A span of seconds as the pulse card prints it — `14m 20s`, `1h 02m 05s`.
 *
 * `elapsedOfSeconds` in `ouroboros-ui/app/format.ts`.
 *
 * @param seconds - The span; rounded down to a whole second.
 * @returns The span.
 */
function elapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const pad = (n: number): string => String(n).padStart(2, "0");

  return hours === 0
    ? `${minutes}m ${pad(total % 60)}s`
    : `${hours}h ${pad(minutes)}m ${pad(total % 60)}s`;
}

/**
 * The three pulse meters, in the mockup's order, as the page must draw the payload's figures.
 *
 * **One window for all three** since #437: the merge rate is the Insights page's `merge_rate`
 * over the last seven UTC days, as the other two are. The fills of the second and third are
 * ratios against {@link CYCLE_TIME_TARGET_SECONDS} and {@link INTERVENTION_BUDGET_7D}.
 *
 * @param pulse - The payload's `pulse`, every figure measured (the seeded workspace's).
 * @returns The three rows.
 */
export function expectedPulse(pulse: {
  readonly mergeRate: number;
  readonly avgCycleSeconds: number;
  readonly interventions7d: number;
}): readonly PulseExpectation[] {
  const rate = Math.round(pulse.mergeRate * 100);

  return [
    { label: "Autonomous merge rate", value: `${rate}%`, fill: percentOf(rate, 100) },
    {
      label: "Median cycle time",
      value: elapsed(pulse.avgCycleSeconds),
      fill: percentOf(pulse.avgCycleSeconds, CYCLE_TIME_TARGET_SECONDS),
    },
    {
      label: "Human interventions",
      value: `${pulse.interventions7d} this week`,
      fill: percentOf(pulse.interventions7d, INTERVENTION_BUDGET_7D),
    },
  ];
}

/** One row of the *Up next in queue* card, as {@link SEEDED_QUEUE} names it. */
interface SeededQueueRow {
  /** The issue's number, with its hash. */
  readonly issue: string;
  /** Its title. */
  readonly title: string;
  /** The effort chip, in the design system's own vocabulary. */
  readonly effort: string;
  /** The workflow that will run it. */
  readonly workflowTag: string;
}

/**
 * The head of the queue — positions 1–5, which is `QUEUE_HEAD_LIMIT` in the aggregate.
 *
 * **All five effort chips appear across these five rows**, which is not a coincidence: the
 * seed's own header names it as the criterion the `CHECK` on `queue_items.effort` exists
 * for, and it is what makes this leg's assertion — that the queue draws every size the
 * design system publishes — an assertion about the whole scale rather than about one chip.
 *
 * The estimates are deliberately *not* a function of the chip (two `S` items sit at 30 and
 * 25 minutes), so the *Queued issues* tile's `9h 40m` is a second fact rather than a
 * restatement of these five.
 */
export const SEEDED_QUEUE: readonly SeededQueueRow[] = [
  {
    issue: "#485",
    title: "Watchdog reset on I²C bus lockup",
    effort: "M",
    workflowTag: "standard-fix",
  },
  {
    issue: "#486",
    title: "Expose battery health over BLE GATT",
    effort: "L",
    workflowTag: "feature-loop",
  },
  {
    issue: "#488",
    title: "Typo sweep in operator manual",
    effort: "XS",
    workflowTag: "docs-loop",
  },
  {
    issue: "#490",
    title: "Migrate build to Zephyr 4.2",
    effort: "XL",
    workflowTag: "deps-refresh",
  },
  {
    issue: "#491",
    title: "Add CRC to config persistence layer",
    effort: "S",
    workflowTag: "standard-fix",
  },
];

/**
 * What the queue card's footer says it is not showing — twelve queued less the five drawn.
 *
 * A separate figure from the count on the tile, and separately true: the card draws a slice
 * and the stat counts the whole, so a footer that agreed with the tile by construction would
 * be one number rendered twice.
 */
export const SEEDED_QUEUE_BEYOND_HEAD = "+7 queued →";

/**
 * The first sentence of the page head's subline, which is the half that is reproducible.
 *
 * Three in flight and twelve queued, from the aggregate's `activity` — the same two counts
 * the *Loops live* and *Queued issues* tiles draw, arriving on the page by a second route.
 * The sentence that follows it counts what merged *since midnight UTC*, which depends on the
 * hour the stack came up; the leg asserts that one's shape rather than its number.
 */
export const SEEDED_FLIGHT_SENTENCE = "3 issues in flight, 12 queued behind them.";

/**
 * Where the seed leaves the **Auto-merge when checks pass** switch — on.
 *
 * `workspace_settings` carries exactly one row, and it is this workspace's: the demo
 * workspace has said yes, which is the position mockup 02 draws. The other two organizations
 * get no row at all, because V011 makes row creation lazy and absence is what lets a
 * *chosen* `false` be told apart from a default one.
 *
 * The dashboard leg flips it and flips it back; this is what "back" means, and what the leg
 * restores in teardown so a failed run does not leave the next one starting from the wrong
 * position.
 */
export const SEEDED_AUTO_MERGE = true;

/**
 * Every zero state the empty workspace has to draw, and the words each of them uses.
 *
 * This is [#86](https://github.com/NobuData/ouroboros/issues/86)'s design asserted against a
 * *workspace* rather than against a payload: `kensuenobu` has no row in any of the four
 * read-model tables, so what the page draws here is what a real workspace looks like on its
 * first day. Every sentence says what would fill the surface — none of them apologises, and
 * **none of them is a zero standing in for an absence**, which is the half of the criterion
 * this leg exists to hold.
 *
 * **Counts and windows differ** (DJ.2, [#1316](https://github.com/NobuData/ouroboros/issues/1316)).
 * A count of what is in flight or queued is a real `0`. A windowed figure with no row of the
 * asked origin is `null` — *no data*, not a zero floor — so its tile draws an em dash **with
 * the sentence that says what would fill it**.
 *
 * What must *not* appear is a failure: every card says *"… could not be read"* when its read
 * was refused, and a page that said it for a workspace that has simply never run anything
 * would be reporting a failure that has not happened. `specs/dashboard.spec.ts` asserts its
 * absence for that reason.
 */
export const EMPTY_STATES = {
  /** The page head, when nothing has run, nothing is queued and nothing has merged. */
  subline: "Nothing is running yet — the loop starts when an issue reaches the queue.",
  /** The greeting's closing clause — a fact about the loop, not a flourish. */
  greetingClause: "the loop is idle",
  /** The four tiles: a real zero for the counts, an em dash for no data — each with its why. */
  stats: [
    { label: "Loops live", value: "0", detail: "Nothing is running right now." },
    { label: "Queued issues", value: "0", detail: "Nothing is waiting for a loop." },
    { label: MERGED_STAT_LABEL, value: "—", detail: "Nothing merged in the last 7 days." },
    { label: "Token spend · today", value: "—", detail: "No usage recorded today." },
  ],
  /** *Active loops*, which has been asked and has an answer. */
  activeLoops: "Nothing is running right now",
  /** *Recently closed by the loop*. */
  recentlyClosed: "Nothing closed yet",
  /** *Up next in queue*. */
  queue: "Nothing is queued",
  /** *Loop pulse* — three meters that have nothing to measure, said once and in words. */
  pulse: "No runs have finished yet, so these three have nothing to measure.",
} as const;

/**
 * What every card says when its figure **could not be read** — `NOT_READ` (*"Could not be
 * read."*) on a stat tile, *"The pulse could not be read."*, *"The queue could not be read"* and
 * the rest.
 *
 * Since DJ.2 the em dash alone no longer means *not read* — it is also *no data of this origin*
 * — so this phrase is the mark of a failure. The empty-workspace leg asserts the page does not
 * contain it: *nothing has happened* and *nobody could ask* are different facts, and the whole
 * of #86's rule is that they must not render alike.
 */
export const NOT_READ = /could not be read/i;
