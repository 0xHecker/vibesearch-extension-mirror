import { webLibraryUrl } from "../services/cloud-config";

type OpenableItem = { id: string; url?: string | null; type?: string | null; source?: string | null };

/** Notes, to-do lists and reminders are written and ticked in the web app; the extension opens them there. */
const WRITTEN_TYPES = new Set(["note", "richtext", "task", "reminder"]);

const isWebUrl = (value: string | null | undefined): value is string => {
  if (!value) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
};

/**
 * Where "Open" takes a save: its page for a link, or the web app for anything
 * written in VibeSearch (a note or to-do list has no page of its own, and
 * opening its empty url used to give a blank tab).
 */
export function itemOpenUrl(item: OpenableItem): string {
  const written = WRITTEN_TYPES.has(item.type ?? "") || item.source === "note";
  if (!written && isWebUrl(item.url)) return item.url;
  return `${webLibraryUrl()}item/${encodeURIComponent(item.id)}`;
}
