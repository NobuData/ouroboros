import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SegmentedControl, type SegmentedOption } from "@/app/ui";
import { segmentMove } from "@/app/ui/segmented-control";

import { renderInBothPalettes } from "../helpers/palettes";

/**
 * The segmented control (FM.3, #2035): the one primitive the origin filter, the Insights range
 * and the inspector's mode switch render from, so all three share their semantics and their
 * keyboard behaviour.
 */

type Fruit = "apple" | "pear" | "plum" | "fig";

const OPTIONS: readonly SegmentedOption<Fruit>[] = [
  { value: "apple", label: "Apple" },
  { value: "pear", label: "Pear" },
  { value: "plum", label: "Plum" },
  { value: "fig", label: "Fig", reason: "Figs arrive next season." },
];

/**
 * Render the fixture control.
 *
 * @param value The chosen value.
 * @returns The `onSelect` spy.
 */
function draw(value: Fruit = "pear") {
  const onSelect = vi.fn();

  render(<SegmentedControl label="Fruit" onSelect={onSelect} options={OPTIONS} value={value} />);

  return onSelect;
}

describe("semantics", () => {
  it("is a named group with exactly the chosen option pressed", () => {
    draw("pear");

    expect(screen.getByRole("group", { name: "Fruit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pear" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Apple" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Plum" })).toHaveAttribute("aria-pressed", "false");
  });

  it("can be named by a visible heading instead", () => {
    render(
      <>
        <span id="fruit-heading">Choose a fruit</span>
        <SegmentedControl labelledBy="fruit-heading" onSelect={() => undefined} options={OPTIONS} value="apple" />
      </>,
    );

    const group = screen.getByRole("group", { name: "Choose a fruit" });

    expect(group).toHaveAttribute("aria-labelledby", "fruit-heading");
    expect(group).not.toHaveAttribute("aria-label");
  });

  it("keeps every option in the tab order, and none is a submit button", () => {
    draw();

    for (const option of screen.getAllByRole("button")) {
      expect(option).not.toHaveAttribute("tabindex", "-1");
      expect(option).toHaveAttribute("type", "button");
    }
  });

  it("sets the mono face only when asked", () => {
    const { container } = render(
      <SegmentedControl label="Range" mono onSelect={() => undefined} options={OPTIONS} value="apple" />,
    );

    expect(container.querySelector(".ou-seg")).toHaveClass("ou-seg--mono");
  });
});

describe("pressing", () => {
  it("hands the pressed option's value to the screen", () => {
    const onSelect = draw("pear");

    fireEvent.click(screen.getByRole("button", { name: "Plum" }));

    expect(onSelect).toHaveBeenCalledWith("plum");
  });
});

describe("an option that is not built yet", () => {
  it("is reachable, explained, and announced with its reason", () => {
    draw();

    const fig = screen.getByRole("button", { name: "Fig — Figs arrive next season." });

    expect(fig).toHaveAttribute("aria-disabled", "true");
    expect(fig).toHaveAttribute("title", "Figs arrive next season.");
    expect(fig).not.toBeDisabled();
  });

  it("cannot be selected, and is never pressed even when the value names it", () => {
    const onSelect = draw("fig");

    const fig = screen.getByRole("button", { name: /Fig/ });

    fireEvent.click(fig);

    expect(onSelect).not.toHaveBeenCalled();
    expect(fig).toHaveAttribute("aria-pressed", "false");
  });
});

describe("the keyboard", () => {
  it("moves focus with the arrows, wrapping at both ends", () => {
    draw("apple");

    const [apple, pear, , fig] = screen.getAllByRole("button");

    apple.focus();
    fireEvent.keyDown(apple, { key: "ArrowRight" });
    expect(pear).toHaveFocus();

    fireEvent.keyDown(pear, { key: "ArrowLeft" });
    expect(apple).toHaveFocus();

    fireEvent.keyDown(apple, { key: "ArrowLeft" });
    expect(fig).toHaveFocus();

    fireEvent.keyDown(fig, { key: "ArrowDown" });
    expect(apple).toHaveFocus();
  });

  it("jumps to the ends with Home and End", () => {
    draw("apple");

    const options = screen.getAllByRole("button");

    options[1].focus();
    fireEvent.keyDown(options[1], { key: "End" });
    expect(options[3]).toHaveFocus();

    fireEvent.keyDown(options[3], { key: "Home" });
    expect(options[0]).toHaveFocus();
  });

  it("moves focus without selecting, so a switch that navigates loads nothing per key", () => {
    const onSelect = draw("apple");

    const [apple] = screen.getAllByRole("button");

    apple.focus();
    fireEvent.keyDown(apple, { key: "ArrowRight" });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("leaves every other key to the button", () => {
    expect(segmentMove("Enter", 1, 4)).toBeUndefined();
    expect(segmentMove("a", 1, 4)).toBeUndefined();
    expect(segmentMove("ArrowUp", 0, 4)).toBe(3);
    expect(segmentMove("ArrowRight", 0, 0)).toBeUndefined();
  });
});

describe("both palettes", () => {
  it("draws the same markup in both, because the palette is CSS's business", () => {
    const [light, dark] = renderInBothPalettes(
      <SegmentedControl label="Fruit" onSelect={() => undefined} options={OPTIONS} value="pear" />,
    );

    expect(light).toBe(dark);
  });
});
