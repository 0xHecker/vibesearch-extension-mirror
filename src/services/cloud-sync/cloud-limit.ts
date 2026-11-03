import { z } from "zod";
import { runtimeOffscreenStorage } from "@src/services/offscreen-storage-bridge";
import { CLOUD_LIMITED_ITEMS_KEY, type CloudSyncEntityRef } from "./model";

/**
 * Items the cloud refused because the account's plan is full. They stay in the
 * local library; the badge says they are not backed up. An item leaves the set
 * when a later push is accepted (after an upgrade, or once room is freed).
 * One account at a time: signing in as someone else starts a fresh set.
 */
const MAX_TRACKED = 50_000;

const storedSchema = z.object({
  userId: z.string(),
  itemIds: z.array(z.string()),
});

const storageAvailable = (): boolean => typeof chrome !== "undefined" && Boolean(chrome.storage?.local);

const readRow = async (): Promise<z.infer<typeof storedSchema> | null> => {
  const row = storageAvailable()
    ? await chrome.storage.local.get(CLOUD_LIMITED_ITEMS_KEY)
    : await runtimeOffscreenStorage.get(CLOUD_LIMITED_ITEMS_KEY);
  const parsed = storedSchema.safeParse(row?.[CLOUD_LIMITED_ITEMS_KEY]);
  return parsed.success ? parsed.data : null;
};

const writeRow = async (value: z.infer<typeof storedSchema>): Promise<void> => {
  if (storageAvailable()) await chrome.storage.local.set({ [CLOUD_LIMITED_ITEMS_KEY]: value });
  else await runtimeOffscreenStorage.set(CLOUD_LIMITED_ITEMS_KEY, value);
};

export async function readCloudLimitedItems(userId: string | null | undefined): Promise<Set<string>> {
  if (!userId) return new Set();
  try {
    const row = await readRow();
    return new Set(row?.userId === userId ? row.itemIds : []);
  } catch {
    return new Set();
  }
}

export async function updateCloudLimitedItems(
  userId: string | null | undefined,
  change: { limited: CloudSyncEntityRef[]; accepted: CloudSyncEntityRef[] },
): Promise<void> {
  const limited = change.limited.filter((ref) => ref.collection === "items").map((ref) => ref.id);
  const accepted = change.accepted.filter((ref) => ref.collection === "items").map((ref) => ref.id);
  if (!userId || (!limited.length && !accepted.length)) return;
  try {
    const current = await readCloudLimitedItems(userId);
    let changed = false;
    for (const id of accepted) changed = current.delete(id) || changed;
    for (const id of limited) {
      if (!current.has(id)) { current.add(id); changed = true; }
    }
    if (!changed) return;
    const itemIds = Array.from(current);
    await writeRow({ userId, itemIds: itemIds.slice(Math.max(0, itemIds.length - MAX_TRACKED)) });
  } catch {
    /* Only the badge depends on this; the item itself is safe locally. */
  }
}
