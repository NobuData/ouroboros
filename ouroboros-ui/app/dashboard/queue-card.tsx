import Link from "next/link";

import type { Dashboard } from "@/app/api/dashboard";
import { DASHBOARD_QUEUE_HASH, ISSUES_PATH } from "@/app/paths";
import { WaitingChip, WaitingNotice } from "@/app/queue/waiting";
import { sharedWaiting } from "@/app/queue/waiting-copy";
import { Button, Card, CardHead, EffortChip, EmptyState, Tag } from "@/app/ui";

import { type QueuedIssue, type Reading, moreQueued, queueRows } from "./view";

/**
 * *Up next in queue* ([#85](https://github.com/NobuData/ouroboros/issues/85)) — the mockup's
 * `c-5` card, and the forward-looking half of the page.
 *
 * Every other card here reports what has happened or what is happening. This one is what the
 * loop will do next: the aggregate's `queueHead` in queue order, one row per issue, with the
 * two markers that say how big it is and which workflow will run it.
 *
 * ### A list, not a table
 *
 * The two cards beside it are tables (`app/ui/table.tsx`) because they have columns — a heading over each
 * cell that says what the figure in it means. A queue row has no columns: it is one issue, and
 * the effort chip and the workflow tag are properties *of* it rather than a second and third
 * measurement. So this is a `ul`, which is also what a screen reader is best served by — *list
 * of five items* and then five issues, rather than a five-by-three grid whose column headers
 * would have to be invented to justify the markup.
 *
 * ### Both controls go to the issues screen
 *
 * `Manage queue →` and the `+N queued` footer link to `/issues`, where the queue is filled:
 * the backlog table selects issues ([#117](https://github.com/NobuData/ouroboros/issues/117))
 * and the selection bar queues them under a chosen workflow
 * ([#118](https://github.com/NobuData/ouroboros/issues/118)). Until that bar landed, both were
 * inert {@link Button}s carrying the reason, because a link to a screen with nothing yet to
 * manage the queue with is what the design system's honesty rule (§ 3.5) calls a dead end; the
 * bar is what turned them into the `href` they were always going to be. The issues screen's own
 * toast links back here, at this card's heading ({@link DASHBOARD_QUEUE_HASH}), so the round
 * trip is two links that name each other.
 *
 * ### Nothing waits silently
 *
 * Each row says why it is not starting a live run
 * ([#1312](https://github.com/NobuData/ouroboros/issues/1312)) — the same reason the engine's
 * claim acts on. A workspace reason every row shares (live execution off, a paused workspace)
 * is said **once**, above the list, rather than five times; an item's own reason is a chip on
 * its row.
 *
 * @param props.aggregate The dashboard aggregate, or why it could not be read.
 * @returns The card.
 */
