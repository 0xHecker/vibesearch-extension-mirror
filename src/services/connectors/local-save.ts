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

export const connectorLocalCapture = async (
  platform: ConnectorPlatform,
  item: CapturedItem,
  now: number,
): Promise<LocalCapture | null> => {
  if (!localHttpUrlSchema.safeParse(item.url).success) return null;
  const media = item.media?.length ?? 0;
  return fitLocalCapture({
    id: await connectorCaptureId(item.externalId),
    url: item.url,
    title: (item.title || item.url).slice(0, 2000),
    text: [item.authorUsername ? `@${item.authorUsername}` : "", item.textContent ?? ""]
      .filter(Boolean)
      .join("\n")
      .slice(0, 120_000),
    capturedAt: now,
    gaps: [
      `Saved from your ${PLATFORM_LABELS[platform]}; only the post text was captured.`,
      ...(media ? [`${media} attached media item${media === 1 ? "" : "s"} stayed at the source.`] : []),
    ],
  });
};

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
  let failed = 0;
  const captures: Array<{ externalId: string; capture: LocalCapture }> = [];
  for (const item of items) {
    if (shouldCancel?.()) break;
    if (saved.has(item.externalId)) { skipped += 1; continue; }
    const capture = await connectorLocalCapture(platform, item, now);
    if (!capture) { skipped += 1; continue; }
    captures.push({ externalId: item.externalId, capture });
  }
  const { queued } = await saveLocalConnectorCaptures(captures.map((entry) => entry.capture));
  const queuedIds = new Set(queued);
  let pushed = 0;
  for (const entry of captures) {
    if (queuedIds.has(entry.capture.id)) {
      pushed += 1;
      saved.add(entry.externalId);
    } else {
      failed += 1;
    }
  }
  await storeSavedIds(saved);
  return { pushed, skipped, failed: failed + (items.length - pushed - skipped - failed) };
}

/** Save connector items locally; counts follow the cloud push's contract. */
export async function saveConnectorItemsLocally(
  platform: ConnectorPlatform,
  items: CapturedItem[],
  opts?: { shouldCancel?: () => boolean },
): Promise<LocalSaveResult> {
  if (!items.length) return { pushed: 0, skipped: 0, failed: 0 };
  const policy = await readExtensionPolicy();
  if (policy.mode === "local-only") return saveToCompanion(platform, items, opts?.shouldCancel);
  const result = await sendForwardedToOffscreen<SocialImportResult>({
    service: "socialImport",
    type: "importItems",
    payload: { platform: platform as SocialPlatform, items },
  });
  const accounted = result.imported + result.skipped;
  return {
    pushed: result.imported,
    skipped: result.skipped,
    // Items without an id or url, or past one run's ceiling.
    failed: Math.max(0, items.length - accounted),
  };
}
