import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import type { CapturedItem } from "@src/services/connectors/cloud-push";
import { connectorLocalCapture, connectorPostText, downloadConnectorMedia, prepareConnectorCapture } from "@src/services/connectors/local-save";
import { LOCAL_OUTBOX_MAX_JOBS, LOCAL_OUTBOX_STORAGE_KEY, localOutboxJobsSchema, type LocalOutboxFile } from "@src/services/local-companion-outbox";
import type { LocalRequest } from "@src/services/local-companion-protocol";

const post = (index: number, extra: Partial<CapturedItem> = {}): CapturedItem => ({
  externalId: `x:${index}`,
  url: `https://x.com/someone/status/${index}`,
  title: `Post ${index}`,
  textContent: `Saved post ${index}`,
  source: "twitter",
  type: "social",
  authorUsername: "someone",
  ...extra,
});

const media = (mimeType: string, size = 10) => new Response(new Uint8Array(size).fill(7), { headers: { "content-type": mimeType } });

/** Stands in for OPFS: records what would be kept on disk. */
const preserve = async (captureId: string, index: number, blob: Blob, details: { type: LocalOutboxFile["original"]["type"]; mimeType: string }): Promise<LocalOutboxFile> => {
  const extension = details.mimeType === "video/mp4" ? "mp4" : "jpg";
  return {
    original: { id: `media-${index + 1}`, type: details.type, mimeType: details.mimeType, fileName: `media-${index + 1}.${extension}`, byteSize: blob.size, contentHash: String(index).repeat(64).slice(0, 64) },
    opfsPath: `vibesearch-native-snapshots/${captureId}-${index + 1}.${extension}`,
  };
};

test("a post's text keeps who, when, where, the quoted post and every media link", () => {
  const text = connectorPostText(post(1, {
    postedAt: Date.UTC(2026, 0, 2),
    fields: { externalId: "x:1", connector: "x-bookmarks", community: "r/cooking" },
    media: [{ type: "image", url: "https://pbs.twimg.com/media/1.jpg", altText: "a bowl of ramen" }],
    metadata: { schemaVersion: 1, social: { platform: "twitter", author: { name: "Some One" }, quotedPost: { text: "the original", url: "https://x.com/other/status/9", author: { handle: "other" } } } },
  }));
  expect(text).toContain("@someone (Some One) · posted 2026-01-02 · in r/cooking");
  expect(text).toContain("Saved post 1");
  expect(text).toContain("Quoting @other: the original\nhttps://x.com/other/status/9");
  expect(text).toContain("- image: a bowl of ramen https://pbs.twimg.com/media/1.jpg");
});

test("images and short videos are downloaded; a streamed video is kept as its still", async () => {
  const item = post(2, { media: [
    { type: "image", url: "https://pbs.twimg.com/media/a.jpg" },
    { type: "video", url: "https://video.twimg.com/a.mp4" },
    { type: "video", url: "https://video.twimg.com/b.m3u8", thumbnailUrl: "https://pbs.twimg.com/b.jpg" },
    { type: "image", url: "https://pbs.twimg.com/media/gone.jpg" },
    { type: "audio", url: "https://example.com/a.mp3" },
  ] });
  const fetched: string[] = [];
  const fetchImpl = (async (url: string) => {
    fetched.push(url);
    if (url.endsWith(".m3u8")) return media("application/x-mpegURL");
    if (url.endsWith(".mp4")) return media("video/mp4");
    if (url.includes("gone")) return new Response("missing", { status: 404 });
    return media("image/jpeg; charset=binary");
  }) as typeof fetch;
  const result = await downloadConnectorMedia("00000000-0000-5000-8000-000000000000", item, { fetch: fetchImpl, preserve });
  expect(result.files.map((file) => [file.original.type, file.original.mimeType])).toEqual([
    ["image", "image/jpeg"], ["video", "video/mp4"], ["image", "image/jpeg"],
  ]);
  expect(result).toMatchObject({ missing: 2, stills: 1 });
  expect(fetched).not.toContain("https://example.com/a.mp3");

  const capture = await connectorLocalCapture("x", item, 5, result);
  expect(capture?.originals).toEqual(result.files.map((file) => file.original));
  expect(capture?.gaps.join(" ")).toContain("and 3 media files");
  expect(capture?.gaps.join(" ")).toContain("2 attached media items stayed at the source");
  expect(capture?.gaps.join(" ")).toContain("1 video saved as a still image");
});

