import { getDb } from "@src/services/DatabaseService";
import { localSearchIndexService } from "@src/services/local-search-index.service";
import type { FolderDocType } from "@src/schemas/folder_schema";
import type { ItemDocType } from "@src/schemas/item_schema";
import type { SpaceDocType } from "@src/schemas/space_schema";
import type { SpaceGroupDocType } from "@src/schemas/space_group_schema";
import { MAX_BOOKMARKS_PER_SPACE } from "@src/services/browser-bookmark-import";
import { cloudSyncService, type CloudSyncDocBatch } from "@src/services/cloud-sync";
import { withSpaceMutationLocks } from "@src/services/entity-mutation-lock";
import { findImportItemIdsByIds } from "@src/services/import-item-lookup";
import { checkedRxBulkWrite } from "@src/services/rxdb-bulk-write";
import { toItemBody, type CapturedItem } from "@src/services/connectors/cloud-push";

/**
 * Social connector saves land in the local library first, like every other
 * save: no account is needed, and the cloud sync outbox uploads them when the
 * user is signed in (one way, extension → cloud).
 *
 * The import only adds. An item already in the library, including one the user
 * moved or put in the Bin, is never touched again.
 */

export const SOCIAL_SAVES_SPACE_GROUP_ID = "space_group_social_saves";
export const SOCIAL_SAVES_SPACE_GROUP_NAME = "Social saves";

const SOCIAL_SPACE_ID_PREFIX = "social-save-space-";
const IMPORT_BATCH_SIZE = 200;
/** One run's ceiling; the connector resumes from its cursor for the rest. */
const MAX_IMPORT_ITEMS = 2_000;

export type SocialPlatform = "x" | "reddit" | "instagram";

const PLATFORM_LABELS: Record<SocialPlatform, string> = {
  x: "X bookmarks",
  reddit: "Reddit saved",
  instagram: "Instagram saved",
};

const ITEM_SOURCES = new Set<ItemDocType["source"]>([
  "web", "twitter", "reddit", "note", "youtube", "instagram", "tiktok", "substack", "linkedin",
  "threads", "mastodon", "bluesky", "github", "spotify", "ytmusic", "vimeo", "soundcloud", "article",
]);

/** The platform account a connector run read from; each one gets its own space. */
export type SocialImportAccount = { accountId: string; handle: string };

export type SocialImportPayload = {
  platform: SocialPlatform;
  items: CapturedItem[];
  account?: SocialImportAccount;
};

export type SocialImportResult = {
  /** Items newly written to the library. */
  imported: number;
  /** Items the library already had, repeats within the run, and items with no id or link. */
  skipped: number;
  /** Item ids written, in input order. */
  itemIds: string[];
};

const stableHash = (value: string): string => {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
};

/** The library id of a connector save; stable across runs and devices. */
export const socialItemId = (externalId: string): string => `social-save-item-${stableHash(externalId)}`;
// Saves from before accounts were recorded keep their platform-wide spaces.
const accountScope = (platform: SocialPlatform, account?: SocialImportAccount) =>
  account ? `${platform}:${account.accountId}` : platform;
const spaceIdFor = (platform: SocialPlatform, part: number, account?: SocialImportAccount) =>
  `${SOCIAL_SPACE_ID_PREFIX}${stableHash(`${accountScope(platform, account)}:${part}`)}`;
const folderIdFor = (platform: SocialPlatform, part: number, account?: SocialImportAccount) =>
  `social-save-folder-${stableHash(`${accountScope(platform, account)}:${part}`)}`;
/** A platform folder (an X bookmark folder, an Instagram collection) inside one account space. */
const collectionFolderIdFor = (spaceId: string, collectionId: string) =>
  `social-save-folder-${stableHash(`${spaceId}:collection:${collectionId}`)}`;

const handleLabel = (handle: string) => handle.startsWith("id:") ? "" : ` · @${handle.replace(/^@/u, "")}`;

const spaceAndFolder = (
  platform: SocialPlatform,
  part: number,
  now: number,
  account?: SocialImportAccount,
): { space: SpaceDocType; folder: FolderDocType } => {
  const name = `${PLATFORM_LABELS[platform]}${account ? handleLabel(account.handle) : ""}${part > 0 ? ` (${part + 1})` : ""}`;
  const spaceId = spaceIdFor(platform, part, account);
  return {
    space: {
      id: spaceId,
      name,
      slug: `social-${platform}${account ? `-${stableHash(account.accountId)}` : ""}${part > 0 ? `-${part + 1}` : ""}`,
      spaceGroupId: SOCIAL_SAVES_SPACE_GROUP_ID,
      isPrivate: false,
      autoLockMs: 5 * 60 * 1000,
      sortOrder: (["x", "reddit", "instagram"].indexOf(platform) * 100) + part,
      isArchived: false,
      deletedAt: 0,
      purgeAt: 0,
      createdAt: now,
      updatedAt: now,
    },
    folder: {
      id: folderIdFor(platform, part, account),
      name,
      userId: "",
      spaceId,
      parentId: null,
      type: "folder",
      sortOrder: 0,
      isLocked: false,
      isPinned: false,
      isCollapsed: false,
      deletedAt: 0,
      purgeAt: 0,
      isDirty: false,
      serverVersion: 0,
      createdAt: now,
      updatedAt: now,
    },
  };
};

