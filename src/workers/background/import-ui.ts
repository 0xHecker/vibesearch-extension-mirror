import type { ScreenshotRegionSelectionResult } from "@src/workers/background/import-types";
import { executeScriptInTab } from "@src/workers/background/browser-tab-runtime";

type ToastActionPayload = {
  itemId?: string;
  primaryUrl?: string;
};

type DestinationActionPayload = ToastActionPayload & {
  pendingId?: string;
};

export const showBrandedToast = async (
  tab: chrome.tabs.Tab | undefined,
  message: string,
  actions?: Array<{
    label: string;
    action: string;
    payload?: ToastActionPayload;
  }>,
  duration = 4000,
) => {
  await executeScriptInTab(
    tab,
    (payload: {
      message: string;
      actions?: Array<{
        label: string;
        action: string;
        payload?: ToastActionPayload;
      }>;
      duration: number;
    }) => {
      try {
        const TOKENS = {
          bg: "#ffffff",
          border: "#c6c6c6",
          accent: "#ff4d4d",
          accentFaded: "#ffe5e5",
          text: "#212121",
          shadow: "0px 20px 35px rgba(15, 23, 42, 0.18)",
          radius: "10px",
          radiusSm: "6px",
          fontSans: '"Neutral Sans", ui-sans-serif, system-ui, sans-serif',
        };

        const rootId = "__vibesearch_toast_root__";
        let root = document.getElementById(rootId);
        if (!root) {
          root = document.createElement("div");
          root.id = rootId;
          const shadow = root.attachShadow({ mode: "open" });
          const container = document.createElement("div");
          container.id = "container";
          Object.assign(container.style, {
            position: "fixed",
            right: "16px",
            bottom: "16px",
            zIndex: "2147483647",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            pointerEvents: "none",
            fontFamily: TOKENS.fontSans,
          });
          shadow.appendChild(container);
          document.documentElement.appendChild(root);
        }

        const shadow = root.shadowRoot!;
        const container = shadow.getElementById("container")!;

        const toast = document.createElement("div");
        Object.assign(toast.style, {
          maxWidth: "380px",
          minWidth: "280px",
          padding: "12px 14px",
          borderRadius: TOKENS.radius,
          background: TOKENS.bg,
          border: `1px solid ${TOKENS.border}`,
          boxShadow: TOKENS.shadow,
          display: "flex",
          alignItems: "center",
          gap: "12px",
          pointerEvents: "auto",
          fontSize: "13px",
          lineHeight: "1.4",
          color: TOKENS.text,
          fontFamily: TOKENS.fontSans,
        });

        const messageEl = document.createElement("div");
        messageEl.textContent = payload.message;
        Object.assign(messageEl.style, { flex: "1", fontWeight: "500" });
        toast.appendChild(messageEl);

        if (payload.actions && payload.actions.length > 0) {
          const actionsRow = document.createElement("div");
          Object.assign(actionsRow.style, {
            display: "flex",
            gap: "8px",
            alignItems: "center",
            flexWrap: "wrap",
          });

          for (const action of payload.actions) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = action.label;
            Object.assign(btn.style, {
              padding: "5px 10px",
              borderRadius: TOKENS.radiusSm,
              border: `1px solid ${TOKENS.accent}`,
              background: "transparent",
              color: TOKENS.accent,
              fontSize: "12px",
              fontWeight: "600",
              cursor: "pointer",
              fontFamily: TOKENS.fontSans,
              transition: "all 150ms",
            });
            btn.addEventListener("mouseenter", () => {
              btn.style.background = TOKENS.accentFaded;
            });
            btn.addEventListener("mouseleave", () => {
              btn.style.background = "transparent";
            });
            btn.addEventListener("click", () => {
              chrome.runtime.sendMessage({
                target: "background",
                type: action.action,
                payload: action.payload,
              });
              toast.remove();
              if (container.childElementCount === 0) root!.remove();
            });
            actionsRow.appendChild(btn);
          }

          toast.appendChild(actionsRow);
        }

        container.appendChild(toast);

        if (payload.duration > 0) {
          setTimeout(() => {
            toast.remove();
            if (container.childElementCount === 0) root!.remove();
          }, payload.duration);
        }
      } catch {}
    },
    [{ message, actions, duration }],
  );
};

export type DestinationPickerSpace = {
  spaceId: string;
  spaceName: string;
  folders: Array<{ folderId: string; folderName: string; usedAt: number }>;
};

