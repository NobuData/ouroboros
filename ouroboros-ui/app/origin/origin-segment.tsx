"use client";

import { SegmentedControl } from "@/app/ui";

import { ORIGIN_GROUP_LABEL, ORIGIN_OPTIONS, type OriginFilter, originCookie } from "./origin";

/**
 * The origin filter (DJ.3, [#1316](https://github.com/NobuData/ouroboros/issues/1316)): **Live**,
 * **Demo data**, **Simulated**, **All origins** — the shared `SegmentedControl` (FM.3, #2035), as
 * the Insights range segment is. A press remembers the choice in the origin cookie, so the next page opened reads the
 * same origin, and hands it to the screen, which moves its address and reads.
 *
 * @param props.value The origin the page is showing.
 * @param props.onSelect What a press does — the screen's own navigation.
 * @param props.className Classes from the screen, for placement only.
 * @returns The group.
 */
export function OriginSegment({
  value,
  onSelect,
  className,
}: Readonly<{ value: OriginFilter; onSelect: (origin: OriginFilter) => void; className?: string }>) {
  return (
    <SegmentedControl
      className={className}
      label={ORIGIN_GROUP_LABEL}
      onSelect={(origin) => {
        rememberOrigin(origin);
        onSelect(origin);
      }}
      options={ORIGIN_OPTIONS}
      value={value}
    />
  );
}

/**
 * Write the origin cookie in the browser.
 *
 * @param origin The chosen origin.
 */
export function rememberOrigin(origin: OriginFilter): void {
  document.cookie = originCookie(origin);
}