test("a file over the size limit stays at the source", async () => {
  const fetchImpl = (async () => new Response(new Uint8Array(1), {
    headers: { "content-type": "video/mp4", "content-length": String(64 * 1024 * 1024) },
  })) as unknown as typeof fetch;
  const result = await downloadConnectorMedia("00000000-0000-5000-8000-000000000000", post(3, { media: [{ type: "video", url: "https://video.twimg.com/big.mp4" }] }), { fetch: fetchImpl, preserve });
  expect(result).toEqual({ files: [], missing: 1, stills: 0 });
});

// A browser with the desktop app installed, for the companion queue.
const values = new Map<string, unknown>();
const saves: string[] = [];
let companionUp = true;
let previousChrome: PropertyDescriptor | undefined;
const listener = () => ({ addListener: () => {}, removeListener: () => {} });

beforeAll(() => {
  previousChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: {
    storage: { local: {
      get: async (key: string) => ({ [key]: structuredClone(values.get(key)) }),
      set: async (entries: Record<string, unknown>) => { for (const [key, value] of Object.entries(entries)) values.set(key, structuredClone(value)); },
    } },
    permissions: { contains: async () => true, onAdded: listener(), onRemoved: listener() },
    alarms: { create: async () => {}, clear: async () => true, onAlarm: listener() },
    runtime: {
      id: "test", onMessage: listener(), onStartup: listener(), onInstalled: listener(),
      connectNative: () => {
        const handlers: Array<(message: unknown) => void> = [];
        const disconnects: Array<() => void> = [];
        return {
          onMessage: { addListener: (fn: (message: unknown) => void) => handlers.push(fn), removeListener: () => {} },
          onDisconnect: { addListener: (fn: () => void) => disconnects.push(fn), removeListener: () => {} },
          disconnect: () => {},
          postMessage: (request: LocalRequest) => queueMicrotask(() => {
            if (!companionUp || request.action !== "save") { for (const fn of disconnects) fn(); return; }
            saves.push(request.capture.id);
            for (const fn of handlers) fn({ version: 1, id: request.id, ok: true, result: { captureId: request.capture.id, itemId: `capture:${request.capture.id}`, saved: true, replayed: false, cloudSynced: false } });
          }),
        };
      },
    },
  } });
});
afterAll(() => {
  if (previousChrome) Object.defineProperty(globalThis, "chrome", previousChrome);
  else Reflect.deleteProperty(globalThis, "chrome");
});
beforeEach(() => { values.clear(); saves.length = 0; companionUp = true; });

const entries = async (count: number) => Promise.all(Array.from({ length: count }, async (_, index) => {
  const { capture } = await prepareConnectorCapture("x", post(index), 1, { fetch: (async () => media("image/jpeg")) as unknown as typeof fetch, preserve });
  return { id: capture.id, prepare: async () => ({ capture, files: [] }) };
}));

test("a run is not capped at the outbox's size while the desktop app takes saves", async () => {
  const { saveLocalConnectorCaptures } = await import("@src/workers/background/local-companion");
  const batch = await entries(LOCAL_OUTBOX_MAX_JOBS * 2 + 5);
  const result = await saveLocalConnectorCaptures(batch);
  expect(result.full).toBe(false);
  expect(result.queued).toHaveLength(batch.length);
  expect(new Set(saves)).toEqual(new Set(batch.map((entry) => entry.id)));
  expect(localOutboxJobsSchema.parse(values.get(LOCAL_OUTBOX_STORAGE_KEY))).toEqual([]);
});

test("with the desktop app closed, a run stops when the outbox is full", async () => {
  const { saveLocalConnectorCaptures } = await import("@src/workers/background/local-companion");
  companionUp = false;
  const batch = await entries(LOCAL_OUTBOX_MAX_JOBS + 3);
  let prepared = 0;
  const result = await saveLocalConnectorCaptures(batch.map((entry) => ({ ...entry, prepare: () => { prepared += 1; return entry.prepare(); } })));
  expect(result).toMatchObject({ full: true });
  expect(result.queued).toHaveLength(LOCAL_OUTBOX_MAX_JOBS);
  expect(prepared).toBe(LOCAL_OUTBOX_MAX_JOBS + 1);
  expect(saves).toEqual([]);
});
