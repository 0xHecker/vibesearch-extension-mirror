import * as React from "react";
import { ArchiveRestore, ChevronLeft, ChevronRight, Clock, Loader2, Trash2 } from "lucide-react";
import { Button } from "@src/components/ui/button";
import { Checkbox } from "@src/components/ui/checkbox";
import { ConfirmDialog } from "@src/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@src/components/ui/dialog";
import type { BinEntry } from "@src/common/bin";
import { formatBinRemainingLabel } from "./sidebar-sort";

export interface BinViewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: BinEntry[];
  total: number;
  page: number;
  hasMore: boolean;
  loading: boolean;
  now: number;
  onNextPage: () => void;
  onPreviousPage: () => void;
  onRestore: (entry: BinEntry) => void;
  onRequestDelete: (entry: BinEntry) => void;
  onRestoreMany: (entries: BinEntry[]) => Promise<void>;
  onDeleteMany: (entries: BinEntry[]) => Promise<void>;
  onEmpty: () => Promise<void>;
}

const entryKey = (entry: BinEntry) => `${entry.kind}:${entry.id}`;

export function BinView({
  open,
  onOpenChange,
  entries,
  total,
  page,
  hasMore,
  loading,
  now,
  onNextPage,
  onPreviousPage,
  onRestore,
  onRequestDelete,
  onRestoreMany,
  onDeleteMany,
  onEmpty,
}: BinViewProps) {
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [confirm, setConfirm] = React.useState<"selected" | "empty" | null>(null);
  const [working, setWorking] = React.useState(false);
  // Selection belongs to the page on screen; a new page or a refreshed list starts clean.
  React.useEffect(() => {
    setSelected((current) => {
      const visible = new Set(entries.map(entryKey));
      const kept = [...current].filter((key) => visible.has(key));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [entries]);
  React.useEffect(() => {
    if (!open) setSelected(new Set());
  }, [open]);
  const selectedEntries = entries.filter((entry) => selected.has(entryKey(entry)));
  const allSelected = entries.length > 0 && selectedEntries.length === entries.length;
  const toggle = (entry: BinEntry) =>
    setSelected((current) => {
      const next = new Set(current);
      const key = entryKey(entry);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const run = async (work: () => Promise<void>) => {
    setWorking(true);
    try {
      await work();
      setSelected(new Set());
    } finally {
      setWorking(false);
    }
  };
  const selectedLabel = `${selectedEntries.length} selected ${selectedEntries.length === 1 ? "item" : "items"}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[520px] max-w-[calc(100vw-2rem)] sm:max-w-[520px] gap-0 p-0 overflow-hidden" showCloseButton>
        <DialogHeader className="border-b border-border-neutral-faded px-5 py-4 text-left">
          <DialogTitle className="flex items-center gap-2 text-[17px]">
            <Trash2 className="size-4 text-foreground-icon" />
            Bin
            {total > 0 && (
              <span className="rounded-full bg-background-page-secondary px-2 py-0.5 text-xs font-medium text-foreground-secondary">
                {total}
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-[13px]">
            Items moved to the bin are kept here until their countdown ends, then removed automatically.
          </DialogDescription>
        </DialogHeader>

        {entries.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border-neutral-faded px-5 py-2.5">
            <label className="mr-auto inline-flex cursor-pointer items-center gap-2 text-[13px] text-foreground-secondary">
              <Checkbox
                className="size-4"
                checked={allSelected ? true : selectedEntries.length > 0 ? "indeterminate" : false}
                disabled={working}
                onCheckedChange={() =>
                  setSelected(allSelected ? new Set() : new Set(entries.map(entryKey)))
                }
                aria-label={allSelected ? "Clear selection" : "Select everything on this page"}
              />
              {selectedEntries.length > 0 ? `${selectedEntries.length} selected` : "Select all"}
            </label>
            {selectedEntries.length > 0 ? (
              <>
                <Button type="button" variant="outline" size="sm" disabled={working} onClick={() => void run(() => onRestoreMany(selectedEntries))}>
                  {working ? <Loader2 className="size-4 animate-spin" /> : <ArchiveRestore className="size-4" />}
                  Restore selected
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={working} className="text-foreground-danger" onClick={() => setConfirm("selected")}>
                  <Trash2 className="size-4" />
                  Delete forever
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={working} className="text-foreground-danger" onClick={() => setConfirm("empty")}>
                {working ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                Empty Bin
              </Button>
            )}
          </div>
        )}

        <div className="max-h-[60vh] min-h-[180px] overflow-y-auto scrollbar-subtle px-3 py-3">
          {loading && entries.length === 0 ? (
            <div className="flex h-[180px] items-center justify-center gap-2 text-sm text-foreground-secondary">
              <Loader2 className="size-4 animate-spin" />
              Loading bin…
            </div>
          ) : entries.length === 0 ? (
            <div className="flex h-[180px] flex-col items-center justify-center gap-2 text-center">
              <div className="grid size-11 place-items-center rounded-full bg-background-page-secondary">
                <Trash2 className="size-5 text-foreground-tertiary" />
              </div>
              <p className="text-sm font-medium text-foreground-neutral">The bin is empty</p>
              <p className="max-w-[280px] text-[13px] text-foreground-secondary">
                When you move something to the bin, it shows up here so you can restore it.
              </p>
            </div>
          ) : (
            <ul className="space-y-1">
              {entries.map((entry) => (
                <li
                  key={`${entry.kind}:${entry.id}`}
                  className="group flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-background-neutral-faded/60"
                >
                  <Checkbox
                    className="size-4 shrink-0"
                    checked={selected.has(entryKey(entry))}
                    disabled={working}
                    onCheckedChange={() => toggle(entry)}
                    aria-label={`Select ${entry.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium text-foreground-neutral">{entry.name}</div>
                    <div className="truncate text-xs text-foreground-tertiary">{entry.subtitle}</div>
                    <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-foreground-tertiary">
                      <Clock className="size-3" />
                      {formatBinRemainingLabel(entry.purgeAt, now)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button type="button" variant="outline" size="sm" onClick={() => onRestore(entry)}>
                      <ArchiveRestore className="size-4" />
                      Restore
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 text-foreground-tertiary hover:text-foreground-danger"
                      onClick={() => onRequestDelete(entry)}
                      title="Delete permanently"
                      aria-label={`Delete ${entry.name} permanently`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {total > 0 && (page > 1 || hasMore) && (
          <div className="flex items-center justify-between gap-3 border-t border-border-neutral-faded px-4 py-3">
            <span className="text-xs text-foreground-tertiary" aria-live="polite">
              Page {page} · {entries.length} shown of {total}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={onPreviousPage}
              >
                <ChevronLeft className="size-4" />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasMore || loading}
                onClick={onNextPage}
              >
                Next
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(next) => { if (!next) setConfirm(null); }}
        variant="danger"
        title={confirm === "empty" ? "Empty the Bin?" : `Delete ${selectedLabel} forever?`}
        description={confirm === "empty"
          ? `Everything in the Bin (${total}) is deleted now and cannot be recovered. Spaces and tab groups delete with everything inside them.`
          : "They are deleted now and cannot be recovered. Spaces and tab groups delete with everything inside them."}
        confirmLabel={confirm === "empty" ? "Empty Bin" : "Delete forever"}
        onConfirm={async () => {
          const target = confirm;
          setConfirm(null);
          await run(() => (target === "empty" ? onEmpty() : onDeleteMany(selectedEntries)));
        }}
      />
    </Dialog>
  );
}

export default BinView;