/** Map a connector capture to a local library item. */
export const socialLibraryItem = (
  captured: CapturedItem,
  location: { spaceId: string; folderId: string; chunkOrder: number },
  now: number,
): ItemDocType => {
  const body = toItemBody(captured);
  const source = ITEM_SOURCES.has(body.source as ItemDocType["source"])
    ? body.source as ItemDocType["source"]
    : "web";
  return {
    id: socialItemId(captured.externalId),
    userId: "",
    title: (body.title || body.url).slice(0, 500),
    textContent: body.textContent.slice(0, 120_000),
    ocrText: "",
    ocrStatus: "skipped",
    ocrModelVersion: "",
    ocrUpdatedAt: 0,
    url: body.url,
    source,
    type: body.type,
    fields: body.fields as unknown as ItemDocType["fields"],
    folderId: location.folderId,
    spaceId: location.spaceId,
    isFavorite: false,
    authorUsername: body.authorUsername,
    likes: body.likes,
    upvotes: body.upvotes,
    media: body.media.map((entry) => ({
      ...Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined)),
      type: entry.type,
      originalUrl: entry.originalUrl,
      storageType: entry.storageType,
    })) as ItemDocType["media"],
    ...(body.metadata ? { metadata: body.metadata as unknown as ItemDocType["metadata"] } : {}),
    parentId: null,
    chunkOrder: location.chunkOrder,
    vector_index: -1,
    vector_indexes: [],
    isEmbedded: false,
    isMetaFetched: false,
    isDirty: false,
    serverVersion: 0,
    createdAt: now,
    updatedAt: now,
    deletedAt: 0,
  };
};

const notifyDbChange = (scope: "spaces" | "space_groups" | "folders" | "items") => {
  try {
    chrome.runtime.sendMessage({ type: "DB_CHANGE", scope });
  } catch {}
};

type SocialImportDb = Awaited<ReturnType<typeof getDb>>;

export type SocialImportServiceOptions = {
  getDb?: () => Promise<SocialImportDb>;
  cloudSync?: Pick<typeof cloudSyncService, "enqueueDocs">;
  markSearchDirty?: () => void;
  now?: () => number;
  notifyDbChange?: typeof notifyDbChange;
};

export class SocialImportService {
  constructor(private readonly options: SocialImportServiceOptions = {}) {}

