/**
 * connectors/instagram-saved.ts — Instagram **saved** posts connector.
 *
 * Uses the logged-in instagram.com session (`sessionid`/`ds_user_id` cookies +
 * the web `X-IG-App-ID`). Response shapes are extracted dynamically via the
 * harvester — no hardcoded field paths. IG's internal endpoints are the most
 * brittle of the three; this fails soft and the heartbeat toggles the switch off.
 */
import type { CapturedItem } from "./cloud-push";
import type { ConnectorAccount, ConnectorModule, FetchSavedResult } from "./types";
import {
  findInstagramCursor,
  findInstagramEntryList,
  normalizeEntry,
  politeDelay,
} from "./harvest";
import {
  jsonObject,
  jsonString,
  tryReadJsonResponse,
} from "@src/common/json-value";
import {
  selectSavedSyncWindow,
  SOCIAL_SAVED_SYNC_ITEM_LIMIT,
} from "./saved-sync-window";

const IG_APP_ID = "936619743392459"; // Instagram web app id (public, sent by the web client)

async function readCookie(name: string): Promise<string | null> {
  try {
    const c = await chrome.cookies.get({ url: "https://www.instagram.com", name });
    return c?.value ?? null;
  } catch {
    return null;
  }
}

async function igFetch(path: string): Promise<Response | null> {
  const csrf = (await readCookie("csrftoken")) ?? "";
  try {
    return await fetch(`https://www.instagram.com${path}`, {
      credentials: "include",
      headers: { "X-IG-App-ID": IG_APP_ID, "X-CSRFToken": csrf, Accept: "*/*" },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return null;
  }
}

async function detectAccount(): Promise<ConnectorAccount | null> {
  const dsUserId = await readCookie("ds_user_id");
  const sessionId = await readCookie("sessionid");
  if (!dsUserId || !sessionId) return null;
  let handle = dsUserId;
  let displayName: string | undefined;
  let avatarUrl: string | undefined;
  const res = await igFetch("/api/v1/accounts/current_user/");
  if (res && res.ok) {
    const data = await tryReadJsonResponse(res);
    const user = jsonObject(jsonObject(data)?.user);
    const username = jsonString(user?.username);
    if (username) handle = username;
    displayName = jsonString(user?.full_name);
    avatarUrl = jsonString(user?.profile_pic_url);
  }
  return { platform: "instagram", accountId: dsUserId, handle, displayName, avatarUrl };
}

type IgObject = Record<string, unknown>;
const igObject = (value: unknown): IgObject | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as IgObject : undefined;

/** The account's named collections (Instagram's own "All posts" is left out). Best effort. */
async function fetchCollections(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  try {
    const res = await igFetch("/api/v1/collections/list/?collection_types=%5B%22MEDIA%22%5D");
    if (!res?.ok) return names;
    const raw = igObject(await tryReadJsonResponse(res));
    for (const entry of Array.isArray(raw?.items) ? raw.items : []) {
      const collection = igObject(entry);
      const id = collection?.collection_id;
      const name = collection?.collection_name;
      if ((typeof id === "string" || typeof id === "number") && typeof name === "string" && name.trim()) {
        names.set(String(id), name.trim());
      }
    }
  } catch {
    /* collections are optional */
  }
  return names;
}

/** The first named collection a saved post is in, from the saved feed's own entry. */
const collectionOf = (entry: IgObject, names: Map<string, string>): { id: string; name: string } | undefined => {
  const media = igObject(entry.media) ?? entry;
  const ids = Array.isArray(media.saved_collection_ids) ? media.saved_collection_ids : [];
  for (const id of ids) {
    const name = names.get(String(id));
    if (name) return { id: String(id), name };
  }
  return undefined;
};

async function fetchSaved(opts: { sinceId?: string; cursor?: string; maxPages?: number; onProgress?: (d: string) => void; shouldCancel?: () => boolean }): Promise<FetchSavedResult> {
  const account = await detectAccount();
  if (!account) throw new Error("You're not logged in to Instagram in this browser. Open instagram.com and sign in.");
  console.log("[Vibesearch · Instagram] fetching saved for @" + account.handle, { sinceId: opts.sinceId ?? null });
  const items: CapturedItem[] = [];
  const maxPages = Math.max(1, Math.min(opts.maxPages ?? 10, 50));
  let maxId = opts.cursor;
  let nextCursor = opts.cursor;
  let newestId: string | undefined;
  let complete = false;
  const collections = await fetchCollections();

  for (let page = 0; page < maxPages; page++) {
    if (opts.shouldCancel?.()) {
      console.log("[Vibesearch · Instagram] cancelled by user.");
      break;
    }
    const qs = new URLSearchParams();
    if (maxId) qs.set("max_id", maxId);
    const res = await igFetch(`/api/v1/feed/saved/posts/?${qs.toString()}`);
    if (!res || !res.ok) {
      if (page === 0) throw new Error("Instagram didn't return saved posts (session may be invalid or rate-limited).");
      nextCursor = maxId;
      break;
    }
    const raw = await tryReadJsonResponse(res);
    if (raw === undefined) {
      if (page === 0) throw new Error("Instagram returned an invalid saved-posts response.");
      nextCursor = maxId;
      break;
    }
    const entries = findInstagramEntryList(raw);
    console.log(`[Vibesearch · Instagram] page ${page + 1}: found ${entries.length} saved post(s)`);
    const candidates = entries
      .map((entry) => {
        const item = normalizeEntry(entry, {
          source: "instagram",
          idPrefix: "ig",
          connector: "instagram-saved",
          defaultType: "social",
          origin: "https://www.instagram.com",
          buildUrl: ({ code }) => (code ? `https://www.instagram.com/p/${code}/` : "https://www.instagram.com/"),
        });
        const collection = item ? collectionOf(entry as IgObject, collections) : undefined;
        return item && collection
          ? { ...item, fields: { ...(item.fields ?? { externalId: item.externalId, connector: "instagram-saved" }), importFolderId: collection.id, importFolderName: collection.name } }
          : item;
      })
      .filter((item): item is CapturedItem => item !== null);
    const window = selectSavedSyncWindow(candidates, {
      externalIdPrefix: "ig:",
      sinceId: opts.sinceId,
      remaining: SOCIAL_SAVED_SYNC_ITEM_LIMIT - items.length,
    });
    newestId ??= window.newestId;
    items.push(...window.items);
    const next = findInstagramCursor(raw);
    console.log(`[Vibesearch · Instagram] collected ${items.length} saved post(s) so far${next ? " — more pages…" : " — last page."}`);
    opts.onProgress?.(`Read ${items.length} saved post${items.length === 1 ? "" : "s"}${next ? " so far…" : "."}`);
    if (window.stopReason === "item-limit") {
      console.log(`[Vibesearch · Instagram] stopping at the newest ${SOCIAL_SAVED_SYNC_ITEM_LIMIT} saved post(s) — sync limit reached.`);
    }
    if (window.stopReason || !next || next === maxId || entries.length === 0) {
      complete = true;
      nextCursor = undefined;
      break;
    }
    nextCursor = next;
    if (page + 1 >= maxPages) break;
    maxId = next;
    await politeDelay();
  }
  console.log(`[Vibesearch · Instagram] done — ${items.length} saved post(s) ready to sync.`);
  return { items, newestId, nextCursor, complete };
}

export const instagramConnector: ConnectorModule = {
  platform: "instagram",
  label: "Instagram",
  origins: ["https://www.instagram.com/*"],
  detectAccount,
  checkAlive: async (accountId) => {
    const account = await detectAccount();
    return account !== null && (!accountId || account.accountId === accountId);
  },
  fetchSaved,
};
