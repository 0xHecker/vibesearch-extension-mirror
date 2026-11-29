import * as React from "react";
import { Check, ChevronsUpDown, FolderPlus, Lock } from "lucide-react";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@src/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@src/components/ui/popover";
import { cn } from "@src/lib/utils";

export type DestinationSpace = {
  id: string;
  name: string;
  isUnlocked: boolean;
  folders: { id: string; name: string }[];
};

export const NEW_FOLDER = "__new__";

type Props = {
  spaces: DestinationSpace[];
  spaceId: string;
  folderId: string;
  newFolderName: string;
  onChange: (next: { spaceId: string; folderId: string; newFolderName?: string }) => void;
};

const norm = (value: string) => value.trim().toLowerCase();

const score = (name: string, spaceName: string, query: string): number => {
  const n = norm(name);
  if (n === query) return 0;
  if (n.startsWith(query)) return 1;
  if (n.split(/[\s·\-_/]+/).some((word) => word.startsWith(query))) return 2;
  if (n.includes(query)) return 3;
  if (norm(spaceName).includes(query)) return 4;
  return -1;
};

/** One searchable control for "where does this save": every folder in every space, plus create. */
export const DestinationCombobox = ({ spaces, spaceId, folderId, newFolderName, onChange }: Props) => {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const q = norm(query);

  const space = spaces.find((row) => row.id === spaceId);
  const folder = space?.folders.find((row) => row.id === folderId);
  const label = folder
    ? folder.name
    : space
      ? newFolderName.trim()
        ? `New folder “${newFolderName.trim()}”`
        : "New folder"
      : "Choose where to save";

  const unlocked = spaces.filter((row) => row.isUnlocked);
  const locked = spaces.filter((row) => !row.isUnlocked);

  const groups = unlocked
    .map((row) => {
      const folders = q
        ? row.folders
            .map((f) => ({ f, s: score(f.name, row.name, q) }))
            .filter((entry) => entry.s >= 0)
            .sort((a, b) => a.s - b.s || a.f.name.localeCompare(b.f.name))
            .map((entry) => entry.f)
        : [...row.folders].sort((a, b) => a.name.localeCompare(b.name));
      return { space: row, folders };
    })
    .filter((group) => group.folders.length > 0 || !q);

  // Offer creation in the current space first, then the others.
  const createSpaces = q
    ? [...unlocked]
        .sort((a, b) => Number(b.id === spaceId) - Number(a.id === spaceId))
        .filter((row) => !row.folders.some((f) => norm(f.name) === q))
    : [];

  const choose = (next: { spaceId: string; folderId: string; newFolderName?: string }) => {
    onChange(next);
    setOpen(false);
    setQuery("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border-neutral-faded bg-background-neutral px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 truncate">
            {label}
            {space && <span className="text-foreground-tertiary"> · {space.name}</span>}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-foreground-tertiary" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72">
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Search folders or type a new name" />
          <CommandList>
            {groups.length === 0 && createSpaces.length === 0 && (
              <div className="py-6 text-center text-sm text-foreground-secondary">No folder matches.</div>
            )}
            {createSpaces.length > 0 && (
              <CommandGroup heading="Create">
                {createSpaces.map((row) => (
                  <CommandItem
                    key={`create-${row.id}`}
                    value={`create-${row.id}`}
                    onSelect={() => choose({ spaceId: row.id, folderId: NEW_FOLDER, newFolderName: query.trim() })}
                  >
                    <FolderPlus className="size-4 text-foreground-tertiary" />
                    <span className="min-w-0 truncate">New folder “{query.trim()}”</span>
                    <span className="ml-auto shrink-0 text-xs text-foreground-tertiary">{row.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {groups.map(({ space: row, folders }) => (
              <CommandGroup key={row.id} heading={row.name}>
                {folders.map((f) => (
                  <CommandItem
                    key={f.id}
                    value={`${row.id}:${f.id}`}
                    onSelect={() => choose({ spaceId: row.id, folderId: f.id })}
                  >
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <Check
                      className={cn("size-4", row.id === spaceId && f.id === folderId ? "opacity-100" : "opacity-0")}
                    />
                  </CommandItem>
                ))}
                {!q && (
                  <CommandItem
                    value={`new-${row.id}`}
                    onSelect={() => choose({ spaceId: row.id, folderId: NEW_FOLDER, newFolderName: "" })}
                  >
                    <FolderPlus className="size-4 text-foreground-tertiary" />
                    <span className="text-foreground-secondary">New folder in {row.name}</span>
                  </CommandItem>
                )}
              </CommandGroup>
            ))}
            {!q && locked.length > 0 && (
              <CommandGroup heading="Locked">
                {locked.map((row) => (
                  <CommandItem key={row.id} value={`locked-${row.id}`} disabled>
                    <Lock className="size-4" />
                    <span>{row.name}</span>
                    <span className="ml-auto text-xs">Unlock to save here</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
