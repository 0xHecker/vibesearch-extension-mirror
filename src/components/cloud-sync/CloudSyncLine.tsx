import { ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@src/lib/utils";
import { CLOUD_SYNC_DOT } from "./CloudSyncChip";
import { useCloudSyncStatus } from "./use-cloud-sync-status";

/** The popup's account and sync status. Opens the full details in the app. */
export function CloudSyncLine() {
  const { status } = useCloudSyncStatus();
  if (status.kind === "checking") return null;
  return (
    <button
      type="button"
      onClick={() => {
        void chrome.tabs.create({
          url: chrome.runtime.getURL("src/pages/search/index.html?settings=account"),
        });
      }}
      title={status.detail}
      className="mb-2 flex w-full items-center gap-2 rounded-lg border border-border-neutral-faded bg-background-neutral px-3 py-1.5 text-left text-xs font-medium text-foreground-secondary outline-none transition-colors hover:text-foreground-neutral focus-visible:ring-2 focus-visible:ring-border-neutral/60"
    >
      {status.kind === "syncing" ? (
        <Loader2 className="size-3 shrink-0 animate-spin text-accent-secondary" />
      ) : (
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", CLOUD_SYNC_DOT[status.tone])} />
      )}
      <span className="min-w-0 flex-1 truncate">{status.chip}</span>
      <ChevronRight className="size-3.5 shrink-0 text-foreground-tertiary" />
    </button>
  );
}
