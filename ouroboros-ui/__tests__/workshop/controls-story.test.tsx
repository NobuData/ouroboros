import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ControlsStory } from "@/app/workshop/controls-story";

import { membership, sessionUser } from "../helpers/login";

/**
 * The flat controls story (FM.3, #2035) and its route: every control the issue changes, in
 * every state, behind the workspace gate.
 */

const requireWorkspace = vi.fn();

vi.mock("@/app/api/access", () => ({ requireWorkspace: () => requireWorkspace() }));

const { default: Page, metadata } = await import("@/app/(app)/workshop/controls/page");

beforeEach(() => {
  requireWorkspace.mockReset();
  requireWorkspace.mockResolvedValue({ user: sessionUser(), membership: membership() });
});

describe("the route", () => {
  it("asks the gate before it draws anything", async () => {
    render(await Page());

    expect(requireWorkspace).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Flat controls");
  });

  it("lets the gate's redirect travel rather than drawing a story behind it", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    requireWorkspace.mockRejectedValue(redirect);

    await expect(Page()).rejects.toBe(redirect);
  });

  it("titles the tab as a workshop page", () => {
    expect(metadata.title).toBe("Workshop · Flat controls · Ouroboros");
  });
});

describe("the story", () => {
  it("draws the primary flat and the Soon action beside it, never as the primary", () => {
    render(<ControlsStory />);

    expect(screen.getByRole("button", { name: "Edit workflows" })).toHaveClass("ou-btn--primary");

    for (const soon of screen.getAllByRole("button", { name: /Pull next.* Soon —/ })) {
      expect(soon).toHaveClass("ou-btn--soon");
      expect(soon).not.toHaveClass("ou-btn--primary");
    }
  });

  it("renders the three switches from one primitive, each one live", () => {
    const { container } = render(<ControlsStory />);

    expect(container.querySelectorAll(".ou-seg")).toHaveLength(3);

    fireEvent.click(within(screen.getByRole("group", { name: "Data origin" })).getByRole("button", { name: "Simulated" }));
    expect(screen.getByText("Origin: simulated")).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole("group", { name: "Time range" })).getByRole("button", { name: "90d" }));
    expect(screen.getByText("Range: 90d")).toBeInTheDocument();

    const mode = screen.getByRole("group", { name: "Mode" });
    fireEvent.click(within(mode).getByRole("button", { name: "Skill" }));
    expect(within(mode).getByRole("button", { name: "Skill" })).toHaveAttribute("aria-pressed", "true");
  });

  it("draws each status as a pill and as a table cell's dot and label", () => {
    const { container } = render(<ControlsStory />);

    expect(container.querySelectorAll(".ou-chip--plain")).toHaveLength(5);
    expect(container.querySelectorAll(".ou-chip:not(.ou-chip--plain)")).toHaveLength(5);
  });
});
