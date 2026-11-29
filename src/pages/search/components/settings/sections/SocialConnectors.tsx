import * as React from "react";
import { AtSign, Camera, Loader2, MessageCircle, Plug, Plus, RefreshCw, Unplug, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@src/components/ui/button";
import { showErrorToast, showSuccessToast } from "@src/utils/toast-feedback";
import { SettingRow, StatusBadge } from "../SettingsPrimitives";

type Platform = "x" | "reddit" | "instagram";
type AiProcessing = "vibesearch" | "agent";

const AI_CHOICES: { value: AiProcessing; label: string; detail: string }[] = [
  { value: "vibesearch", label: "VibeSearch AI", detail: "We summarize, tag and read images for you." },
  { value: "agent", label: "My own AI agent", detail: "Saves are kept as they are; your agent summarizes and tags them through MCP." },
];

/** Two-way choice of who processes an account's saves. */
function AiProcessingChoice({ value, onChange, disabled }: { value: AiProcessing; onChange: (value: AiProcessing) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Who processes these saves" className="inline-flex rounded-lg border border-border-neutral-faded p-0.5">
      {AI_CHOICES.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          aria-checked={value === choice.value}
          title={choice.detail}
          disabled={disabled}
          onClick={() => onChange(choice.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${value === choice.value ? "bg-foreground-neutral text-background-neutral" : "text-foreground-secondary hover:text-foreground-neutral"}`}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

interface ConnectorStateView {
  platform: Platform;
  accountId: string;
  handle: string;
  displayName?: string;
  connected: boolean;
  autoSync: boolean;
  aiProcessing?: AiProcessing;
  lastSyncAt?: number;
  lastError?: string;
  itemCount: number;
}

const PLATFORMS: { platform: Platform; label: string; icon: LucideIcon; hint: string }[] = [
  { platform: "x", label: "X (Twitter)", icon: AtSign, hint: "Bring in your bookmarks." },
  { platform: "reddit", label: "Reddit", icon: MessageCircle, hint: "Bring in your saved posts and comments." },
  { platform: "instagram", label: "Instagram", icon: Camera, hint: "Bring in your saved posts." },
];

const bg = <T,>(type: string, payload?: Record<string, unknown>): Promise<T> =>
  chrome.runtime.sendMessage({ target: "background", type, payload }) as Promise<T>;

const relativeTime = (ts?: number): string => {
  if (!ts) return "not yet";
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

/** The tile beside every connector's name, so the rows line up. */
export function ConnectorIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-background-page-secondary text-foreground-secondary">
      {children}
    </span>
  );
}

const syncingPlatformOf = (id: unknown): Platform | null => {
  const match = typeof id === "string" ? /^connector-(x|reddit|instagram)-/.exec(id) : null;
  return match ? (match[1] as Platform) : null;
};

type ProcessRow = { id?: unknown; state?: unknown; detail?: unknown };

export function SocialConnectors() {
  const [connectors, setConnectors] = React.useState<ConnectorStateView[]>([]);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<Partial<Record<Platform, string>>>({});
  // Connecting asks first who should process the account's saves.
  const [choosing, setChoosing] = React.useState<Platform | null>(null);
  const [choice, setChoice] = React.useState<AiProcessing>("vibesearch");

  const refresh = React.useCallback(async () => {
    try {
      const list = await bg<{ connectors: ConnectorStateView[] }>("CONNECTOR_LIST");
      setConnectors(Array.isArray(list?.connectors) ? list.connectors : []);
    } catch {
      /* background not ready */
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  // The background reports each step of a sync, including one started before this opened.
  React.useEffect(() => {
    const apply = (row: ProcessRow) => {
      const platform = syncingPlatformOf(row.id);
      if (!platform) return;
      if (row.state === "processing") {
        const detail = typeof row.detail === "string" ? row.detail : "Syncing…";
        setProgress((current) => ({ ...current, [platform]: detail }));
        return;
      }
      setProgress((current) => {
        const next = { ...current };
        delete next[platform];
        return next;
      });
      void refresh();
    };
    void bg<{ success?: boolean; payload?: ProcessRow[] }>("IMPORT_GET_PROCESS_STATUSES", { max: 20 })
      .then((response) => {
        if (Array.isArray(response?.payload)) {
          response.payload.filter((row) => row.state === "processing").forEach(apply);
        }
      })
      .catch(() => undefined);
    const listener = (message: unknown) => {
      const row = message as { type?: string; payload?: ProcessRow } | null;
      if (row?.type === "PROCESS_STATUS" && row.payload) apply(row.payload);
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [refresh]);

  const accountsFor = (platform: Platform) => connectors.filter((c) => c.platform === platform);

  const runSync = async (platform: Platform, accountId: string) => {
    setProgress((current) => ({ ...current, [platform]: "Starting…" }));
    try {
      await bg("RUN_CONNECTOR_SYNC", { source: platform, accountId });
    } finally {
      setProgress((current) => {
        const next = { ...current };
        delete next[platform];
        return next;
      });
      await refresh();
    }
  };

  const cancelSync = (platform: Platform) => {
    void bg("CANCEL_CONNECTOR_SYNC", { source: platform });
    showSuccessToast("Stopping sync…");
  };

  const changeAiProcessing = async (c: ConnectorStateView, aiProcessing: AiProcessing) => {
    if ((c.aiProcessing ?? "vibesearch") === aiProcessing) return;
    setBusy(`ai:${c.platform}:${c.accountId}`);
    try {
      const res = await bg<{ ok: boolean }>("CONNECTOR_SET_AI_PROCESSING", { platform: c.platform, accountId: c.accountId, aiProcessing });
      if (res?.ok) {
        showSuccessToast(aiProcessing === "agent"
          ? "New saves from this account are left for your own agent."
          : "New saves from this account are processed by VibeSearch AI.");
      } else showErrorToast("Couldn't change that. Try again.");
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const connect = async (platform: Platform, aiProcessing?: AiProcessing) => {
    setChoosing(null);
    setBusy(`connect:${platform}`);
    let connectedAccountId = "";
    try {
      const res = await bg<{ ok: boolean; state?: ConnectorStateView; error?: string }>("CONNECTOR_CONNECT", { platform, ...(aiProcessing ? { aiProcessing } : {}) });
      if (res?.ok && res.state) {
        connectedAccountId = res.state.accountId;
      } else {
        showErrorToast(res?.error || `Couldn't connect ${platform}.`);
      }
      await refresh();
    } finally {
      setBusy(null);
    }
    if (connectedAccountId) await runSync(platform, connectedAccountId);
  };

  const disconnect = async (c: ConnectorStateView) => {
    setBusy(`disconnect:${c.platform}:${c.accountId}`);
    try {
      await bg("CONNECTOR_DISCONNECT", { platform: c.platform, accountId: c.accountId });
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const statusLine = (c: ConnectorStateView): string => {
    if (!c.connected) return c.lastError || "Disconnected. Reconnect to keep bringing in new saves.";
    const summary = `${c.itemCount.toLocaleString()} saved · updated ${relativeTime(c.lastSyncAt)}`;
    return c.lastError ? `${summary}. ${c.lastError}` : summary;
  };

  return (
    <>
      {PLATFORMS.map(({ platform, label, icon: Icon, hint }) => {
        const accounts = accountsFor(platform);
        const connecting = busy === `connect:${platform}`;
        const syncing = progress[platform];
        return (
          <React.Fragment key={platform}>
            {accounts.length === 0 ? (
              <SettingRow
                title={
                  <span className="flex items-center gap-2">
                    <ConnectorIcon><Icon className="size-4" /></ConnectorIcon>
                    {label}
                  </span>
                }
                description={syncing ?? hint}
              >
                <StatusBadge tone="neutral">{syncing ? "Syncing…" : "Not connected"}</StatusBadge>
                <Button type="button" variant="outline" size="sm" onClick={() => { setChoice("vibesearch"); setChoosing(platform); }} disabled={connecting} static={connecting}>
                  {connecting ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
                  Connect
                </Button>
              </SettingRow>
            ) : (
              accounts.map((c, i) => {
                const disconnecting = busy === `disconnect:${c.platform}:${c.accountId}`;
                return (
                  <SettingRow
                    key={c.accountId}
                    title={
                      <span className="flex items-center gap-2">
                        <ConnectorIcon><Icon className="size-4" /></ConnectorIcon>
                        <span className="flex items-center gap-1.5">
                          {i === 0 ? label : ""}
                          {!c.handle.startsWith("id:") && (
                            <span className="text-xs font-normal text-foreground-secondary">@{c.handle}</span>
                          )}
                        </span>
                      </span>
                    }
                    description={syncing ?? statusLine(c)}
                  >
                    {syncing ? (
                      <>
                        <StatusBadge tone="neutral">Syncing…</StatusBadge>
                        <Button type="button" variant="ghost" size="sm" onClick={() => cancelSync(platform)} className="text-foreground-danger hover:text-foreground-danger">
                          <X className="size-4" /> Cancel
                        </Button>
                      </>
                    ) : c.connected ? (
                      <>
                        <AiProcessingChoice
                          value={c.aiProcessing ?? "vibesearch"}
                          disabled={busy === `ai:${c.platform}:${c.accountId}`}
                          onChange={(value) => void changeAiProcessing(c, value)}
                        />
                        <StatusBadge tone="positive">Connected</StatusBadge>
                        <Button type="button" variant="outline" size="sm" onClick={() => void runSync(c.platform, c.accountId)}>
                          <RefreshCw className="size-4" /> Sync now
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => void disconnect(c)} disabled={disconnecting} className="text-foreground-tertiary hover:text-foreground-danger">
                          {disconnecting ? <Loader2 className="size-4 animate-spin" /> : <Unplug className="size-4" />}
                          Disconnect
                        </Button>
                      </>
                    ) : (
                      <>
                        <StatusBadge tone="warning">Disconnected</StatusBadge>
                        <Button type="button" variant="outline" size="sm" onClick={() => void connect(c.platform)} disabled={connecting} static={connecting}>
                          {connecting ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
                          Reconnect
                        </Button>
                      </>
                    )}
                  </SettingRow>
                );
              })
            )}
            {choosing === platform && (
              <div className="mb-3 ml-9 space-y-2 rounded-lg border border-border-neutral-faded p-3">
                <p className="text-sm font-medium text-foreground-neutral">Who should summarize and tag these saves?</p>
                <AiProcessingChoice value={choice} onChange={setChoice} />
                <p className="text-xs text-foreground-secondary">{AI_CHOICES.find((entry) => entry.value === choice)?.detail} You can change this any time.</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" onClick={() => void connect(platform, choice)}>
                    <Plug className="size-4" /> Connect {label}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setChoosing(null)}>Cancel</Button>
                </div>
              </div>
            )}
            {accounts.length > 0 && (
              <button
                type="button"
                onClick={() => { setChoice("vibesearch"); setChoosing(platform); }}
                disabled={connecting}
                className="mb-2 ml-9 inline-flex items-center gap-1 text-xs font-medium text-foreground-tertiary transition-colors hover:text-foreground-secondary disabled:opacity-50"
              >
                {connecting ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
                Add another {label} account
              </button>
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}
