// The two small floating controls of the saved views in the browser tree: the context menu of a view and the picker for its digit
// key. Both are drawn at a fixed place of the window (not inside the tree's scrolling area, which would clip them), close on a press
// outside, on Esc and when anything scrolls, and are used with the keyboard: arrows, Home, End, Enter, Esc.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n/runtime.ts";
import type { NamedView } from "../../document/types.ts";
import { isViewKey, type ViewKey } from "../../document/views.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { viewRowId } from "./tree-model.ts";
import { focusViewRow } from "./view-focus.ts";
import { moveOnGrid, pickerNote, placePopover, STRIP_KEYS, viewMenuEntries, type Placement, type ViewMenuAction } from "./view-list-model.ts";
import type { ViewsNodeProps } from "./views-node-props.ts";
import { useHostWindow } from "../../ui/host-window.tsx";

/** Places a popover once it is on the page (its size is known then) and closes it on a press outside, a scroll or a resize. */
export function usePopover(onClose: () => void, anchor: () => { at: { x: number; y: number }; flipAbove: number }) {
  const host = useHostWindow();
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const anchorRef = useRef(anchor);

  // The anchor is read once when the popover opens; it follows nothing afterwards (a scroll or a resize closes it).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const { at, flipAbove } = anchorRef.current();
    setPlace(placePopover(at, flipAbove, { width: el.offsetWidth, height: el.offsetHeight }, { width: host.innerWidth, height: host.innerHeight }));
  }, [host]);

  useEffect(() => {
    const close = () => closeRef.current();
    const onPointerDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close();
    };
    host.document.addEventListener("pointerdown", onPointerDown, true);
    host.addEventListener("resize", close);
    // Scrolls anywhere (the tree's list, the window) are captured here; the popover itself does not scroll.
    host.document.addEventListener("scroll", close, true);
    return () => {
      host.document.removeEventListener("pointerdown", onPointerDown, true);
      host.removeEventListener("resize", close);
      host.document.removeEventListener("scroll", close, true);
    };
  }, [host]);
  return { box, place };
}

const menuGlyph: Record<ViewMenuAction, GlyphName> = { jump: "camera", update: "refresh", rename: "pencil", assignKey: "keyboard", removeKey: "close", delete: "trash" };

export function ViewContextMenu({ node, view }: { node: ViewsNodeProps; view: NamedView }) {
  const host = useHostWindow();
  const t = useT();
  const entries = viewMenuEntries(view, { hasCamera: node.hasCamera });
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menu = node.menu!;
  const { box, place } = usePopover(node.onCloseMenu, () => ({ at: { x: menu.x, y: menu.y }, flipAbove: menu.y }));
  const firstEnabled = entries.findIndex((e) => e.enabled);

  // Focused once the menu is placed and visible (an element that is still hidden cannot take the focus).
  useEffect(() => {
    if (place) items.current[firstEnabled]?.focus();
  }, [place, firstEnabled]);

  const labels: Record<ViewMenuAction, string> = {
    jump: t("main.views.jump"),
    update: t("main.views.update"),
    rename: t("main.views.rename"),
    assignKey: t("main.views.assignKey"),
    removeKey: t("main.views.removeKey"),
    delete: t("main.views.delete"),
  };
  const shortcuts: Partial<Record<ViewMenuAction, string>> = { rename: t("main.views.keyF2"), delete: t("main.views.keyDelete") };

  const run = (action: ViewMenuAction) => {
    node.onCloseMenu();
    switch (action) {
      case "jump":
        node.onJump(view.id);
        focusViewRow(view.id);
        break;
      case "update":
        node.onUpdate(view.id);
        focusViewRow(view.id);
        break;
      case "rename":
        node.onStartRename(view.id);
        break;
      case "assignKey":
        node.onStartKeyPicker(view.id);
        break;
      case "removeKey":
        node.onAssignKey(view.id, null);
        break;
      case "delete":
        node.onAskDelete(view.id);
        break;
    }
  };

  const enabledIndexes = entries.flatMap((e, i) => (e.enabled ? [i] : []));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = items.current.findIndex((el) => el === host.document.activeElement);
    const pos = enabledIndexes.indexOf(at);
    const focusAt = (i: number | undefined) => {
      if (i !== undefined) items.current[i]?.focus();
    };
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(enabledIndexes[(pos + 1) % enabledIndexes.length]);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusAt(enabledIndexes[(pos - 1 + enabledIndexes.length) % enabledIndexes.length]);
        break;
      case "Home":
        event.preventDefault();
        focusAt(enabledIndexes[0]);
        break;
      case "End":
        event.preventDefault();
        focusAt(enabledIndexes[enabledIndexes.length - 1]);
        break;
      case "Escape":
        // The menu owns this Esc: a command that listens for Esc further out does not see it.
        event.preventDefault();
        event.stopPropagation();
        node.onCloseMenu();
        focusViewRow(view.id);
        break;
      case "Tab":
        node.onCloseMenu();
        break;
    }
  };

  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={t("main.views.menuLabel", { name: view.name })}
      data-testid="view-menu"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[290px] rounded-ctl border border-muted bg-surface py-1 text-[13px] font-medium text-fg shadow-dialog"
    >
      {entries.map((entry, index) => (
        <div key={entry.action} role="none">
          {entry.separatorAbove ? <div role="separator" className="my-1 h-px bg-line" /> : null}
          <button
            ref={(el) => {
              items.current[index] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={!entry.enabled}
            data-testid={`view-menu-${entry.action}`}
            data-tip={entry.enabled ? "" : t("main.views.noCamera")}
            data-align="start"
            data-side="bottom"
            onClick={() => entry.enabled && run(entry.action)}
            className={cx(
              "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left [--hc-tip-max:260px]",
              "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
              entry.enabled
                ? "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:before:block focus-visible:outline-none"
                : "cursor-not-allowed text-muted opacity-60",
              entry.danger && entry.enabled && "text-destructive",
            )}
          >
            <span className={cx("text-[18px]", entry.danger && entry.enabled ? "text-destructive" : "text-muted")}>
              <Glyph name={menuGlyph[entry.action]} />
            </span>
            <span className="flex-1">{labels[entry.action]}</span>
            {shortcuts[entry.action] ? <span className="mono text-xs font-medium text-muted">{shortcuts[entry.action]}</span> : null}
          </button>
        </div>
      ))}
    </div>,
    host.document.body,
  );
}

