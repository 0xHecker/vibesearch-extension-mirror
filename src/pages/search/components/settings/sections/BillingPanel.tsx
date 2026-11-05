import * as React from "react";
import { CreditCard, Loader2, Sparkles } from "lucide-react";
import { Button } from "@src/components/ui/button";
import { showErrorToast, showSuccessToast } from "@src/utils/toast-feedback";
import type { BillingProduct, BillingSummary } from "@src/services/cloud-billing";
import { SettingGroup, SettingRow, SettingSwitch } from "../SettingsPrimitives";

type RuntimeResponse<T> = { success?: boolean; payload?: T; error?: string };

const callBilling = async <T,>(
  type: "summary" | "setAiAuto" | "setOvernight" | "processSkipped" | "checkout" | "portal",
  payload?: unknown,
): Promise<T> => {
  const response = await chrome.runtime.sendMessage({
    service: "cloudBilling",
    type,
    target: "offscreen",
    payload,
  }) as RuntimeResponse<T>;
  if (!response?.success) throw new Error(response?.error || "Billing is unavailable right now.");
  return response.payload as T;
};

const number = (value: number) => value.toLocaleString();
const priced = (label: string, price: string | null | undefined) => (price ? `${label} · ${price}` : label);
const date = (value: number | null | undefined) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

/** A subscription that failed to charge can still come back, so it is fixed rather than bought again. */
const paymentProblem = (summary: BillingSummary): boolean => {
  const status = summary.subscription?.status ?? "";
  return status === "past_due" || status === "on_hold" || status === "paused" ||
    (summary.plan === "free" && status === "active");
};

/** A plan that ended has nothing left to manage; it can be bought again. */
const canManageSubscription = (summary: BillingSummary): boolean =>
  !!summary.subscription && (summary.plan === "pro" || paymentProblem(summary));

const planDescription = (summary: BillingSummary): string => {
  if (!summary.enforced) return "Plan limits are off on this server.";
  const used = `${number(summary.usage.cloudItems)} of ${number(summary.limits.cloudItems)} items backed up`;
  if (paymentProblem(summary)) {
    return summary.plan === "pro"
      ? `${used}. Your last payment didn't go through. Update your card before ${date(summary.proUntil)} to keep Pro.`
      : `${used}. Your last payment didn't go through, so this account is on the Free plan. Update your card to get Pro back.`;
  }
  if (summary.plan === "free") {
    return `${used}. Free backs up 100 items; everything else stays on this device. Pro backs up your whole library.`;
  }
  const subscription = summary.subscription;
  if (subscription?.cancelAtPeriodEnd || subscription?.status === "cancelled") {
    return `${used}. Pro ends on ${date(summary.proUntil)}.`;
  }
  return `${used}. Renews on ${date(subscription?.nextBillingAt ?? summary.proUntil)}.`;
};

