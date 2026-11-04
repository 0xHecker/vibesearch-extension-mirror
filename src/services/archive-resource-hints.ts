/** Above this, a data address is a real image and not a loading placeholder. */
const PLACEHOLDER_IMAGE_MAX_LENGTH = 1024;
/** No screen shows detail past this density, and page weight grows with its square. */
const MAX_IMAGE_DENSITY = 2;
const UNSIZED_IMAGE_TARGET_WIDTH = 1200;

export const isPlaceholderImageSource = (value: string | null | undefined): boolean => {
  const source = value?.trim() ?? "";
  if (!source) return true;
  return /^data:/i.test(source) && source.length <= PLACEHOLDER_IMAGE_MAX_LENGTH;
};

/**
 * Whether a captured `src` holds the picture itself. A failed fetch leaves `data:,`.
 * What the page had loaded is real at any size; otherwise a short address may be
 * the lazy-loading placeholder the capture copied.
 */
export const isEmbeddedImage = (value: string | null | undefined, imageLoaded: boolean): boolean => {
  const source = value?.trim() ?? "";
  if (!/^data:/i.test(source) || /^data:,*$/i.test(source)) return false;
  return imageLoaded || !isPlaceholderImageSource(source);
};

type SrcsetCandidate = { url: string; width?: number; density?: number };

const parseSrcset = (srcset: string): SrcsetCandidate[] => {
  const candidates: SrcsetCandidate[] = [];
  let position = 0;
  while (position < srcset.length) {
    while (position < srcset.length && /[\s,]/.test(srcset[position]!)) position += 1;
    const urlStart = position;
    while (position < srcset.length && !/\s/.test(srcset[position]!)) position += 1;
    const url = srcset.slice(urlStart, position);
    if (!url) break;
    if (url.endsWith(",")) {
      candidates.push({ url: url.replace(/,+$/, ""), density: 1 });
      continue;
    }
    const descriptorEnd = srcset.indexOf(",", position);
    const end = descriptorEnd < 0 ? srcset.length : descriptorEnd;
    const descriptor = srcset.slice(position, end).trim();
    position = end + 1;
    const width = /^(\d+)w$/.exec(descriptor);
    const density = /^([\d.]+)x$/.exec(descriptor);
    if (width) candidates.push({ url, width: Number(width[1]) });
    else candidates.push({ url, density: density ? Number(density[1]) : 1 });
  }
  return candidates;
};

/**
 * Pick what a browser would load for an image it has not loaded yet. Pages often
 * list a very large `src`; a saved page needs only as much as it shows, and a
 * snapshot's image budget is shared by the whole page.
 */
export const pickSrcsetCandidate = (
  srcset: string,
  cssWidth: number,
  devicePixelRatio: number,
): string | null => {
  const candidates = parseSrcset(srcset);
  if (!candidates.length) return null;
  const density = Math.max(1, Math.min(MAX_IMAGE_DENSITY, devicePixelRatio || 1));
  const smallestAtLeast = (values: Array<{ url: string; size: number }>, target: number) => {
    const sorted = values.sort((left, right) => left.size - right.size);
    return (sorted.find((value) => value.size >= target) ?? sorted[sorted.length - 1])!.url;
  };
  const widths = candidates.flatMap((candidate) =>
    candidate.width ? [{ url: candidate.url, size: candidate.width }] : []);
  if (widths.length) {
    const target = cssWidth > 0 ? cssWidth * density : UNSIZED_IMAGE_TARGET_WIDTH;
    return smallestAtLeast(widths, target);
  }
  return smallestAtLeast(candidates.map((candidate) => ({ url: candidate.url, size: candidate.density ?? 1 })), density);
};

const CSS_DATA_URL = /url\(\s*(['"]?)data:([^)]*)\1\s*\)/gi;

const hasUsableEmbeddedCssResource = (css: string): boolean => {
  CSS_DATA_URL.lastIndex = 0;
  for (const match of css.matchAll(CSS_DATA_URL)) {
    const payload = (match[2] ?? "").trim();
    if (payload && payload !== ",") return true;
  }
  return false;
};

/**
 * Keep SingleFile's readable data URI rule last, while retaining the original
 * network rule for the API to complete when the page-level fetch was blocked.
 */
export const mergeCapturedCssWithOriginal = (
  original: string,
  captured: string | null | undefined,
  kind: "declaration" | "stylesheet",
): string => {
  const current = captured?.trim() ?? "";
  if (!current || current === original.trim() || !hasUsableEmbeddedCssResource(current)) return original;
  if (!original.trim()) return current;
  if (kind === "stylesheet") return `${original}\n${current}`;
  const prefix = original.trimEnd().endsWith(";") ? original.trimEnd() : `${original.trimEnd()};`;
  return `${prefix}${current}`;
};