const COLUMNS = 5;
const NAV_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

export function ViewKeyPicker({ node, view }: { node: ViewsNodeProps; view: NamedView }) {
  const host = useHostWindow();
  const t = useT();
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  // The key the note is about: the one the pointer moved onto or the focus moved to last (a pointer that merely rests over a key
  // when the picker opens says nothing).
  const [noted, setNoted] = useState<ViewKey | null>(null);
  const { box, place } = usePopover(
    () => node.onCloseOpen(false),
    () => {
      const row = host.document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(viewRowId(view.id))}"]`);
      const rect = row?.getBoundingClientRect();
      return rect ? { at: { x: rect.left + 28, y: rect.bottom + 2 }, flipAbove: rect.top - 2 } : { at: { x: 40, y: 40 }, flipAbove: 40 };
    },
  );

  // The key the view has is where the focus starts (the first key for a view without one).
  const startIndex = Math.max(
    0,
    STRIP_KEYS.findIndex((k) => k === view.key),
  );
  useEffect(() => {
    if (place) cells.current[startIndex]?.focus();
  }, [place, startIndex]);

  const note = pickerNote(node.views, view.id, noted);
  const noteText =
    note.kind === "free"
      ? t("main.views.pickerFree", { key: note.key })
      : note.kind === "own"
        ? t("main.views.pickerOwn", { key: note.key })
        : note.kind === "taken"
          ? t("main.views.pickerTaken", { key: note.key, name: view.name, other: note.other.name })
          : t("main.views.pickerHint");

  const choose = (key: ViewKey) => {
    if (key === view.key) node.onCloseOpen(true);
    else node.onAssignKey(view.id, key);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      node.onCloseOpen(true);
      return;
    }
    // A digit chooses its key straight away.
    if (isViewKey(event.key) && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      choose(event.key);
      return;
    }
    const at = cells.current.findIndex((el) => el === host.document.activeElement);
    if (at < 0 || !NAV_KEYS.includes(event.key)) return;
    event.preventDefault();
    cells.current[moveOnGrid(at, event.key, COLUMNS, STRIP_KEYS.length)]?.focus();
  };

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={t("main.views.pickerTitle", { name: view.name })}
      data-testid="view-key-picker"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[310px] rounded-ctl border border-muted bg-surface text-fg shadow-dialog"
    >
      <div className="px-3 pt-2 pb-1 text-[11.5px] font-semibold text-muted">{t("main.views.pickerTitle", { name: view.name })}</div>
      <div className="grid grid-cols-5 gap-1.5 px-3 pt-1 pb-2" role="group">
        {STRIP_KEYS.map((key, index) => {
          const holder = node.views.find((v) => v.key === key);
          return (
            <button
              key={key}
              ref={(el) => {
                cells.current[index] = el;
              }}
              type="button"
              tabIndex={index === startIndex ? 0 : -1}
              data-testid={`view-picker-key-${key}`}
              aria-label={holder ? t("main.views.pickerKeyTaken", { key, other: holder.name }) : t("main.views.pickerKeyFree", { key })}
              aria-current={view.key === key ? "true" : undefined}
              onClick={() => choose(key)}
              onFocus={() => setNoted(key)}
              onPointerMove={() => setNoted(key)}
              className={cx(
                "mono flex h-[46px] cursor-pointer flex-col items-center justify-center rounded-[4px] border text-[15px] font-semibold text-fg",
                holder ? "border-primary bg-primary-soft" : "border-line-strong bg-surface",
                view.key === key && "outline-2 outline-primary",
                "hover:outline-2 hover:outline-offset-1 hover:outline-primary",
              )}
            >
              {key}
              <span aria-hidden="true" className="h-[9px] text-[8px] leading-[9px] text-primary">
                {holder ? "●" : ""}
              </span>
            </button>
          );
        })}
      </div>
      {/* The note has the room of its longest text from the start, so nothing moves when it changes. */}
      <div role="status" className="min-h-[58px] px-3 pb-2 text-[12px] leading-[17px]" data-testid="view-picker-note">
        {noteText}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-3 py-2">
        <Button size="sm" disabled={view.key === null} onClick={() => node.onAssignKey(view.id, null)} data-testid="view-picker-none">
          {t("main.views.pickerNone")}
        </Button>
        <span className="flex-1" />
        <Button size="sm" onClick={() => node.onCloseOpen(true)} data-testid="view-picker-cancel">
          {t("common.cancel")}
        </Button>
      </div>
    </div>,
    host.document.body,
  );
}
