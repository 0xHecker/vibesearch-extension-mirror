import * as React from "react";
import { CheckCircle2, CloudOff, ExternalLink, Loader2, LogOut, RefreshCw, TriangleAlert } from "lucide-react";
import { callCloudAuth, useCloudSyncStatus } from "@components/cloud-sync/use-cloud-sync-status";
import { invalidateItemCloudSyncState } from "@components/TabGroups/use-item-cloud-sync-state";
import { Button } from "@src/components/ui/button";
import { cn } from "@src/lib/utils";
import type { CloudAuthStatus } from "@src/services/cloud-auth";
import { webLibraryUrl } from "@src/services/cloud-config";
import { CLOUD_SYNC_ACTIVITY_KEY, type CloudSyncStatus } from "@src/services/cloud-sync-status";
import { showErrorToast, showSuccessToast } from "@src/utils/toast-feedback";
import { GoogleIcon } from "../BrandIcons";
import { SectionHeading, SettingGroup, SettingRow, SettingSwitch } from "../SettingsPrimitives";
import { BillingPanel } from "./BillingPanel";
import { ImportStatusPanel } from "./ImportStatusPanel";

type RuntimeResponse<T> = { success?: boolean; payload?: T; error?: string };

/** Read, or set then read, whether this device accepts incoming rows. */
const callPullPreference = async (enabled?: boolean): Promise<boolean> => {
  const response = await chrome.runtime.sendMessage({
    service: "cloudSync",
    type: "pullPreference",
    target: "offscreen",
    payload: enabled === undefined ? {} : { enabled },
  }) as RuntimeResponse<{ enabled?: boolean }>;
  if (!response?.success) throw new Error(response?.error || "Could not read that setting.");
  return response.payload?.enabled === true;
};

const CARD_TONE: Partial<Record<CloudSyncStatus["tone"], string>> = {
  warning: "border-foreground-warning/30",
  danger: "border-foreground-danger/30",
};

function StatusIcon({ status }: { status: CloudSyncStatus }) {
  if (status.kind === "syncing" || status.kind === "checking") {
    return <Loader2 className="size-5 animate-spin text-accent-secondary" />;
  }
  if (status.tone === "positive") return <CheckCircle2 className="size-5 text-foreground-positive" />;
  if (status.tone === "warning") return <TriangleAlert className="size-5 text-foreground-warning" />;
  if (status.tone === "danger") return <TriangleAlert className="size-5 text-foreground-danger" />;
  if (status.kind === "offline" || status.kind === "signed-out") return <CloudOff className="size-5 text-foreground-tertiary" />;
  return <RefreshCw className="size-5 text-foreground-tertiary" />;
}

function ProgressBar({ status }: { status: CloudSyncStatus }) {
  if (status.kind !== "syncing") return null;
  const percent = status.progress === null ? null : Math.round(status.progress * 100);
  return (
    <div
      role="progressbar"
      aria-label="Sync progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      className="mt-3 h-1.5 overflow-hidden rounded-full bg-background-page-secondary"
    >
      <div
        className={cn("h-full rounded-full bg-accent transition-[width] duration-500", percent === null && "w-1/3 animate-pulse")}
        style={percent === null ? undefined : { width: `${Math.max(percent, 3)}%` }}
      />
    </div>
  );
}

