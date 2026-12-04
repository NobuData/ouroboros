"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { cx } from "./class-names";

import "./ui.css";

/**
 * The segmented control (FM.3, [#2035](https://github.com/NobuData/ouroboros/issues/2035)):
 * one hairline well of pressed-state options, for choosing one value from a handful — the
 * origin filter, the Insights range, the inspector's mode. Before this primitive each of those
 * was styled in its own sheet and behaved a little differently from the keyboard; now they are
 * one treatment and one behaviour.
 *
 * ### Semantics
 *
 * A `role="group"` holding `<button aria-pressed>` options — the pattern the origin and range
 * switches already used — named by `label` or by the id of a visible heading. Exactly one
 * option is pressed, the one matching `value`.
 *
 * ### Keyboard
 *
 * Every option is a tab stop, as the origin and range switches always were, so nothing that
 * was reachable by Tab stops being so. On top of that the arrow keys move focus between
 * options — Right/Down forward, Left/Up back, wrapping at the ends — and Home/End jump to the
 * first and last. Moving focus never selects: Enter or Space presses, as on any button. That matters for the switches that
 * navigate on a press (the origin filter moves the page's address), where selecting on every
 * arrow would load a page per key.
 *
 * ### An option that is not built yet
 *
 * An option with a `reason` stays in the group and is reachable by the arrows, but is
 * `aria-disabled`, never pressed, and cannot be selected. Its reason is its tooltip and part of
 * its accessible name (`docs/DESIGN_SYSTEM_APP_SHELL.md` § 3.5) — the Insights range's
 * `custom` is the case this exists for.
 */

/** One option of a segmented control. */
export interface SegmentedOption<V extends string = string> {
  /** The value a press selects. Unique within the control. */
  readonly value: V;
  /** What the option says. */
  readonly label: ReactNode;
  /**
   * Why this option cannot be chosen yet. Its presence makes the option inert: `aria-disabled`,
   * the tooltip, and read with the option's name.
   */
  readonly reason?: string;
}

/** What a segmented control takes. Name it with `label` or `labelledBy`. */
export interface SegmentedControlProps<V extends string = string> {
  /** The chosen value. An option whose value matches is the pressed one. */
  readonly value: V;
  /** The options, in order. */
  readonly options: readonly SegmentedOption<V>[];
  /** Told the value of the option pressed. Never called for an inert option. */
  readonly onSelect: (value: V) => void;
  /** The group's accessible name, when nothing visible names it. */
  readonly label?: string;
  /** The id of a visible element that names the group — preferred over `label` when one exists. */
  readonly labelledBy?: string;
  /** Whether the labels are values rather than words (`7d`, `30d`), set in the mono face. */
  readonly mono?: boolean;
  /** Classes from the page — placement only, never colour or type. */
  readonly className?: string;
}

/** The keys that move focus, and where each one moves it given the current index and count. */
const MOVES: Readonly<Record<string, (index: number, count: number) => number>> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
};

/**
 * The index a key moves focus to from `index`, or `undefined` for a key that does not move it.
 *
 * @param key The `KeyboardEvent.key` pressed.
 * @param index The focused option's index.
 * @param count How many options there are.
 * @returns The index to focus, or `undefined` when the key is not a movement key.
 */
export function segmentMove(key: string, index: number, count: number): number | undefined {
  const move = MOVES[key];

  return move === undefined || count === 0 ? undefined : move(index, count);
}

/**
 * A segmented control.
 *
 * @param props See {@link SegmentedControlProps}.
 * @returns The group of options.
 */
export function SegmentedControl<V extends string>({
  value,
  options,
  onSelect,
  label,
  labelledBy,
  mono,
  className,
}: SegmentedControlProps<V>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // An inert option is never the pressed one, even when `value` names it.
  const pressed = options.findIndex((option) => option.value === value && option.reason === undefined);

  /**
   * Move focus on an arrow, Home or End, leaving every other key to the button.
   *
   * @param event The key event on the option at `index`.
   * @param index Which option holds focus.
   */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = segmentMove(event.key, index, options.length);

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <div
      aria-label={labelledBy === undefined ? label : undefined}
      aria-labelledby={labelledBy}
      className={cx("ou-seg", mono && "ou-seg--mono", className)}
      role="group"
    >
      {options.map((option, index) => {
        const inert = option.reason !== undefined;

        return (
          <button
            aria-disabled={inert || undefined}
            aria-pressed={index === pressed}
            className="ou-seg__option"
            key={option.value}
            onClick={inert ? undefined : () => onSelect(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            ref={(element) => {
              refs.current[index] = element;
            }}
            title={option.reason}
            type="button"
          >
            {option.label}
            {inert && (
              <>
                {/* The space keeps the reason a separate phrase in the accessible name. */}{" "}
                <span className="sr-only">{`— ${option.reason}`}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
