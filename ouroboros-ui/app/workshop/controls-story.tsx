"use client";

import { useState } from "react";

import { ORIGIN_GROUP_LABEL, ORIGIN_OPTIONS, type OriginFilter } from "@/app/origin/origin";
import { Button, Chip, Eyebrow, SegmentedControl, type ChipDot, type ChipTone } from "@/app/ui";

import "./workshop.css";

/**
 * The flat controls story (FM.3, [#2035](https://github.com/NobuData/ouroboros/issues/2035)) —
 * a page of the component workshop ([#48](https://github.com/NobuData/ouroboros/issues/48)).
 *
 * One section per control the issue changes, each showing every state at once so both themes
 * and every font scale can be checked from one page (the profile menu switches them live):
 *
 * - **Buttons** — the four tones, the flat primary among them, an inert control, and the
 *   **Soon** presentation beside the primary it must never replace.
 * - **Segmented control** — the three switches that render from it: an origin-shaped one, a
 *   range-shaped one in the mono face with an unbuilt option, and a mode switch named by a
 *   visible heading. All three answer the arrow keys the same way.
 * - **Status chips** — the pill beside the dot-plus-label variant a table cell takes.
 *
 * ### The fixture is honest about being one
 *
 * The switches keep their choice in this component's state and nothing is read or written;
 * the buttons act on nothing, and the ones that cannot act say why.
 */

/** Why the fixture's Soon action is not built — the why-line a real one would carry. */
const SOON_REASON = "Pulling the next issue by hand arrives with the loop scheduler.";

/** Why the fixture's inert action cannot act right now. */
const INERT_REASON = "Nothing has changed, so there is nothing to save.";

/** The range-shaped switch's values. */
type FixtureRange = "7d" | "30d" | "90d" | "custom";

/** The mode-shaped switch's values. */
type FixtureMode = "prompt" | "skill";

/** One status row of the chip section. */
interface StatusSample {
  readonly label: string;
  readonly tone: ChipTone;
  readonly dot: ChipDot;
}

/** The statuses the chip section draws, one per tone a table cell reports. */
const STATUSES: readonly StatusSample[] = [
  { label: "Merged", tone: "ok", dot: "filled" },
  { label: "Running", tone: "accent", dot: "filled" },
  { label: "Unknown", tone: "warn", dot: "ring" },
  { label: "Failed", tone: "err", dot: "filled" },
  { label: "Queued", tone: "neutral", dot: "filled" },
];

/**
 * The story.
 *
 * @returns The page: buttons, the segmented control, and status chips.
 */
export function ControlsStory() {
  const [origin, setOrigin] = useState<OriginFilter>("live");
  const [range, setRange] = useState<FixtureRange>("30d");
  const [mode, setMode] = useState<FixtureMode>("prompt");

  return (
    <div className="wk-page">
      <header className="wk-head">
        <Eyebrow>Workshop</Eyebrow>
        <h1 className="wk-title">Flat controls</h1>
        <p className="wk-sub">
          The flat primary, the Soon state, the one segmented control and the table-cell status
          chip, in every state at once.
        </p>
      </header>

      <section className="wk-section">
        <h2 className="wk-heading">Buttons</h2>
        <p className="wk-prose">
          One primary per view, a flat accent fill that works today. An action that is not built
          yet wears a dashed border and a <strong>Soon</strong> tag: it stays reachable by Tab, and
          its reason is its tooltip and is read with its name.
        </p>
        <div className="wk-row">
          <Button tone="primary">Edit workflows</Button>
          <Button soon reason={SOON_REASON}>
            Pull next issue
          </Button>
          <Button>Refresh</Button>
          <Button tone="ghost">Cancel</Button>
          <Button tone="danger">Delete</Button>
          <Button reason={INERT_REASON}>Save</Button>
        </div>
        <div className="wk-row">
          <Button size="sm" tone="primary">
            Apply
          </Button>
          <Button size="sm" soon reason={SOON_REASON}>
            Pull next
          </Button>
          <Button size="sm">Open</Button>
        </div>
      </section>

      <section className="wk-section">
        <h2 className="wk-heading">Segmented control</h2>
        <p className="wk-prose">
          One primitive behind the origin filter, the Insights range and the inspector&rsquo;s
          mode. Arrow keys move between options, Home and End jump to the ends, and Enter or
          Space presses.
        </p>
        <div className="wk-row">
          <SegmentedControl label={ORIGIN_GROUP_LABEL} onSelect={setOrigin} options={ORIGIN_OPTIONS} value={origin} />
          <p className="wk-caption">{`Origin: ${origin}`}</p>
        </div>
        <div className="wk-row">
          <SegmentedControl<FixtureRange>
            label="Time range"
            mono
            onSelect={setRange}
            options={[
              { value: "7d", label: "7d" },
              { value: "30d", label: "30d" },
              { value: "90d", label: "90d" },
              { value: "custom", label: "custom", reason: "Custom ranges arrive with #450." },
            ]}
            value={range}
          />
          <p className="wk-caption">{`Range: ${range}`}</p>
        </div>
        <div className="wk-row">
          <span className="wk-label" id="wk-mode-label">
            Mode
          </span>
          <SegmentedControl<FixtureMode>
            labelledBy="wk-mode-label"
            onSelect={setMode}
            options={[
              { value: "prompt", label: "Direct prompt" },
              { value: "skill", label: "Skill" },
            ]}
            value={mode}
          />
        </div>
      </section>

      <section className="wk-section">
        <h2 className="wk-heading">Status chips</h2>
        <p className="wk-prose">
          The pill for a status that stands alone; the dot and label for a status in a table cell,
          where a column of pills would be louder than the data beside it.
        </p>
        <div className="wk-row">
          {STATUSES.map((status) => (
            <Chip dot={status.dot} key={status.label} tone={status.tone}>
              {status.label}
            </Chip>
          ))}
        </div>
        <div className="wk-row">
          {STATUSES.map((status) => (
            <Chip dot={status.dot} key={status.label} tone={status.tone} variant="plain">
              {status.label}
            </Chip>
          ))}
        </div>
      </section>
    </div>
  );
}
