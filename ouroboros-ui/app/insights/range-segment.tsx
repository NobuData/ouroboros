"use client";

import type { InsightsRange } from "@/app/api/insights";
import { SegmentedControl } from "@/app/ui";

import { useInsights } from "./insights-store";
import { CUSTOM_LABEL, CUSTOM_REASON, RANGES, RANGE_GROUP_LABEL } from "./range";

/** The value of the `custom` option — never selected, so never a range. */
const CUSTOM_VALUE = "custom";

/**
 * The insights range segment — mockup 15's `.seg`: `7d` / **`30d`** / `90d` / `custom`
 * (BK.2, [#443](https://github.com/NobuData/ouroboros/issues/443)).
 *
 * The shared `SegmentedControl` (FM.3, [#2035](https://github.com/NobuData/ouroboros/issues/2035)),
 * in its mono face: `aria-pressed` says which range is chosen and the arrow keys move between
 * them. A press is `useInsights().select`, which re-reads the page for every region and writes
 * the address — the store says how.
 *
 * **`custom` is present and honestly unavailable**: custom ranges are BL.3's
 * ([#450](https://github.com/NobuData/ouroboros/issues/450)), so the option carries its reason —
 * `aria-disabled`, the tooltip, read with its name, and never selectable.
 *
 * @returns The segment.
 */
export function RangeSegment() {
  const { range, select } = useInsights();

  return (
    <SegmentedControl<InsightsRange | typeof CUSTOM_VALUE>
      label={RANGE_GROUP_LABEL}
      mono
      onSelect={(option) => {
        if (option !== CUSTOM_VALUE) {
          select(option);
        }
      }}
      options={[
        ...RANGES.map((option) => ({ value: option, label: option })),
        { value: CUSTOM_VALUE, label: CUSTOM_LABEL, reason: CUSTOM_REASON },
      ]}
      value={range}
    />
  );
}
