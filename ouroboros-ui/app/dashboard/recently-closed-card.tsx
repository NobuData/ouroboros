import Link from "next/link";

import type { Dashboard, RunStatus } from "@/app/api/dashboard";
import type { PullRequestRef } from "@/app/api/pull-requests";
import { OriginBadge } from "@/app/origin/origin-badge";
import { INBOX_PATH, ISSUES_PATH } from "@/app/paths";
import {
  Button,
  Card,
  CardHead,
  Chip,
  type ChipTone,
  type Column,
  EmptyState,
  Table,
  cx,
} from "@/app/ui";

import { type Completion, NO_PULL_REQUESTS, type Reading, recentCompletions } from "./view";

/**
 * *Recently closed by the loop* ([#84](https://github.com/NobuData/ouroboros/issues/84)) —
 * the mockup's `c-7` table, and the card that proves the loop ships.
 *
 * The table beside it is the present tense; this one is the receipt. Five columns over the
 * aggregate's `recentRuns`, with every figure decided in `app/dashboard/view.ts` and no
 * arithmetic in the card.
 *
 * ### The honest rows are drawn exactly like the good ones
 *
 * A `needs human` row is the point of this card as much as a `merged` one is. It keeps the
 * same columns, the same type and the same weight — the outcome pill and the warn tint on a
 * short check count are the whole of the difference — because a card that tucked its
 * interventions away would be reporting a merge rate rather than a week. That is also why
 * the check fraction is tinted on the **comparison** rather than on the status: `13/14` is
 * short whatever the run went on to be called.
 *
 * ### What it will not do yet
 *
 * **A `needs human` row's *Review →* opens the inbox** ([#466](https://github.com/NobuData/ouroboros/issues/466)),
 * {@link INBOX_PATH} — the route the sidebar's **Needs You** entry names, so the card and the
 * sidebar cannot disagree about where the decision is answered. Until #466 it was an inert button
 * carrying the reason; the transition happened on the commit that built the route.
 *
 * **`All issues →` has been a link since [#115](https://github.com/NobuData/ouroboros/issues/115)**,
 * which built the issues screen. Until then it was an inert button carrying the same kind of
 * reason; the transition this card promised happened on the commit that built the route, and it
 * goes to {@link ISSUES_PATH} — the route the sidebar's **Issues** entry names — so the card and
 * the sidebar cannot disagree about where the backlog is.
 *
 * **A row's `PR #512` links to its PR verification page**
 * ([#363](https://github.com/NobuData/ouroboros/issues/363)) — when Ouroboros mirrors that pull
 * request, and only then: the page's first read looks the rows' runs up, and a row whose pull
 * request was never mirrored keeps its pair as text rather than linking a page that is not there.
 *
 * @param props.aggregate The dashboard aggregate, or why it could not be read.
 * @param props.pullRequests The pull requests Ouroboros mirrors, by run id. Absent, no row links.
 * @returns The card.
 */
export function RecentlyClosedCard({
  aggregate,
  pullRequests = NO_PULL_REQUESTS,
}: Readonly<{
  aggregate: Reading<Dashboard>;
  pullRequests?: ReadonlyMap<string, PullRequestRef>;
}>) {
  const rows = aggregate.ok ? recentCompletions(aggregate.value.recentRuns, pullRequests) : [];

  return (
    <Card as="section" fill className="dash-col--7" aria-labelledby={TITLE_ID}>
      <CardHead
        title={TITLE}
        titleId={TITLE_ID}
        trailing={
          <Button href={ISSUES_PATH} size="sm" tone="ghost">
            All issues →
          </Button>
        }
      />

      {rows.length === 0 ? (
        <EmptyState fill {...emptyPanel(aggregate)} />
      ) : (
        <Table
          caption={CAPTION}
          captionHidden
          className="dash-closed"
          columns={COLUMNS}
          rows={rows}
          rowKey={(run) => run.id}
        />
      )}
    </Card>
  );
}

/** What the card is called, as the mockup titles it. */
const TITLE = "Recently closed by the loop";

/** The id the card's `aria-labelledby` points at. */
const TITLE_ID = "dash-recently-closed-title";

/**
 * The table's own name, for a reader moving between the page's tables by landmark.
 *
 * Hidden, for the reason the active-loops table's is: the card's heading is directly above
 * it, and a heading outside a table is not the table's accessible name.
 */
const CAPTION = "Runs the loop has closed, newest first";

/** What the control on a `needs human` row is labelled. */
const REVIEW_LABEL = "Review →";

/** What the card says when the workspace has closed nothing. */
const NOTHING_CLOSED = "Nothing closed yet";

/** The empty card under the live filter (DJ.3). */
export const NO_LIVE_CLOSED = "No live loop has closed yet";

/**
 * The note under {@link NOTHING_CLOSED} — what would put a row here.
 *
 * It says what fills the card rather than apologising for the emptiness: a workspace between
 * its first issue and its first merge has not failed at anything.
 * [#86](https://github.com/NobuData/ouroboros/issues/86) is where every card's empty and
 * failed states are designed together, and this is the sentence until then.
 */
const NOTHING_CLOSED_NOTE =
  "Issues Ouroboros finished, and the pull requests it opened for them, appear here as soon " +
  "as the first loop closes.";

