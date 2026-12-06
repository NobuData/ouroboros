import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RunWorkflowOutcome } from "@/app/prs/outcomes";
import {
  RUN_CANCEL,
  RUN_EXPLAINS,
  RUN_SENDING,
  RUN_SUBJECT_NOTE,
  RUN_WORKFLOWS_LABEL,
  runWorkflowTitle,
} from "@/app/prs/run-workflow";
import { RunWorkflowDialog } from "@/app/prs/run-workflow-dialog";

/**
 * *Run workflow*'s dialog (#2114): it says what the run does, offers the workspace's published
 * workflows, queues the one chosen once, and draws the service's refusal in place.
 */

const WORKFLOWS = [
  { slug: "code-review", name: "Code review" },
  { slug: "fix-code", name: "Fix code" },
];

/** What a queued run answers — the dialog reads only `ok`. */
const QUEUED = { ok: true, queued: {} } as RunWorkflowOutcome;

/**
 * Draw the dialog, open.
 *
 * @param onConfirm How the choice is sent.
 * @param onClose What closing does.
 * @returns The Testing Library render result.
 */
function draw(
  onConfirm: (workflow: string) => Promise<RunWorkflowOutcome> = () => Promise.resolve(QUEUED),
  onClose: () => void = () => undefined,
) {
  return render(
    <RunWorkflowDialog
      number={514}
      onClose={onClose}
      onConfirm={onConfirm}
      open
      workflows={WORKFLOWS}
    />,
  );
}

/** The open dialog. */
function dialog(): HTMLElement {
  return screen.getByRole("dialog", { name: runWorkflowTitle(514) });
}

describe("the Run workflow dialog", () => {
  it("draws nothing while closed", () => {
    render(
      <RunWorkflowDialog
        number={514}
        onClose={() => undefined}
        onConfirm={() => Promise.resolve(QUEUED)}
        open={false}
        workflows={WORKFLOWS}
      />,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says what the run does before anything can be pressed", () => {
    draw();

    expect(dialog()).toHaveAccessibleDescription(RUN_EXPLAINS);
    expect(dialog()).toHaveTextContent(RUN_SUBJECT_NOTE);
  });

  it("offers each workflow by name and slug, the first selected and focused", () => {
    draw();

    const list = within(dialog()).getByRole("group", { name: RUN_WORKFLOWS_LABEL });
    const radios = within(list).getAllByRole("radio");

    expect(radios).toHaveLength(2);
    expect(radios[0]).toBeChecked();
    expect(radios[0]).toHaveFocus();
    expect(within(list).getByRole("radio", { name: /Code review.*code-review/ })).toBe(radios[0]);
    expect(within(dialog()).getByRole("button", { name: "Queue code-review" })).toHaveClass(
      "ou-btn--primary",
    );
  });

  it("queues the workflow the reader chose, and closes", async () => {
    const onConfirm = vi.fn().mockResolvedValue(QUEUED);
    const onClose = vi.fn();
    draw(onConfirm, onClose);

    fireEvent.click(within(dialog()).getByRole("radio", { name: /Fix code/ }));
    await act(async () => {
      fireEvent.click(within(dialog()).getByRole("button", { name: "Queue fix-code" }));
    });

    expect(onConfirm).toHaveBeenCalledExactlyOnceWith("fix-code");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sends once, however often the button is pressed, and says it is sending", () => {
    const onConfirm = vi.fn(() => new Promise<RunWorkflowOutcome>(() => undefined));
    draw(onConfirm);

    const confirm = within(dialog()).getByRole("button", { name: "Queue code-review" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(within(dialog()).getByRole("button", { name: RUN_SENDING })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("draws a refusal in the service's words, and stays open", async () => {
    const reason =
      "code-review runs on an issue, not on a pull request. Queue a workflow whose trigger " +
      "declares the pull_request subject.";
    const onClose = vi.fn();
    draw(
      () =>
        Promise.resolve({ ok: false, status: 422, code: "workflow_subject_mismatch", reason }),
      onClose,
    );

    await act(async () => {
      fireEvent.click(within(dialog()).getByRole("button", { name: "Queue code-review" }));
    });

    expect(within(dialog()).getByRole("alert")).toHaveTextContent(reason);
    expect(onClose).not.toHaveBeenCalled();
    // The button is back, so the reader can choose another workflow and try again.
    expect(within(dialog()).getByRole("button", { name: "Queue code-review" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("sends nothing when cancelled", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    draw(onConfirm, onClose);

    fireEvent.click(within(dialog()).getByRole("button", { name: RUN_CANCEL }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
