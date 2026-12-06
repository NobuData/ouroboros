"use client";

import { useId, useRef, useState, type FormEvent } from "react";

import { ShellOverlay } from "@/app/shell/overlay";
import { Button } from "@/app/ui";

import type { RunWorkflowOutcome } from "./outcomes";
import {
  RUN_CANCEL,
  RUN_EXPLAINS,
  RUN_SENDING,
  RUN_SUBJECT_NOTE,
  RUN_WORKFLOWS_LABEL,
  type RunWorkflowOption,
  runWorkflowConfirmLabel,
  runWorkflowTitle,
} from "./run-workflow";

/** What the dialog is told. */
export interface RunWorkflowDialogProps {
  /** Whether it is open. */
  readonly open: boolean;
  /** Close it — Escape, the backdrop, the cancel, or a queued run. */
  readonly onClose: () => void;
  /** The host's number for the PR, named in the title. */
  readonly number: number;
  /** The workflows to choose from — never empty while the action that opens this is on. */
  readonly workflows: readonly RunWorkflowOption[];
  /**
   * Queue the workflow chosen. The service decides whether it may run on a pull request, so a
   * refusal comes back here as a value and the dialog stays open to say so.
   */
  readonly onConfirm: (workflow: string) => Promise<RunWorkflowOutcome>;
}

/**
 * *Run workflow*'s dialog ([#2114](https://github.com/NobuData/ouroboros/issues/2114), FQ.1).
 *
 * **The confirmation a queued issue gets, for a pull request.** It says what the run will do —
 * check out this PR's head branch, and push to that branch only — and lists the workspace's
 * published workflows, one of which is chosen. Queueing is the press; whether the queued item
 * then starts is admission's, said in the receipt under the head's buttons.
 *
 * A refusal — a workflow that does not run on pull requests, a PR that merged meanwhile, one
 * already queued — is drawn here in the service's own sentence rather than swallowed. Focus
 * opens on the selected workflow, Tab is trapped in the panel and Escape closes it
 * (`ShellOverlay`).
 *
 * @param props See {@link RunWorkflowDialogProps}.
 * @returns The dialog while open, nothing otherwise.
 */
export function RunWorkflowDialog({
  open,
  onClose,
  number,
  workflows,
  onConfirm,
}: RunWorkflowDialogProps) {
  const explains = useId();
  const group = useId();
  const first = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  // The first workflow until the reader picks one — and again if the one picked is withdrawn
  // while the dialog is open.
  const selected = workflows.find((workflow) => workflow.slug === chosen) ?? workflows[0] ?? null;

  /** Close, leaving no choice or refusal behind for the next opening. */
  function close(): void {
    setChosen(null);
    setRefusal(null);
    onClose();
  }

  /**
   * Queue the workflow — once, and only with one selected.
   *
   * @param event The form's submission.
   */
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (selected === null || sending) return;

    setSending(true);
    setRefusal(null);
    void onConfirm(selected.slug).then((outcome) => {
      setSending(false);
      if (outcome.ok) {
        close();
        return;
      }
      setRefusal(outcome.reason);
    });
  }

  return (
    <ShellOverlay
      describedBy={explains}
      initialFocus={first}
      label={runWorkflowTitle(number)}
      onClose={close}
      open={open}
    >
      <form className="prv-run" noValidate onSubmit={submit}>
        <h2 className="shell-overlay__title">{runWorkflowTitle(number)}</h2>
        <p className="prv-run__text" id={explains}>
          {RUN_EXPLAINS}
        </p>

        <fieldset className="prv-run__workflows">
          <legend className="prv-run__legend">{RUN_WORKFLOWS_LABEL}</legend>
          {workflows.map((workflow, index) => (
            <label className="prv-run__workflow" key={workflow.slug}>
              <input
                checked={selected?.slug === workflow.slug}
                className="prv-run__radio"
                name={group}
                onChange={() => setChosen(workflow.slug)}
                ref={index === 0 ? first : undefined}
                type="radio"
                value={workflow.slug}
              />
              <span className="prv-run__name">{workflow.name}</span>
              <span className="prv-run__slug">{workflow.slug}</span>
            </label>
          ))}
        </fieldset>
        <p className="prv-run__note">{RUN_SUBJECT_NOTE}</p>

        {refusal !== null && (
          <p className="prv-run__error" role="alert">
            {refusal}
          </p>
        )}

        <div className="prv-run__actions">
          <Button reason={sending ? RUN_SENDING : undefined} tone="primary" type="submit">
            {sending ? RUN_SENDING : runWorkflowConfirmLabel(selected?.slug ?? null)}
          </Button>
          <Button onClick={close} tone="ghost" type="button">
            {RUN_CANCEL}
          </Button>
        </div>
      </form>
    </ShellOverlay>
  );
}
