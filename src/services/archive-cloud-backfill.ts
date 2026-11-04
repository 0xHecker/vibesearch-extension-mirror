import { z } from "zod";

/**
 * Snapshots this device holds that the signed-in account does not. An upload is
 * queued once at capture, so a copy can miss the account: it was taken before
 * sign-in, its job aged out, or the plan was full at the time. The account says
 * which ones it lacks, and those go through the normal archive outbox.
 */
export const ARCHIVE_BACKFILL_QUERY_SIZE = 500;
/** A run stays below the outbox's disk budget; the next sync carries on. */
export const ARCHIVE_BACKFILL_MAX_BYTES_PER_RUN = 64 * 1024 * 1024;

const missingResponseSchema = z.object({
  missing: z.array(z.object({ id: z.string(), url: z.string() })),
});

export type ArchiveBackfillDependencies = {
  cachedItemIds: () => Promise<string[]>;
  queuedItemIds: () => Promise<string[]>;
  getConnection: () => Promise<{ token: string; apiBase: string }>;
  read: (itemId: string) => Promise<Blob | null>;
  enqueue: (itemId: string, sourceUrl: string, body: Blob) => Promise<void>;
  maxFileBytes: number;
  fetcher?: typeof fetch;
};

export type ArchiveBackfillResult = { checked: number; queued: number };

export const queueMissingArchives = async (
  dependencies: ArchiveBackfillDependencies,
): Promise<ArchiveBackfillResult> => {
  const result: ArchiveBackfillResult = { checked: 0, queued: 0 };
  const { token, apiBase } = await dependencies.getConnection();
  if (!token) return result;
  const queued = new Set(await dependencies.queuedItemIds());
  const candidates = (await dependencies.cachedItemIds()).filter((id) => !queued.has(id));
  const fetcher = dependencies.fetcher ?? fetch;
  let bytes = 0;
  for (let start = 0; start < candidates.length; start += ARCHIVE_BACKFILL_QUERY_SIZE) {
    const itemIds = candidates.slice(start, start + ARCHIVE_BACKFILL_QUERY_SIZE);
    const response = await fetcher(`${apiBase}/v1/archives/missing`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ itemIds }),
      credentials: "omit",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return result;
    }
    const { missing } = missingResponseSchema.parse(await response.json());
    result.checked += itemIds.length;
    for (const { id, url } of missing) {
      const body = await dependencies.read(id);
      if (!body || body.size < 20 || body.size > dependencies.maxFileBytes) continue;
      if (bytes + body.size > ARCHIVE_BACKFILL_MAX_BYTES_PER_RUN) return result;
      await dependencies.enqueue(id, url, body);
      bytes += body.size;
      result.queued += 1;
    }
  }
  return result;
};
