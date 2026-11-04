import * as React from "react";
import { ARCHIVE_OUTBOX_STORAGE_KEY } from "@src/services/archive-outbox";
import type { CloudAuthStatus } from "@src/services/cloud-auth";
import { CLOUD_LIMITED_ITEMS_KEY, CLOUD_SYNC_QUEUE_KEY } from "@src/services/cloud-sync/model";
import {
  CLOUD_SYNC_ACTIVITY_KEY,
  describeCloudSync,
  nextSyncPeak,
  parseCloudSyncActivity,
  type CloudSyncActivity,
  type CloudSyncAuth,
  type CloudSyncStatus,
} from "@src/services/cloud-sync-status";

const WATCHED_KEYS = [
  CLOUD_SYNC_QUEUE_KEY,
  ARCHIVE_OUTBOX_STORAGE_KEY,
  CLOUD_LIMITED_ITEMS_KEY,
  CLOUD_SYNC_ACTIVITY_KEY,
];
const TICK_MS = 30_000;
const AUTH_RETRIES = 4;
const AUTH_RETRY_MS = 1_500;

export const callCloudAuth = async <T,>(
  type: "status" | "connect" | "disconnect",
  payload?: unknown,
): Promise<T> => {
  const response = await chrome.runtime.sendMessage({
    service: "cloudAuth",
    type,
    target: "offscreen",
    payload,
  }) as { success?: boolean; payload?: T; error?: string };
  if (!response?.success) throw new Error(response?.error || `Cloud account ${type} failed.`);
  return response.payload as T;
};

const authOf = (status: CloudAuthStatus | null): CloudSyncAuth => {
  if (status === null) return "checking";
  if (status.connected) return "signed-in";
  return status.needsReconnect ? "expired" : "signed-out";
};

const SIGNED_OUT: CloudAuthStatus = {
  connected: false,
  optedIn: false,
  needsReconnect: false,
  expiresAt: 0,
  user: null,
};

const useOnline = (): boolean => {
  const [online, setOnline] = React.useState(() => navigator.onLine !== false);
  React.useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
};

type Counts = {
  queued: number;
  snapshots: number;
  failedSnapshots: number;
  limited: { userId: string; count: number } | null;
  activity: CloudSyncActivity | null;
};

const countsFrom = (row: Record<string, unknown>, previous: Counts): Counts => {
  const next = { ...previous };
  if (CLOUD_SYNC_QUEUE_KEY in row) {
    const queue = row[CLOUD_SYNC_QUEUE_KEY];
    next.queued = Array.isArray(queue) ? queue.length : 0;
  }
  if (ARCHIVE_OUTBOX_STORAGE_KEY in row) {
    const stored = row[ARCHIVE_OUTBOX_STORAGE_KEY];
    const jobs = (Array.isArray(stored) ? stored : []) as { terminal?: boolean }[];
    next.failedSnapshots = jobs.filter((job) => job?.terminal).length;
    next.snapshots = jobs.length - next.failedSnapshots;
  }
  if (CLOUD_LIMITED_ITEMS_KEY in row) {
    const limited = row[CLOUD_LIMITED_ITEMS_KEY] as { userId?: unknown; itemIds?: unknown } | undefined;
    next.limited = typeof limited?.userId === "string" && Array.isArray(limited.itemIds)
      ? { userId: limited.userId, count: limited.itemIds.length }
      : null;
  }
  if (CLOUD_SYNC_ACTIVITY_KEY in row) {
    next.activity = parseCloudSyncActivity(row[CLOUD_SYNC_ACTIVITY_KEY]);
  }
  return next;
};

export type CloudSyncView = {
  status: CloudSyncStatus;
  account: CloudAuthStatus | null;
  setAccount: (status: CloudAuthStatus) => void;
};

/** Follows the account and everything waiting to upload, as the background changes them. */
export const useCloudSyncStatus = (options: { refreshAuth?: boolean } = {}): CloudSyncView => {
  const refreshAuth = options.refreshAuth === true;
  const [account, setAccount] = React.useState<CloudAuthStatus | null>(null);
  const [counts, setCounts] = React.useState<Counts>({
    queued: 0,
    snapshots: 0,
    failedSnapshots: 0,
    limited: null,
    activity: null,
  });
  const [lastProgressAt, setLastProgressAt] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const peak = React.useRef(0);
  const online = useOnline();

  React.useEffect(() => {
    let active = true;
    let retryTimer = 0;
    // The offscreen page can still be starting when a page opens.
    const load = (attempt: number) => {
      void callCloudAuth<CloudAuthStatus>("status", refreshAuth ? { refresh: true } : undefined)
        .then((status) => {
          if (active) setAccount(status);
        })
        .catch(() => {
          if (!active) return;
          if (attempt < AUTH_RETRIES) retryTimer = window.setTimeout(() => load(attempt + 1), AUTH_RETRY_MS);
          else setAccount(SIGNED_OUT);
        });
    };
    load(0);
    return () => {
      active = false;
      window.clearTimeout(retryTimer);
    };
  }, [refreshAuth]);

  React.useEffect(() => {
    let active = true;
    void chrome.storage.local.get(WATCHED_KEYS).then((row) => {
      if (!active) return;
      const present = Object.fromEntries(WATCHED_KEYS.map((key) => [key, row[key]]));
      setCounts((current) => countsFrom(present, current));
    });
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local") return;
      const keys = Object.keys(changes);
      // A drain in the background can discover that the session died.
      if (keys.some((key) => key.startsWith("vibesearch:cloudAuth") || key === "vibesearch:firebaseIdToken")) {
        void callCloudAuth<CloudAuthStatus>("status").then(setAccount).catch(() => undefined);
      }
      const watched = keys.filter((key) => WATCHED_KEYS.includes(key));
      if (watched.length === 0) return;
      setCounts((current) => countsFrom(
        Object.fromEntries(watched.map((key) => [key, changes[key].newValue])),
        current,
      ));
      const at = Date.now();
      setNow(at);
      if (keys.includes(CLOUD_SYNC_QUEUE_KEY) || keys.includes(ARCHIVE_OUTBOX_STORAGE_KEY)) setLastProgressAt(at);
    };
    chrome.storage.onChanged.addListener(onChanged);
    const tick = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(onChanged);
      window.clearInterval(tick);
    };
  }, []);

  const heldBack = account?.user && counts.limited?.userId === account.user.uid ? counts.limited.count : 0;
  const input = {
    auth: authOf(account),
    online,
    queued: counts.queued,
    snapshots: counts.snapshots,
    failedSnapshots: counts.failedSnapshots,
    heldBack,
    activity: counts.activity,
    lastProgressAt,
    now,
  };
  const left = counts.queued + counts.snapshots;
  peak.current = nextSyncPeak(peak.current, left, counts.activity?.running === true);
  return {
    status: describeCloudSync({ ...input, peak: peak.current }),
    account,
    setAccount,
  };
};