export type DestinationPickerAction = {
  label: string;
  action: string;
  payload?: ToastActionPayload;
};

export type DestinationPickerOptions = {
  /** Save on its own after this long, unless the person is using the picker. */
  autoSave?: { timeoutMs: number; targetLabel: string };
  /** Offer a space with no folders yet; the save makes its first folder. */
  allowSpaceDirectSave?: boolean;
  /** Offer "New folder" for what was typed, in `createSpaceId`. */
  allowCreate?: boolean;
  createSpaceId?: string;
  /** A line under the title, e.g. where the item is now. */
  subtitle?: string;
  /** Text buttons in the footer (Undo, Open). */
  actions?: DestinationPickerAction[];
  /** Close on its own after this long, unless the person is using the picker. */
  dismissAfterMs?: number;
};

/**
 * Where a save goes, chosen on the page: one search box over every folder in
 * every unlocked space, recent folders first, arrow keys and Enter to pick.
 * Picking sends `confirmAction` with `{ folderId, spaceId, newFolderName? }`.
 */
export const showDestinationPickerToast = async (
  tab: chrome.tabs.Tab | undefined,
  title: string,
  spaces: DestinationPickerSpace[],
  confirmAction: string,
  extraPayload: DestinationActionPayload = {},
  options: DestinationPickerOptions = {},
) => {
  await executeScriptInTab(
    tab,
    (payload: {
      title: string;
      subtitle: string;
      spaces: DestinationPickerSpace[];
      confirmAction: string;
      extraPayload: DestinationActionPayload;
      autoSave: { timeoutMs: number; targetLabel: string } | null;
      allowSpaceDirectSave: boolean;
      allowCreate: boolean;
      createSpaceId: string;
      actions: DestinationPickerAction[];
      dismissAfterMs: number;
    }) => {
      try {
        const TOKENS = {
          bg: "#ffffff",
          border: "#d4d4d4",
          divider: "#ececec",
          accent: "#e5352f",
          highlight: "#fdeceb",
          text: "#1f1f1f",
          textMuted: "#666666",
          fontSans: '"Neutral Sans", ui-sans-serif, system-ui, sans-serif',
        };
        const rootId = "__vibesearch_picker_root__";
        document.getElementById(rootId)?.remove();

        const root = document.createElement("div");
        root.id = rootId;
        const shadow = root.attachShadow({ mode: "open" });
        const style = document.createElement("style");
        style.textContent = `
          :host { all: initial; }
          * { box-sizing: border-box; }
          .panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 340px;
            max-width: calc(100vw - 32px); max-height: min(460px, calc(100vh - 32px)); display: flex; flex-direction: column;
            background: ${TOKENS.bg}; color: ${TOKENS.text}; border: 1px solid ${TOKENS.border}; border-radius: 12px;
            box-shadow: 0 18px 40px rgba(15, 23, 42, 0.18); font: 13px/1.4 ${TOKENS.fontSans}; overflow: hidden;
            animation: rise 180ms cubic-bezier(0.22, 1, 0.36, 1); }
          @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
          @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
          .head { display: flex; align-items: flex-start; gap: 8px; padding: 12px 12px 8px 14px; }
          .titles { flex: 1; min-width: 0; }
          .title { font-weight: 600; }
          .subtitle { color: ${TOKENS.textMuted}; font-size: 12px; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .close { border: 0; background: transparent; color: ${TOKENS.textMuted}; font-size: 18px; line-height: 1;
            width: 28px; height: 28px; border-radius: 6px; cursor: pointer; flex: none; }
          .close:hover, .close:focus-visible { background: #f2f2f2; color: ${TOKENS.text}; outline: none; }
          .search { margin: 0 12px 8px; padding: 8px 10px; border: 1px solid ${TOKENS.border}; border-radius: 8px;
            font: inherit; color: inherit; background: #fff; width: calc(100% - 24px); outline: none; }
          .search:focus { border-color: ${TOKENS.accent}; box-shadow: 0 0 0 3px ${TOKENS.highlight}; }
          .search::placeholder { color: #767676; }
          .search::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
          .list { overflow-y: auto; flex: 1; padding: 0 6px 6px; overscroll-behavior: contain; }
          .group { padding: 8px 8px 4px; font-size: 11px; font-weight: 600; color: ${TOKENS.textMuted}; }
          .row { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 7px; cursor: pointer; }
          .row[aria-selected="true"] { background: ${TOKENS.highlight}; }
          .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .hint { flex: none; max-width: 45%; font-size: 11px; color: ${TOKENS.textMuted}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .create .name { color: ${TOKENS.accent}; font-weight: 600; }
          .empty { padding: 14px 10px; color: ${TOKENS.textMuted}; }
          .foot { display: flex; align-items: center; gap: 4px; padding: 6px 8px 8px 8px; border-top: 1px solid ${TOKENS.divider}; }
          .act { border: 0; background: transparent; color: ${TOKENS.accent}; font: 600 12px ${TOKENS.fontSans}; padding: 5px 8px;
            border-radius: 6px; cursor: pointer; }
          .act:hover, .act:focus-visible { background: ${TOKENS.highlight}; outline: none; }
          .note { margin-left: auto; font-size: 11px; color: ${TOKENS.textMuted}; padding-right: 6px; text-align: right; }
        `;
        shadow.appendChild(style);

        type Option = { kind: "folder" | "space" | "create"; label: string; hint: string; folderId: string; spaceId: string; newFolderName?: string };
        const folders = payload.spaces.flatMap((space) =>
          space.folders.map((folder) => ({
            kind: "folder" as const,
            label: folder.folderName || "Untitled",
            hint: space.spaceName,
            folderId: folder.folderId,
            spaceId: space.spaceId,
            usedAt: folder.usedAt,
          })),
        );
        const emptySpaces: Option[] = payload.allowSpaceDirectSave
          ? payload.spaces.filter((space) => space.folders.length === 0).map((space) => ({
            kind: "space", label: space.spaceName, hint: "makes a folder", folderId: "", spaceId: space.spaceId,
          }))
          : [];
        const createSpace = payload.spaces.find((space) => space.spaceId === payload.createSpaceId) ?? payload.spaces[0];

        let closed = false;
        let timer: ReturnType<typeof setInterval> | null = null;
        const dismiss = () => {
          if (closed) return;
          closed = true;
          if (timer !== null) clearInterval(timer);
          window.removeEventListener("keydown", onWindowKey, true);
          root.remove();
        };
        const send = (type: string, body: Record<string, unknown> | undefined) => {
          try {
            void chrome.runtime.sendMessage({ target: "background", type, payload: body });
          } catch {}
        };
        const choose = (option: Option, auto = false) => {
          if (closed) return;
          send(payload.confirmAction, {
            ...payload.extraPayload,
            folderId: option.folderId,
            spaceId: option.spaceId,
            autoSave: auto,
            ...(option.newFolderName ? { newFolderName: option.newFolderName } : {}),
          });
          dismiss();
        };

        const panel = document.createElement("div");
        panel.className = "panel";
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", payload.title);

        const head = document.createElement("div");
        head.className = "head";
        const titles = document.createElement("div");
        titles.className = "titles";
        const titleEl = document.createElement("div");
        titleEl.className = "title";
        titleEl.textContent = payload.title;
        titles.appendChild(titleEl);
        if (payload.subtitle) {
          const subtitleEl = document.createElement("div");
          subtitleEl.className = "subtitle";
          subtitleEl.textContent = payload.subtitle;
          subtitleEl.title = payload.subtitle;
          titles.appendChild(subtitleEl);
        }
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "close";
        closeBtn.textContent = "×";
        closeBtn.setAttribute("aria-label", "Close");
        closeBtn.addEventListener("click", dismiss);
        head.append(titles, closeBtn);

        const search = document.createElement("input");
        search.className = "search";
        search.type = "search";
        search.placeholder = folders.length ? "Search folders" : "Name a new folder";
        search.setAttribute("aria-label", "Search folders");
        search.setAttribute("role", "combobox");
        search.setAttribute("aria-expanded", "true");
        search.setAttribute("aria-controls", "vs-folder-list");
        search.autocomplete = "off";
        search.spellcheck = false;

        const list = document.createElement("div");
        list.className = "list";
        list.id = "vs-folder-list";
        list.setAttribute("role", "listbox");

        let options: Option[] = [];
        let active = 0;
        const rows: HTMLElement[] = [];
        const setActive = (index: number, scroll = true) => {
          if (!options.length) return;
          active = (index + options.length) % options.length;
          rows.forEach((row, i) => row.setAttribute("aria-selected", i === active ? "true" : "false"));
          const row = rows[active];
          if (row) {
            search.setAttribute("aria-activedescendant", row.id);
            if (scroll) row.scrollIntoView({ block: "nearest" });
          }
        };
        const addGroup = (label: string) => {
          const group = document.createElement("div");
          group.className = "group";
          group.textContent = label;
          group.setAttribute("role", "presentation");
          list.appendChild(group);
        };
        const addRow = (option: Option) => {
          const index = options.length;
          options.push(option);
          const row = document.createElement("div");
          row.className = option.kind === "create" ? "row create" : "row";
          row.id = `vs-folder-${index}`;
          row.setAttribute("role", "option");
          const name = document.createElement("span");
          name.className = "name";
          name.textContent = option.label;
          const hint = document.createElement("span");
          hint.className = "hint";
          hint.textContent = option.hint;
          row.append(name, hint);
          row.addEventListener("mousemove", () => { if (active !== index) setActive(index, false); });
          row.addEventListener("mousedown", (event) => event.preventDefault());
          row.addEventListener("click", () => choose(option));
          rows.push(row);
          list.appendChild(row);
        };
        const normalize = (value: string) => value.toLocaleLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
        const render = () => {
          list.textContent = "";
          options = [];
          rows.length = 0;
          const query = search.value.trim();
          const q = normalize(query);
          if (!q) {
            const recent = folders.filter((folder) => folder.usedAt > 0).sort((a, b) => b.usedAt - a.usedAt).slice(0, 5);
            const recentIds = new Set(recent.map((folder) => folder.folderId));
            if (recent.length) {
              addGroup("Recent");
              recent.forEach(addRow);
            }
            for (const space of payload.spaces) {
              const rest = folders.filter((folder) => folder.spaceId === space.spaceId && !recentIds.has(folder.folderId))
                .sort((a, b) => a.label.localeCompare(b.label));
              if (!rest.length) continue;
              addGroup(space.spaceName);
              rest.forEach((folder) => addRow({ ...folder, hint: "" }));
            }
            if (emptySpaces.length) {
              addGroup("Spaces without folders");
              emptySpaces.forEach(addRow);
            }
          } else {
            const scored = folders.flatMap((folder) => {
              const name = normalize(folder.label);
              const space = normalize(folder.hint);
              const score = name === q ? 0 : name.startsWith(q) ? 1 : name.split(/[\s·/_-]+/).some((word) => word.startsWith(q)) ? 2
                : name.includes(q) ? 3 : space.includes(q) ? 4 : -1;
              return score < 0 ? [] : [{ folder, score }];
            }).sort((a, b) => a.score - b.score || b.folder.usedAt - a.folder.usedAt || a.folder.label.localeCompare(b.folder.label));
            scored.forEach(({ folder }) => addRow(folder));
            emptySpaces.filter((space) => normalize(space.label).includes(q)).forEach(addRow);
            const exact = folders.some((folder) => normalize(folder.label) === q && folder.spaceId === createSpace?.spaceId);
            if (payload.allowCreate && createSpace && !exact) {
              addRow({ kind: "create", label: `New folder “${query.slice(0, 80)}”`, hint: createSpace.spaceName, folderId: "", spaceId: createSpace.spaceId, newFolderName: query.slice(0, 120) });
            }
            if (!options.length) {
              const empty = document.createElement("div");
              empty.className = "empty";
              empty.textContent = `No folder matches “${query.slice(0, 60)}”.`;
              list.appendChild(empty);
            }
          }
          setActive(0, false);
          list.scrollTop = 0;
        };

        // Keys typed here are the picker's: a page must not act on them (X and YouTube bind single letters).
        for (const type of ["keydown", "keyup", "keypress"]) {
          search.addEventListener(type, (event) => event.stopPropagation());
        }
        search.addEventListener("keydown", (event) => {
          interacted();
          if (event.key === "ArrowDown") { event.preventDefault(); setActive(active + 1); }
          else if (event.key === "ArrowUp") { event.preventDefault(); setActive(active - 1); }
          else if (event.key === "Enter") { event.preventDefault(); const option = options[active]; if (option) choose(option); }
          else if (event.key === "Escape") { event.preventDefault(); dismiss(); }
        });
        search.addEventListener("input", () => { interacted(); render(); });

        panel.append(head, search, list);

        const foot = document.createElement("div");
        foot.className = "foot";
        for (const action of payload.actions) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "act";
          button.textContent = action.label;
          button.addEventListener("click", () => { send(action.action, action.payload); dismiss(); });
          foot.appendChild(button);
        }
        const note = document.createElement("div");
        note.className = "note";
        note.setAttribute("aria-live", "polite");
        foot.appendChild(note);
        if (payload.actions.length || payload.autoSave) panel.appendChild(foot);

        // A countdown runs only while the person isn't using the picker. The search box
        // is focused on open, so focus alone is not use: a key press or the pointer is.
        let engaged = false;
        let touched = false;
        const interacted = () => { touched = true; };
        panel.addEventListener("pointerenter", () => { engaged = true; });
        panel.addEventListener("pointerleave", () => { engaged = false; });
        panel.addEventListener("keydown", interacted);
        const deadline = payload.autoSave?.timeoutMs ?? payload.dismissAfterMs;
        if (deadline > 0) {
          let remaining = deadline;
          let last = Date.now();
          const paint = () => {
            if (!payload.autoSave) { note.textContent = ""; return; }
            note.textContent = engaged || touched
              ? "Pick a folder"
              : `Saving to ${payload.autoSave.targetLabel} in ${Math.max(0, Math.ceil(remaining / 1000))}s`;
          };
          paint();
          timer = setInterval(() => {
            const now = Date.now();
            if (!engaged && !touched) remaining -= now - last;
            last = now;
            if (remaining <= 0) {
              // No choice made: a screenshot goes to its usual folder; a saved item just stays put.
              if (payload.autoSave) choose({ kind: "folder", label: "", hint: "", folderId: "", spaceId: "" }, true);
              else dismiss();
              return;
            }
            paint();
          }, 200);
        }

        const onWindowKey = (event: KeyboardEvent) => {
          if (event.key === "Escape" && !closed) dismiss();
        };
        window.addEventListener("keydown", onWindowKey, true);

        render();
        shadow.appendChild(panel);
        document.documentElement.appendChild(root);
        search.focus({ preventScroll: true });
      } catch {}
    },
    [
      {
        title,
        subtitle: options.subtitle ?? "",
        spaces,
        confirmAction,
        extraPayload,
        autoSave: options.autoSave ?? null,
        allowSpaceDirectSave: options.allowSpaceDirectSave === true,
        allowCreate: options.allowCreate === true,
        createSpaceId: options.createSpaceId ?? "",
        actions: options.actions ?? [],
        dismissAfterMs: options.dismissAfterMs ?? 0,
      },
    ],
  );
};

