"use client";

import { SegmentedControl, Toggle } from "@/app/ui";

/**
 * The inspector's small controls (S.4, [#150](https://github.com/NobuData/ouroboros/issues/150)):
 * the mode switch, a labelled switch row, and the inline warning line.
 *
 * The mode switch is the shared `SegmentedControl` (FM.3,
 * [#2035](https://github.com/NobuData/ouroboros/issues/2035)) under a visible heading that names
 * it, so it looks and answers the keyboard exactly as the origin and range switches do.
 */

/** One option of a segmented control. */
export interface SegmentOption {
  readonly value: string;
  readonly label: string;
}

/**
 * The mockup's `.seg.sm` — *Direct prompt │ Skill* — under its section heading.
 *
 * @param props.name A prefix unique on the page, for the heading's id.
 * @param props.legend What the group is called — the visible heading, and the group's name.
 * @param props.value The chosen value.
 * @param props.options The choices, in order.
 * @param props.onChange Told the value chosen.
 * @returns The control.
 */
export function Segmented({
  name,
  legend,
  value,
  options,
  onChange,
}: Readonly<{
  name: string;
  legend: string;
  value: string;
  options: readonly SegmentOption[];
  onChange: (value: string) => void;
}>) {
  const headingId = `${name}-legend`;

  return (
    <div className="studio-inspector__group">
      <span className="studio-inspector__section" id={headingId}>
        {legend}
      </span>
      <SegmentedControl labelledBy={headingId} onSelect={onChange} options={options} value={value} />
    </div>
  );
}

/**
 * A switch with its label beside it — the mockup's `.toggle-row`.
 *
 * @param props.label What the switch declares.
 * @param props.checked Whether it is on.
 * @param props.onToggle Told when pressed.
 * @param props.reason Why it cannot be pressed, for a reader who may not edit.
 * @param props.describedBy The note that explains what the switch means.
 * @returns The row.
 */
export function ToggleRow({
  label,
  checked,
  onToggle,
  reason,
  describedBy,
}: Readonly<{
  label: string;
  checked: boolean;
  onToggle: () => void;
  reason?: string;
  describedBy?: string;
}>) {
  return (
    <div className="studio-inspector__toggle-row">
      <span aria-hidden="true" className="studio-inspector__toggle-label">
        {label}
      </span>
      <Toggle checked={checked} describedBy={describedBy} label={label} onClick={onToggle} reason={reason} />
    </div>
  );
}

/**
 * A warning beside a field — an unknown name, which never blocks (decision **P7**).
 *
 * A status rather than an alert: the reader is typing, and a name the workspace does not list yet
 * is information, not an interruption.
 *
 * @param props.id The id the field's `aria-describedby` points at.
 * @param props.message The warning, or `undefined` for none.
 * @returns The line, or nothing.
 */
export function WarningLine({ id, message }: Readonly<{ id: string; message: string | undefined }>) {
  if (message === undefined) return null;

  return (
    <p className="studio-inspector__warning" id={id} role="status">
      {message}
    </p>
  );
}

/**
 * An error beside a control that is not a #46 field — a routing choice, a predicate list.
 *
 * @param props.id The id the control's `aria-describedby` points at.
 * @param props.message The error, or `undefined` for none.
 * @returns The line, or nothing.
 */
export function ErrorLine({ id, message }: Readonly<{ id: string; message: string | undefined }>) {
  if (message === undefined) return null;

  return (
    <p className="studio-inspector__error" id={id} role="alert">
      {message}
    </p>
  );
}

/**
 * The ids a control is described by, skipping the ones with nothing to say.
 *
 * @param entries Pairs of an id and whether that line is rendered.
 * @returns The space-separated ids, or `undefined`.
 */
export function describedBy(...entries: readonly (readonly [string, boolean])[]): string | undefined {
  return entries.filter(([, shown]) => shown).map(([id]) => id).join(" ") || undefined;
}
