/**
 * Where social connector saves go: the local library, never straight to the
 * cloud. In the browser library they are written to the extension's database
 * (and reach the cloud through the normal one-way sync when signed in). In
 * local-only mode they go to the desktop companion.
 *
 * Neither path needs a Vibesearch account.
 */
import { readExtensionPolicy } from "@src/services/extension-policy";
import { fitLocalCapture, localHttpUrlSchema, type LocalCapture } from "@src/services/local-companion-protocol";
import { LOCAL_SNAPSHOT_MAX_BYTES, localOriginalExtension, localOriginalMimeType, preserveLocalOriginal, removeLocalSnapshots } from "@src/services/local-companion-originals";
import { LOCAL_OUTBOX_MAX_FILES_PER_JOB, type LocalOutboxFile } from "@src/services/local-companion-outbox";
import type { SocialImportResult, SocialPlatform } from "@src/services/social-import";
import { sendForwardedToOffscreen } from "@src/workers/background/runtime";
import type { CapturedItem } from "./cloud-push";
import type { ConnectorPlatform } from "./types";

export interface LocalSaveResult {
  /** Newly saved. */
  pushed: number;
  /** Already saved earlier. */
  skipped: number;
  /** Not saved this run; the connector keeps its cursor and retries them. */
  failed: number;
}

const LOCAL_SAVED_KEY = "vibesearch:connectorLocalSaved";
const LOCAL_SAVED_CAP = 20_000;

const PLATFORM_LABELS: Record<ConnectorPlatform, string> = {
  x: "X bookmark",
  reddit: "Reddit saved post",
  instagram: "Instagram saved post",
};

/** An RFC 4122 version-5-shaped id derived from the post, so a resend is the same capture. */
export const connectorCaptureId = async (externalId: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`vibesearch-connector:${externalId}`),
  ));
  digest[6] = (digest[6]! & 0x0f) | 0x50;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

const postedDate = (value: number | undefined): string => {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
};

/** The post as readable text: who, when and where, the post, a quoted post, and every media link. */
export const connectorPostText = (item: CapturedItem): string => {
  const social = item.metadata?.social;
  const handle = (item.authorUsername || social?.author?.handle || "").replace(/^@/u, "");
  const name = social?.author?.name;
  const byline = [handle ? `@${handle}` : "", name && name !== handle ? `(${name})` : ""].filter(Boolean).join(" ");
  const posted = postedDate(item.postedAt ?? social?.postedAt);
  const where = item.fields?.community ?? social?.community?.name;
  const header = [byline, posted ? `posted ${posted}` : "", where ? `in ${where}` : ""].filter(Boolean).join(" · ");
  const quoted = social?.quotedPost;
  const quote = quoted?.text
    ? [`Quoting ${quoted.author?.handle ? `@${quoted.author.handle.replace(/^@/u, "")}` : "a post"}: ${quoted.text}`, quoted.url ?? ""]
      .filter(Boolean).join("\n")
    : "";
  const media = (item.media ?? []).map((entry) => `- ${entry.type}${entry.altText ? `: ${entry.altText}` : ""} ${entry.url}`);
  return [header, item.textContent ?? "", quote, media.length ? `Media:\n${media.join("\n")}` : ""]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 120_000);
};

export interface ConnectorCaptureMedia {
  /** Files sent with the capture, in the order they were downloaded. */
  files: LocalOutboxFile[];
  /** Attachments that stayed at the source. */
  missing: number;
  /** Videos saved as their still image. */
  stills: number;
}

export const connectorLocalCapture = async (
  platform: ConnectorPlatform,
  item: CapturedItem,
  now: number,
  media: ConnectorCaptureMedia = { files: [], missing: item.media?.length ?? 0, stills: 0 },
): Promise<LocalCapture | null> => {
  if (!localHttpUrlSchema.safeParse(item.url).success) return null;
  const saved = media.files.length;
  return fitLocalCapture({
    id: await connectorCaptureId(item.externalId),
    url: item.url,
    title: (item.title || item.url).slice(0, 2000),
    text: connectorPostText(item),
    capturedAt: now,
    ...(saved ? { originals: media.files.map((file) => file.original) } : {}),
    gaps: [
      `Saved from your ${PLATFORM_LABELS[platform]}: the post text, author and links${saved ? ` and ${plural(saved, "media file")}` : ""}; replies were not captured.`,
      ...(media.missing ? [`${plural(media.missing, "attached media item")} stayed at the source; the text lists their links.`] : []),
      ...(media.stills ? [`${plural(media.stills, "video")} saved as a still image; the video stayed at the source.`] : []),
    ],
  });
};

/** One post's media stays under this, so a single post always fits the outbox. */
const POST_MEDIA_MAX_BYTES = 32 * 1024 * 1024;
const MEDIA_TIMEOUT_MS = 20_000;

type MediaKind = "image" | "video";
interface Downloaded { blob: Blob; kind: MediaKind; mimeType: string }

export interface ConnectorMediaDeps {
  fetch?: typeof fetch;
  preserve?: typeof preserveLocalOriginal;
}

async function downloadMedia(url: string | undefined, kind: MediaKind, fetchImpl: typeof fetch): Promise<Downloaded | null> {
  if (!url || !localHttpUrlSchema.safeParse(url).success) return null;
  try {
    const response = await fetchImpl(url, { credentials: "omit", signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS) });
    if (!response.ok) return null;
    const mimeType = localOriginalMimeType(response.headers.get("content-type") ?? "");
    // A streaming playlist or a page is not a file the desktop app can keep.
    if (!mimeType.startsWith(`${kind}/`) || !localOriginalExtension(mimeType)) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (Number(response.headers.get("content-length")) > LOCAL_SNAPSHOT_MAX_BYTES) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const blob = await response.blob();
    return blob.size > 0 && blob.size <= LOCAL_SNAPSHOT_MAX_BYTES ? { blob, kind, mimeType } : null;
  } catch {
    return null;
  }
}

