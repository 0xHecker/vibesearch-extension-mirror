import { expect, test } from "bun:test";
import {
  ARCHIVE_BACKFILL_MAX_BYTES_PER_RUN,
  ARCHIVE_BACKFILL_QUERY_SIZE,
  queueMissingArchives,
  type ArchiveBackfillDependencies,
} from "@src/services/archive-cloud-backfill";

const page = "<html><body>a saved page</body></html>";
const harness = (overrides: Partial<ArchiveBackfillDependencies> & { missing?: (ids: string[]) => string[] } = {}) => {
  const enqueued: Array<{ id: string; url: string; size: number }> = [];
  const queries: string[][] = [];
  const dependencies: ArchiveBackfillDependencies = {
    cachedItemIds: async () => ["a", "b", "c"],
    queuedItemIds: async () => [],
    getConnection: async () => ({ token: "token", apiBase: "https://api.example" }),
    read: async () => new Blob([page]),
    enqueue: async (id, url, body) => { enqueued.push({ id, url, size: body.size }); },
    maxFileBytes: 1024,
    fetcher: (async (_url: string, init: RequestInit) => {
      const { itemIds } = JSON.parse(String(init.body)) as { itemIds: string[] };
      queries.push(itemIds);
      const missing = (overrides.missing ?? ((ids) => ids))(itemIds);
      return Response.json({ missing: missing.map((id) => ({ id, url: `https://example.com/${id}` })) });
    }) as typeof fetch,
    ...overrides,
  };
  return { dependencies, enqueued, queries };
};

test("only snapshots the account lacks are queued, each with its item's address", async () => {
  const { dependencies, enqueued } = harness({ missing: () => ["b"] });
  expect(await queueMissingArchives(dependencies)).toEqual({ checked: 3, queued: 1 });
  expect(enqueued).toEqual([{ id: "b", url: "https://example.com/b", size: new Blob([page]).size }]);
});

test("nothing is asked or queued without a signed-in account", async () => {
  const { dependencies, queries, enqueued } = harness({
    getConnection: async () => ({ token: "", apiBase: "https://api.example" }),
  });
  expect(await queueMissingArchives(dependencies)).toEqual({ checked: 0, queued: 0 });
  expect(queries).toEqual([]);
  expect(enqueued).toEqual([]);
});

test("a snapshot already waiting to upload is not asked about", async () => {
  const { dependencies, queries } = harness({ queuedItemIds: async () => ["a"] });
  await queueMissingArchives(dependencies);
  expect(queries).toEqual([["b", "c"]]);
});

test("a large library is asked about in pages", async () => {
  const ids = Array.from({ length: ARCHIVE_BACKFILL_QUERY_SIZE + 3 }, (_, index) => `item-${index}`);
  const { dependencies, queries } = harness({ cachedItemIds: async () => ids, missing: () => [] });
  expect(await queueMissingArchives(dependencies)).toEqual({ checked: ids.length, queued: 0 });
  expect(queries.map((query) => query.length)).toEqual([ARCHIVE_BACKFILL_QUERY_SIZE, 3]);
});

test("files that are gone or too large are skipped, and a run stops at its byte budget", async () => {
  const skipped = harness({
    read: async (id) => (id === "a" ? null : id === "b" ? new Blob(["x".repeat(2048)]) : new Blob([page])),
  });
  expect(await queueMissingArchives(skipped.dependencies)).toEqual({ checked: 3, queued: 1 });
  expect(skipped.enqueued.map((entry) => entry.id)).toEqual(["c"]);

  const size = Math.ceil(ARCHIVE_BACKFILL_MAX_BYTES_PER_RUN / 2) + 1;
  const budget = harness({ maxFileBytes: size, read: async () => new Blob([new Uint8Array(size)]) });
  expect((await queueMissingArchives(budget.dependencies)).queued).toBe(1);
});

test("a refused check queues nothing", async () => {
  const { dependencies, enqueued } = harness({
    fetcher: (async () => new Response("no", { status: 503 })) as unknown as typeof fetch,
  });
  expect(await queueMissingArchives(dependencies)).toEqual({ checked: 0, queued: 0 });
  expect(enqueued).toEqual([]);
});
