// Our own menu that opens over everything at a place of the window: under a button (the menu of a view's name, the choices of the
// Home button) or at the pointer (a right-click). Drawn into the page's body, so no cell or panel clips it. It places itself once its
// size is known (flipping above a button near the bottom edge, never leaving the window), moves the focus to its first entry, and
// is used with the keyboard: arrows, Home and End move (Left and Right change the column of a menu in columns), Enter and Space take an entry, Esc closes and gives the focus back to the
// button, Tab closes. A press outside, a scroll anywhere or a resize close it without moving the focus.
// A menu that is taller than the room its place has (a low window) is limited to that room and scrolls inside itself, with an overlay
// scrollbar that takes no width and a fade with a chevron at each edge that has more entries beyond it; it keeps a margin to the window
// edge and never covers the button it hangs under. A menu that fits shows none of this. The rows (MenuItem) are shared with the menus of the
// navigation bar: icon, name and an optional second line, a check mark and the accent line on the left for the chosen one.
// Opened from a panel in its own window (ui/host-window.tsx), the menu opens in that window and measures against it.
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx.ts";
import { Glyph } from "./Glyph.tsx";
import { useHostWindow } from "./host-window.tsx";
import { menuColumnStep, nextMenuIndex } from "./menu-keys.ts";
import { placeFloatingMenu, type MenuPlace } from "./menu-placement.ts";
import { KeyCap } from "./KeyCap.tsx";
import { ScrollArea } from "./ScrollArea.tsx";

export type MenuAnchor = { el: HTMLElement } | { x: number; y: number };

export interface FloatingMenuProps {
  anchor: MenuAnchor;
  /** Names the menu for screen readers. */
  label: string;
  width: number;
  testId?: string;
  /** The menu wants to close; `focusBack` is true when the focus should return to the button (Esc, Tab, an entry was taken). */
  onClose: (focusBack: boolean) => void;
  children: ReactNode;
}

const ITEMS = "[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox]";

export function FloatingMenu({ anchor, label, width, testId, onClose, children }: FloatingMenuProps) {
  const host = useHostWindow();
  const hostRef = useRef(host);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const closeRef = useRef(onClose);
  const anchorRef = useRef(anchor);
  useEffect(() => {
    closeRef.current = onClose;
  });

  // Placed once, when it is on the page and its size is known (it is hidden until then); it follows nothing afterwards.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const a = anchorRef.current;
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const win = { width: hostRef.current.innerWidth, height: hostRef.current.innerHeight };
    if ("el" in a) {
      const r = a.el.getBoundingClientRect();
      setPlace(placeFloatingMenu({ left: r.left, top: r.top, bottom: r.bottom }, size, win));
    } else {
      setPlace(placeFloatingMenu(a, size, win));
    }
  }, []);

  // The focus goes to the entry that is marked as the start (data-initial), else the chosen one, else the first.
  useEffect(() => {
    if (!place) return;
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);
    (items.find((i) => i.hasAttribute("data-initial")) ?? items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0])?.focus();
  }, [place]);

  useEffect(() => {
    const close = () => closeRef.current(false);
    // The menu's own scrolling (a menu limited to a low window) is no reason to close it; a scroll anywhere else is.
    const onScroll = (event: Event) => {
      if (box.current?.contains(event.target as Node)) return;
      close();
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target)) return;
      // A press on the button that opened the menu is its own click (it closes the menu); it must not close and reopen it.
      const a = anchorRef.current;
      if ("el" in a && a.el.contains(target)) return;
      close();
    };
    const win = hostRef.current;
    win.addEventListener("resize", close);
    win.document.addEventListener("scroll", onScroll, true);
    win.document.addEventListener("pointerdown", onDown, true);
    return () => {
      win.removeEventListener("resize", close);
      win.document.removeEventListener("scroll", onScroll, true);
      win.document.removeEventListener("pointerdown", onDown, true);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      onClose(true);
      return;
    }
    // A menu in several columns (marked data-menu-column): Left and Right change the column and keep the row as near as they can.
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const columns = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-menu-column]"), (col) => Array.from(col.querySelectorAll<HTMLElement>(ITEMS)));
      const active = host.document.activeElement as HTMLElement;
      const here = columns.findIndex((col) => col.includes(active));
      if (here < 0) return;
      const middle = (el: HTMLElement) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
      const target = menuColumnStep(columns.map((col) => col.map((el) => ({ y: middle(el), disabled: el.getAttribute("aria-disabled") === "true" }))), here, middle(active), event.key === "ArrowRight" ? 1 : -1);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      columns[target.column]![target.index]!.focus();
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(ITEMS));
    const next = nextMenuIndex(event.key, items.indexOf(host.document.activeElement as HTMLElement), items.length);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };

  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={label}
      data-testid={testId}
      data-navbar-portal=""
      onKeyDown={onKeyDown}
      // A menu opened by a right-click or a press must not hand its own pointer events to the view below it.
      onContextMenu={(event) => event.preventDefault()}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, width, visibility: place ? "visible" : "hidden" }}
      // Above a dialog (100): a menu can be opened from a button in one.
      className="fixed z-[110] overflow-hidden rounded-ctl border border-muted bg-surface py-1 text-fg shadow-dialog"
    >
      {/* Limited only when the place has less room than the menu needs (the 10 px are the border and the padding of the box). */}
      <ScrollArea edgeCues {...(place?.maxHeight !== undefined ? { style: { maxHeight: Math.max(0, place.maxHeight - 10) } } : {})}>
        {children}
      </ScrollArea>
    </div>,
    host.document.body,
  );
}