/**
 * Download a post's images and short videos for the desktop app. A video that
 * is a stream or too large is kept as its still image; anything that cannot
 * be fetched stays at the source and is listed in the capture's text.
 */
export async function downloadConnectorMedia(
  captureId: string,
  item: CapturedItem,
  deps: ConnectorMediaDeps = {},
): Promise<ConnectorCaptureMedia> {
  const fetchImpl = deps.fetch ?? fetch;
  const preserve = deps.preserve ?? preserveLocalOriginal;
  const files: LocalOutboxFile[] = [];
  let missing = 0;
  let stills = 0;
  let bytes = 0;
  for (const entry of item.media ?? []) {
    if (files.length >= LOCAL_OUTBOX_MAX_FILES_PER_JOB || (entry.type !== "image" && entry.type !== "video")) {
      missing += 1;
      continue;
    }
    let got = entry.type === "image"
      ? await downloadMedia(entry.url, "image", fetchImpl)
      : await downloadMedia(entry.url, "video", fetchImpl);
    let still = false;
    if (!got && entry.type === "video") {
      got = await downloadMedia(entry.thumbnailUrl, "image", fetchImpl);
      still = got !== null;
    }
    if (!got || bytes + got.blob.size > POST_MEDIA_MAX_BYTES) {
      missing += 1;
      continue;
    }
    try {
      files.push(await preserve(captureId, files.length, got.blob, { type: got.kind, mimeType: got.mimeType }));
      bytes += got.blob.size;
      if (still) stills += 1;
    } catch {
      missing += 1;
    }
  }
  return { files, missing, stills };
}

async function loadSavedIds(): Promise<Set<string>> {
  try {
    const value: unknown = (await chrome.storage.local.get(LOCAL_SAVED_KEY))[LOCAL_SAVED_KEY];
    return new Set(Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);
  } catch {
    return new Set();
  }
}

async function storeSavedIds(ids: Set<string>): Promise<void> {
  const values = Array.from(ids);
  try {
    await chrome.storage.local.set({ [LOCAL_SAVED_KEY]: values.slice(Math.max(0, values.length - LOCAL_SAVED_CAP)) });
  } catch {
    /* Only an optimization: the companion also recognises a resent capture. */
  }
}

/** Build a post's capture with its media; the files are removed again if the capture cannot be built. */
export async function prepareConnectorCapture(
  platform: ConnectorPlatform,
  item: CapturedItem,
  now: number,
  deps: ConnectorMediaDeps & { removeFiles?: typeof removeLocalSnapshots } = {},
): Promise<{ capture: LocalCapture; files: LocalOutboxFile[] }> {
  const media = await downloadConnectorMedia(await connectorCaptureId(item.externalId), item, deps);
  try {
    const capture = await connectorLocalCapture(platform, item, now, media);
    if (!capture) throw new Error("LOCAL_PAGE_UNAVAILABLE");
    return { capture, files: media.files };
  } catch (error) {
    await (deps.removeFiles ?? removeLocalSnapshots)(media.files).catch(() => {});
    throw error;
  }
}

async function saveToCompanion(
  platform: ConnectorPlatform,
  items: CapturedItem[],
  shouldCancel?: () => boolean,
): Promise<LocalSaveResult> {
  // Loaded lazily: the module registers background listeners when imported.
  const { saveLocalConnectorCaptures } = await import("@src/workers/background/local-companion");
  const saved = await loadSavedIds();
  const now = Date.now();
  let skipped = 0;
  const entries: Array<{ externalId: string; id: string; item: CapturedItem }> = [];
  for (const item of items) {
    if (saved.has(item.externalId)) { skipped += 1; continue; }
    if (!localHttpUrlSchema.safeParse(item.url).success) { skipped += 1; continue; }
    entries.push({ externalId: item.externalId, id: await connectorCaptureId(item.externalId), item });
  }
  const { queued } = await saveLocalConnectorCaptures(
    entries.map((entry) => ({ id: entry.id, prepare: () => prepareConnectorCapture(platform, entry.item, now) })),
    shouldCancel,
  );
  const queuedIds = new Set(queued);
  let pushed = 0;
  for (const entry of entries) {
    if (!queuedIds.has(entry.id)) continue;
    pushed += 1;
    saved.add(entry.externalId);
  }
  await storeSavedIds(saved);
  return { pushed, skipped, failed: items.length - pushed - skipped };
}

/** Save connector items locally; counts follow the cloud push's contract. */
export async function saveConnectorItemsLocally(
  platform: ConnectorPlatform,
  items: CapturedItem[],
  opts?: { shouldCancel?: () => boolean; account?: { accountId: string; handle: string } },
): Promise<LocalSaveResult> {
  if (!items.length) return { pushed: 0, skipped: 0, failed: 0 };
  const policy = await readExtensionPolicy();
  if (policy.mode === "local-only") return saveToCompanion(platform, items, opts?.shouldCancel);
  const result = await sendForwardedToOffscreen<SocialImportResult>({
    service: "socialImport",
    type: "importItems",
    payload: { platform: platform as SocialPlatform, items, ...(opts?.account ? { account: opts.account } : {}) },
  });
  const accounted = result.imported + result.skipped;
  return {
    pushed: result.imported,
    skipped: result.skipped,
    // Items without an id or url, or past one run's ceiling.
    failed: Math.max(0, items.length - accounted),
  };
}
