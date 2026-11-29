import { afterEach, beforeEach, expect, test } from "bun:test";
import { EXTENSION_POLICY_KEY } from "@src/services/extension-policy";
import type { CapturedItem } from "@src/services/connectors/cloud-push";
import { CONNECTOR_MODULES, syncConnector } from "@src/services/connectors/registry";
import { connectorCaptureId, connectorLocalCapture } from "@src/services/connectors/local-save";
import { socialItemId, socialLibraryItem } from "@src/services/social-import";
import { parseCloudSyncPushResult, type CloudSyncChange } from "@src/services/cloud-sync/model";
import { setLocalDataResetRecoveryRequired } from "@src/workers/background/runtime";

let previousChrome: PropertyDescriptor | undefined;
let previousFetch: typeof fetch;
beforeEach(() => {
  previousChrome = Object.getOwnPropertyDescriptor(globalThis, "chrome");
  previousFetch = globalThis.fetch;
  setLocalDataResetRecoveryRequired(false);
});
afterEach(() => {
  if (previousChrome) Object.defineProperty(globalThis, "chrome", previousChrome);
  else Reflect.deleteProperty(globalThis, "chrome");
  globalThis.fetch = previousFetch;
  setLocalDataResetRecoveryRequired(true);
});

const post: CapturedItem = {
  externalId: "x:1",
  url: "https://x.com/someone/status/1",
  title: "A saved post",
  textContent: "Worth keeping",
  source: "twitter",
  type: "social",
  authorUsername: "someone",
  media: [{ type: "image", url: "https://pbs.twimg.com/media/1.jpg", width: 10, height: 10 }],
  fields: { externalId: "x:1", connector: "x-bookmarks" },
};

/** A browser with no Vibesearch account: only local storage and the offscreen library. */
const signedOutBrowser = () => {
  const values = new Map<string, unknown>([
    [EXTENSION_POLICY_KEY, { version: 1, mode: "legacy-browser", legacyCloudEnabled: true }],
    ["vibesearch:connectors", { "x:social-account": {
      platform: "x", accountId: "social-account", handle: "synthetic", connected: true, autoSync: true, itemCount: 0,
    } }],
  ]);
  const imports: Array<{ platform: string; items: CapturedItem[] }> = [];
  const library = new Set<string>();
  Object.defineProperty(globalThis, "chrome", { configurable: true, value: {
    storage: { local: {
      get: async (keys: string | string[]) =>
        Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, values.get(key)])),
      set: async (entries: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(entries)) values.set(key, structuredClone(value));
      },
    } },
    offscreen: { createDocument: async () => {} },
    alarms: { create: async () => {} },
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`,
      getContexts: async () => [{}],
      sendMessage: async (message: { service?: string; type?: string; payload?: { platform: string; items: CapturedItem[] } }) => {
        if (message.service !== "socialImport" || message.type !== "importItems" || !message.payload) {
          throw new Error(`unexpected message ${message.service}.${message.type}`);
        }
        imports.push(message.payload);
        const fresh = message.payload.items.filter((item) => !library.has(item.externalId));
        for (const item of fresh) library.add(item.externalId);
        return {
          success: true,
          payload: {
            imported: fresh.length,
            skipped: message.payload.items.length - fresh.length,
            itemIds: fresh.map((item) => socialItemId(item.externalId)),
          },
        };
      },
    },
  } });
  return { values, imports };
};

test("a connector saves to the local library without a Vibesearch account", async () => {
  const browser = signedOutBrowser();
  const fetchSaved = CONNECTOR_MODULES.x.fetchSaved;
  const since: Array<string | undefined> = [];
  CONNECTOR_MODULES.x.fetchSaved = async (options) => {
    since.push(options.sinceId);
    return { items: options.sinceId ? [] : [post], newestId: "1", complete: true };
  };
  let requests = 0;
  globalThis.fetch = async () => { requests += 1; return Response.json({}); };
  try {
    expect(await syncConnector("x", "social-account")).toMatchObject({ fetched: 1, pushed: 1, failed: 0 });
    expect(await syncConnector("x", "social-account")).toMatchObject({ fetched: 0 });
    expect(since).toEqual([undefined, "1"]);
    expect(browser.imports).toEqual([{
      platform: "x",
      account: { accountId: "social-account", handle: "synthetic" },
      items: [{
        ...post,
        fields: {
          ...post.fields,
          aiProcessing: "vibesearch",
          importAccount: "x:social-account",
          importAccountHandle: "synthetic",
        },
      }],
    }]);
    expect(requests).toBe(0);
    expect(browser.values.get("vibesearch:connectors")).toMatchObject({
      "x:social-account": { itemCount: 1, sinceId: "1" },
    });
  } finally {
    CONNECTOR_MODULES.x.fetchSaved = fetchSaved;
  }
});

test("a library item keeps the post, its media links and a stable id", () => {
  const item = socialLibraryItem(post, { spaceId: "space", folderId: "folder", chunkOrder: 3 }, 1_000);
  expect(item.id).toBe(socialItemId("x:1"));
  expect(socialItemId("x:1")).toBe(socialItemId("x:1"));
  expect(socialItemId("x:2")).not.toBe(item.id);
  expect(item).toMatchObject({
    title: "A saved post",
    textContent: "Worth keeping",
    url: "https://x.com/someone/status/1",
    source: "twitter",
    spaceId: "space",
    folderId: "folder",
    chunkOrder: 3,
    deletedAt: 0,
    media: [{ type: "image", originalUrl: "https://pbs.twimg.com/media/1.jpg", storageType: "hotlink", width: 10 }],
  });
});

test("a local-only capture has a stable RFC 4122 id per post", async () => {
  const first = await connectorCaptureId("x:1");
  expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  expect(await connectorCaptureId("x:1")).toBe(first);
  expect(await connectorCaptureId("x:2")).not.toBe(first);
  const capture = await connectorLocalCapture("x", post, 5);
  expect(capture).toMatchObject({ id: first, url: post.url, title: post.title, capturedAt: 5 });
  expect(capture?.text).toContain("Worth keeping");
  expect(capture?.gaps.join(" ")).toContain("1 attached media item stayed at the source");
});

test("sync push results name the items refused for the cloud limit", () => {
  const changes = ["kept", "refused"].map((id) => ({
    collection: "items",
    id,
    doc: { id },
    updatedAt: 1,
    deletedAt: 0,
  })) as unknown as CloudSyncChange[];
  const result = parseCloudSyncPushResult({
    checkpoint: 2,
    applied: 1,
    conflicts: 1,
    acceptedRefs: [{ collection: "items", id: "kept" }],
    conflictRefs: [{ collection: "items", id: "refused" }],
    conflictDetails: [{ ref: { collection: "items", id: "refused" }, reason: "cloud-item-limit", canonical: null }],
  }, changes);
  expect(result?.acceptedRefs).toEqual([{ collection: "items", id: "kept" }]);
  expect(result?.cloudLimitedRefs).toEqual([{ collection: "items", id: "refused" }]);
  expect(result?.acknowledgements).toHaveLength(2);
});
