import * as React from "react";
import { KeyRound, Loader2, Plug, Unplug } from "lucide-react";
import { Button } from "@src/components/ui/button";
import { Input } from "@src/components/ui/input";
import { showErrorToast, showSuccessToast } from "@src/utils/toast-feedback";
import { SectionHeading, SettingGroup, SettingRow, StatusBadge } from "../SettingsPrimitives";
import { GitHubIcon, GoogleIcon, NotionIcon } from "../BrandIcons";
import { ConnectorIcon, SocialConnectors } from "./SocialConnectors";
import type { NotionConnectionStatus } from "@src/services/notion-auth";

/** chrome.storage.local key for the persisted GitHub personal access token. */
export const GITHUB_TOKEN_STORAGE_KEY = "vibesearch:githubToken";

type RuntimeResponse<T> = { success?: boolean; payload?: T; error?: string };

type GoogleConnection = { connected: true; accountId: string };

const callGoogleAuth = async (type: "GOOGLE_AUTH_STATUS" | "GOOGLE_AUTH_CONNECT") => {
  const response = await chrome.runtime.sendMessage({ target: "background", type }) as RuntimeResponse<GoogleConnection>;
  if (!response?.success) throw new Error(response?.error || "Google account connection failed.");
  return response.payload as GoogleConnection;
};

const callNotionAuth = async (
  type: "NOTION_AUTH_STATUS" | "NOTION_AUTH_CONNECT" | "NOTION_AUTH_DISCONNECT",
): Promise<NotionConnectionStatus> => {
  const response = await chrome.runtime.sendMessage({ target: "background", type }) as RuntimeResponse<NotionConnectionStatus>;
  if (!response?.success) throw new Error(response?.error || "Notion account connection failed.");
  return response.payload || { connected: false };
};

const maskToken = (token: string) => {
  const trimmed = token.trim();
  if (trimmed.length <= 8) return "•".repeat(Math.max(trimmed.length, 4));
  return `${trimmed.slice(0, 4)}${"•".repeat(6)}${trimmed.slice(-4)}`;
};

