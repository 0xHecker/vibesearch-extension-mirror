import { expect, test } from "bun:test";
import {
  isEmbeddedImage,
  isPlaceholderImageSource,
  mergeCapturedCssWithOriginal,
  pickSrcsetCandidate,
} from "@src/services/archive-resource-hints";

test("captured CSS data resources override the original network fallback", () => {
  const original = "background-image:url('/protected.png');color:red";
  const captured = "background-image:url(data:image/png;base64,AAAA);color:red";

  const merged = mergeCapturedCssWithOriginal(original, captured, "declaration");

  expect(merged.indexOf(original)).toBe(0);
  expect(merged.indexOf(captured)).toBeGreaterThan(merged.indexOf(original));
  expect(merged).toContain(";background-image:url(data:image/png;base64,AAAA)");
});

test("stylesheet capture retains original rules before embedded replacements", () => {
  const original = ".hero{background:url('/protected.png')}";
  const captured = ".hero{background:url('data:image/png;base64,AAAA')}";

  expect(mergeCapturedCssWithOriginal(original, captured, "stylesheet")).toBe(
    `${original}\n${captured}`,
  );
});

test("failed, empty, and unchanged CSS captures do not duplicate rules", () => {
  const original = "background:url('/image.png')";

  expect(mergeCapturedCssWithOriginal(original, "background:url(data:,)", "declaration")).toBe(original);
  expect(mergeCapturedCssWithOriginal(original, "background:none", "declaration")).toBe(original);
  expect(mergeCapturedCssWithOriginal(original, original, "declaration")).toBe(original);
  expect(mergeCapturedCssWithOriginal(original, "", "declaration")).toBe(original);
});

const SRCSET = "https://a.test/256.jpg 256w, https://a.test/640.jpg 640w, https://a.test/1200.jpg 1200w, https://a.test/2400.jpg 2400w";

test("the smallest candidate that still fills the image is chosen", () => {
  expect(pickSrcsetCandidate(SRCSET, 300, 2)).toBe("https://a.test/640.jpg");
  expect(pickSrcsetCandidate(SRCSET, 100, 2)).toBe("https://a.test/256.jpg");
  expect(pickSrcsetCandidate(SRCSET, 5000, 1)).toBe("https://a.test/2400.jpg");
});

test("density candidates and addresses with commas are read", () => {
  expect(pickSrcsetCandidate("https://a.test/1.png 1x, https://a.test/2.png 2x", 100, 2)).toBe("https://a.test/2.png");
  expect(pickSrcsetCandidate("https://a.test/1.png, https://a.test/2.png 2x", 100, 1)).toBe("https://a.test/1.png");
  expect(pickSrcsetCandidate("https://a.test/w_300,h_200/x.jpg 300w, https://a.test/w_900,h_600/x.jpg 900w", 300, 1))
    .toBe("https://a.test/w_300,h_200/x.jpg");
  expect(pickSrcsetCandidate("", 100, 1)).toBeNull();
});

test("an image not sized yet asks for a page-width candidate, and a very sharp screen is capped", () => {
  expect(pickSrcsetCandidate(SRCSET, 0, 1)).toBe("https://a.test/1200.jpg");
  expect(pickSrcsetCandidate(SRCSET, 600, 4)).toBe("https://a.test/1200.jpg");
});

test("a placeholder is not a saved image", () => {
  expect(isPlaceholderImageSource("data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==")).toBe(true);
  expect(isPlaceholderImageSource("data:,")).toBe(true);
  expect(isPlaceholderImageSource("")).toBe(true);
  expect(isPlaceholderImageSource(null)).toBe(true);
  expect(isPlaceholderImageSource(`data:image/png;base64,${"A".repeat(4096)}`)).toBe(false);
  expect(isPlaceholderImageSource("https://a.test/1.png")).toBe(false);
});

test("a picture the page really loaded counts as saved however small it is", () => {
  const smallIcon = `data:image/png;base64,${"A".repeat(120)}`;
  expect(isEmbeddedImage(smallIcon, true)).toBe(true);
  expect(isEmbeddedImage(`data:image/png;base64,${"A".repeat(4096)}`, true)).toBe(true);
});

test("an image the page had not loaded needs more than a placeholder", () => {
  expect(isEmbeddedImage("data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", false)).toBe(false);
  expect(isEmbeddedImage(`data:image/png;base64,${"A".repeat(4096)}`, false)).toBe(true);
});

test("a resource the capture could not fetch is not a saved image", () => {
  for (const imageLoaded of [true, false]) {
    expect(isEmbeddedImage("data:,", imageLoaded)).toBe(false);
    expect(isEmbeddedImage("", imageLoaded)).toBe(false);
    expect(isEmbeddedImage(null, imageLoaded)).toBe(false);
    expect(isEmbeddedImage("https://a.test/1.png", imageLoaded)).toBe(false);
  }
});
