import { Button } from "@src/components/ui/button";
import { useCloudSyncStatus } from "./use-cloud-sync-status";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);

/** Shown when nothing is here to find, instead of telling a new user their search failed. */
export function NothingSavedYet({
  onOpenAccount,
  onImportBookmarks,
}: {
  onOpenAccount: () => void;
  onImportBookmarks: () => void;
}) {
  const { status } = useCloudSyncStatus();
  const signedOut = status.kind === "signed-out" || status.kind === "expired";
  return (
    <div className="w-full max-w-5xl mx-auto mt-10 rounded-xl border border-border-neutral-faded bg-background-neutral px-6 py-10 text-center">
      <p className="text-base font-semibold text-foreground-neutral">Nothing saved here yet</p>
      <p className="mt-1 text-sm text-foreground-secondary">
        Click the Vibesearch icon in your toolbar on any page, or press {isMac ? "⌘" : "Ctrl"}+Shift+S to save it.
      </p>
      <div className="mt-4 flex justify-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onImportBookmarks}>
          Import browser bookmarks
        </Button>
        {signedOut && (
          <Button type="button" variant="outline" size="sm" onClick={onOpenAccount}>
            {status.kind === "expired" ? "Reconnect your account" : "Sign in to back up"}
          </Button>
        )}
      </div>
    </div>
  );
}