export function QueueCard({ aggregate }: Readonly<{ aggregate: Reading<Dashboard> }>) {
  const rows = aggregate.ok ? queueRows(aggregate.value.queueHead) : [];
  // The count is the workspace's whole queue and the rows are its head, so the footer is the
  // difference between two figures that are separately true rather than a flag on the slice.
  const more = aggregate.ok ? moreQueued(aggregate.value.stats.queued.count, rows.length) : 0;
  const shared = sharedWaiting(rows.map((row) => row.waiting));

  return (
    <Card as="section" fill className="dash-col--5" aria-labelledby={TITLE_ID}>
      <CardHead
        title={TITLE}
        titleId={TITLE_ID}
        trailing={
          <Button href={ISSUES_PATH} size="sm" tone="ghost">
            {MANAGE_LABEL}
          </Button>
        }
      />

      {rows.length === 0 ? (
        <EmptyState fill {...emptyPanel(aggregate)} />
      ) : (
        <>
          {shared !== null && <WaitingNotice compact waiting={shared} />}
          <ul className="dash-queue" aria-label={LIST_LABEL}>
            {rows.map((item) => (
              <QueueRow key={item.id} item={item} showWaiting={shared === null} />
            ))}
          </ul>
          {more > 0 && (
            <p className="dash-queue__more">
              <Button href={ISSUES_PATH} size="sm" tone="ghost">
                {`+${more} queued →`}
              </Button>
            </p>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * One queued issue: what it is, then how big it is and what will run it.
 *
 * @param props.item The row, already decided in `app/dashboard/view.ts`.
 * @param props.showWaiting Whether the row says why it waits — not when the card already has.
 * @returns The row.
 */
function QueueRow({ item, showWaiting }: Readonly<{ item: QueuedIssue; showWaiting: boolean }>) {
  return (
    <li className="dash-queue__row">
      <span className="dash-queue__issue">
        {/* `#485`, or `PR #514` — linked — for a workflow queued on a pull request (#2114). */}
        {item.subject.href === null ? (
          <span className="dash-queue__number">{item.subject.label}</span>
        ) : (
          <Link className="dash-queue__number dash-queue__subject" href={item.subject.href}>
            {item.subject.label}
          </Link>
        )}
        {/*
          A real space between the number and the title, which the flex gap does not supply: a
          whitespace-only text node is not laid out as a flex item, so this changes nothing on
          screen and keeps a screen reader from reading "#485Watchdog reset…" as one word. It
          is the mockup's own `&nbsp;`, in the one form that survives both layouts — and the
          same treatment the two tables give their issue cells.
        */}{" "}
        <span className="dash-queue__title">{item.issueTitle}</span>
      </span>
      <span className="dash-queue__marks">
        {/*
          `effort` is `view.ts`'s own union and this is the design system's, so the assignment
          is where the two are checked against each other. The hue is the chip's — derived from
          the size rather than passed — because an `L` that was green on one screen would make
          the scale mean nothing.
        */}
        <EffortChip effort={item.effort} />
        <Tag>{item.workflowTag}</Tag>
        {showWaiting && item.waiting !== null && <WaitingChip waiting={item.waiting} />}
      </span>
    </li>
  );
}

/** What the card is called, as the mockup titles it. */
const TITLE = "Up next in queue";

/**
 * The id the card's `aria-labelledby` points at — and the fragment the issues screen's toast
 * links to, which is why `app/paths.ts` owns the string.
 */
const TITLE_ID = DASHBOARD_QUEUE_HASH;

/** What the head's control is labelled. */
const MANAGE_LABEL = "Manage queue →";

/**
 * The list's own name.
 *
 * The card's heading is directly above it, but a heading outside a list is not the list's
 * accessible name — the same gap the two tables' hidden captions fill.
 */
const LIST_LABEL = "Issues waiting for a loop, in queue order";

/** What the card says when nothing is waiting for a loop. */
const NOTHING_QUEUED = "Nothing is queued";

/**
 * The note under {@link NOTHING_QUEUED} — what would put a row here.
 *
 * It says what fills the card rather than apologising for the emptiness: a workspace that has
 * caught up with its own queue is a workspace that is working, not one that has failed at
 * anything. [#86](https://github.com/NobuData/ouroboros/issues/86) is where every card's empty
 * and failed states are designed together, and this is the sentence until then.
 */
const NOTHING_QUEUED_NOTE =
  "Issues waiting for a loop appear here in the order Ouroboros will pick them up, with the " +
  "size somebody put on each and the workflow that will run it.";

/**
 * What the card says when the aggregate was refused.
 *
 * It names *what* could not be read and stops there. **Why** is the page banner's, once
 * (`app/dashboard/stale-banner.tsx`) — before
 * [#86](https://github.com/NobuData/ouroboros/issues/86) the service's sentence was repeated
 * here and in eight other places on one page, which reads as nine problems rather than one
 * and buries the single retry that would fix them.
 */
const QUEUE_NOT_READ = "The queue could not be read";

/**
 * What to draw in place of the list.
 *
 * An empty queue and an aggregate that was refused are not the same fact and must not read
 * alike — the same rule the stat row's em dash is written under.
 *
 * @param aggregate The dashboard aggregate, or why it could not be read.
 * @returns The empty state's heading and note.
 */
function emptyPanel(
  aggregate: Reading<Dashboard>,
): Readonly<{ title: string; note?: string }> {
  return aggregate.ok
    ? { title: NOTHING_QUEUED, note: NOTHING_QUEUED_NOTE }
    : { title: QUEUE_NOT_READ };
}
