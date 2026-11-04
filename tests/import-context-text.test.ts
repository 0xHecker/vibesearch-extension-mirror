import { expect, test } from "bun:test";
import { contextText } from "@src/workers/background/import-context";
import type { ImportClickContext } from "@src/workers/background/import-types";

const context = (over: Partial<ImportClickContext> = {}) => ({
  capturedAt: 1_793_815_036_571,
  tabTitle: "A page",
  pageUrl: "https://a.test/page",
  linkUrl: "https://a.test/link",
  mediaUrl: "https://a.test/image.png",
  ...over,
}) as ImportClickContext;

test("a saved page has no bookkeeping in its visible text", () => {
  expect(contextText(context())).toBe("");
});

test("text the user selected is kept as the saved text", () => {
  expect(contextText(context({ selectionText: "The part I wanted" }))).toBe("The part I wanted");
});
