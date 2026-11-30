import {
  JOB_WAITING_KIND,
  JOB_WAIT_ALERT_MINUTES,
  POOL_OFFLINE_KIND,
  alertSourceRef,
  planAlerts,
  type QueuedPoolRow,
} from "./runner-alerts";

const row = (over: Partial<QueuedPoolRow> = {}): QueuedPoolRow => ({
  organizationId: "org-1",
  poolId: "pool-1",
  pool: "default",
  queued: 2,
  oldestQueuedAt: new Date("2026-01-01T00:00:00Z"),
  onlineRunners: 0,
  lastOfflineSeenAt: new Date("2025-12-31T23:59:00Z"),
  overdue: 0,
  ...over,
});

describe("planAlerts", () => {
  it("raises pool-offline when queued jobs have no online runner", () => {
    const [emission, ...rest] = planAlerts([row()]);

    expect(rest).toHaveLength(0);
    expect(emission).toMatchObject({
      kindId: POOL_OFFLINE_KIND,
      payload: { pool: "default", queued: 2 },
      key: { plane: "farm", sourceRef: alertSourceRef(row(), POOL_OFFLINE_KIND) },
    });
  });

  it("raises nothing for a pool with a runner and no overdue job", () => {
    expect(planAlerts([row({ onlineRunners: 1 })])).toEqual([]);
  });

  it("raises job-waiting for overdue jobs even when a runner is online", () => {
    const [emission] = planAlerts([row({ onlineRunners: 1, overdue: 3 })]);

    expect(emission).toMatchObject({
      kindId: JOB_WAITING_KIND,
      payload: { pool: "default", waiting: 3, minutes: JOB_WAIT_ALERT_MINUTES },
    });
  });

  it("raises both kinds for a pool that is offline and overdue, with distinct keys", () => {
    const emissions = planAlerts([row({ overdue: 2 })]);

    expect(emissions.map((e) => e.kindId)).toEqual([POOL_OFFLINE_KIND, JOB_WAITING_KIND]);
    expect(new Set(emissions.map((e) => e.key.sourceRef)).size).toBe(2);
  });

  it("keys are stable across sweeps and change with the episode", () => {
    const a = planAlerts([row({ queued: 2 })])[0].key;
    const b = planAlerts([row({ queued: 5 })])[0].key;
    const c = planAlerts([row({ oldestQueuedAt: new Date("2026-01-02T00:00:00Z") })])[0].key;

    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("keys a second outage anew while the same job is still queued", () => {
    const later = row({ lastOfflineSeenAt: new Date("2026-01-01T00:05:00Z") });

    expect(alertSourceRef(later, POOL_OFFLINE_KIND)).not.toBe(
      alertSourceRef(row(), POOL_OFFLINE_KIND),
    );
    expect(alertSourceRef(later, JOB_WAITING_KIND)).toBe(alertSourceRef(row(), JOB_WAITING_KIND));
  });

  it("keys a pool with no offline runner on the queue alone", () => {
    const empty = row({ lastOfflineSeenAt: null });

    expect(alertSourceRef(empty, POOL_OFFLINE_KIND)).toBe(
      `pool:pool-1:${POOL_OFFLINE_KIND}:1767225600`,
    );
  });
});