export interface MenuItemProps {
  role?: "menuitem" | "menuitemradio" | "menuitemcheckbox";
  label: string;
  /** A second, smaller line; for an entry that cannot be used it says why. */
  hint?: string | undefined;
  /** A few words or numbers at the right end of the name's line, for a list that stays one line per entry. */
  aside?: string | undefined;
  /** The key that starts the entry, drawn as a key cap at the right of the name (on the same line). */
  keyLabel?: string | undefined;
  /** The icon in front of the name. */
  icon?: ReactNode;
  /** Chosen (radio) or ticked (check box): check mark and accent line. */
  checked?: boolean;
  /** The entry stays in place and stays reachable, but does nothing; its hint is the reason. */
  disabled?: boolean;
  /** The entry the focus starts on in a floating menu (the menus of the navigation bar use autoFocus). */
  initial?: boolean;
  autoFocus?: boolean;
  testId?: string;
  /** The handlers and the description of the help card of the entry's tool (help/ToolHelp.tsx); absent: the entry has none. */
  help?: Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onPointerEnter" | "onPointerLeave" | "onPointerDown" | "onFocus" | "onBlur" | "aria-describedby"> | undefined;
  onSelect: () => void;
}

/** One row of a menu: shared by the floating menus and the menus of the navigation bar. */
export function MenuItem({ role = "menuitem", label, hint, aside, keyLabel, icon, checked, disabled, initial, autoFocus, testId, help, onSelect }: MenuItemProps) {
  const isCheckbox = role === "menuitemcheckbox";
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === "menuitem" ? undefined : Boolean(checked)}
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      autoFocus={autoFocus}
      data-initial={initial ? "" : undefined}
      data-testid={testId}
      {...help}
      onClick={() => !disabled && onSelect()}
      className={cx(
        "relative grid w-full grid-cols-[20px_1fr_16px] items-center gap-2 py-1 pr-2.5 pl-3 text-left text-[13px] hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        hint ? "min-h-[46px]" : "min-h-8",
        disabled ? "cursor-default" : "cursor-pointer",
        checked && !isCheckbox ? "font-semibold" : "font-medium",
      )}
    >
      {isCheckbox ? (
        <span aria-hidden="true" className={cx("grid size-[15px] place-items-center rounded-[3px] border text-[12px]", checked ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface text-transparent")}>
          <Glyph name="check" />
        </span>
      ) : (
        <span aria-hidden="true" className={cx("text-[20px]", checked ? "text-primary" : "text-muted", disabled && "opacity-60")}>
          {icon}
        </span>
      )}
      <span className={cx(disabled && "text-muted")}>
        {keyLabel ? (
          <span className="flex items-center justify-between gap-2">
            <span>{label}</span>
            <KeyCap className="shrink-0">{keyLabel}</KeyCap>
          </span>
        ) : aside ? (
          <span className="flex items-baseline justify-between gap-3">
            <span>{label}</span>
            <span className="text-right text-[11.5px] font-normal text-muted tabular-nums">{aside}</span>
          </span>
        ) : (
          label
        )}
        {hint ? <small className="block text-[11.5px] leading-[1.3] font-normal text-muted">{hint}</small> : null}
      </span>
      <span aria-hidden="true" className="text-[16px] text-primary">
        {checked && !isCheckbox ? <Glyph name="check" /> : null}
      </span>
      {checked && !isCheckbox ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-line" />;
}

/** A heading above a group of rows. */
export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="px-3 pt-1 pb-1.5 text-[11.5px] font-semibold text-muted">{children}</div>;
}

/** A line of explanation under the rows (not an entry). */
export function MenuNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="border-t border-line px-3 pt-1.5 pb-1 text-[11.5px] leading-[1.35] text-muted">
      {children}
    </div>
  );
}
