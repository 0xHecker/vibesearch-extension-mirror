import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { CLOUD_SYNC_ACTIVITY_KEY, type CloudSyncActivity } from "../src/services/cloud-sync-status";
import {
  archiveDrainOutcome,
  cloudSyncDrainOutcome,
  trackCloudSync,
} from "../src/workers/background/cloud-sync-activity";

const globals = globalThis as { chrome?: unknown };
const originalChrome = globals.chrome;
let stored: Record<string, unknown> = {};
const history: CloudSyncActivity[] = [];

beforeEach(() => {
  stored = {};
  history.length = 0;
  globals.chrome = {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: stored[key] }),
        set: async (row: Record<string, unknown>) => {
          Object.assign(stored, row);
          history.push(row[CLOUD_SYNC_ACTIVITY_KEY] as CloudSyncActivity);
        },
      },
    },
  };
});

afterEach(() => {
  globals.chrome = originalChrome;
});

const latest = () => stored[CLOUD_SYNC_ACTIVITY_KEY] as CloudSyncActivity;

describe("trackCloudSync", () => {
  it("is running during the work and records when it finished", async () => {
    const during = await trackCloudSync(async () => latest().running);
    expect(during).toBe(true);
    expect(latest().running).toBe(false);
    expect(latest().lastSyncedAt).toBeGreaterThan(0);
    expect(latest().lastError).toBeNull();
  });

  it("keeps the error, keeps the last good time, and rethrows", async () => {
    await trackCloudSync(async () => undefined);
    const good = latest().lastSyncedAt;
    await expect(trackCloudSync(async () => { throw new Error("503 down"); })).rejects.toThrow("503 down");
    expect(latest().running).toBe(false);
    expect(latest().lastError).toBe("503 down");
    expect(latest().lastSyncedAt).toBe(good);
  });

  it("clears the error once a sync succeeds", async () => {
    await trackCloudSync(async () => { throw new Error("503 down"); }).catch(() => undefined);
    await trackCloudSync(async () => undefined);
    expect(latest().lastError).toBeNull();
  });

  it("records an error a result reports without throwing", async () => {
    await trackCloudSync(async () => ({ reason: "http-error" }), () => ({ error: "500 broken" }));
    expect(latest().lastError).toBe("500 broken");
    expect(latest().lastSyncedAt).toBeNull();
  });

  it("does not count work that never reached the account as a sync", async () => {
    await trackCloudSync(async () => undefined, () => ({ skipped: true }));
    expect(latest().running).toBe(false);
    expect(latest().lastSyncedAt).toBeNull();
  });

  it("treats overlapping work as one sync until the last part ends", async () => {
    let finishFirst = () => {};
    const first = trackCloudSync(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await trackCloudSync(async () => undefined);
    expect(latest().running).toBe(true);
    finishFirst();
    await first;
    expect(latest().running).toBe(false);
    expect(history.filter((row) => row.running).length).toBe(1);
  });

  it("keeps an error from any overlapping part", async () => {
    let finishFirst = () => {};
    const first = trackCloudSync(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await trackCloudSync(async () => { throw new Error("snapshot refused"); }).catch(() => undefined);
    finishFirst();
    await first;
    expect(latest().lastError).toBe("snapshot refused");
  });

  it("keeps an earlier error through work that never reached the account", async () => {
    await trackCloudSync(async () => { throw new Error("503 down"); }).catch(() => undefined);
    await trackCloudSync(async () => undefined, () => ({ skipped: true }));
    expect(latest().lastError).toBe("503 down");
  });

  it("remembers how many records were refused", async () => {
    await trackCloudSync(async () => undefined, () => ({ refused: 3 }));
    expect(latest().refused).toBe(3);
    await trackCloudSync(async () => undefined);
    expect(latest().refused).toBe(0);
  });
});

describe("cloudSyncDrainOutcome", () => {
  it("does not treat being signed out or cancelled as a sync", () => {
    expect(cloudSyncDrainOutcome({ reason: "missing-token" }).skipped).toBe(true);
    expect(cloudSyncDrainOutcome({ reason: "cancelled" }).skipped).toBe(true);
  });

  it("counts an empty queue as up to date", () => {
    expect(cloudSyncDrainOutcome({ reason: "empty" })).toEqual({});
    expect(cloudSyncDrainOutcome({})).toEqual({});
  });

  it("reports refused records without calling the sync failed", () => {
    expect(cloudSyncDrainOutcome({ reason: "unresolved", error: "refused", refusedRefs: [{}, {}] })).toEqual({ refused: 2 });
  });

  it("explains network and server failures", () => {
    expect(cloudSyncDrainOutcome({ reason: "network-error" }).error).toContain("Could not reach");
    expect(cloudSyncDrainOutcome({ reason: "http-error", error: "500 broken" }).error).toBe("500 broken");
  });
});

describe("archiveDrainOutcome", () => {
  it("does not count a drain with nothing due as a sync", () => {
    expect(archiveDrainOutcome({ attempted: 0, reason: "not-due" }).skipped).toBe(true);
    expect(archiveDrainOutcome({ attempted: 2, reason: "missing-token" }).skipped).toBe(true);
    expect(archiveDrainOutcome({ attempted: 2 })).toEqual({});
  });
});
