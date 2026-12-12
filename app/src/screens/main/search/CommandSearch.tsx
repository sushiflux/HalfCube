// The command search as the window shows it (roadmap 1.3, E139, mockup 43 variants 1 and 3): the key S opens a list at the mouse pointer, a click into the search field
// of the title bar opens the same list under that field. This file is the list and its keys; the field is CommandSearchField.tsx, the state is in search-store.ts,
// what is found and in which order in search-model.ts, what the entries are in search-catalog.ts.
//
// The list is drawn into the page's body at window coordinates and takes no layout space. Keys while it is open: arrows move the choice, Enter runs the chosen
// entry (an entry that cannot be used stays where it is and gives its reason in its row), Esc closes and gives the focus back, Tab closes. A press outside, the
// window losing the focus and a resize close it without moving the focus. Opening the list never changes the document, and an entry is run only by Enter or a click.
//
// Colours only from the theme tokens. The chosen row takes the primary tint with the 3 px primary line on its left edge; the part of the name that matches the typed
// text is bold and underlined in the primary colour (never colour alone). An entry that cannot be used is paler and says why in its own row (never a tooltip).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../../i18n/runtime.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { KeyCap } from "../../../ui/KeyCap.tsx";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { keysBelongToTarget, menuIsOpen } from "../../../ui/typing-target.ts";
import type { Recents } from "./recents.ts";
import {
  SEARCH_FOOTER_PX,
  SEARCH_INPUT_PX,
  flatHits,
  isSearchKey,
  markParts,
  placeAtField,
  placeAtPointer,
  searchList,
  stepSelection,
  type Point,
  type SearchEntry,
  type SearchGroup,
  type SearchHit,
  type SearchPlace,
} from "./search-model.ts";
import { SEARCH_LIST_ID, useSearchState, type SearchStore } from "./search-store.ts";

export interface CommandSearchProps {
  store: SearchStore;
  /** The entries for the window's state now. Called only while the list is open (and on every render of it, so the greyed entries follow the state). */
  build: () => SearchEntry[];
  recents: Recents;
}

const isInside = (target: EventTarget | null, selector: string): boolean => target instanceof Element && target.closest(selector) !== null;

/** The element that has the focus, unless it is the page itself. */
const focusedElement = (): HTMLElement | null => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);

