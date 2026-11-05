import { z } from "zod";

/**
 * What is happening to everything imported or saved, on this device and in the
 * cloud. The cloud half and its sentences mirror `packages/schemas/src/import-status.ts`
 * in the main repo, so an account reads the same in the extension and on the web.
 */

const aiBacklogSchema = z.object({ items: z.number(), credits: z.number() });

export const importStatusSchema = z.object({
  reading: z.object({
    total: z.number(),
    running: z.number(),
    waiting: z.number(),
    imported: z.number(),
  }),
  retrying: z.number(),
  failed: z.number(),
  overnight: z.object({
    on: z.boolean(),
    queued: z.number(),
    credits: z.number(),
    opensAt: z.number().nullable(),
    open: z.boolean(),
  }),
  withoutAi: z.object({ noCredits: aiBacklogSchema, autoOff: aiBacklogSchema }),
  now: z.number(),
}).passthrough();
export type ImportStatus = z.infer<typeof importStatusSchema>;

export type ImportStatusLine = {
  key: string;
  title: string;
  detail: string;
  tone: "neutral" | "warning";
};

const figure = (value: number): string => value.toLocaleString("en-US");

const count = (value: number, noun: string): string =>
  `${figure(value)} ${value === 1 ? noun : `${noun}s`}`;

const HOUR = 3_600_000;

const untilWindow = (opensAt: number, now: number): string => {
  const hours = Math.round((opensAt - now) / HOUR);
  return hours < 1 ? "Starts within the hour" : `Starts in about ${count(hours, "hour")}`;
};

/** The cloud's half: reading, overnight, without AI, and given up on. */
export function importStatusLines(status: ImportStatus): ImportStatusLine[] {
  const lines: ImportStatusLine[] = [];
  const { reading, overnight, withoutAi } = status;
  if (reading.total > 0) {
    const parts = [
      reading.imported > 0 ? `${figure(reading.imported)} from imports.` : "",
      status.retrying > 0 ? `${count(status.retrying, "save")} being tried again.` : "",
      "Search and tags improve as each one finishes, and this carries on with the browser closed.",
    ].filter(Boolean);
    lines.push({ key: "reading", title: `Reading ${count(reading.total, "save")}`, detail: parts.join(" "), tone: "neutral" });
  } else if (status.retrying > 0) {
    lines.push({
      key: "reading",
      title: `Trying ${count(status.retrying, "save")} again`,
      detail: "These didn't finish the first time. The next try happens on its own.",
      tone: "neutral",
    });
  }
  if (overnight.queued > 0) {
    const credits = `About ${count(overnight.credits, "credit")} at the overnight price.`;
    lines.push({
      key: "overnight",
      title: `${count(overnight.queued, "import")} waiting for tonight`,
      detail: overnight.open || overnight.opensAt === null
        ? `Running now, until 6 am in your time zone. ${credits}`
        : `${untilWindow(overnight.opensAt, status.now)}, at midnight in your time zone. ${credits}`,
      tone: "neutral",
    });
  }
  const skipped = withoutAi.noCredits.items + withoutAi.autoOff.items;
  if (skipped > 0) {
    const reason = withoutAi.noCredits.items === 0
      ? `Automatic AI was off when ${skipped === 1 ? "it" : "they"} arrived.`
      : withoutAi.autoOff.items === 0
        ? `There weren't enough credits when ${skipped === 1 ? "it" : "they"} arrived.`
        : `${figure(withoutAi.noCredits.items)} ran out of credits, and ${figure(withoutAi.autoOff.items)} arrived with automatic AI off.`;
    lines.push({
      key: "without-ai",
      title: `${count(skipped, "save")} stored without AI`,
      detail: `${reason} ${skipped === 1 ? "It is searchable by its text. Reading it" : "They are searchable by their text. Reading them"} needs about ${count(withoutAi.noCredits.credits + withoutAi.autoOff.credits, "credit")}.`,
      tone: "warning",
    });
  }
  if (status.failed > 0) {
    lines.push({
      key: "failed",
      title: `${count(status.failed, "save")} couldn't be read`,
      detail: status.failed === 1 ? "It is still saved and searchable by its text." : "They are still saved and searchable by their text.",
      tone: "warning",
    });
  }
  return lines;
}

export const importStatusIsBusy = (status: ImportStatus): boolean =>
  status.reading.total > 0 || status.retrying > 0 || (status.overnight.queued > 0 && status.overnight.open);

export type LocalProcessRow = {
  id?: unknown;
  label?: unknown;
  state?: unknown;
  detail?: unknown;
  updatedAt?: unknown;
};

/** A row older than this was left behind by a worker that stopped, not one still working. */
export const LOCAL_ROW_FRESH_MS = 10 * 60_000;

/** Not imports: a search in progress reports through the same feed. */
const NOT_IMPORTS = new Set(["search-query"]);

/** This device's half: anything running here right now, such as a connector or a page import. */
export function localImportLines(rows: readonly LocalProcessRow[], now: number): ImportStatusLine[] {
  const lines: ImportStatusLine[] = [];
  for (const row of rows) {
    if (row.state !== "processing" || typeof row.id !== "string" || NOT_IMPORTS.has(row.id)) continue;
    if (typeof row.updatedAt === "number" && now - row.updatedAt > LOCAL_ROW_FRESH_MS) continue;
    lines.push({
      key: `local:${row.id}`,
      title: typeof row.label === "string" && row.label ? row.label : "Importing",
      detail: typeof row.detail === "string" ? row.detail : "",
      tone: "neutral",
    });
  }
  return lines;
}
