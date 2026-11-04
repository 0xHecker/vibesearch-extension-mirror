/** What the background is doing with sync right now, kept where every page can watch it. */
export const CLOUD_SYNC_ACTIVITY_KEY = "vibesearch:cloudSyncActivity:v1";

/** The worker can die mid-sync. With no progress for this long, the sync is not running. */
export const CLOUD_SYNC_STALL_MS = 2 * 60 * 1000;

export type CloudSyncActivity = {
  running: boolean;
  startedAt: number;
  lastSyncedAt: number | null;
  lastError: string | null;
  /** Records the server refused in the last sync. They are tried again on the next one. */
  refused: number;
};

export const parseCloudSyncActivity = (value: unknown): CloudSyncActivity | null => {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<CloudSyncActivity>;
  return {
    running: row.running === true,
    startedAt: Number(row.startedAt) || 0,
    lastSyncedAt: Number(row.lastSyncedAt) || null,
    lastError: typeof row.lastError === "string" && row.lastError ? row.lastError : null,
    refused: Number(row.refused) || 0,
  };
};

export type CloudSyncAuth = "checking" | "signed-out" | "expired" | "signed-in";

export type CloudSyncInput = {
  auth: CloudSyncAuth;
  online: boolean;
  /** Library records waiting to upload. */
  queued: number;
  /** Page snapshots waiting to upload. */
  snapshots: number;
  /** Page snapshots that gave up and need the page opened again. */
  failedSnapshots: number;
  /** Items the plan's limit keeps on this device. */
  heldBack: number;
  activity: CloudSyncActivity | null;
  /** When the waiting counts last moved. */
  lastProgressAt: number;
  /** The most that has been waiting during this sync, so a bar can show how far it got. */
  peak: number;
  now: number;
};

export type CloudSyncKind =
  | "checking"
  | "signed-out"
  | "expired"
  | "offline"
  | "error"
  | "syncing"
  | "waiting"
  | "limited"
  | "synced";

export type CloudSyncTone = "neutral" | "active" | "positive" | "warning" | "danger";

export type CloudSyncStatus = {
  kind: CloudSyncKind;
  tone: CloudSyncTone;
  /** A few words for the chip on the main page and the popup. */
  chip: string;
  headline: string;
  detail: string;
  left: number;
  /** 0 to 1. Null when there is nothing to measure. */
  progress: number | null;
};

const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString()} ${value === 1 ? one : many}`;

export const formatSyncedAgo = (at: number, now: number): string => {
  const seconds = Math.round((now - at) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) {
    const hours = Math.floor(seconds / 3600);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  const days = Math.floor(seconds / 86400);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
};

const waitingDetail = (queued: number, snapshots: number): string =>
  [
    queued > 0 ? count(queued, "library change", "library changes") : "",
    snapshots > 0 ? count(snapshots, "page snapshot", "page snapshots") : "",
  ].filter(Boolean).join(" and ");

/** Turns what the server said into a sentence, keeping the code for anyone reporting it. */
const errorSentence = (error: string): string => {
  if (/^\d{3}\b/.test(error)) return `The server had a problem (${error.trim()}).`;
  return /[.!?]$/.test(error.trim()) ? error.trim() : `${error.trim()}.`;
};

const notes = (input: CloudSyncInput): string => {
  const refused = input.activity?.refused ?? 0;
  return [
    input.heldBack > 0
      ? `${count(input.heldBack, "item is", "items are")} over your plan's backup limit and only on this device.`
      : "",
    refused > 0
      ? `${count(refused, "record", "records")} could not be uploaded and will be tried again on the next sync.`
      : "",
    input.failedSnapshots > 0
      ? `${count(input.failedSnapshots, "page", "pages")} could not be captured. Open the page in a tab, then use View to try again.`
      : "",
  ].filter(Boolean).join(" ");
};

const withNotes = (text: string, input: CloudSyncInput): string =>
  [text, notes(input)].filter(Boolean).join(" ");

/** The peak restarts once a sync has finished, so the next one measures from zero. */
export const nextSyncPeak = (peak: number, left: number, running: boolean): number =>
  left > 0 || running ? Math.max(peak, left) : 0;

/** One answer to "is my library backed up?", shared by every screen that shows sync. */
export const describeCloudSync = (input: CloudSyncInput): CloudSyncStatus => {
  const left = Math.max(0, input.queued) + Math.max(0, input.snapshots);
  const base = { left, progress: null };

  if (input.auth === "checking") {
    return { ...base, kind: "checking", tone: "neutral", chip: "Checking…", headline: "Checking your account…", detail: "" };
  }
  if (input.auth === "signed-out") {
    return {
      ...base,
      kind: "signed-out",
      tone: "neutral",
      chip: "Sign in to back up",
      headline: "Not backed up",
      detail: "Your library is only in this browser. Sign in to back it up and see it in the web app.",
    };
  }
  if (input.auth === "expired") {
    return {
      ...base,
      kind: "expired",
      tone: "warning",
      chip: "Reconnect",
      headline: "Sign in again to keep backing up",
      detail: "Your session ended, so backups are paused. Everything you save still works in this browser.",
    };
  }

  const waiting = waitingDetail(input.queued, input.snapshots);
  if (!input.online) {
    return {
      ...base,
      kind: "offline",
      tone: "neutral",
      chip: "Offline",
      headline: "You're offline",
      detail: waiting
        ? `${waiting} will upload when you're back online.`
        : "Sync starts again when you're back online.",
    };
  }

  const activity = input.activity;
  const lastActive = Math.max(activity?.startedAt ?? 0, input.lastProgressAt);
  const running = activity?.running === true && input.now - lastActive < CLOUD_SYNC_STALL_MS;
  if (running) {
    const peak = Math.max(input.peak, left);
    return {
      kind: "syncing",
      tone: "active",
      chip: left > 0 ? `Syncing · ${left.toLocaleString()} left` : "Syncing…",
      headline: left > 0 ? `Syncing · ${left.toLocaleString()} left` : "Checking your library…",
      detail: waiting ? `Uploading ${waiting}.` : "Looking for anything that still needs to upload.",
      left,
      progress: left > 0 ? (peak - left) / peak : null,
    };
  }

  if (activity?.lastError) {
    return {
      ...base,
      kind: "error",
      tone: "danger",
      chip: "Sync paused",
      headline: "Sync stopped",
      detail: withNotes(
        [errorSentence(activity.lastError), waiting ? `${waiting} still to upload.` : ""].filter(Boolean).join(" "),
        input,
      ),
    };
  }
  if (left > 0) {
    return {
      ...base,
      kind: "waiting",
      tone: "neutral",
      chip: `${left.toLocaleString()} waiting`,
      headline: `${left.toLocaleString()} waiting to upload`,
      detail: withNotes(`${waiting}. This continues on its own.`, input),
    };
  }

  const synced = activity?.lastSyncedAt
    ? `Last synced ${formatSyncedAgo(activity.lastSyncedAt, input.now)}.`
    : "";
  if (input.heldBack > 0) {
    return {
      ...base,
      kind: "limited",
      tone: "warning",
      chip: "Backup limit reached",
      headline: "Some items aren't backed up",
      detail: withNotes(synced, input),
    };
  }
  return {
    ...base,
    kind: "synced",
    tone: "positive",
    chip: "Backed up",
    headline: "Everything is backed up",
    detail: withNotes(synced, input),
  };
};
