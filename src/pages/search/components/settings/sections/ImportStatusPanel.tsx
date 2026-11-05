import * as React from "react";
import {
  importStatusIsBusy,
  importStatusLines,
  importStatusSchema,
  localImportLines,
  type ImportStatus,
  type LocalProcessRow,
} from "@src/services/import-status";
import { SettingGroup, SettingRow } from "../SettingsPrimitives";

const BUSY_POLL_MS = 5_000;
const IDLE_POLL_MS = 60_000;

const readCloudStatus = async (): Promise<ImportStatus | null> => {
  const response = await chrome.runtime.sendMessage({
    service: "cloudBilling",
    type: "imports",
    target: "offscreen",
  }) as { success?: boolean; payload?: unknown };
  if (!response?.success) return null;
  const parsed = importStatusSchema.safeParse(response.payload);
  return parsed.success ? parsed.data : null;
};

/** Connector and page imports running on this device, including ones started before this opened. */
const useLocalRows = (): LocalProcessRow[] => {
  const [rows, setRows] = React.useState<Record<string, LocalProcessRow>>({});
  React.useEffect(() => {
    const upsert = (row: LocalProcessRow) => {
      if (typeof row.id !== "string") return;
      const id = row.id;
      setRows((current) => ({ ...current, [id]: row }));
    };
    void (chrome.runtime.sendMessage({
      target: "background",
      type: "IMPORT_GET_PROCESS_STATUSES",
      payload: { max: 20 },
    }) as Promise<{ payload?: LocalProcessRow[] } | undefined>)
      .then((response) => {
        if (Array.isArray(response?.payload)) response.payload.forEach(upsert);
      })
      .catch(() => undefined);
    const listener = (message: unknown) => {
      const row = message as { type?: string; payload?: LocalProcessRow } | null;
      if (row?.type === "PROCESS_STATUS" && row.payload) upsert(row.payload);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);
  return Object.values(rows);
};

/**
 * Everything on its way in: what this device is importing, what the cloud is
 * reading, what waits for tonight, and what went without AI. An idle account
 * gets one quiet line. Saves stored without AI are acted on in the panel above.
 */
export function ImportStatusPanel() {
  const localRows = useLocalRows();
  const [cloud, setCloud] = React.useState<ImportStatus | null>(null);

  React.useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const tick = async () => {
      const next = await readCloudStatus().catch(() => null);
      if (!active) return;
      setCloud(next);
      timer = window.setTimeout(() => void tick(), next && importStatusIsBusy(next) ? BUSY_POLL_MS : IDLE_POLL_MS);
    };
    void tick();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const lines = [
    ...localImportLines(localRows, Date.now()),
    ...(cloud ? importStatusLines(cloud).filter((line) => line.key !== "without-ai") : []),
  ];

  return (
    <SettingGroup label="Imports">
      {lines.length === 0
        ? <SettingRow title="Nothing in progress" description="New imports and what the cloud is reading show here." />
        : lines.map((line) => <SettingRow key={line.key} title={line.title} description={line.detail} />)}
    </SettingGroup>
  );
}
