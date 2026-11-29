// Reads a social post off the page as the owner sees it: its caption, author,
// time and pictures. The cloud reads this in place of a paid scrape, so it has
// to be the post's own words, whole, and pictures the server can fetch.

import type { PageCapture, PageCaptureMedia } from "@src/common/page-capture";

const MAX_TEXT = 20_000;
const MAX_MEDIA = 20;

const host = (): string => window.location.hostname.toLowerCase().replace(/^(?:www\.|m\.|mobile\.)/, "");

const absolute = (href: string | null | undefined): string | null => {
  if (!href) return null;
  try {
    const url = new URL(href, window.location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

/** innerText keeps the line breaks a caption was written with; textContent drops them. */
const textOf = (el: Element | null | undefined): string =>
  ((el as HTMLElement | null)?.innerText ?? el?.textContent ?? "").replace(/ /g, " ").trim();

const clip = (value: string, max = MAX_TEXT): string => (value.length <= max ? value : value.slice(0, max));

const timeOf = (root: ParentNode): number | undefined => {
  const value = root.querySelector("time[datetime]")?.getAttribute("datetime");
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) && time > 0 ? time : undefined;
};

/** The largest candidate a responsive image offers. */
const bestImageUrl = (img: HTMLImageElement): string | null => {
  let best: { url: string; width: number } | null = null;
  for (const part of (img.getAttribute("srcset") || "").split(",")) {
    const [url, size] = part.trim().split(/\s+/);
    const width = Number.parseInt(size || "", 10) || 0;
    const resolved = absolute(url);
    if (resolved && (!best || width > best.width)) best = { url: resolved, width };
  }
  return best?.url ?? absolute(img.currentSrc || img.getAttribute("src"));
};

type MediaCollector = { media: PageCaptureMedia[]; videoUnavailable: boolean };

const collector = (): MediaCollector => ({ media: [], videoUnavailable: false });

/** One picture at two sizes (X's `name=small` and `name=large`) is still one picture. */
const mediaKey = (value: string): string => {
  try {
    const url = new URL(value);
    url.searchParams.delete("name");
    return url.href;
  } catch {
    return value;
  }
};

const addMedia = (into: MediaCollector, entry: PageCaptureMedia): void => {
  const key = mediaKey(entry.url);
  if (into.media.length >= MAX_MEDIA || into.media.some((media) => mediaKey(media.url) === key)) return;
  into.media.push(entry);
};

const addImage = (into: MediaCollector, img: HTMLImageElement, url = bestImageUrl(img)): void => {
  if (!url) return;
  const alt = (img.getAttribute("alt") || "").trim().slice(0, 1_000);
  addMedia(into, {
    kind: "image",
    url,
    ...(alt ? { alt } : {}),
    ...(img.naturalWidth ? { width: img.naturalWidth } : {}),
    ...(img.naturalHeight ? { height: img.naturalHeight } : {}),
  });
};

/**
 * A video the page plays from a file comes as that file. One it streams
 * (a blob: URL) has nothing the server can fetch: its poster stands in, and
 * the capture says the video itself is missing.
 */
const addVideo = (into: MediaCollector, video: HTMLVideoElement): void => {
  const src = absolute(video.currentSrc || video.getAttribute("src") || video.querySelector("source")?.getAttribute("src"));
  const poster = absolute(video.getAttribute("poster"));
  if (src) {
    addMedia(into, {
      kind: "video",
      url: src,
      ...(poster ? { thumbnailUrl: poster } : {}),
      ...(video.videoWidth ? { width: video.videoWidth } : {}),
      ...(video.videoHeight ? { height: video.videoHeight } : {}),
    });
    return;
  }
  into.videoUnavailable = true;
  if (poster) addMedia(into, { kind: "image", url: poster });
};

const finish = (
  platform: PageCapture["platform"],
  url: string | null,
  fields: { text?: string; author?: string; handle?: string; publishedAt?: number },
  media: MediaCollector,
): PageCapture | null => {
  if (!url) return null;
  const text = fields.text ? clip(fields.text.trim()) : "";
  if (!text && media.media.length === 0) return null;
  const handle = fields.handle?.replace(/^@/, "").trim().slice(0, 200);
  const author = fields.author?.trim().slice(0, 200);
  return {
    version: 1,
    by: "extension",
    url,
    platform,
    ...(text ? { text } : {}),
    ...(author ? { author } : {}),
    ...(handle ? { handle } : {}),
    ...(fields.publishedAt ? { publishedAt: fields.publishedAt } : {}),
    media: media.media,
    ...(media.videoUnavailable ? { videoUnavailable: true } : {}),
    capturedAt: Date.now(),
  };
};

// --- Instagram ---

const INSTAGRAM_POST = /\/(?:p|reel|reels|tv)\/[^/?#]+/;

const instagramPermalink = (root: ParentNode): string | null => {
  const postLink = (anchor: Element | null | undefined): string | null => {
    const match = INSTAGRAM_POST.exec(anchor?.getAttribute("href") || "");
    return match ? absolute(match[0].replace(/^\/reels\//, "/reel/") + "/") : null;
  };
  // The post's timestamp links to the post itself.
  const stamped = postLink(root.querySelector("a[href] time")?.closest("a"));
  if (stamped) return stamped;
  // A post page or the post dialog: the address bar names the post.
  const onPage = INSTAGRAM_POST.exec(window.location.pathname);
  if (onPage) return absolute(onPage[0].replace(/^\/reels\//, "/reel/") + "/");
  for (const anchor of Array.from(root.querySelectorAll("a[href]"))) {
    const link = postLink(anchor);
    if (link) return link;
  }
  return null;
};

const INSTAGRAM_HANDLE = /^\/([A-Za-z0-9._]{1,30})\/?$/;
const INSTAGRAM_RESERVED = new Set(["explore", "reels", "direct", "accounts", "stories", "p", "reel", "tv"]);

const instagramHandle = (root: ParentNode): string | undefined => {
  const scopes = [root.querySelector("header"), root].filter(Boolean) as ParentNode[];
  for (const scope of scopes) {
    for (const anchor of Array.from(scope.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
      const handle = INSTAGRAM_HANDLE.exec(anchor.getAttribute("href") || "")?.[1];
      if (handle && !INSTAGRAM_RESERVED.has(handle) && textOf(anchor)) return handle;
    }
  }
  return undefined;
};

/** og:description reads `123 likes, 4 comments - handle on May 1, 2026: "caption".` */
const ogCaption = (doc: Document): string | undefined => {
  const description = doc.querySelector('meta[property="og:description"]')?.getAttribute("content") || "";
  return /:\s*"([\s\S]*)"\.?\s*$/.exec(description)?.[1]?.trim() || undefined;
};

/** The caption the page shows, which a feed cuts at "… more". */
const instagramCaption = (root: ParentNode, handle: string | undefined): { text: string; truncated: boolean } => {
  const truncated = Array.from(root.querySelectorAll("span, div[role='button'], button"))
    .some((el) => /^(?:…\s*)?more$/i.test(textOf(el)));
  // A post page sets its caption as the h1.
  const heading = textOf(root.querySelector("h1"));
  if (heading) return { text: heading, truncated };
  // In the feed the caption follows the author's name: the longest such text outside the header.
  const header = root.querySelector("header");
  let best = "";
  for (const span of Array.from(root.querySelectorAll("span"))) {
    if (header?.contains(span) || span.closest("button, [role='button'], a")) continue;
    const value = textOf(span);
    if (value.length > best.length && !/^\d[\d,.]*\s+(likes?|views?|comments?)$/i.test(value)) best = value;
  }
  best = best.replace(/(?:…|\.\.\.)?\s*more$/i, "").trim();
  if (best) return { text: handle && best.startsWith(`${handle} `) ? best.slice(handle.length + 1).trim() : best, truncated };
  return { text: ogCaption(document) ?? "", truncated: false };
};

const instagramCode = (url: string | null | undefined): string | null =>
  (url ? /\/(?:p|reel|tv)\/([^/?#]+)/.exec(url)?.[1] ?? null : null);

type InstagramImage = { url?: string; width?: number; height?: number };
type InstagramMediaNode = {
  code?: string;
  caption?: { text?: string } | null;
  user?: { username?: string; full_name?: string } | null;
  taken_at?: number;
  accessibility_caption?: string | null;
  image_versions2?: { candidates?: InstagramImage[] } | null;
  video_versions?: InstagramImage[] | null;
  carousel_media?: InstagramMediaNode[] | null;
};

/**
 * A post page carries the post itself as data: the whole caption, every slide
 * of a carousel and a reel's video file, none of which the feed shows.
 */
const instagramNode = (code: string): InstagramMediaNode | null => {
  let found: InstagramMediaNode | null = null;
  const walk = (value: unknown, depth: number): void => {
    if (found || !value || typeof value !== "object" || depth > 60) return;
    const node = value as InstagramMediaNode;
    if (!Array.isArray(value) && node.code === code && "caption" in node) {
      found = node;
      return;
    }
    for (const key in value as Record<string, unknown>) walk((value as Record<string, unknown>)[key], depth + 1);
  };
  for (const script of Array.from(document.querySelectorAll('script[type="application/json"]'))) {
    const json = script.textContent || "";
    if (!json.includes(code) || !json.includes('"caption"')) continue;
    try {
      walk(JSON.parse(json), 0);
    } catch {}
    if (found) break;
  }
  return found;
};

const largest = (images: InstagramImage[] | null | undefined): InstagramImage | undefined =>
  [...(images ?? [])].filter((image) => absolute(image.url)).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];

const fromInstagramNode = (node: InstagramMediaNode, url: string): PageCapture | null => {
  const media = collector();
  for (const slide of node.carousel_media?.length ? node.carousel_media : [node]) {
    const picture = largest(slide.image_versions2?.candidates);
    const pictureUrl = absolute(picture?.url);
    const videoUrl = absolute(largest(slide.video_versions)?.url);
    const alt = slide.accessibility_caption?.trim().slice(0, 1_000);
    if (videoUrl) {
      addMedia(media, { kind: "video", url: videoUrl, ...(pictureUrl ? { thumbnailUrl: pictureUrl } : {}) });
    } else if (pictureUrl) {
      addMedia(media, {
        kind: "image",
        url: pictureUrl,
        ...(alt ? { alt } : {}),
        ...(picture?.width ? { width: picture.width } : {}),
        ...(picture?.height ? { height: picture.height } : {}),
      });
    }
  }
  const handle = node.user?.username;
  return finish("instagram", url, {
    text: node.caption?.text ?? "",
    handle,
    author: node.user?.full_name || handle,
    ...(node.taken_at ? { publishedAt: node.taken_at * 1_000 } : {}),
  }, media);
};

const captureInstagram = (target: Element | null): PageCapture | null => {
  const root: ParentNode | null =
    target?.closest("article") ??
    (INSTAGRAM_POST.test(window.location.pathname)
      ? document.querySelector("[role='dialog'] article") ?? document.querySelector("main article") ?? document.querySelector("main")
      : null);
  if (!root) return null;
  const url = instagramPermalink(root);
  const code = instagramCode(url);
  const node = code ? instagramNode(code) : null;
  const fromData = url && node ? fromInstagramNode(node, url) : null;
  if (fromData) return fromData;
  const handle = instagramHandle(root);
  const media = collector();
  const header = root.querySelector("header");
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>("img"))) {
    if (header?.contains(img) || /profile picture/i.test(img.alt) || (img.naturalWidth && img.naturalWidth < 150)) continue;
    addImage(media, img);
  }
  for (const video of Array.from(root.querySelectorAll<HTMLVideoElement>("video"))) addVideo(media, video);
  const caption = instagramCaption(root, handle);
  const captured = finish("instagram", url, { text: caption.text, handle, author: handle, publishedAt: timeOf(root) }, media);
  return captured && caption.truncated ? { ...captured, textTruncated: true } : captured;
};

/**
 * Fills in what the page cut short, once, when the post is actually saved: a
 * feed shows a caption up to "… more", and the post's own page has all of it.
 * This is the owner's browser opening that one post, as a click on it would.
 */
export const completeCapture = async (capture: PageCapture): Promise<PageCapture> => {
  const { textTruncated, ...rest } = capture;
  if (!textTruncated || capture.platform !== "instagram") return rest;
  const code = instagramCode(capture.url);
  if (!code) return rest;
  try {
    const response = await fetch(`/p/${code}/`, { credentials: "include" });
    if (!response.ok) return rest;
    const text = ogCaption(new DOMParser().parseFromString(await response.text(), "text/html"));
    return text && text.length > (capture.text?.length ?? 0) ? { ...rest, text: clip(text) } : rest;
  } catch {
    return rest;
  }
};

// --- X ---

const X_STATUS = /\/[^/]+\/status\/(\d+)/;

const X_POST_PATH = /^\/[^/]+\/status\/\d+\/?$/;

const xPermalink = (article: Element): string | null => {
  const stamped = article.querySelector("a[href*='/status/'] time")?.closest("a");
  const match = X_STATUS.exec(stamped?.getAttribute("href") || "");
  if (match) return absolute(match[0]);
  // The focal post of a status page has no timestamp link of its own.
  const onPage = X_STATUS.exec(window.location.pathname);
  if (onPage && !article.querySelector("a[href*='/status/'] time")) return absolute(onPage[0]);
  // Markup without timestamps: the post's first plain status link (not /photo/1, not /analytics).
  const plain = Array.from(article.querySelectorAll("a[href*='/status/']"))
    .map((anchor) => anchor.getAttribute("href") || "")
    .find((href) => X_POST_PATH.test(href));
  if (plain) return absolute(plain);
  return onPage ? absolute(onPage[0]) : null;
};

/** A picture of the post itself: X's media host, never an avatar or an emoji. */
const isXPhoto = (img: HTMLImageElement): boolean => {
  try {
    const url = new URL(img.getAttribute("src") || "", window.location.href);
    return url.hostname === "pbs.twimg.com" && (url.pathname.startsWith("/media/") || url.pathname.startsWith("/ext_tw_video_thumb/") || url.pathname.startsWith("/amplify_video_thumb/"));
  } catch {
    return false;
  }
};

/** Pictures at their full size: X serves `name=small` in the timeline. */
const xLargeImage = (img: HTMLImageElement): string | null => {
  const url = absolute(img.getAttribute("src"));
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "pbs.twimg.com" && parsed.searchParams.has("name")) parsed.searchParams.set("name", "large");
    return parsed.href;
  } catch {
    return url;
  }
};

const captureX = (target: Element | null): PageCapture | null => {
  let article = target?.closest("article");
  if (!article && X_STATUS.test(window.location.pathname)) {
    const id = X_STATUS.exec(window.location.pathname)?.[1];
    article = Array.from(document.querySelectorAll("article")).find((entry) =>
      !entry.querySelector("a[href*='/status/'] time") || entry.querySelector(`a[href*='/status/${id}'] time`)) ?? null;
  }
  if (!article) return null;
  // A quoted post sits inside this one; its words and pictures are not the post's own.
  const quoted = Array.from(article.querySelectorAll("[role='link']"))
    .find((el) => el !== article && el.querySelector("[data-testid='tweetText'], [lang]"));
  const own = (el: Element) => !quoted || !quoted.contains(el);
  const name = Array.from(article.querySelectorAll("[data-testid='User-Name']")).find(own) ?? article;
  const handle = Array.from(name.querySelectorAll("span, a"))
    .filter(own)
    .map(textOf)
    .find((value) => /^@\w{1,15}$/.test(value));
  const handlePath = handle ? `/${handle.slice(1)}` : "";
  const author = textOf(name.querySelector("[data-testid='User-Name'] span"))
    || Array.from(article.querySelectorAll(`a[href="${handlePath}"]`)).filter(own).map(textOf).find((value) => value && !value.startsWith("@"))
    || undefined;
  const words = Array.from(article.querySelectorAll("[data-testid='tweetText']")).find(own)
    ?? Array.from(article.querySelectorAll("[lang]")).find(own);
  const text = textOf(words);
  const media = collector();
  const photos = Array.from(article.querySelectorAll<HTMLImageElement>("[data-testid='tweetPhoto'] img"));
  for (const img of photos.length ? photos : Array.from(article.querySelectorAll<HTMLImageElement>("img")).filter(isXPhoto)) {
    if (own(img)) addImage(media, img, xLargeImage(img));
  }
  for (const video of Array.from(article.querySelectorAll<HTMLVideoElement>("video"))) {
    if (own(video)) addVideo(media, video);
  }
  return finish("x", xPermalink(article), { text, author, handle, publishedAt: timeOf(article) }, media);
};

// --- TikTok ---

const TIKTOK_VIDEO = /\/@([^/]+)\/video\/(\d+)/;

const captureTikTok = (target: Element | null): PageCapture | null => {
  const container =
    target?.closest("[data-e2e='recommend-list-item-container'], article, [class*='DivItemContainer']") ?? null;
  const root: ParentNode = container ?? document;
  const link = Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href*='/video/']"))
    .map((anchor) => TIKTOK_VIDEO.exec(anchor.getAttribute("href") || ""))
    .find(Boolean);
  const match = container ? link : TIKTOK_VIDEO.exec(window.location.pathname) ?? link;
  if (!match) return null;
  const url = absolute(`/@${match[1]}/video/${match[2]}`);
  const text = textOf(root.querySelector("[data-e2e='browse-video-desc'], [data-e2e='video-desc']"));
  const handle = textOf(root.querySelector("[data-e2e='browse-username'], [data-e2e='video-author-uniqueid']")) || match[1];
  const author = textOf(root.querySelector("[data-e2e='browse-user-nickname'], [data-e2e='video-author-nickname']"));
  const media = collector();
  const video = root.querySelector<HTMLVideoElement>("video");
  if (video) addVideo(media, video);
  return finish("tiktok", url, { text, handle, author: author || handle }, media);
};

// --- YouTube ---

const captureYouTube = (target: Element | null, clickedUrl?: string): PageCapture | null => {
  const candidate = clickedUrl || target?.closest("a[href]")?.getAttribute("href") || window.location.href;
  let videoId: string | null = null;
  let isShort = false;
  try {
    const url = new URL(candidate, window.location.href);
    const short = /^\/shorts\/([^/?#]+)/.exec(url.pathname)?.[1];
    videoId = short ?? url.searchParams.get("v");
    isShort = Boolean(short);
  } catch {}
  if (!videoId) return null;
  const onPage = window.location.href.includes(videoId);
  const url = absolute(isShort ? `/shorts/${videoId}` : `/watch?v=${videoId}`);
  const media = collector();
  addMedia(media, { kind: "image", url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` });
  if (!onPage) {
    // A video in a list: its card has the title and the channel.
    const card = target?.closest("ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytm-shorts-lockup-view-model");
    const title = textOf(card?.querySelector("#video-title, h3")) || textOf(target?.closest("a"));
    const author = textOf(card?.querySelector("ytd-channel-name a, #channel-name a, .ytd-channel-name"));
    return finish("youtube", url, { text: title, author }, media);
  }
  const title = textOf(document.querySelector("h1.ytd-watch-metadata yt-formatted-string, #title h2, h1"))
    || (document.title || "").replace(/\s+-\s+YouTube$/, "");
  const description = textOf(document.querySelector("#description-inline-expander, ytd-text-inline-expander #snippet-text"))
    || document.querySelector('meta[name="description"]')?.getAttribute("content") || "";
  const author = textOf(document.querySelector("ytd-watch-metadata ytd-channel-name a, #owner #channel-name a, ytd-reel-video-renderer[is-active] ytd-channel-name a"));
  const text = [title, description.replace(/\s*(?:Show less|…more|\.\.\.more)\s*$/i, "")].filter(Boolean).join("\n\n");
  return finish("youtube", url, { text, author }, media);
};

/**
 * The post under `target` (what was right-clicked), or, with no target, the
 * post the page is about. Null anywhere else: a plain web page is read by the
 * cloud's own page reader, which is free.
 */
export const capturePost = (target: Element | null, clickedUrl?: string): PageCapture | null => {
  try {
    const site = host();
    if (site === "instagram.com") return captureInstagram(target);
    if (site === "x.com" || site === "twitter.com") return captureX(target);
    if (site === "tiktok.com" || site.endsWith(".tiktok.com")) return captureTikTok(target);
    if (site === "youtube.com") return captureYouTube(target, clickedUrl);
  } catch {}
  return null;
};