/**
 * What the card says when the aggregate was refused.
 *
 * It names *what* could not be read and stops there. **Why** is the page banner's, once
 * (`app/dashboard/stale-banner.tsx`) — before
 * [#86](https://github.com/NobuData/ouroboros/issues/86) the service's sentence was repeated
 * here and in eight other places on one page, which reads as nine problems rather than one
 * and buries the single retry that would fix them.
 */
const COMPLETIONS_NOT_READ = "The completions could not be read";

/**
 * What to draw in place of the table.
 *
 * A workspace that has closed nothing and an aggregate that was refused are not the same
 * fact and must not read alike — the same rule the stat row's em dash is written under.
 *
 * @param aggregate The dashboard aggregate, or why it could not be read.
 * @returns The empty state's heading and note.
 */
function emptyPanel(
  aggregate: Reading<Dashboard>,
): Readonly<{ title: string; note?: string }> {
  if (!aggregate.ok) return { title: COMPLETIONS_NOT_READ };

  return {
    title: aggregate.value.origin === "live" ? NO_LIVE_CLOSED : NOTHING_CLOSED,
    note: NOTHING_CLOSED_NOTE,
  };
}

/**
 * The hue each outcome takes — the mockup's `pill ok` and `pill warn`, plus the danger
 * treatment for the third.
 *
 * **`failed` is here although the mockup draws no failed row**, because the contract has the
 * status and a run that fails is exactly the row this card must not quietly drop. The
 * treatment is the design system's own error hue, so it needed nothing invented for it.
 *
 * **`canceled` is neutral** ([#306](https://github.com/NobuData/ouroboros/issues/306)): an
 * aborted run is a person's decision rather than the agent's failure, so it takes no outcome
 * hue at all.
 *
 * The three active statuses are mapped as well, for the reason the active table maps the
 * terminal ones: a run arriving in the wrong slice is drawn in a hue that suits it rather
 * than falling through to a colour that reports an outcome it has not reached.
 */
const OUTCOME_TONE: Record<RunStatus, ChipTone> = {
  merged: "ok",
  needs_human: "warn",
  failed: "err",
  canceled: "neutral",
  coding: "accent",
  building: "accent",
  review: "accent",
};

/**
 * What each outcome is called.
 *
 * The contract's own words, exactly as the mockup prints them; only `needs_human` needs its
 * underscore taken out, which is the same substitution the active table makes.
 */
const OUTCOME_LABEL: Record<RunStatus, string> = {
  merged: "merged",
  needs_human: "needs human",
  failed: "failed",
  canceled: "canceled",
  coding: "coding",
  building: "building",
  review: "review",
};

/**
 * The five columns, in the mockup's order.
 *
 * Declared once at module scope rather than rebuilt per render, for {@link Table}'s sake:
 * the descriptions do not depend on the data, and a fresh array each render would be a new
 * identity for every cell renderer in it.
 */
const COLUMNS: readonly Column<Completion>[] = [
  {
    key: "pair",
    header: "Issue → PR",
    cell: (run) => (
      <span className="dash-closed__issue">
        <span className="dash-closed__pair">
          {run.linked === null && run.subjectHref !== null ? (
            // A run started on a pull request (#2114): the pair is that pull request, linked.
            <Link className="dash-closed__pr" href={run.subjectHref}>
              {run.pair}
            </Link>
          ) : run.linked === null ? (
            run.pair
          ) : (
            // The same characters as `run.pair`, with the pull request a link to its verification
            // page (#363) — drawn only for a pull request Ouroboros mirrors.
            <>
              {run.linked.issue} {run.linked.arrow}{" "}
              <Link className="dash-closed__pr" href={run.linked.href}>
                {run.linked.pullRequest}
              </Link>
            </>
          )}
        </span>
        {/*
          A real space between the pair and the title, which the flex gap does not supply: a
          whitespace-only text node is not laid out as a flex item, so this changes nothing on
          screen and keeps a screen reader from reading "#512Debounce…" as one word. It is the
          mockup's own `&nbsp;`, in the one form that survives both layouts.
        */}{" "}
        <span className="dash-closed__title">{run.issueTitle}</span>
        {/* A non-live row says so in words beside its title (DJ.3); a live row carries nothing. */}
        {run.origin !== "live" && (
          <>
            {" "}
            <OriginBadge className="dash-closed__origin" origin={run.origin} />
          </>
        )}
      </span>
    ),
  },
  {
    key: "model",
    header: "Model",
    cell: (run) => (
      <Chip tone="model" mono>
        {run.model}
      </Chip>
    ),
  },
  {
    key: "cycle",
    header: "Cycle",
    align: "end",
    mono: true,
    cell: (run) => run.cycle,
  },
  {
    key: "checks",
    header: "Checks",
    align: "end",
    mono: true,
    cell: (run) => (
      // The tint is a second signal rather than the only one: the fraction already says
      // `13/14` in figures, which is what a reader who cannot separate the two hues reads.
      // The tooltip is the third, and it is the only one that says how many.
      <span
        className={cx("dash-closed__checks", run.checksShort && "dash-closed__checks--short")}
        title={run.checksNote ?? undefined}
      >
        {run.checks}
      </span>
    ),
  },
  {
    key: "outcome",
    header: "Outcome",
    cell: (run) => (
      <span className="dash-closed__outcome">
        <Chip tone={OUTCOME_TONE[run.status]}>{OUTCOME_LABEL[run.status]}</Chip>
        {run.status === "needs_human" && (
          <Button href={INBOX_PATH} size="sm" tone="ghost">
            {REVIEW_LABEL}
          </Button>
        )}
      </span>
    ),
  },
];