/** Plan, credits and AI processing for the signed-in account. */
export function BillingPanel() {
  const [summary, setSummary] = React.useState<BillingSummary | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const lastPlan = React.useRef<BillingSummary["plan"] | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const next = await callBilling<BillingSummary>("summary");
      setSummary(next);
      setError(null);
      if (lastPlan.current === "free" && next.plan === "pro") {
        showSuccessToast("You're on Pro. Backing up the rest of your library now.");
        void chrome.runtime.sendMessage({ target: "background", type: "CLOUD_SYNC_NOW" });
      }
      lastPlan.current = next.plan;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your plan.");
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    // Payment happens in another tab; read the result when the user comes back.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (reason) {
      showErrorToast(reason instanceof Error ? reason.message : "That did not work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const openCheckout = (product: BillingProduct) => run(`checkout:${product}`, async () => {
    const { url } = await callBilling<{ url: string }>("checkout", { product, quantity: 1 });
    await chrome.tabs.create({ url });
  });

  const openPortal = () => run("portal", async () => {
    const { url } = await callBilling<{ url: string }>("portal");
    await chrome.tabs.create({ url });
  });

  const toggleAuto = (enabled: boolean) => run("auto", async () => {
    setSummary(await callBilling<BillingSummary>("setAiAuto", { enabled }));
  });

  const toggleOvernight = (enabled: boolean) => run("overnight", async () => {
    setSummary(await callBilling<BillingSummary>("setOvernight", { enabled }));
  });

  const processSkipped = () => run("process", async () => {
    const result = await callBilling<{ queued: number; insufficient: number; billing: BillingSummary }>("processSkipped");
    setSummary(result.billing);
    if (result.queued) {
      showSuccessToast(`Processing ${number(result.queued)} save${result.queued === 1 ? "" : "s"} with AI.`);
    }
    if (result.insufficient) {
      showErrorToast(`${number(result.insufficient)} save${result.insufficient === 1 ? " needs" : "s need"} more credits.`);
    }
  });

  if (error && !summary) {
    return (
      <SettingGroup label="Plan & credits">
        <SettingRow title="Plan" description={error}>
          <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>Retry</Button>
        </SettingRow>
      </SettingGroup>
    );
  }
  if (!summary) {
    return (
      <SettingGroup label="Plan & credits">
        <SettingRow title="Plan" description="Loading…">
          <Loader2 className="size-4 animate-spin text-foreground-tertiary" />
        </SettingRow>
      </SettingGroup>
    );
  }

  const credits = summary.credits;
  const creditParts = [
    credits.monthly ? `${number(credits.monthly)} this month` : "",
    credits.trial ? `${number(credits.trial)} trial` : "",
    credits.purchased ? `${number(credits.purchased)} purchased` : "",
  ].filter(Boolean);

  return (
    <SettingGroup label="Plan & credits">
      <SettingRow
        title={
          <span className="flex items-center gap-2">
            <CreditCard className="size-4 text-foreground-accent" />
            {summary.plan === "pro" ? "Pro" : "Free"}
          </span>
        }
        description={planDescription(summary)}
      >
        {canManageSubscription(summary) ? (
          <Button type="button" variant="outline" size="sm" onClick={() => void openPortal()} disabled={busy !== null}>
            {busy === "portal" && <Loader2 className="size-4 animate-spin" />}
            {paymentProblem(summary) ? "Update payment" : "Manage subscription"}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => void openCheckout("pro-monthly")} disabled={busy !== null}>
              {busy === "checkout:pro-monthly" && <Loader2 className="size-4 animate-spin" />}
              {priced("Pro monthly", summary.prices?.["pro-monthly"])}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void openCheckout("pro-yearly")} disabled={busy !== null}>
              {busy === "checkout:pro-yearly" && <Loader2 className="size-4 animate-spin" />}
              {priced("Pro yearly", summary.prices?.["pro-yearly"])}
            </Button>
          </>
        )}
      </SettingRow>

      <SettingRow
        title={
          <span className="flex items-center gap-2">
            <Sparkles className="size-4 text-foreground-accent" />
            {number(credits.total)} AI credits
          </span>
        }
        description={`${creditParts.length ? `${creditParts.join(" · ")}. ` : ""}A post costs 1 credit, each extra image 1, a short reel 2 more, and longer video or audio 2 a minute. A tailored Ask costs 1, and filling a tag, a smart collection or an interest costs 1 per 100 saves read. Saving and keyword search never use credits.`}
      >
        <Button type="button" variant="outline" size="sm" onClick={() => void openCheckout("credits")} disabled={busy !== null}>
          {busy === "checkout:credits" && <Loader2 className="size-4 animate-spin" />}
          {priced(`Buy ${number(summary.creditsPerPack)} credits`, summary.prices?.credits)}
        </Button>
      </SettingRow>

      <SettingRow
        title="Process new saves with AI"
        description="Reads posts, images and video in the cloud so search understands them. Turn off to keep saves plain and free, or process them on your computer with your own agent (Claude Code, Codex, OpenCode) through the Vibesearch MCP."
      >
        <SettingSwitch
          checked={summary.ai.autoProcess}
          onCheckedChange={(next) => void toggleAuto(next)}
          disabled={busy !== null}
          label="Process new saves with AI"
        />
      </SettingRow>

      <SettingRow
        title="Imports overnight, at half price"
        description={`Imported saves wait for midnight to 6 am in your time zone and cost half the credits. Saves you make one at a time are never delayed.${
          summary.ai.overnightQueued
            ? ` ${number(summary.ai.overnightQueued)} waiting, about ${number(summary.ai.overnightCredits ?? 0)} credits.`
            : ""}`}
      >
        <SettingSwitch
          checked={summary.ai.overnight === true}
          onCheckedChange={(next) => void toggleOvernight(next)}
          disabled={busy !== null || !summary.ai.autoProcess}
          label="Process imports overnight at half price"
        />
      </SettingRow>

      {summary.ai.skippedItems > 0 && (
        <SettingRow
          title={`${number(summary.ai.skippedItems)} save${summary.ai.skippedItems === 1 ? "" : "s"} stored without AI`}
          description={`Processing them needs about ${number(summary.ai.skippedCredits)} credits. They are searchable by text until then.`}
        >
          <Button type="button" variant="outline" size="sm" onClick={() => void processSkipped()} disabled={busy !== null || credits.total === 0}>
            {busy === "process" && <Loader2 className="size-4 animate-spin" />}
            Process now
          </Button>
        </SettingRow>
      )}
    </SettingGroup>
  );
}
