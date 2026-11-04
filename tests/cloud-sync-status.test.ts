import { describe, expect, it } from "bun:test";
import {
  CLOUD_SYNC_STALL_MS,
  describeCloudSync,
  formatSyncedAgo,
  nextSyncPeak,
  parseCloudSyncActivity,
  type CloudSyncActivity,
  type CloudSyncInput,
} from "../src/services/cloud-sync-status";

const NOW = 1_800_000_000_000;

const activity = (patch: Partial<CloudSyncActivity> = {}): CloudSyncActivity => ({
  running: false,
  startedAt: NOW - 60_000,
  lastSyncedAt: NOW - 120_000,
  lastError: null,
  refused: 0,
  ...patch,
});

const input = (patch: Partial<CloudSyncInput> = {}): CloudSyncInput => ({
  auth: "signed-in",
  online: true,
  queued: 0,
  snapshots: 0,
  failedSnapshots: 0,
  heldBack: 0,
  activity: activity(),
  lastProgressAt: 0,
  peak: 0,
  now: NOW,
  ...patch,
});

describe("describeCloudSync", () => {
  it("asks a signed-out person to sign in, whatever is queued", () => {
    const status = describeCloudSync(input({ auth: "signed-out", queued: 40, activity: activity({ running: true, startedAt: NOW }) }));
    expect(status.kind).toBe("signed-out");
    expect(status.chip).toBe("Sign in to back up");
    expect(status.progress).toBeNull();
  });

  it("asks for a reconnect when the session ended", () => {
    const status = describeCloudSync(input({ auth: "expired", activity: activity({ lastError: "Your session expired." }) }));
    expect(status.kind).toBe("expired");
    expect(status.chip).toBe("Reconnect");
  });

  it("does not claim a backup while the account is still being checked", () => {
    expect(describeCloudSync(input({ auth: "checking" })).kind).toBe("checking");
  });

  it("says what is waiting while offline", () => {
    const status = describeCloudSync(input({ online: false, queued: 3, snapshots: 1 }));
    expect(status.kind).toBe("offline");
    expect(status.detail).toContain("3 library changes and 1 page snapshot");
  });

  it("measures progress against the most that was waiting", () => {
    const status = describeCloudSync(input({
      queued: 20,
      snapshots: 5,
      peak: 100,
      activity: activity({ running: true, startedAt: NOW - 1_000 }),
    }));
    expect(status.kind).toBe("syncing");
    expect(status.chip).toBe("Syncing · 25 left");
    expect(status.progress).toBe(0.75);
  });

  it("starts the bar at zero when the page opens mid-sync", () => {
    const status = describeCloudSync(input({ queued: 25, activity: activity({ running: true, startedAt: NOW - 1_000 }) }));
    expect(status.progress).toBe(0);
  });

  it("has no bar while a sync is only looking for work", () => {
    const status = describeCloudSync(input({ activity: activity({ running: true, startedAt: NOW - 1_000 }) }));
    expect(status.kind).toBe("syncing");
    expect(status.chip).toBe("Syncing…");
    expect(status.progress).toBeNull();
  });

  it("stops saying syncing when a dead worker left the flag on", () => {
    const status = describeCloudSync(input({
      queued: 4,
      activity: activity({ running: true, startedAt: NOW - CLOUD_SYNC_STALL_MS - 1 }),
    }));
    expect(status.kind).toBe("waiting");
  });

  it("keeps saying syncing on a long sync that is still moving", () => {
    const status = describeCloudSync(input({
      queued: 4,
      lastProgressAt: NOW - 1_000,
      activity: activity({ running: true, startedAt: NOW - CLOUD_SYNC_STALL_MS * 5 }),
    }));
    expect(status.kind).toBe("syncing");
  });

  it("keeps the last error on screen until a sync succeeds", () => {
    const status = describeCloudSync(input({ queued: 2, activity: activity({ lastError: "503 Service Unavailable" }) }));
    expect(status.kind).toBe("error");
    expect(status.chip).toBe("Sync paused");
    expect(status.detail).toBe("The server had a problem (503 Service Unavailable). 2 library changes still to upload.");
  });

  it("does not add a second full stop to a written error", () => {
    const status = describeCloudSync(input({ activity: activity({ lastError: "Could not reach Vibesearch." }) }));
    expect(status.detail).toBe("Could not reach Vibesearch.");
  });

  it("shows work waiting for its next turn without calling it an error", () => {
    const status = describeCloudSync(input({ snapshots: 1 }));
    expect(status.kind).toBe("waiting");
    expect(status.tone).toBe("neutral");
    expect(status.headline).toBe("1 waiting to upload");
  });

  it("does not call a library backed up when the plan holds items back", () => {
    const status = describeCloudSync(input({ heldBack: 40 }));
    expect(status.kind).toBe("limited");
    expect(status.chip).toBe("Backup limit reached");
    expect(status.detail).toContain("40 items are over your plan's backup limit");
  });

  it("says when it last synced", () => {
    const status = describeCloudSync(input());
    expect(status.kind).toBe("synced");
    expect(status.chip).toBe("Backed up");
    expect(status.detail).toBe("Last synced 2 min ago.");
  });

  it("mentions refused records and pages that could not be captured", () => {
    const status = describeCloudSync(input({ failedSnapshots: 1, activity: activity({ refused: 2 }) }));
    expect(status.kind).toBe("synced");
    expect(status.detail).toContain("2 records could not be uploaded");
    expect(status.detail).toContain("1 page could not be captured");
  });
});

describe("nextSyncPeak", () => {
  it("rises with the backlog and holds while it drains", () => {
    expect(nextSyncPeak(0, 50, true)).toBe(50);
    expect(nextSyncPeak(50, 10, true)).toBe(50);
  });

  it("resets once nothing is left and the sync is over", () => {
    expect(nextSyncPeak(50, 0, true)).toBe(50);
    expect(nextSyncPeak(50, 0, false)).toBe(0);
  });
});

describe("formatSyncedAgo", () => {
  it("uses words a person would", () => {
    expect(formatSyncedAgo(NOW - 5_000, NOW)).toBe("just now");
    expect(formatSyncedAgo(NOW - 5 * 60_000, NOW)).toBe("5 min ago");
    expect(formatSyncedAgo(NOW - 3_600_000, NOW)).toBe("1 hour ago");
    expect(formatSyncedAgo(NOW - 3 * 86_400_000, NOW)).toBe("3 days ago");
  });
});

describe("parseCloudSyncActivity", () => {
  it("treats anything unreadable as no activity", () => {
    expect(parseCloudSyncActivity(undefined)).toBeNull();
    expect(parseCloudSyncActivity("nope")).toBeNull();
  });

  it("fills in what an older row lacks", () => {
    expect(parseCloudSyncActivity({ running: true, startedAt: 5 })).toEqual({
      running: true,
      startedAt: 5,
      lastSyncedAt: null,
      lastError: null,
      refused: 0,
    });
  });
});
