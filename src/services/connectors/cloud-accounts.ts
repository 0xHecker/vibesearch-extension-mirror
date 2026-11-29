/**
 * The cloud's view of each connected social account. The owner can change who
 * processes an account's saves, or disconnect it, from the web and mobile apps
 * too. The extension reports its own changes (reconnecting, a new choice) and
 * retries until one lands; before each sync it reads the cloud's record, which
 * is the source of truth once a report has landed. With no cloud sign-in the
 * extension works on its own and the stamps on each save carry its choice.
 */
import { getCloudAuthConnection } from "@src/services/cloud-auth";
import { resolveConnectorApiBase } from "./cloud-push";
import type { AiProcessing } from "./types";

const TIMEOUT_MS = 8_000;

const authorized = async (): Promise<{ base: string; token: string } | null> => {
  try {
    const { token, userId } = await getCloudAuthConnection();
    if (!token || !userId) return null;
    return { base: await resolveConnectorApiBase(), token };
  } catch {
    return null;
  }
};

/** Tell the cloud about a change made here. True once the cloud has recorded it. */
export async function reportAccountChange(
  account: string,
  change: { aiProcessing?: AiProcessing; connected?: true; handle?: string },
): Promise<boolean> {
  const auth = await authorized();
  if (!auth) return false;
  try {
    const response = await fetch(`${auth.base}/v1/import-accounts/${encodeURIComponent(account)}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${auth.token}`, "content-type": "application/json" },
      body: JSON.stringify(change),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => {});
    return response.ok;
  } catch {
    return false;
  }
}

export type CloudAccountState = { disconnectedAt: number; aiProcessing?: AiProcessing };

/** The cloud's record of this account, or null when it can't be read (offline, signed out). */
export async function readCloudAccount(account: string): Promise<CloudAccountState | null> {
  const auth = await authorized();
  if (!auth) return null;
  try {
    const response = await fetch(`${auth.base}/v1/import-accounts`, {
      headers: { authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const body = await response.json() as { accounts?: Array<{ account?: unknown; disconnectedAt?: unknown; aiProcessing?: unknown }> };
    const entry = body.accounts?.find((candidate) => candidate.account === account);
    if (!entry) return { disconnectedAt: 0 };
    return {
      disconnectedAt: typeof entry.disconnectedAt === "number" && Number.isFinite(entry.disconnectedAt) ? entry.disconnectedAt : 0,
      ...(entry.aiProcessing === "agent" || entry.aiProcessing === "vibesearch" ? { aiProcessing: entry.aiProcessing } : {}),
    };
  } catch {
    return null;
  }
}
