import {
  CLOUD_SYNC_ACTIVITY_KEY,
  parseCloudSyncActivity,
  type CloudSyncActivity,
} from "@src/services/cloud-sync-status";

/** How a finished piece of sync work should be remembered. */
export type CloudSyncOutcome = {
  /** It never reached the account, such as when nobody is signed in. */
  skipped?: boolean;
  error?: string | null;
  refused?: number;
};

let active = 0;
let run: { error: string | null; refused: number; reached: boolean } | null = null;
let writes: Promise<unknown> = Promise.resolve();

const write = (patch: (current: CloudSyncActivity | null) => Partial<CloudSyncActivity>) => {
  writes = writes
    .then(async () => {
      const row = await chrome.storage.local.get(CLOUD_SYNC_ACTIVITY_KEY);
      const current = parseCloudSyncActivity(row[CLOUD_SYNC_ACTIVITY_KEY]);
      await chrome.storage.local.set({
        [CLOUD_SYNC_ACTIVITY_KEY]: {
          running: false,
          startedAt: 0,
          lastSyncedAt: null,
          lastError: null,
          refused: 0,
          ...current,
          ...patch(current),
        },
      });
    })
    .catch((error) => {
      console.warn("[cloudSync] activity not recorded", error);
    });
  return writes;
};

const finish = async (outcome: CloudSyncOutcome) => {
  if (run) {
    if (!outcome.skipped) run.reached = true;
    run.error = outcome.error || run.error;
    run.refused = Math.max(run.refused, outcome.refused ?? 0);
  }
  active -= 1;
  if (active > 0 || !run) return;
  const { error, refused, reached } = run;
  run = null;
  await write((current) => ({
    running: false,
    lastError: error ?? (reached ? null : current?.lastError ?? null),
    refused: reached ? refused : current?.refused ?? 0,
    lastSyncedAt: reached && !error ? Date.now() : current?.lastSyncedAt ?? null,
  }));
};

/** What a queue drain's result means for the person watching. */
export const cloudSyncDrainOutcome = (result: unknown): CloudSyncOutcome => {
  const { reason, error, refusedRefs } = (result ?? {}) as {
    reason?: string;
    error?: string;
    refusedRefs?: unknown[];
  };
  if (reason === "missing-token" || reason === "cancelled") return { skipped: true };
  if (refusedRefs?.length) return { refused: refusedRefs.length };
  if (!reason || reason === "empty") return {};
  if (reason === "network-error") {
    return { error: "Could not reach Vibesearch. Sync will try again soon." };
  }
  return { error: error || `Cloud sync stopped: ${reason}` };
};

/** What a snapshot drain's result means for the person watching. */
export const archiveDrainOutcome = (result: {
  attempted: number;
  reason?: string;
}): CloudSyncOutcome => {
  // Nothing was due. That says nothing about whether sync works.
  if (result.attempted === 0) return { skipped: true };
  return result.reason === "missing-token" ? { skipped: true } : {};
};

/**
 * Records that sync is running, so any open page can say so. Pushes, snapshot
 * uploads and full syncs overlap, and count as one sync until the last one ends.
 */
export const trackCloudSync = async <T>(
  work: () => Promise<T>,
  outcome: (result: T) => CloudSyncOutcome = () => ({}),
): Promise<T> => {
  active += 1;
  if (active === 1) {
    run = { error: null, refused: 0, reached: false };
    await write(() => ({ running: true, startedAt: Date.now() }));
  }
  try {
    const result = await work();
    await finish(outcome(result));
    return result;
  } catch (error) {
    await finish({ error: error instanceof Error ? error.message : "Cloud sync failed." });
    throw error;
  }
};