  async importItems(payload: SocialImportPayload): Promise<SocialImportResult> {
    const platform = payload.platform;
    if (!(platform in PLATFORM_LABELS)) throw new Error("UNKNOWN_SOCIAL_PLATFORM");
    const account = payload.account?.accountId?.trim()
      ? { accountId: payload.account.accountId.trim().slice(0, 200), handle: (payload.account.handle || payload.account.accountId).trim().slice(0, 100) }
      : undefined;
    const db = await (this.options.getDb ?? getDb)();
    const now = this.options.now?.() ?? Date.now();
    const sync = this.options.cloudSync ?? cloudSyncService;
    const publish = this.options.notifyDbChange ?? notifyDbChange;

    const input = (Array.isArray(payload.items) ? payload.items : []).slice(0, MAX_IMPORT_ITEMS);
    const unique = new Map<string, CapturedItem>();
    for (const item of input) {
      if (item?.externalId && item.url && !unique.has(socialItemId(item.externalId))) {
        unique.set(socialItemId(item.externalId), item);
      }
    }
    const existingIds = await findImportItemIdsByIds(
      db.items as Parameters<typeof findImportItemIdsByIds>[0],
      unique.keys(),
      IMPORT_BATCH_SIZE,
    );
    const fresh = [...unique.entries()].filter(([id]) => !existingIds.has(id));
    const skipped = input.length - fresh.length;
    if (!fresh.length) return { imported: 0, skipped, itemIds: [] };

    // Fill the platform's spaces in order, 500 saves each.
    const existingSpaces = await db.spaces
      .find({ selector: { spaceGroupId: { $eq: SOCIAL_SAVES_SPACE_GROUP_ID } } })
      .exec();
    const spaceIds = Array.from({ length: 1 + Math.ceil(fresh.length / MAX_BOOKMARKS_PER_SPACE) + existingSpaces.length },
      (_, part) => spaceIdFor(platform, part, account));

    return withSpaceMutationLocks(db, spaceIds, async () => {
      const group = await db.space_groups.findOne(SOCIAL_SAVES_SPACE_GROUP_ID).exec();
      const groupDoc: SpaceGroupDocType | null = group
        ? null
        : {
            id: SOCIAL_SAVES_SPACE_GROUP_ID,
            name: SOCIAL_SAVES_SPACE_GROUP_NAME,
            sortOrder: now,
            isCollapsed: false,
            createdAt: now,
            updatedAt: now,
          };
      if (groupDoc) {
        await checkedRxBulkWrite("social-import.space-groups", [groupDoc], (rows) => db.space_groups.bulkUpsert(rows));
      }

      const newSpaces: SpaceDocType[] = [];
      const newFolders: FolderDocType[] = [];
      const items: ItemDocType[] = [];
      // Earlier spaces are full: start at this account's newest space instead of
      // counting every earlier one, which grew with the account on every batch.
      const existingSpaceIds = new Set(existingSpaces.map((entry) => entry.get("id") as string));
      let part = 0;
      for (let candidate = 0; candidate <= existingSpaces.length; candidate += 1) {
        if (existingSpaceIds.has(spaceIdFor(platform, candidate, account))) part = candidate;
      }
      let remaining = fresh;
      while (remaining.length) {
        const { space, folder } = spaceAndFolder(platform, part, now, account);
        const storedSpace = (await db.spaces.findOne(space.id).exec())?.toMutableJSON() as SpaceDocType | undefined;
        // A space the user deleted or archived is left alone; use the next one.
        if (storedSpace && (storedSpace.deletedAt !== 0 || storedSpace.isArchived)) {
          part += 1;
          continue;
        }
        const used = storedSpace
          ? await db.items.count({ selector: { spaceId: { $eq: space.id } } }).exec()
          : 0;
        const room = Math.max(0, MAX_BOOKMARKS_PER_SPACE - used);
        if (room > 0) {
          if (!storedSpace) newSpaces.push(space);
          const storedFolder = await db.folders.findOne(folder.id).exec();
          const folderLive = storedFolder && storedFolder.get("deletedAt") === 0;
          if (!storedFolder) newFolders.push(folder);
          // Without its folder the space still holds the saves, at the root.
          const folderId = !storedFolder || folderLive ? folder.id : "";
          for (const [index, [, captured]] of remaining.slice(0, room).entries()) {
            let target = folderId;
            const collectionId = captured.fields?.importFolderId;
            const collectionName = captured.fields?.importFolderName?.trim();
            if (collectionId && collectionName) {
              const id = collectionFolderIdFor(space.id, collectionId);
              const known = newFolders.find((entry) => entry.id === id);
              const stored = known ? null : await db.folders.findOne(id).exec();
              if (!known && !stored) {
                newFolders.push({ ...folder, id, name: collectionName.slice(0, 200), sortOrder: newFolders.length + 1 });
                target = id;
              } else if (known || stored?.get("deletedAt") === 0) {
                target = id;
              }
            }
            items.push(socialLibraryItem(captured, { spaceId: space.id, folderId: target, chunkOrder: used + index }, now));
          }
          remaining = remaining.slice(room);
        }
        part += 1;
      }

      if (newSpaces.length) {
        await checkedRxBulkWrite("social-import.spaces", newSpaces, (rows) => db.spaces.bulkUpsert(rows));
      }
      if (newFolders.length) {
        await checkedRxBulkWrite("social-import.folders", newFolders, (rows) => db.folders.bulkUpsert(rows));
      }
      for (let start = 0; start < items.length; start += IMPORT_BATCH_SIZE) {
        const batch = items.slice(start, start + IMPORT_BATCH_SIZE);
        await checkedRxBulkWrite("social-import.items", batch, (rows) => db.items.bulkInsert(rows));
      }

      const changes: CloudSyncDocBatch = {
        spaceGroups: groupDoc ? [groupDoc] : [],
        spaces: newSpaces,
        folders: newFolders,
        items,
        deletes: [],
      };
      await sync.enqueueDocs(changes);
      (this.options.markSearchDirty ?? (() => localSearchIndexService.markDirty()))();
      if (groupDoc) publish("space_groups");
      if (newSpaces.length) publish("spaces");
      if (newFolders.length) publish("folders");
      publish("items");
      return { imported: items.length, skipped, itemIds: items.map((item) => item.id) };
    });
  }
}

export const socialImportService = new SocialImportService();
