import Link from "next/link";

import type { IssueEstimation } from "@/app/api/backlog";
import { Eyebrow } from "@/app/ui";

import {
  ESTIMATION_EYEBROW,
  ESTIMATION_OUTCOME_LABEL,
  ESTIMATION_ROW_LABELS,
  ESTIMATION_STUCK_NOTE,
  modelLabel,
  sinceLabel,
  sinceRowLabel,
} from "./estimation-view";
import { MODEL_ROUTING_HREF, MODEL_ROUTING_LABEL } from "./estimation-route";

/** The block's heading id, so the section is named by its eyebrow. */
const ESTIMATION_ID = "issue-panel-estimation";

/**
 * The issue panel's **Estimation** block
 * ([#2207](https://github.com/NobuData/ouroboros/issues/2207)): what the latest estimation did,
 * or is doing — its status, when it started, the model it named, the engine calls it made and
 * why the last one failed.
 *
 * @param props.estimation The summary the detail read returned.
 * @param props.now What time it is, in whole seconds since the epoch — the reader's clock, so
 *   *3m ago* moves.
 * @returns The block.
 */
export function PanelEstimation({
  estimation,
  now,
}: Readonly<{ estimation: IssueEstimation; now: number }>) {
  return (
    <section aria-labelledby={ESTIMATION_ID} className="issues-panel__estimation">
      <Eyebrow className="issues-panel__eyebrow">
        <span id={ESTIMATION_ID}>{ESTIMATION_EYEBROW}</span>
      </Eyebrow>
      <dl className="issues-panel__rows">
        <div className="issues-panel__row">
          <dt>{ESTIMATION_ROW_LABELS.status}</dt>
          <dd>{ESTIMATION_OUTCOME_LABEL[estimation.outcome]}</dd>
        </div>
        <div className="issues-panel__row">
          <dt>{sinceRowLabel(estimation)}</dt>
          <dd>{sinceLabel(estimation.since, now)}</dd>
        </div>
        <div className="issues-panel__row">
          <dt>{ESTIMATION_ROW_LABELS.model}</dt>
          <dd>{modelLabel(estimation)}</dd>
        </div>
        <div className="issues-panel__row">
          <dt>{ESTIMATION_ROW_LABELS.calls}</dt>
          <dd>{estimation.attempts}</dd>
        </div>
        {estimation.lastError !== null && (
          <div className="issues-panel__row">
            <dt>{ESTIMATION_ROW_LABELS.error}</dt>
            <dd className="issues-panel__estimation-error">{estimation.lastError}</dd>
          </div>
        )}
      </dl>
      {estimation.stuck && (
        <p className="issues-panel__note" role="status">
          {ESTIMATION_STUCK_NOTE}
        </p>
      )}
      {estimation.outcome === "no_route" && (
        <p className="issues-panel__note">
          <Link href={MODEL_ROUTING_HREF}>{MODEL_ROUTING_LABEL}</Link>
        </p>
      )}
    </section>
  );
}
