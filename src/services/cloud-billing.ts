import { z } from "zod";
import { getCloudAuthCredentials } from "@src/services/cloud-auth";
import { getApiBase } from "@src/services/cloud-sync/runtime";

/**
 * The signed-in account's plan, credits and checkout links. Payments happen on
 * Dodo Payments' hosted pages; this only asks the API for a link and reads the
 * resulting state back.
 */

const creditsSchema = z.object({
  monthly: z.number(),
  trial: z.number(),
  purchased: z.number(),
  total: z.number(),
});

export const billingSummarySchema = z.object({
  enforced: z.boolean(),
  plan: z.enum(["free", "pro"]),
  proUntil: z.number().nullable(),
  subscription: z.object({
    id: z.string(),
    status: z.string(),
    interval: z.string().nullable(),
    nextBillingAt: z.number().nullable(),
    cancelAtPeriodEnd: z.boolean(),
  }).passthrough().nullable(),
  limits: z.object({ cloudItems: z.number(), itemMediaBytes: z.number().nullable() }),
  usage: z.object({ cloudItems: z.number() }),
  credits: creditsSchema,
  ai: z.object({
    autoProcess: z.boolean(),
    skippedItems: z.number(),
    skippedCredits: z.number(),
    // Optional so an older server still parses.
    overnight: z.boolean().optional(),
    overnightQueued: z.number().optional(),
    overnightCredits: z.number().optional(),
  }).passthrough(),
  creditsPerPack: z.number(),
  // Optional so an older server still parses.
  prices: z.object({
    "pro-monthly": z.string().nullable(),
    "pro-yearly": z.string().nullable(),
    credits: z.string().nullable(),
  }).optional(),
}).passthrough();
export type BillingSummary = z.infer<typeof billingSummarySchema>;

export type BillingProduct = "pro-monthly" | "pro-yearly" | "credits";

const errorSchema = z.object({ error: z.string().optional() }).passthrough();

async function billingRequest(path: string, init: { method: "GET" | "POST" | "PUT"; body?: unknown } = { method: "GET" }) {
  const credentials = await getCloudAuthCredentials();
  if (!credentials.token) throw new Error("Log in to see your plan and credits.");
  const response = await fetch(`${await getApiBase()}${path}`, {
    method: init.method,
    headers: {
      authorization: `Bearer ${credentials.token}`,
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) await credentials.reject?.();
    const parsed = errorSchema.safeParse(body);
    throw new Error((parsed.success && parsed.data.error) || `Billing request failed (${response.status}).`);
  }
  return body;
}

export const cloudBillingService = {
  /** What the cloud is doing with this account's saves. An older server has no such route. */
  async imports(): Promise<unknown> {
    return billingRequest("/v1/billing/imports");
  },

  async summary(): Promise<BillingSummary> {
    return billingSummarySchema.parse(await billingRequest("/v1/billing"));
  },
  async setAiAuto(payload: { enabled: boolean }): Promise<BillingSummary> {
    return billingSummarySchema.parse(await billingRequest("/v1/billing/ai-auto", {
      method: "PUT",
      body: { enabled: payload.enabled === true },
    }));
  },
  /** Imports wait for the account's night and cost half the credits. */
  async setOvernight(payload: { enabled: boolean }): Promise<BillingSummary> {
    return billingSummarySchema.parse(await billingRequest("/v1/billing/overnight", {
      method: "PUT",
      body: { enabled: payload.enabled === true },
    }));
  },
  /** Pay for AI on items stored without it, oldest first, while credits last. */
  async processSkipped(): Promise<{ queued: number; insufficient: number; billing: BillingSummary }> {
    const body = z.object({
      queued: z.number(),
      insufficient: z.number(),
      billing: billingSummarySchema,
    }).passthrough().parse(await billingRequest("/v1/billing/ai/process", { method: "POST", body: {} }));
    return { queued: body.queued, insufficient: body.insufficient, billing: body.billing };
  },
  async checkout(payload: { product: BillingProduct; quantity?: number }): Promise<{ url: string }> {
    const body = z.object({ checkoutUrl: z.string().url() }).parse(await billingRequest("/v1/billing/checkout", {
      method: "POST",
      body: payload.product === "credits"
        ? { product: "credits", quantity: Math.max(1, Math.min(20, Math.floor(payload.quantity ?? 1))) }
        : { product: payload.product },
    }));
    return { url: body.checkoutUrl };
  },
  async portal(): Promise<{ url: string }> {
    return z.object({ url: z.string().url() }).parse(await billingRequest("/v1/billing/portal", { method: "POST", body: {} }));
  },
};
