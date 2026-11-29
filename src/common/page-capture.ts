import { z } from "zod";

/**
 * A social post as this browser showed it when it was saved: caption, author
 * and pictures read straight off the page. It rides on the save as
 * `fields.pageCapture`, and the cloud reads it in place of a paid scrape.
 * Keep in step with `apps/api/src/adapters/page-capture.ts`.
 */
export { PAGE_POST_CAPTURE_MESSAGE } from "./page-capture-message";

export const PAGE_CAPTURE_PLATFORMS = ["instagram", "x", "tiktok", "youtube"] as const;
export type PageCapturePlatform = (typeof PAGE_CAPTURE_PLATFORMS)[number];

const httpUrl = z.string().max(4_000).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
});

export const pageCaptureMediaSchema = z.object({
  kind: z.enum(["image", "video"]),
  url: httpUrl,
  thumbnailUrl: httpUrl.optional(),
  alt: z.string().max(1_000).optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
});

export const pageCaptureSchema = z.object({
  version: z.literal(1),
  by: z.literal("extension"),
  url: httpUrl,
  platform: z.enum(PAGE_CAPTURE_PLATFORMS),
  text: z.string().max(20_000).optional(),
  author: z.string().max(200).optional(),
  handle: z.string().max(200).optional(),
  publishedAt: z.number().positive().optional(),
  media: z.array(pageCaptureMediaSchema).max(20),
  /** The post has a video the page streams, so no file came with it. */
  videoUnavailable: z.boolean().optional(),
  /** The page cut the caption short ("… more"); filled in from the post page when saved. */
  textTruncated: z.boolean().optional(),
  capturedAt: z.number().positive(),
});

export type PageCaptureMedia = z.infer<typeof pageCaptureMediaSchema>;
export type PageCapture = z.infer<typeof pageCaptureSchema>;

export const parsePageCapture = (value: unknown): PageCapture | null => {
  const parsed = pageCaptureSchema.safeParse(value);
  if (!parsed.success) return null;
  const capture = parsed.data;
  return capture.text?.trim() || capture.media.length ? capture : null;
};

/** The post a URL names, so /p/ and /reel/ links, `www.` and a trailing slash all match. */
export const pageCapturePostKey = (value: string | null | undefined): string | null => {
  if (!value) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.|mobile\.)/, "");
    const instagram = /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/([^/?#]+)/.exec(url.pathname);
    if (host === "instagram.com" && instagram) return `instagram:${instagram[1]}`;
    const status = /\/status(?:es)?\/(\d+)/.exec(url.pathname);
    if ((host === "x.com" || host === "twitter.com") && status) return `x:${status[1]}`;
    const video = url.searchParams.get("v") ?? /^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(url.pathname)?.[1];
    if (host === "youtube.com" && video) return `youtube:${video}`;
    if (host === "youtu.be") return `youtube:${url.pathname.slice(1).split("/")[0]}`;
    const tiktok = /\/video\/(\d+)/.exec(url.pathname);
    if (host.endsWith("tiktok.com") && tiktok) return `tiktok:${tiktok[1]}`;
    return `${host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
};

export const pageCaptureMatches = (capture: PageCapture | null | undefined, url: string | null | undefined): capture is PageCapture =>
  Boolean(capture) && pageCapturePostKey(capture!.url) !== null && pageCapturePostKey(capture!.url) === pageCapturePostKey(url);
