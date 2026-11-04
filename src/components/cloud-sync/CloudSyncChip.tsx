import { Loader2 } from "lucide-react";
import { cn } from "@src/lib/utils";
import type { CloudSyncTone } from "@src/services/cloud-sync-status";
import { useCloudSyncStatus } from "./use-cloud-sync-status";

export const CLOUD_SYNC_DOT: Record<CloudSyncTone, string> = {
  neutral: "bg-foreground-tertiary",
  active: "bg-accent-secondary",
  positive: "bg-background-positive",
  warning: "bg-foreground-warning",
  danger: "bg-background-danger",
};

/** Answers "is my library backed up?" on the main page, and opens the details. */
export function CloudSyncChip({ onOpen }: { onOpen: () => void }) {
  const { status } = useCloudSyncStatus();
  if (status.kind === "checking") return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={[status.headline, status.detail].filter(Boolean).join(". ")}
      className="inline-flex h-7 items-center gap-2 rounded-full border border-border-neutral-faded px-2.5 text-[11px] font-medium text-foreground-secondary outline-none transition-colors hover:bg-background-neutral-faded hover:text-foreground-neutral focus-visible:ring-2 focus-visible:ring-border-neutral/60"
    >
      {status.kind === "syncing" ? (
        <Loader2 className="size-3 animate-spin text-accent-secondary" />
      ) : (
        <span className={cn("h-1.5 w-1.5 rounded-full", CLOUD_SYNC_DOT[status.tone])} />
      )}
      {status.chip}
    </button>
  );
}