export function TokensSection() {
  const [storedToken, setStoredToken] = React.useState<string | null>(null);
  const [draftToken, setDraftToken] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [savingToken, setSavingToken] = React.useState(false);

  const [googleState, setGoogleState] = React.useState<"unknown" | "connected" | "disconnected">(
    "unknown"
  );
  const [googleBusy, setGoogleBusy] = React.useState(false);
  const [notionState, setNotionState] = React.useState<NotionConnectionStatus | null>(null);
  const [notionBusy, setNotionBusy] = React.useState(false);
  // Load persisted GitHub token + probe Google connection (non-interactive).
  React.useEffect(() => {
    let active = true;
    void chrome.storage.local.get(GITHUB_TOKEN_STORAGE_KEY).then((result) => {
      if (!active) return;
      const value = typeof result?.[GITHUB_TOKEN_STORAGE_KEY] === "string" ? result[GITHUB_TOKEN_STORAGE_KEY] : "";
      setStoredToken(value || null);
      setEditing(!value);
    });
    void callGoogleAuth("GOOGLE_AUTH_STATUS")
      .then(() => active && setGoogleState("connected"))
      .catch(() => active && setGoogleState("disconnected"));
    void callNotionAuth("NOTION_AUTH_STATUS")
      .then((status) => active && setNotionState(status))
      .catch(() => active && setNotionState({ connected: false }));
    return () => {
      active = false;
    };
  }, []);

  const saveToken = async () => {
    const value = draftToken.trim();
    if (!value) return;
    setSavingToken(true);
    try {
      await chrome.storage.local.set({ [GITHUB_TOKEN_STORAGE_KEY]: value });
      setStoredToken(value);
      setDraftToken("");
      setEditing(false);
      showSuccessToast("GitHub token saved.");
    } catch {
      showErrorToast("Could not save the token.");
    } finally {
      setSavingToken(false);
    }
  };

  const removeToken = async () => {
    try {
      await chrome.storage.local.remove(GITHUB_TOKEN_STORAGE_KEY);
      setStoredToken(null);
      setDraftToken("");
      setEditing(true);
      showSuccessToast("GitHub token removed.");
    } catch {
      showErrorToast("Could not remove the token.");
    }
  };

  const connectGoogle = async () => {
    setGoogleBusy(true);
    try {
      await callGoogleAuth("GOOGLE_AUTH_CONNECT");
      setGoogleState("connected");
      showSuccessToast("Google account connected.");
    } catch (cause) {
      showErrorToast(cause instanceof Error ? cause.message : "Could not connect to Google.");
    } finally {
      setGoogleBusy(false);
    }
  };

  const disconnectGoogle = async () => {
    setGoogleBusy(true);
    try {
      const response = await chrome.runtime.sendMessage({
        target: "background",
        type: "GOOGLE_SYNC_CLEAR_AUTH",
      }) as RuntimeResponse<{ cleared: boolean }>;
      if (!response?.success) throw new Error(response?.error || "Could not disconnect.");
      setGoogleState("disconnected");
      showSuccessToast("Google account disconnected.");
    } catch {
      showErrorToast("Could not disconnect.");
    } finally {
      setGoogleBusy(false);
    }
  };

  const connectNotion = async () => {
    setNotionBusy(true);
    try {
      const status = await callNotionAuth("NOTION_AUTH_CONNECT");
      setNotionState(status);
      showSuccessToast(`Notion connected${status.workspaceName ? ` to ${status.workspaceName}` : ""}.`);
    } catch (cause) {
      showErrorToast(cause instanceof Error ? cause.message : "Could not connect to Notion.");
    } finally {
      setNotionBusy(false);
    }
  };

  const disconnectNotion = async () => {
    setNotionBusy(true);
    try {
      await callNotionAuth("NOTION_AUTH_DISCONNECT");
      setNotionState({ connected: false });
      showSuccessToast("Notion disconnected.");
    } catch (cause) {
      showErrorToast(cause instanceof Error ? cause.message : "Could not disconnect from Notion.");
    } finally {
      setNotionBusy(false);
    }
  };

  return (
    <div>
      <SectionHeading
        title="Connectors"
        description="Bring saves in from other services, or keep an extra copy somewhere you own. These are separate from your Vibesearch account, and their credentials stay on this device."
      />

      <SettingGroup label="Bring saves in">
        <SocialConnectors />

        <SettingRow
          title={
            <span className="flex items-center gap-2">
              <ConnectorIcon><GitHubIcon className="size-4" /></ConnectorIcon>
              GitHub stars
            </span>
          }
          description="Add a read-only token, then import your starred repositories from Data."
          align={editing ? "start" : "center"}
        >
          {storedToken && !editing ? (
            <>
              <StatusBadge tone="positive">Token saved</StatusBadge>
              <code className="rounded bg-background-page-secondary px-2 py-1 font-mono text-xs text-foreground-secondary">
                {maskToken(storedToken)}
              </code>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
                Update
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-foreground-tertiary hover:text-foreground-danger"
                onClick={() => void removeToken()}
              >
                Remove
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Input
                type="password"
                autoComplete="off"
                value={draftToken}
                onChange={(e) => setDraftToken(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveToken();
                }}
                placeholder="ghp_…"
                className="h-8 w-52 font-mono text-xs"
                aria-label="GitHub personal access token"
              />
              <Button type="button" variant="outline" size="sm" onClick={() => void saveToken()} disabled={!draftToken.trim() || savingToken} static={savingToken}>
                {savingToken ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
                Save
              </Button>
              {storedToken && (
                <Button type="button" variant="ghost" size="sm" onClick={() => { setEditing(false); setDraftToken(""); }}>
                  Cancel
                </Button>
              )}
            </div>
          )}
        </SettingRow>
      </SettingGroup>

      <SettingGroup label="Keep an extra copy">
        <SettingRow
          title={
            <span className="flex items-center gap-2">
              <ConnectorIcon><GoogleIcon className="size-4" /></ConnectorIcon>
              Google Drive
            </span>
          }
          description="Save a private backup file to your Drive, separate from signing in. Vibesearch can only manage backup files it creates."
        >
          <StatusBadge tone={googleState === "connected" ? "positive" : "neutral"}>
            {googleState === "connected" ? "Connected" : googleState === "unknown" ? "Checking…" : "Not connected"}
          </StatusBadge>
          {googleState === "connected" ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => void disconnectGoogle()} disabled={googleBusy} className="text-foreground-tertiary hover:text-foreground-danger">
              {googleBusy ? <Loader2 className="size-4 animate-spin" /> : <Unplug className="size-4" />}
              Disconnect
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => void connectGoogle()} disabled={googleBusy || googleState === "unknown"} static={googleBusy}>
              {googleBusy ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
              Connect
            </Button>
          )}
        </SettingRow>

        <SettingRow
          title={
            <span className="flex items-center gap-2">
              <ConnectorIcon><NotionIcon className="size-4" /></ConnectorIcon>
              Notion
            </span>
          }
          description={
            notionState?.workspaceName
              ? `Export a readable catalog of your library to ${notionState.workspaceName}. It goes straight to Notion.`
              : "Export a readable catalog of your library to a private page in Notion. It goes straight to Notion."
          }
        >
          <StatusBadge tone={notionState?.connected ? "positive" : "neutral"}>
            {notionState === null ? "Checking…" : notionState.connected ? "Connected" : "Not connected"}
          </StatusBadge>
          {notionState?.connected ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void disconnectNotion()}
              disabled={notionBusy}
              className="text-foreground-tertiary hover:text-foreground-danger"
            >
              {notionBusy ? <Loader2 className="size-4 animate-spin" /> : <Unplug className="size-4" />}
              Disconnect
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void connectNotion()}
              disabled={notionBusy || notionState === null}
              static={notionBusy}
            >
              {notionBusy ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />}
              Connect
            </Button>
          )}
        </SettingRow>
      </SettingGroup>
    </div>
  );
}