/** Sign-in, whether the library is backed up, and the plan that pays for it. */
export function AccountSection() {
  const { status, account, setAccount } = useCloudSyncStatus({ refreshAuth: true });
  const [busy, setBusy] = React.useState(false);
  const [syncRequested, setSyncRequested] = React.useState(false);
  const [pullEnabled, setPullEnabled] = React.useState<boolean | null>(null);

  const signedIn = account?.connected === true;
  const offline = status.kind === "offline";

  React.useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void callPullPreference()
      .then((enabled) => active && setPullEnabled(enabled))
      .catch(() => active && setPullEnabled(false));
    return () => {
      active = false;
    };
  }, [signedIn]);

  const connect = async () => {
    setBusy(true);
    try {
      setAccount(await callCloudAuth<CloudAuthStatus>("connect"));
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      // The chooser being dismissed is a normal outcome, not a failure.
      showErrorToast(
        /cancel|popup|closed|user-cancelled/i.test(detail)
          ? "Sign-in was cancelled. Nothing changed."
          : detail || "Could not sign in.",
      );
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      setAccount(await callCloudAuth<CloudAuthStatus>("disconnect"));
      await chrome.storage.local.remove(CLOUD_SYNC_ACTIVITY_KEY);
      showSuccessToast("Signed out. Your library stays in this browser, and your backup stays in your account.");
    } catch (cause) {
      showErrorToast(cause instanceof Error ? cause.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setSyncRequested(true);
    try {
      const response = await chrome.runtime.sendMessage({
        target: "background",
        type: "CLOUD_SYNC_NOW",
      }) as RuntimeResponse<unknown>;
      if (!response?.success) throw new Error(response?.error || "Cloud sync failed.");
      // Backup state changed for potentially every card.
      invalidateItemCloudSyncState();
    } catch (cause) {
      showErrorToast(cause instanceof Error ? cause.message : "Could not sync your library.");
    } finally {
      setSyncRequested(false);
    }
  };

  const toggleIncoming = async (next: boolean) => {
    setPullEnabled(next);
    try {
      const enabled = await callPullPreference(next);
      setPullEnabled(enabled);
      if (enabled) void chrome.runtime.sendMessage({ target: "background", type: "CLOUD_SYNC_QUEUED" });
    } catch (cause) {
      setPullEnabled(!next);
      showErrorToast(cause instanceof Error ? cause.message : "Could not change that setting.");
    }
  };

  const syncing = syncRequested || status.kind === "syncing";

  return (
    <div>
      <SectionHeading
        title="Account & sync"
        description={
          signedIn
            ? "Your saves and page snapshots upload from this browser to your web library. Changes made in the web app don't come back here."
            : "Your library lives in this browser. Sign in to back it up, along with your page snapshots, and see it in the web app."
        }
      />

      {!signedIn && (
        <div className={cn("mt-4 rounded-xl border border-border-neutral-faded p-5", CARD_TONE[status.tone])}>
          <div className="flex items-start gap-3">
            <div className="mt-0.5 shrink-0"><StatusIcon status={status} /></div>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-foreground-neutral">{status.headline}</div>
              {status.detail && <p className="mt-0.5 text-[13px] leading-relaxed text-foreground-secondary">{status.detail}</p>}
              <Button
                type="button"
                className="mt-4"
                onClick={() => void connect()}
                disabled={busy || status.kind === "checking" || !navigator.onLine}
                static={busy}
                title={navigator.onLine ? undefined : "You're offline. Reconnect to sign in."}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <span className="grid size-5 place-items-center rounded-full bg-white">
                    <GoogleIcon className="size-3.5" />
                  </span>
                )}
                {status.kind === "expired" ? "Sign in again with Google" : "Continue with Google"}
              </Button>
              {account?.user?.email && status.kind === "expired" && (
                <p className="mt-2 text-xs text-foreground-tertiary">Last signed in as {account.user.email}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {signedIn && (
        <>
          <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-border-neutral-faded px-4 py-3">
            <div className="min-w-0">
              <div className="text-xs text-foreground-tertiary">Signed in as</div>
              <div className="truncate text-[14px] font-medium text-foreground-neutral">
                {account?.user?.email || account?.user?.name || "Your account"}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void disconnect()}
              disabled={busy || syncing}
              className="shrink-0 text-foreground-secondary hover:text-foreground-danger"
              title="Uploads stop. Your library stays in this browser, and nothing already backed up is deleted."
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
              Sign out
            </Button>
          </div>

          <div
            aria-live="polite"
            className={cn("mt-3 rounded-xl border border-border-neutral-faded p-4", CARD_TONE[status.tone])}
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 shrink-0"><StatusIcon status={status} /></div>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-foreground-neutral">{status.headline}</div>
                {status.detail && <p className="mt-0.5 text-[13px] leading-relaxed text-foreground-secondary">{status.detail}</p>}
                <ProgressBar status={status} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 pl-8">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void syncNow()}
                disabled={syncing || offline}
                static={syncing}
              >
                {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                {syncing ? "Syncing…" : status.kind === "error" ? "Try again" : "Sync now"}
              </Button>
              <Button type="button" variant="ghost" size="sm" asChild>
                <a href={webLibraryUrl()} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-4" />
                  Open web library
                </a>
              </Button>
            </div>
          </div>

          <SettingGroup label="Sync options">
            <SettingRow
              title="Also bring in saves from my other browsers"
              description="Saves always go up to your web library. Turn this on to also add what Vibesearch saved in your other browsers. Items you create in the web app stay there, and nothing here is changed or removed."
            >
              <SettingSwitch
                checked={pullEnabled === true}
                onCheckedChange={(next) => void toggleIncoming(next)}
                disabled={pullEnabled === null}
                label="Also bring in saves from my other browsers"
              />
            </SettingRow>
          </SettingGroup>

          <BillingPanel />
          <ImportStatusPanel />
        </>
      )}
    </div>
  );
}
