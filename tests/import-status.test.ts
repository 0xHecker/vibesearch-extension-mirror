import { describe, expect, test } from "bun:test";
import {
  importStatusIsBusy,
  importStatusLines,
  importStatusSchema,
  localImportLines,
  LOCAL_ROW_FRESH_MS,
  type ImportStatus,
} from "../src/services/import-status";

const NOW = Date.UTC(2026, 10, 3, 12);

const status = (patch: Partial<ImportStatus> = {}): ImportStatus => ({
  reading: { total: 0, running: 0, waiting: 0, imported: 0 },
  retrying: 0,
  failed: 0,
  overnight: { on: false, queued: 0, credits: 0, opensAt: null, open: false },
  withoutAi: { noCredits: { items: 0, credits: 0 }, autoOff: { items: 0, credits: 0 } },
  now: NOW,
  ...patch,
});

describe("the cloud's half", () => {
  test("an idle account has nothing to say", () => {
    expect(importStatusLines(status())).toEqual([]);
    expect(importStatusIsBusy(status())).toBe(false);
  });

  test("reading counts imports among the rest", () => {
    const value = status({ reading: { total: 12, running: 2, waiting: 10, imported: 9 } });
    const [line] = importStatusLines(value);
    expect(line?.title).toBe("Reading 12 saves");
    expect(line?.detail).toContain("9 from imports.");
    expect(importStatusIsBusy(value)).toBe(true);
  });

  test("overnight says when it starts and what it costs", () => {
    const value = status({ overnight: { on: true, queued: 40, credits: 20, opensAt: NOW + 12 * 3_600_000, open: false } });
    const [line] = importStatusLines(value);
    expect(line?.title).toBe("40 imports waiting for tonight");
    expect(line?.detail).toBe("Starts in about 12 hours, at midnight in your time zone. About 20 credits at the overnight price.");
    expect(importStatusIsBusy(value)).toBe(false);
  });

  test("overnight says when it is running", () => {
    const value = status({ overnight: { on: true, queued: 1, credits: 1, opensAt: NOW, open: true } });
    expect(importStatusLines(value)[0]?.detail).toStartWith("Running now");
    expect(importStatusIsBusy(value)).toBe(true);
  });

  test("says why saves went without AI", () => {
    const [line] = importStatusLines(status({
      withoutAi: { noCredits: { items: 1, credits: 2 }, autoOff: { items: 2, credits: 3 } },
    }));
    expect(line?.title).toBe("3 saves stored without AI");
    expect(line?.detail).toContain("1 ran out of credits, and 2 arrived with automatic AI off.");
  });

  test("a newer server can add fields", () => {
    expect(importStatusSchema.parse({ ...status(), somethingNew: 1 }).reading.total).toBe(0);
  });
});

describe("this device's half", () => {
  test("shows what is running, with its own words", () => {
    expect(localImportLines([
      { id: "connector-x-1", label: "X bookmarks", state: "processing", detail: "Fetched 40 of 200", updatedAt: NOW },
    ], NOW)).toEqual([
      { key: "local:connector-x-1", title: "X bookmarks", detail: "Fetched 40 of 200", tone: "neutral" },
    ]);
  });

  test("leaves out finished rows, searches, and rows left behind by a stopped worker", () => {
    expect(localImportLines([
      { id: "a", state: "success", updatedAt: NOW },
      { id: "b", state: "error", updatedAt: NOW },
      { id: "search-query", state: "processing", updatedAt: NOW },
      { id: "stale", state: "processing", updatedAt: NOW - LOCAL_ROW_FRESH_MS - 1 },
      { state: "processing" },
    ], NOW)).toEqual([]);
  });

  test("copes with a row that has no label", () => {
    expect(localImportLines([{ id: "x", state: "processing" }], NOW)[0]).toMatchObject({ title: "Importing", detail: "" });
  });
});