export const selectScreenshotRegion = async (
  tab: chrome.tabs.Tab | undefined,
): Promise<ScreenshotRegionSelectionResult> => {
  const result = await executeScriptInTab<
    ScreenshotRegionSelectionResult | null,
    []
  >(tab, () => {
    try {
      return new Promise<
        | {
            status: "selected";
            selection: {
              x: number;
              y: number;
              width: number;
              height: number;
              viewportWidth: number;
              viewportHeight: number;
            };
          }
        | { status: "cancelled" }
      >((resolve) => {
        const TOKENS = {
          bg: "#ffffff",
          border: "#c6c6c6",
          accent: "#ff4d4d",
          text: "#212121",
          shadow: "0px 20px 35px rgba(15, 23, 42, 0.18)",
          radius: "10px",
          fontSans: '"Neutral Sans", ui-sans-serif, system-ui, sans-serif',
        };

        const rootId = "__vibesearch_screenshot_selector__";
        const existing = document.getElementById(rootId);
        if (existing) existing.remove();

        const root = document.createElement("div");
        root.id = rootId;
        const shadow = root.attachShadow({ mode: "open" });

        // Scrim
        const scrim = document.createElement("div");
        Object.assign(scrim.style, {
          position: "fixed",
          top: "0",
          left: "0",
          width: "100%",
          height: "100%",
          background: "rgba(0, 0, 0, 0.4)",
          zIndex: "2147483646",
          cursor: "crosshair",
        });

        // Selection box
        const box = document.createElement("div");
        Object.assign(box.style, {
          position: "fixed",
          border: `2px solid ${TOKENS.accent}`,
          background: "rgba(255, 77, 77, 0.08)",
          pointerEvents: "none",
          display: "none",
          zIndex: "2147483647",
        });

        // Hint
        const hint = document.createElement("div");
        hint.textContent =
          "Drag to select \u2022 Enter to save \u2022 Esc to cancel";
        Object.assign(hint.style, {
          position: "fixed",
          top: "20px",
          left: "50%",
          transform: "translateX(-50%)",
          padding: "10px 16px",
          borderRadius: TOKENS.radius,
          background: TOKENS.bg,
          border: `1px solid ${TOKENS.border}`,
          boxShadow: TOKENS.shadow,
          fontSize: "13px",
          fontWeight: "500",
          color: TOKENS.text,
          fontFamily: TOKENS.fontSans,
          zIndex: "2147483647",
          pointerEvents: "none",
        });

        shadow.appendChild(scrim);
        shadow.appendChild(box);
        shadow.appendChild(hint);
        document.documentElement.appendChild(root);

        let startX = 0;
        let startY = 0;
        let isDragging = false;

        const cleanup = (
          selection: {
            x: number;
            y: number;
            width: number;
            height: number;
            viewportWidth: number;
            viewportHeight: number;
          } | null,
        ) => {
          window.removeEventListener("keydown", onKeyDown, true);
          scrim.removeEventListener("mousedown", onMouseDown);
          scrim.removeEventListener("mousemove", onMouseMove);
          scrim.removeEventListener("mouseup", onMouseUp);
          root.remove();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (selection) {
                resolve({ status: "selected", selection });
              } else {
                resolve({ status: "cancelled" });
              }
            });
          });
        };

        const onMouseDown = (e: MouseEvent) => {
          startX = e.clientX;
          startY = e.clientY;
          isDragging = true;
          box.style.display = "block";
          box.style.left = `${startX}px`;
          box.style.top = `${startY}px`;
          box.style.width = "0";
          box.style.height = "0";
        };

        const onMouseMove = (e: MouseEvent) => {
          if (!isDragging) return;
          const x = Math.min(startX, e.clientX);
          const y = Math.min(startY, e.clientY);
          const width = Math.abs(e.clientX - startX);
          const height = Math.abs(e.clientY - startY);
          box.style.left = `${x}px`;
          box.style.top = `${y}px`;
          box.style.width = `${width}px`;
          box.style.height = `${height}px`;
        };

        const onMouseUp = (e: MouseEvent) => {
          if (!isDragging) return;
          isDragging = false;
          const x = Math.min(startX, e.clientX);
          const y = Math.min(startY, e.clientY);
          const width = Math.abs(e.clientX - startX);
          const height = Math.abs(e.clientY - startY);
          if (width > 10 && height > 10) {
            cleanup({
              x,
              y,
              width,
              height,
              viewportWidth: window.innerWidth,
              viewportHeight: window.innerHeight,
            });
          } else {
            box.style.display = "none";
          }
        };

        const onKeyDown = (e: KeyboardEvent) => {
          if (e.key === "Escape") {
            e.preventDefault();
            cleanup(null);
          } else if (e.key === "Enter" && box.style.display === "block") {
            e.preventDefault();
            const x = parseInt(box.style.left, 10);
            const y = parseInt(box.style.top, 10);
            const width = parseInt(box.style.width, 10);
            const height = parseInt(box.style.height, 10);
            if (width > 10 && height > 10) {
              cleanup({
                x,
                y,
                width,
                height,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
              });
            }
          }
        };

        scrim.addEventListener("mousedown", onMouseDown);
        scrim.addEventListener("mousemove", onMouseMove);
        scrim.addEventListener("mouseup", onMouseUp);
        window.addEventListener("keydown", onKeyDown, true);
      });
    } catch {
      return {
        status: "unavailable",
      } satisfies ScreenshotRegionSelectionResult;
    }
  }, []);

  if (!result) {
    return { status: "unavailable" };
  }
  if (result.status === "selected") {
    const { selection } = result;
    if (
      Number.isFinite(selection.x) &&
      Number.isFinite(selection.y) &&
      Number.isFinite(selection.width) &&
      Number.isFinite(selection.height) &&
      selection.width > 0 &&
      selection.height > 0 &&
      selection.viewportWidth > 0 &&
      selection.viewportHeight > 0
    ) {
      return result;
    }
    return { status: "cancelled" };
  }
  if (result.status === "cancelled") {
    return result;
  }
  return { status: "unavailable" };
};