/** The list, its keys and the key S that opens it. Renders nothing while the search is closed. */
export function CommandSearch({ store, build, recents }: CommandSearchProps) {
  const t = useT();
  const state = useSearchState(store);
  const where = state.where;
  const open = where !== null;
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = SEARCH_LIST_ID;
  // Where the pointer was last seen: the key S opens the list there (the middle of the window when the pointer has not moved yet).
  const pointer = useRef<Point | null>(null);

  const entries = useMemo(() => (open ? build() : []), [open, build]);
  const groups = useMemo(() => (open ? searchList(entries, state.query, recents.get()) : []), [open, entries, state.query, recents]);
  const hits = useMemo(() => flatHits(groups), [groups]);
  // The place in the list of the first hit of each group (the rows are numbered through the groups).
  const starts = useMemo(() => groups.map((_, g) => groups.slice(0, g).reduce((sum, group) => sum + group.hits.length, 0)), [groups]);
  const selected = hits.length === 0 ? -1 : Math.min(Math.max(state.selected, 0), hits.length - 1);

  const place: SearchPlace | null = useMemo(() => {
    if (!where) return null;
    const win = { width: window.innerWidth, height: window.innerHeight };
    if (where.kind === "pointer") return placeAtPointer(where.at, win);
    const field = document.querySelector("[data-search-field]")?.getBoundingClientRect();
    return field ? placeAtField(field, win) : placeAtPointer({ x: win.width / 2, y: 0 }, win);
  }, [where]);

  // ---- the key S and the pointer -----------------------------------------------------------------------------------------------

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
    };
    const onKey = (event: KeyboardEvent) => {
      const ours = isSearchKey(event, {
        keysBelongToTarget: keysBelongToTarget(event.target),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        menuOpen: menuIsOpen(document),
      });
      if (!ours) return;
      event.preventDefault();
      store.openAt(pointer.current ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }, focusedElement());
    };
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", onMove, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove, { capture: true });
      window.removeEventListener("pointerdown", onMove, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, [store]);

  // ---- closing and running -----------------------------------------------------------------------------------------------------

  /** Closes the list. The focus goes back to what had it (the page when nothing did), unless the user went elsewhere (`focusBack` false). */
  const close = useCallback(
    (focusBack: boolean) => {
      const back = store.close();
      if (!focusBack) return;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    },
    [store],
  );

  const run = useCallback(
    (hit: SearchHit | undefined) => {
      if (!hit || hit.entry.unavailable !== null || !place) return;
      const at: Point = where?.kind === "pointer" ? where.at : { x: place.left, y: place.top };
      close(true);
      // A command that was refused (its dialog could not open) answers false and has said why itself: it is no use of the command.
      if (hit.entry.run(at) !== false) recents.note(hit.entry.id);
    },
    [close, place, recents, where],
  );

  const latest = useRef({ hits, selected, run, close });
  useEffect(() => {
    latest.current = { hits, selected, run, close };
  });

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    const { signal } = abort;
    const onKey = (event: KeyboardEvent) => {
      const { hits: list, selected: current, run: runHit, close: closeList } = latest.current;
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeList(true);
      } else if (event.key === "Tab") {
        closeList(false);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        store.select(stepSelection(current, list.length, event.key));
      } else if (event.key === "Enter" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        runHit(list[current]);
      }
    };
    const onDown = (event: PointerEvent) => {
      if (isInside(event.target, "[data-testid='command-search'],[data-search-field]")) return;
      latest.current.close(false);
    };
    const onLeave = () => latest.current.close(false);
    window.addEventListener("keydown", onKey, { capture: true, signal });
    window.addEventListener("pointerdown", onDown, { capture: true, signal });
    window.addEventListener("blur", onLeave, { signal });
    window.addEventListener("resize", onLeave, { signal });
    return () => abort.abort();
  }, [open, store]);

  // The input of the list at the pointer has the focus at once; the field of the title bar has it already (that is how it opened).
  const kind = where?.kind ?? null;
  useLayoutEffect(() => {
    if (kind === "pointer") input.current?.focus({ preventScroll: true });
  }, [kind]);

  // The field of the title bar names the chosen row for screen readers (the focus stays in the field; the row is the one the keys act on).
  useEffect(() => {
    if (kind !== "field") return;
    const field = document.querySelector("[data-testid='command-search-field']");
    if (selected >= 0) field?.setAttribute("aria-activedescendant", `${listId}-${selected}`);
    else field?.removeAttribute("aria-activedescendant");
    return () => field?.removeAttribute("aria-activedescendant");
  }, [kind, selected, listId]);

  // The chosen row stays in view while the arrow keys walk through a long list.
  useEffect(() => {
    if (!open || selected < 0) return;
    panel.current?.querySelector<HTMLElement>(`[data-index='${selected}']`)?.scrollIntoView({ block: "nearest" });
  }, [open, selected, groups]);

  if (!where || !place) return null;

  const activeId = selected >= 0 ? `${listId}-${selected}` : undefined;
  const onPanelMouseDown = (event: ReactMouseEvent) => {
    // A click in the list must not take the focus from the input (the keys stay with it).
    if (!isInside(event.target, "input")) event.preventDefault();
  };
  const count = hits.length;

  return createPortal(
    <div
      ref={panel}
      data-testid="command-search"
      data-where={where.kind}
      onMouseDown={onPanelMouseDown}
      onContextMenu={(event) => event.preventDefault()}
      style={{ left: place.left, top: place.top, width: place.width }}
      className="fixed z-[90] overflow-hidden rounded-ctl border border-muted bg-surface text-[13px] font-medium text-fg shadow-dialog"
    >
      {where.kind === "pointer" ? (
        <div className="flex items-center gap-2.5 border-b border-line px-3" style={{ height: SEARCH_INPUT_PX }}>
          <span aria-hidden="true" className="text-[18px] text-primary">
            <Glyph name="search" />
          </span>
          <input
            ref={input}
            type="text"
            value={state.query}
            onChange={(event) => store.setQuery(event.currentTarget.value)}
            placeholder={t("main.search.placeholder")}
            aria-label={t("main.search.label")}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            data-testid="command-search-input"
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-[14px] font-medium text-fg outline-none placeholder:font-normal placeholder:text-muted"
          />
          <KeyCap>{t("main.search.keyEsc")}</KeyCap>
        </div>
      ) : null}
      <ScrollArea style={{ maxHeight: place.rowsMax }} data-testid="command-search-scroll">
        <div id={listId} role="listbox" aria-label={t("main.search.list")} data-testid="command-search-list" className="py-1">
          {groups.map((group, g) => (
            <Group key={group.id} group={group}>
              {group.hits.map((hit, k) => {
                const index = (starts[g] ?? 0) + k;
                return <Row key={hit.entry.id} hit={hit} index={index} id={`${listId}-${index}`} chosen={index === selected} store={store} onRun={run} />;
              })}
            </Group>
          ))}
          {count === 0 ? <Empty query={state.query} /> : null}
        </div>
      </ScrollArea>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 text-[12px] font-medium text-muted" style={{ minHeight: SEARCH_FOOTER_PX }}>
        <span className="inline-flex items-center gap-1.5">
          <kbd className="mono rounded-sm border border-line-strong px-1.5 text-[11px]">↑↓</kbd>
          {t("main.search.hintMove")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <kbd className="mono rounded-sm border border-line-strong px-1.5 text-[11px]">{t("main.search.keyEnter")}</kbd>
          {t("main.search.hintRun")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <kbd className="mono rounded-sm border border-line-strong px-1.5 text-[11px]">{t("main.search.keyEsc")}</kbd>
          {t("main.search.hintClose")}
        </span>
      </div>
      <span role="status" className="sr-only" data-testid="command-search-count">
        {state.query.trim() === "" ? "" : count === 1 ? t("main.search.resultsOne") : t("main.search.resultsMany", { count })}
      </span>
    </div>,
    document.body,
  );
}

function Group({ group, children }: { group: SearchGroup; children: ReactNode }) {
  const t = useT();
  const label = t(group.id === "recent" ? "main.search.groupRecent" : group.id === "tool" ? "main.search.groupTool" : group.id === "menu" ? "main.search.groupMenu" : "main.search.groupSetting");
  return (
    <div role="group" aria-label={label} data-testid={`command-search-group-${group.id}`}>
      <div aria-hidden="true" className="flex items-center gap-1.5 px-3 pt-2 pb-0.5 text-[11.5px] font-semibold text-muted">
        {group.id === "recent" ? (
          <span className="text-[13px]">
            <Glyph name="history" />
          </span>
        ) : null}
        {label}
      </div>
      {children}
    </div>
  );
}

function Empty({ query }: { query: string }) {
  const t = useT();
  const none = query.trim() !== "";
  return (
    <div className="px-3 py-4 text-center text-muted" data-testid={none ? "command-search-none" : "command-search-empty"}>
      <b className="mb-0.5 block font-semibold text-fg">{t(none ? "main.search.noneTitle" : "main.search.emptyTitle")}</b>
      {t(none ? "main.search.noneHint" : "main.search.emptyHint")}
    </div>
  );
}

function Row({ hit, index, id, chosen, store, onRun }: { hit: SearchHit; index: number; id: string; chosen: boolean; store: SearchStore; onRun: (hit: SearchHit) => void }) {
  const t = useT();
  const { entry } = hit;
  const unavailable = entry.unavailable !== null;
  const lastMove = useRef<string>("");
  return (
    <div
      id={id}
      role="option"
      aria-selected={chosen}
      aria-disabled={unavailable || undefined}
      aria-label={unavailable ? t("main.search.unavailableName", { name: entry.name, reason: entry.unavailable ?? "" }) : undefined}
      data-index={index}
      data-entry={entry.id}
      data-testid={`command-search-row-${entry.id}`}
      data-selected={chosen ? "" : undefined}
      data-unavailable={unavailable ? "" : undefined}
      onPointerMove={(event) => {
        // The pointer has to really move: a list that scrolls under a standing pointer must not take the choice from the keys.
        const at = `${event.clientX},${event.clientY}`;
        if (at === lastMove.current) return;
        lastMove.current = at;
        store.select(index);
      }}
      onClick={() => onRun(hit)}
      className={cx(
        "relative grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-x-2.5 px-3 py-1",
        unavailable ? "min-h-[52px] cursor-default" : "min-h-10 cursor-pointer",
        chosen ? "bg-primary-soft" : "",
      )}
    >
      {chosen ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
      <span aria-hidden="true" className={cx("text-[17px]", chosen && !unavailable ? "text-primary" : "text-muted", unavailable && "opacity-60")}>
        <Glyph name={entry.glyph} />
      </span>
      <span className="min-w-0">
        <span className={cx("block", chosen ? "font-semibold" : "", unavailable && "text-muted")} data-testid="command-search-name">
          {markParts(entry.name, hit.spans).map((part, k) =>
            part.marked ? (
              <mark key={k} className="bg-transparent font-bold text-inherit underline decoration-primary decoration-2 underline-offset-[3px]">
                {part.text}
              </mark>
            ) : (
              <span key={k}>{part.text}</span>
            ),
          )}
          {hit.recent ? (
            <span role="img" aria-label={t("main.search.recentMark")} className="ml-1.5 inline-flex align-[-2px] text-[13px] text-muted">
              <Glyph name="history" />
            </span>
          ) : null}
        </span>
        <span className="block text-[12px] leading-[15px] font-medium text-muted" data-testid="command-search-where">
          {entry.where}
        </span>
        {unavailable ? (
          <span className="mt-0.5 flex items-start gap-1 text-[12px] leading-[15px] font-medium whitespace-normal text-muted" data-testid="command-search-reason">
            <span aria-hidden="true" className="mt-px flex-none text-[12px]">
              <Glyph name="lock" />
            </span>
            {entry.unavailable}
          </span>
        ) : null}
      </span>
      {entry.keys ? <KeyCap>{entry.keys}</KeyCap> : <span />}
    </div>
  );
}
