// The work area with movable panels: the side columns with their groups,
// the 3D view between them, the floating panels over the work area, and the drop preview while a panel is dragged by its header.
//
// - Dragging a header (grip, name) more than 4 px starts a drag: the panel stays where it is, dimmed, and a copy of its header follows the
//   pointer. The compass shows every place (dock-zones.ts), the large zone under the pointer lights the matching arm and the ghost rectangle
//   with its size shows where and how large the panel lands; outside every zone an outline shows where it floats. Nothing else moves until
//   the release; Esc cancels. Nothing opens while dragging.
// - A double-click on a header (or the pin of a floating panel) switches between floating and the last dock place.
// - The header is a button: Enter, Space, the context menu key, Shift+F10 or the right button open "Andocken an …", our own menu with every
//   place (the keyboard way to dock). A tab of a group selects itself with Enter or Space; the menu keys open the menu for its panel.
// - The divider at the inner edge of each side column changes its width (pointer, arrow keys, Home/End, double-click = default width).
// - Floating panels stay inside the work area and can be resized at the right, the bottom and the corner.
// - In a window of its own (desktop program only): dragged out of the program window, a panel opens in its own window where it was dropped, also on another
//   monitor (PanelWindow.tsx); inside the main window a hint at the edge the pointer left says so. Its header there works as everywhere: a
//   drag back over the main window shows the usual preview and docks, the double-click and the pin dock it at its last place, "Andocken an …"
//   opens in that window. Closing the window docks the panel at its last place; a drop outside the main window moves the window there.
// The arrangement is stored through panelLayoutStore when a gesture ends; the settings dialog resets it.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { branding } from "../../../branding.ts";
import { useT } from "../../../i18n/runtime.ts";
import { getDesktopBridge } from "../../../platform.ts";
import { HostWindowProvider, windowOf } from "../../../ui/host-window.tsx";
import { cx } from "../../../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, type MenuAnchor } from "../../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { hitTest, previewRect, type ArmGlyph, type DropHit, type Rect } from "./dock-zones.ts";
import {
  closePanelWindow,
  columnWidth,
  COLUMN_WIDTH_LIMITS,
  FLOAT_MIN,
  fitRect,
  floatRectOf,
  locatePanel,
  placePanel,
  setActiveTab,
  setColumnWidth,
  setFloatRect,
  setWindowRect,
  togglePanel,
  visibleArrangement,
  windowRectOf,
  windowsAsFloating,
  DEFAULT_FLOAT_SIZE,
  type AreaSize,
  type DropZone,
  type FloatRect,
  type PanelId,
  type PanelLayout,
  type Side,
  type WindowRect,
} from "./panel-layout.ts";
import { usePanelLayout, type PanelLayoutStore } from "./panel-store.ts";
import type { ScreenBounds } from "./panel-window-bridge.ts";
import { PanelWindow, panelWindowDocuments, panelWindowOf } from "./PanelWindow.tsx";

/** A movable panel: its header texts and what it draws. */
export interface PanelSpec {
  /** The panel's name in menus, previews and labels ("Browser", "Skizzenpalette"). */
  name: string;
  /** The header's title (the sketch's name for the palette) and the smaller text after it. */
  title: string;
  sub?: string | undefined;
  icon?: GlyphName | undefined;
  /** The test id of the header's title text. */
  titleTestId?: string | undefined;
  /** Whether the panel has something to show now (the palette only while a sketch is open). */
  present: boolean;
  /** The panel's content for a column or a floating frame, with the header to put on top (null while it is a tab of a group). */
  render: (head: ReactNode) => ReactNode;
}

type Kind = "dock" | "float" | "window" | "home";

interface HandleBindings {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (event: PointerEvent<HTMLElement>) => void;
  onDoubleClick: (event: MouseEvent<HTMLElement>) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

interface PanelDockContextValue {
  bind: (id: PanelId) => HandleBindings;
  dragging: PanelId | null;
  toggle: (id: PanelId) => void;
  openMenu: (id: PanelId, anchor: MenuAnchor, host?: Window) => void;
  names: Record<PanelId, string>;
}

const PanelDockContext = createContext<PanelDockContextValue | null>(null);

function usePanelDock(): PanelDockContextValue {
  const value = useContext(PanelDockContext);
  if (!value) throw new Error("PanelHead is used outside PanelDock.");
  return value;
}

/** True while `id` is being dragged: its place is drawn dimmed. */
export function usePanelDragging(id: PanelId): boolean {
  return useContext(PanelDockContext)?.dragging === id;
}

/** Keys that open the menu "Andocken an …" on a header or a tab. */
const isMenuKey = (event: KeyboardEvent) => event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);

/** The header of a movable panel: grip, icon, title and the smaller text; the pin while it floats. */
export function PanelHead({ id, title, sub, icon, kind, titleTestId, className }: { id: PanelId; title: string; sub?: string | undefined; icon?: GlyphName | undefined; kind: Kind; titleTestId?: string | undefined; className?: string }) {
  const t = useT();
  const dock = usePanelDock();
  const name = dock.names[id];
  const hintId = `panel-hint-${id}-${kind}`;
  return (
    <div data-testid={`panel-head-${id}`} data-panel-head={id} data-kind={kind} className={cx("flex min-h-[38px] flex-none items-center gap-1 border-b border-line pr-1 pl-1.5 text-[13px]", className)}>
      <button
        type="button"
        {...dock.bind(id)}
        data-testid={`panel-handle-${id}`}
        data-panel-handle={id}
        aria-label={t("main.panels.handle", { name: title === name ? name : `${name} ${title}` })}
        aria-haspopup="menu"
        aria-describedby={hintId}
        className="flex min-h-9 min-w-0 flex-1 cursor-grab touch-none items-center gap-1.5 rounded-sm py-1 text-left font-semibold select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary active:cursor-grabbing"
      >
        <span aria-hidden="true" className="flex-none text-[14px] text-muted">
          <Glyph name="grip" />
        </span>
        {icon ? (
          <span aria-hidden="true" className="flex-none text-[18px] text-primary">
            <Glyph name={icon} />
          </span>
        ) : null}
        {/* Title and addition share the row; an addition too long to stand beside the title goes under it, and both wrap whole words. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 leading-tight">
          <span className="max-w-full min-w-0 flex-auto [overflow-wrap:anywhere]" data-testid={titleTestId}>
            {title}
          </span>
          {sub ? (
            <span className="max-w-full min-w-0 pr-1 text-[12px] font-medium text-muted [overflow-wrap:anywhere]" data-testid={titleTestId ? `${titleTestId}-sub` : undefined}>
              {sub}
            </span>
          ) : null}
        </span>
      </button>
      <span id={hintId} hidden>
        {t("main.panels.handleHint")}
      </span>
      {kind === "float" || kind === "window" ? (
        <Tip label={t("main.panels.pinHint")} align="end">
          <button
            type="button"
            data-testid={`panel-pin-${id}`}
            aria-label={t("main.panels.pin", { name })}
            onClick={() => dock.toggle(id)}
            className="grid size-8 flex-none cursor-pointer place-items-center rounded-ctl text-[16px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <Glyph name="pin" />
          </button>
        </Tip>
      ) : null}
    </div>
  );
}

/** Finds a panel's header (or its shown tab) wherever the panel is: in the main window or in a panel window. */
function findHandle(id: PanelId): HTMLElement | null {
  const selector = `[data-panel-handle='${id}'][aria-selected='true'], button[data-panel-handle='${id}']:not([role='tab'])`;
  for (const doc of [document, ...panelWindowDocuments()]) {
    const found = doc.querySelector<HTMLElement>(selector);
    if (found) return found;
  }
  return null;
}

/** The tab row of a group of several panels: each tab drags its panel; the shown one carries the accent line at its bottom edge. */
function TabRow({ tabs, active, specs, onSelect }: { tabs: readonly PanelId[]; active: PanelId; specs: Record<PanelId, PanelSpec>; onSelect: (id: PanelId) => void }) {
  const dock = usePanelDock();
  const t = useT();
  const focusTab = (id: PanelId | undefined) => {
    if (!id) return;
    onSelect(id);
    requestAnimationFrame(() => findHandle(id)?.focus());
  };
  return (
    <div role="tablist" aria-label={tabs.map((id) => dock.names[id]).join(", ")} className="flex h-[38px] flex-none items-stretch overflow-hidden border-b border-line">
      {tabs.map((id, index) => {
        const on = id === active;
        const bind = dock.bind(id);
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            aria-haspopup="menu"
            aria-label={t("main.panels.handle", { name: specs[id].title === dock.names[id] ? dock.names[id] : `${dock.names[id]} ${specs[id].title}` })}
            data-testid={`panel-tab-${id}`}
            data-panel-handle={id}
            {...bind}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                focusTab(tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]);
                return;
              }
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(id);
                return;
              }
              bind.onKeyDown(event);
            }}
            onClick={() => onSelect(id)}
            className={cx(
              "relative flex min-w-0 cursor-grab touch-none items-center gap-1.5 pr-3.5 pl-2 text-[13px] select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary active:cursor-grabbing",
              on ? "font-semibold text-fg" : "font-medium text-muted hover:text-fg",
            )}
          >
            <span aria-hidden="true" className="flex-none text-[14px] text-muted">
              <Glyph name="grip" />
            </span>
            <span className="truncate">{specs[id].title}</span>
            {on ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
          </button>
        );
      })}
    </div>
  );
}

/** The pictogram of a compass symbol: a window outline with the part where the panel lands filled in the primary colour; "win" is a window of its own. */
function ArmPicture({ glyph }: { glyph: ArmGlyph | "win" }) {
  const part: Record<ArmGlyph | "win", ReactNode> = {
    left: <rect x="3" y="5" width="8" height="18" />,
    right: <rect x="25" y="5" width="8" height="18" />,
    top: <rect x="3" y="5" width="30" height="8" />,
    bottom: <rect x="3" y="15" width="30" height="8" />,
    tab: (
      <>
        <rect x="3" y="5" width="30" height="18" opacity="0.9" />
        <rect x="3" y="2" width="11" height="4" />
      </>
    ),
    win: <rect x="15" y="9" width="17" height="13" rx="1.5" />,
  };
  return (
    <svg viewBox="0 0 36 28" width="26" height="20" aria-hidden="true">
      <rect x="1.5" y="3.5" width="33" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <g fill="var(--c-primary)">{part[glyph]}</g>
    </svg>
  );
}

const box = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });

/** Where the pointer left the main window while a panel is dragged out of it (the hint at that edge), along the edge in work-area pixels. */
interface Outside {
  edge: "left" | "right" | "top" | "bottom";
  along: number;
}

/** What is under the pointer: a zone of dock-zones.ts, or outside the main window, where the panel gets a window of its own. */
type DragHit = DropHit | { zone: { kind: "window"; rect: WindowRect }; arms: []; hot: -1 };

interface DragState {
  id: PanelId;
  /** The size the panel floats with. */
  size: { w: number; h: number };
  /** The copy of the header at the pointer, in window pixels; null while the pointer is outside the main window. */
  proxy: { left: number; top: number; width: number } | null;
  floatRect: FloatRect;
  hit: DragHit;
  preview: (Rect & { tabs: boolean }) | null;
  /** Set while the pointer is outside the main window and the drag began there (the hint at the edge). */
  outside: Outside | null;
}

interface Press {
  id: PanelId;
  x: number;
  y: number;
  pointerId: number;
  /** The window the drag began in: the main window, or the panel's own window. */
  origin: Window;
  /** The main window's page on the screen (asked when the press began; null until the answer is there or without the desktop program). */
  main: ScreenBounds | null;
}

/** The pointer of an event in the main window's page pixels (may lie outside it) and on the screen. */
interface PointerAt {
  client: { x: number; y: number };
  screen: { x: number; y: number };
  /** Device-independent screen pixels per CSS pixel of the main window's page (the interface size; 1 at 100 %). The screen and the windows are measured in the former, the page in the latter. */
  zoom: number;
}

/** Where a window's top left lies relative to the pointer when a panel is dropped outside the main window: its header under the pointer. */
const WINDOW_GRAB = { x: 40, y: 50 } as const;

/** The window's width (the browser's default column width follows it, like the old fixed column did at 1100 px). */
function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

export interface PanelDockProps {
  store: PanelLayoutStore;
  panels: Record<PanelId, PanelSpec>;
  /** The 3D view area between the columns. */
  children: ReactNode;
  /** Overlays over the whole work area (the loading panel, demo scenes). */
  overlay?: ReactNode;
}

export function PanelDock({ store, panels, children, overlay }: PanelDockProps) {
  const t = useT();
  const layout = usePanelLayout(store);
  // Panel windows need the desktop program (it allows and places them); without it a panel stored in a window floats.
  const windowsBridge = getDesktopBridge()?.panels;
  const windowsSupported = windowsBridge !== undefined;
  const windowWidth = useWindowWidth();
  const root = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<AreaSize>(() => ({ w: window.innerWidth, h: Math.max(300, window.innerHeight - 200) }));
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setArea((a) => (a.w === el.clientWidth && a.h === el.clientHeight ? a : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const present = useMemo(() => new Set((Object.keys(panels) as PanelId[]).filter((id) => panels[id].present)), [panels]);
  const visible = useMemo(() => {
    const shown = visibleArrangement(layout, present);
    return windowsSupported ? shown : windowsAsFloating(shown, area);
  }, [layout, present, windowsSupported, area]);
  const names = useMemo(() => ({ browser: panels.browser.name, palette: panels.palette.name }), [panels.browser.name, panels.palette.name]);

  // The latest values for the pointer handlers (they are bound once per render, but a drag spans many).
  const latest = useRef({ layout, visible, area, windowWidth });
  useEffect(() => {
    latest.current = { layout, visible, area, windowWidth };
  });

  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const press = useRef<Press | null>(null);
  const [front, setFront] = useState<PanelId | null>(null);

  const updateDrag = useCallback((id: PanelId, at: PointerAt, size: { w: number; h: number }, fromWindow: boolean) => {
    const el = root.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const { visible: shown, area: a, windowWidth: ww } = latest.current;
    const { x: clientX, y: clientY } = at.client;
    // Outside the program window: the panel gets a window of its own where it is dropped (or its window moves there).
    const outsideMain = clientX < 0 || clientY < 0 || clientX >= window.innerWidth || clientY >= window.innerHeight;
    if (outsideMain && windowsSupported) {
      const edge: Outside["edge"] = clientX < 0 ? "left" : clientX >= window.innerWidth ? "right" : clientY < 0 ? "top" : "bottom";
      const along = edge === "left" || edge === "right" ? clientY - r.top : clientX - r.left;
      // The window's rectangle is on the screen (device-independent pixels); the panel's size and the grab offset are in page pixels.
      const rect: WindowRect = { x: at.screen.x - WINDOW_GRAB.x * at.zoom, y: at.screen.y - WINDOW_GRAB.y * at.zoom, w: size.w * at.zoom, h: size.h * at.zoom };
      const next: DragState = {
        id,
        size,
        proxy: null,
        floatRect: fitRect({ x: 0, y: 0, ...size }, a),
        hit: { zone: { kind: "window", rect }, arms: [], hot: -1 },
        preview: null,
        outside: fromWindow ? null : { edge, along },
      };
      dragRef.current = next;
      setDrag(next);
      return;
    }
    // The copy of the header sits beside the pointer, so the zone under the pointer stays visible; it flips to the left near the right edge.
    const width = Math.min(size.w, 230);
    let left = clientX + 24;
    if (left + width > r.right) left = clientX - 24 - width;
    left = Math.min(Math.max(left, r.left), r.right - width);
    const top = Math.min(Math.max(clientY - 20, r.top), r.bottom - 40);
    const floatRect = fitRect({ x: left - r.left, y: top - r.top, w: size.w, h: size.h }, a);
    const p = { x: clientX - r.left, y: clientY - r.top };
    const hit = hitTest(shown, a, ww, id, p, floatRect);
    const next: DragState = { id, size, proxy: { left, top, width }, floatRect, hit, preview: previewRect(shown, a, ww, id, hit.zone), outside: null };
    dragRef.current = next;
    setDrag(next);
  }, [windowsSupported]);

  const endDrag = useCallback(
    (commit: boolean) => {
      const d = dragRef.current;
      dragRef.current = null;
      press.current = null;
      setDrag(null);
      if (!commit || !d) return;
      const zone = d.hit.zone;
      if (zone.kind === "none") return;
      if (zone.kind === "window" && locatePanel(latest.current.layout, d.id).where === "window") {
        // Dropped outside the main window from its own window: the window moves there (the main process reports where it ended up).
        panelWindowOf(d.id)?.moveTo(zone.rect.x, zone.rect.y);
        return;
      }
      store.update((l) => placePanel(l, d.id, zone));
      if (zone.kind === "float") setFront(d.id);
    },
    [store],
  );

  // The main process says where the panel windows are and when the user closed one (the panel then docks at its last place).
  useEffect(() => {
    if (!windowsBridge) return;
    return windowsBridge.onEvent((event) => {
      if (event.kind === "bounds") store.update((l) => setWindowRect(l, event.id, event.rect));
      else store.update((l) => closePanelWindow(l, event.id));
    });
  }, [store, windowsBridge]);

  // Esc cancels a drag (before the sketch tools see it), also when the drag began in a panel window.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      endDrag(false);
    };
    const targets = [...new Set([window, press.current?.origin ?? window])];
    for (const target of targets) target.addEventListener("keydown", onKey, true);
    return () => {
      for (const target of targets) target.removeEventListener("keydown", onKey, true);
    };
  }, [dragging, endDrag]);

  const toggle = useCallback(
    (id: PanelId) => {
      store.update((l) => togglePanel(l, id, latest.current.area));
      setFront(id);
    },
    [store],
  );

  const [menu, setMenu] = useState<{ id: PanelId; anchor: MenuAnchor; host: Window | undefined } | null>(null);
  const openMenu = useCallback((id: PanelId, anchor: MenuAnchor, host?: Window) => setMenu({ id, anchor, host: host === window ? undefined : host }), []);
  /** Gives the focus back to the panel's header (or tab) wherever the panel is now (a window that just opened draws it a moment later). */
  const focusHandle = (id: PanelId) => requestAnimationFrame(() => requestAnimationFrame(() => findHandle(id)?.focus()));

  /** The pointer of a panel's header event, in main-window page pixels and on the screen (a press in a panel window goes through the screen). */
  const pointerOf = (event: PointerEvent<HTMLElement>, p: Press): PointerAt => {
    const zoom = p.main?.zoom ?? 1;
    if (p.origin === window) {
      const client = { x: event.clientX, y: event.clientY };
      return { client, screen: p.main ? { x: p.main.x + client.x * zoom, y: p.main.y + client.y * zoom } : { x: event.screenX, y: event.screenY }, zoom };
    }
    const screen = { x: event.screenX, y: event.screenY };
    // Until the main window's place is known, the pointer counts as outside it.
    return { client: p.main ? { x: (screen.x - p.main.x) / zoom, y: (screen.y - p.main.y) / zoom } : { x: -1e6, y: -1e6 }, screen, zoom };
  };

  const bind = useCallback(
    (id: PanelId): HandleBindings => ({
      onPointerDown(event) {
        if (event.button !== 0 || dragRef.current) return;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // No active pointer of that id (an event made by a script): the drag works without the capture.
        }
        const origin = windowOf(event.currentTarget) ?? window;
        const p: Press = { id, x: event.clientX, y: event.clientY, pointerId: event.pointerId, origin, main: null };
        press.current = p;
        void windowsBridge?.mainBounds().then((bounds) => {
          if (press.current === p) p.main = bounds;
        });
      },
      onPointerMove(event) {
        const p = press.current;
        if (!p || p.pointerId !== event.pointerId) return;
        const fromWindow = p.origin !== window;
        if (!dragRef.current) {
          if (Math.hypot(event.clientX - p.x, event.clientY - p.y) <= 4) return;
          const { layout: l, area: a } = latest.current;
          const at = locatePanel(l, id);
          // A panel in a window keeps the size of its window when it floats; else its floating size.
          const zoom = p.main?.zoom ?? 1;
          // A window's rectangle is in screen pixels, the page's sizes in page pixels.
          const size = at.where === "float" ? fitRect(at.rect, a) : at.where === "window" ? fitRect({ x: 0, y: 0, w: at.rect.w / zoom, h: at.rect.h / zoom }, a) : l.lastFloat[id] ? fitRect(l.lastFloat[id], a) : fitRect({ x: 0, y: 0, ...DEFAULT_FLOAT_SIZE[id] }, a);
          setMenu(null);
          updateDrag(id, pointerOf(event, p), { w: size.w, h: size.h }, fromWindow);
          return;
        }
        updateDrag(id, pointerOf(event, p), dragRef.current.size, fromWindow);
      },
      onPointerUp(event) {
        if (press.current?.pointerId !== event.pointerId) return;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (dragRef.current) endDrag(true);
        press.current = null;
      },
      onPointerCancel() {
        endDrag(false);
      },
      onLostPointerCapture() {
        // A capture lost without a release (the window lost the pointer): the drag ends without a change.
        if (dragRef.current) endDrag(false);
        press.current = null;
      },
      onDoubleClick(event) {
        event.preventDefault();
        toggle(id);
      },
      onContextMenu(event) {
        event.preventDefault();
        event.stopPropagation();
        openMenu(id, { x: event.clientX, y: event.clientY }, windowOf(event.currentTarget));
      },
      onKeyDown(event) {
        if (isMenuKey(event) || ((event.key === "Enter" || event.key === " ") && event.currentTarget.getAttribute("role") !== "tab")) {
          event.preventDefault();
          event.stopPropagation();
          openMenu(id, { el: event.currentTarget }, windowOf(event.currentTarget));
        }
      },
    }),
    // pointerOf reads only its arguments and `window`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [endDrag, openMenu, toggle, updateDrag, windowsBridge],
  );

  const context = useMemo<PanelDockContextValue>(() => ({ bind, dragging: drag?.id ?? null, toggle, openMenu, names }), [bind, drag?.id, toggle, openMenu, names]);

  // ---- the side columns ---------------------------------------------------------------------------------------------------

  const [liveWidth, setLiveWidth] = useState<{ side: Side; width: number } | null>(null);
  const widthOf = (side: Side) => (liveWidth?.side === side ? liveWidth.width : columnWidth(visible, side, windowWidth, area.w));
  const maxWidth = Math.max(COLUMN_WIDTH_LIMITS.min, Math.min(COLUMN_WIDTH_LIMITS.max, Math.floor(area.w * 0.45)));

  const column = (side: Side) => {
    const groups = visible[side];
    if (groups.length === 0) return null;
    const width = widthOf(side);
    return (
      <div
        key={`column-${side}`}
        data-testid={`dock-column-${side}`}
        className={cx("relative flex min-h-0 flex-none flex-col bg-surface", side === "left" ? "border-r border-line" : "border-l border-line")}
        style={{ width }}
      >
        {groups.map((g, index) => {
          const dimmed = drag !== null && g.tabs.length === 1 && g.tabs[0] === drag.id;
          const spec = panels[g.active];
          const single = g.tabs.length === 1;
          return (
            <section
              key={g.tabs.join("|")}
              data-testid={`dock-group-${side}-${index}`}
              data-tabs={g.tabs.join(" ")}
              aria-label={g.tabs.map((id) => names[id]).join(", ")}
              className={cx("relative flex min-h-0 flex-1 basis-0 flex-col transition-opacity", index > 0 && "border-t border-line", dimmed && "opacity-40")}
            >
              {single ? null : <TabRow tabs={g.tabs} active={g.active} specs={panels} onSelect={(id) => store.update((l) => setActiveTab(l, id))} />}
              <div className={cx("flex min-h-0 flex-1 flex-col transition-opacity", drag !== null && !single && drag.id === g.active && "opacity-40")}>
                {spec.render(single ? <PanelHead id={g.active} title={spec.title} sub={spec.sub} icon={spec.icon} titleTestId={spec.titleTestId} kind="dock" /> : null)}
              </div>
            </section>
          );
        })}
        <Divider
          side={side}
          width={width}
          min={COLUMN_WIDTH_LIMITS.min}
          max={maxWidth}
          label={side === "left" ? t("main.panels.dividerLeft") : t("main.panels.dividerRight")}
          onLive={(w) => setLiveWidth(w === null ? null : { side, width: w })}
          onCommit={(w) => {
            setLiveWidth(null);
            store.update((l) => setColumnWidth(l, side, w));
          }}
        />
      </div>
    );
  };

  // ---- floating panels -----------------------------------------------------------------------------------------------------

  const floating = (Object.keys(visible.floating) as PanelId[]).map((id) => {
    const rect = fitRect(visible.floating[id]!, area);
    const spec = panels[id];
    return (
      <FloatFrame
        key={id}
        id={id}
        rect={rect}
        area={area}
        name={names[id]}
        front={front === id}
        dimmed={drag?.id === id}
        onFront={() => setFront(id)}
        onResize={(r, done) => {
          store.update((l) => setFloatRect(l, id, r), { persist: false });
          if (done) store.commit();
        }}
      >
        {spec.render(<PanelHead id={id} title={spec.title} sub={spec.sub} icon={spec.icon} titleTestId={spec.titleTestId} kind="float" className="pl-2.5" />)}
      </FloatFrame>
    );
  });

  // ---- panels in their own windows ------------------------------------------------------------------------------------

  const windows = (Object.keys(visible.windows) as PanelId[]).map((id) => {
    const spec = panels[id];
    return (
      <PanelWindow key={id} id={id} rect={visible.windows[id]!} title={`${names[id]} – ${branding.name}`} onRefused={() => store.update((l) => closePanelWindow(l, id))}>
        <div role="region" aria-label={names[id]} data-testid={`panel-window-${id}`} className={cx("relative flex h-full min-h-0 flex-col bg-surface transition-opacity", drag?.id === id && "opacity-40")}>
          <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 z-[3] w-[3px] bg-primary" />
          {spec.render(<PanelHead id={id} title={spec.title} sub={spec.sub} icon={spec.icon} titleTestId={spec.titleTestId} kind="window" className="pl-2.5" />)}
        </div>
      </PanelWindow>
    );
  });

  /** Puts a panel into its own window from the menu: at its last window, else where it stands on the screen now. */
  const toWindow = (id: PanelId) => {
    void (windowsBridge?.mainBounds() ?? Promise.resolve(null)).then((main) => {
      const origin = main ?? { x: window.screenX, y: window.screenY, width: window.innerWidth, height: window.innerHeight };
      const head = document.querySelector<HTMLElement>(`[data-panel-head='${id}']`);
      const frame = head?.closest<HTMLElement>("[data-testid^='dock-group-'], [data-testid^='panel-float-'], [data-testid='sketch-column']");
      const r = frame?.getBoundingClientRect();
      // The window's frame lies around the panel: its title bar above it (about 31 px at 100 %, Windows 11).
      // The page's pixels grow by the interface size, the screen's do not: the window is as big on the screen as the panel is.
      const zoom = main?.zoom ?? 1;
      const at = r ? { x: origin.x + r.left * zoom, y: origin.y + r.top * zoom - 31, w: r.width * zoom, h: r.height * zoom } : null;
      store.update((l) => placePanel(l, id, { kind: "window", rect: windowRectOf(l, id, at, origin) }));
    });
  };

  // ---- the drop preview -----------------------------------------------------------------------------------------------------

  const previewLabel = (hit: DragHit["zone"], r: Rect): string => {
    const size = t("main.panels.size", { w: Math.round(r.w), h: Math.round(r.h) });
    switch (hit.kind) {
      case "newcol":
        return hit.side === "left" ? t("main.panels.dropLeft", { size }) : t("main.panels.dropRight", { size });
      case "before":
        return t("main.panels.dropAbove", { name: names[hit.anchor], size });
      case "after":
        return t("main.panels.dropBelow", { name: names[hit.anchor], size });
      case "tab":
        return t("main.panels.dropTab", { name: names[hit.anchor], size });
      case "float":
      case "window":
      case "home":
      case "none":
        return "";
    }
  };

  // Outside the main window: a line along the edge the pointer left and, at the place nearest the pointer, what happens on release.
  const outsideHint = (o: Outside, size: { w: number; h: number }) => {
    const vertical = o.edge === "left" || o.edge === "right";
    const length = vertical ? area.h : area.w;
    const along = Math.min(Math.max(o.along, 24), Math.max(24, length - 24));
    const card: CSSProperties = vertical ? { top: along, [o.edge]: 10, transform: "translateY(-50%)" } : { left: along, [o.edge]: 10, transform: "translateX(-50%)" };
    return (
      <>
        <span aria-hidden="true" className={cx("absolute bg-primary", vertical ? "top-0 bottom-0 w-1" : "right-0 left-0 h-1", o.edge === "left" ? "left-0" : o.edge === "right" ? "right-0" : o.edge === "top" ? "top-0" : "bottom-0")} />
        <div
          data-testid="dock-window-hint"
          data-edge={o.edge}
          className="absolute flex max-w-[calc(100%-20px)] items-center gap-2 rounded-ctl border-2 border-primary bg-surface py-1 pr-2.5 pl-1.5 text-[12px] leading-[17px] font-semibold text-fg shadow-[0_3px_10px_rgb(8_20_32/0.16)]"
          style={card}
        >
          <span aria-hidden="true" className="grid flex-none place-items-center text-primary">
            <ArmPicture glyph="win" />
          </span>
          <span>{t("main.panels.dropWindow", { size: t("main.panels.size", { w: Math.round(size.w), h: Math.round(size.h) }) })}</span>
        </div>
      </>
    );
  };

  const preview = drag ? (
    <div className="pointer-events-none absolute inset-0 z-[40] overflow-hidden" data-testid="dock-overlay" data-zone={drag.hit.zone.kind}>
      {drag.outside ? outsideHint(drag.outside, drag.size) : null}
      {drag.hit.zone.kind === "float" ? <div data-testid="dock-float-outline" className="absolute rounded-card border-[1.5px] border-primary bg-primary/[0.06]" style={box(drag.floatRect)} /> : null}
      {drag.hit.zone.kind === "newcol" ? (
        <div data-testid={`dock-band-${drag.hit.zone.side}`} className={cx("absolute top-0 bottom-0 w-[72px] bg-primary/[0.11]", drag.hit.zone.side === "left" ? "left-0" : "right-0")}>
          <span className={cx("absolute top-0 bottom-0 w-1 bg-primary", drag.hit.zone.side === "left" ? "left-0" : "right-0")} />
        </div>
      ) : null}
      {drag.preview ? (
        <div data-testid="dock-preview" className="absolute rounded-ctl border-2 border-primary bg-primary/[0.15]" style={box(drag.preview)}>
          <span
            data-testid="dock-preview-label"
            className={cx(
              "absolute left-2 max-w-[calc(100%-16px)] rounded-sm border border-primary bg-surface px-[7px] py-px text-[12px] leading-[17px] font-semibold text-fg",
              drag.hit.zone.kind === "after" || drag.hit.zone.kind === "tab" ? "bottom-2" : "top-2",
            )}
          >
            {previewLabel(drag.hit.zone, drag.preview)}
          </span>
        </div>
      ) : null}
      {drag.hit.arms.map((arm, index) => {
        const hot = index === drag.hit.hot;
        const anchor = "anchor" in arm.zone ? `-${arm.zone.anchor}` : "";
        return (
          <div
            key={`${arm.glyph}${anchor}`}
            aria-hidden="true"
            data-testid={`dock-arm-${arm.glyph}${anchor}`}
            data-hot={hot ? "" : undefined}
            className={cx(
              "absolute grid place-items-center rounded-ctl bg-surface shadow-[0_3px_10px_rgb(8_20_32/0.16)] transition-transform",
              hot ? "z-[1] scale-[1.08] border-2 border-primary bg-primary-soft text-primary" : "border border-line-strong text-line-strong",
              !hot && !arm.strong && "opacity-55",
            )}
            style={box(arm)}
          >
            <ArmPicture glyph={arm.glyph} />
            {hot ? <span className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
          </div>
        );
      })}
    </div>
  ) : null;

  const proxy = drag?.proxy ? (
    <div
      aria-hidden="true"
      data-testid="dock-drag-copy"
      className="pointer-events-none fixed z-[60] flex h-10 items-center gap-1.5 overflow-hidden rounded-card border border-line-strong bg-surface pr-2 pl-3 text-[13px] font-semibold text-fg shadow-[0_16px_38px_rgb(8_20_32/0.3)]"
      style={{ left: drag.proxy.left, top: drag.proxy.top, width: drag.proxy.width }}
    >
      <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <span className="flex-none text-[14px] text-muted">
        <Glyph name="grip" />
      </span>
      {panels[drag.id].icon ? (
        <span className="flex-none text-[18px] text-primary">
          <Glyph name={panels[drag.id].icon!} />
        </span>
      ) : null}
      <span className="min-w-0 truncate">{panels[drag.id].title}</span>
    </div>
  ) : null;

  return (
    <PanelDockContext.Provider value={context}>
      <div ref={root} className={cx("relative flex min-h-0 min-w-0 flex-1", drag && "cursor-grabbing select-none")} data-testid="work-area" data-dragging={drag?.id}>
        {column("left")}
        {children}
        {column("right")}
        <div className="pointer-events-none absolute inset-0 z-[15] overflow-hidden" data-testid="float-layer">
          {floating}
        </div>
        {preview}
        {overlay}
      </div>
      {proxy}
      {windows}
      {menu ? (
        <HostWindowProvider host={menu.host}>
          <DockMenu
            id={menu.id}
            anchor={menu.anchor}
            layout={layout}
            visible={visible}
            names={names}
            area={area}
            windows={windowsSupported}
            onPick={(zone) => {
              if (zone === "window") toWindow(menu.id);
              else store.update((l) => placePanel(l, menu.id, zone));
              if (zone !== "window" && zone.kind === "float") setFront(menu.id);
            }}
            onClose={(focusBack) => {
              const id = menu.id;
              setMenu(null);
              if (focusBack) focusHandle(id);
            }}
          />
        </HostWindowProvider>
      ) : null}
    </PanelDockContext.Provider>
  );
}

/** The menu "Andocken an …": every place the panel can go, the place it has now ticked. */
function DockMenu({ id, anchor, layout, visible, names, area, windows, onPick, onClose }: { id: PanelId; anchor: MenuAnchor; layout: PanelLayout; visible: PanelLayout; names: Record<PanelId, string>; area: AreaSize; windows: boolean; onPick: (zone: DropZone | "window") => void; onClose: (focusBack: boolean) => void }) {
  const t = useT();
  const at = locatePanel(visible, id);
  const entries: { key: string; label: string; checked: boolean; zone: DropZone | "window"; icon: ArmGlyph | "win" | "float" | "home" }[] = [];
  for (const side of ["left", "right"] as const) {
    const groups = visible[side];
    const alone = groups.length === 1 && groups[0]!.tabs.length === 1 && groups[0]!.tabs[0] === id;
    if (groups.length > 0 && !alone) continue;
    entries.push({ key: side, label: side === "left" ? t("main.panels.left") : t("main.panels.right"), checked: alone, zone: { kind: "newcol", side }, icon: side });
  }
  for (const side of ["left", "right"] as const) {
    visible[side].forEach((g, index) => {
      if (g.tabs.length === 1 && g.tabs[0] === id) return;
      const other = g.tabs.find((tab) => tab !== id)!;
      const own = g.tabs.includes(id);
      const neighbour = at.where === "dock" && at.side === side && at.group.tabs.length === 1;
      entries.push({ key: `above-${other}`, label: t("main.panels.above", { name: names[other] }), checked: neighbour && at.index === index - 1, zone: { kind: "before", anchor: other }, icon: "top" });
      entries.push({ key: `below-${other}`, label: t("main.panels.below", { name: names[other] }), checked: neighbour && at.index === index + 1, zone: { kind: "after", anchor: other }, icon: "bottom" });
      entries.push({ key: `tab-${other}`, label: t("main.panels.tab", { name: names[other] }), checked: own, zone: { kind: "tab", anchor: other }, icon: "tab" });
    });
  }
  entries.push({ key: "float", label: t("main.panels.float"), checked: at.where === "float", zone: { kind: "float", rect: floatRectOf(layout, id, area) }, icon: "float" });
  if (windows) entries.push({ key: "window", label: t("main.panels.window"), checked: at.where === "window", zone: "window", icon: "win" });
  if (id === "palette") entries.push({ key: "home", label: t("main.panels.home"), checked: at.where === "home", zone: { kind: "home" }, icon: "home" });
  return (
    <FloatingMenu anchor={anchor} label={t("main.panels.menuLabel", { name: names[id] })} width={280} testId="panel-menu" onClose={onClose}>
      <MenuHeading>{t("main.panels.menuHeading")}</MenuHeading>
      {entries.map((entry) => (
        <MenuItem
          key={entry.key}
          role="menuitemradio"
          label={entry.label}
          checked={entry.checked}
          icon={entry.icon === "float" ? <Glyph name="pin" /> : entry.icon === "home" ? <Glyph name="pencil" /> : <MenuPicture glyph={entry.icon} />}
          testId={`panel-menu-${entry.key}`}
          onSelect={() => {
            if (!entry.checked) onPick(entry.zone);
            onClose(true);
          }}
        />
      ))}
    </FloatingMenu>
  );
}

/** The compass pictogram at menu size (1em high). */
function MenuPicture({ glyph }: { glyph: ArmGlyph | "win" }) {
  return (
    <span className="inline-block h-[1em] w-[1.3em] [&>svg]:h-full [&>svg]:w-full">
      <ArmPicture glyph={glyph} />
    </span>
  );
}

/** The divider at the inner edge of a side column: drag it, or use the arrow keys (Shift: larger steps), Home and End; a double-click restores the default width. */
function Divider({ side, width, min, max, label, onLive, onCommit }: { side: Side; width: number; min: number; max: number; label: string; onLive: (width: number | null) => void; onCommit: (width: number | null) => void }) {
  const start = useRef<{ x: number; width: number; pointerId: number } | null>(null);
  const [active, setActive] = useState(false);
  const live = useRef(width);
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  const grow = side === "left" ? 1 : -1;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-testid={`dock-divider-${side}`}
      className={cx(
        "group absolute top-0 bottom-0 z-[16] w-2 cursor-col-resize touch-none focus-visible:outline-none",
        side === "left" ? "-right-1" : "-left-1",
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, width, pointerId: event.pointerId };
        live.current = width;
        setActive(true);
      }}
      onPointerMove={(event) => {
        const s = start.current;
        if (!s || s.pointerId !== event.pointerId) return;
        live.current = clamp(s.width + grow * (event.clientX - s.x));
        onLive(live.current);
      }}
      onPointerUp={(event) => {
        const s = start.current;
        if (!s || s.pointerId !== event.pointerId) return;
        start.current = null;
        setActive(false);
        if (live.current !== s.width) onCommit(live.current);
        else onLive(null);
      }}
      onPointerCancel={() => {
        start.current = null;
        setActive(false);
        onLive(null);
      }}
      onDoubleClick={() => onCommit(null)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 8;
        let next: number | null = null;
        if (event.key === "ArrowRight") next = clamp(width + grow * step);
        else if (event.key === "ArrowLeft") next = clamp(width - grow * step);
        else if (event.key === "Home") next = min;
        else if (event.key === "End") next = max;
        else return;
        event.preventDefault();
        if (next !== Math.round(width)) onCommit(next);
      }}
    >
      <span aria-hidden="true" className={cx("absolute top-0 bottom-0 left-[3px] w-0.5 transition-colors", active ? "bg-primary" : "bg-transparent group-hover:bg-primary/60 group-focus-visible:bg-primary")} />
    </div>
  );
}

/** A floating panel: the frame with the accent line, its content, and the resize handles at the right, the bottom and the corner. */
function FloatFrame({ id, rect, area, name, front, dimmed, onFront, onResize, children }: { id: PanelId; rect: FloatRect; area: AreaSize; name: string; front: boolean; dimmed: boolean; onFront: () => void; onResize: (rect: FloatRect, done: boolean) => void; children: ReactNode }) {
  const t = useT();
  const resize = useRef<{ mode: "e" | "s" | "se"; x: number; y: number; rect: FloatRect; pointerId: number } | null>(null);
  const handle = (mode: "e" | "s" | "se") => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      resize.current = { mode, x: event.clientX, y: event.clientY, rect, pointerId: event.pointerId };
      onFront();
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const r = resize.current;
      if (!r || r.pointerId !== event.pointerId) return;
      const w = mode === "s" ? r.rect.w : Math.min(Math.max(FLOAT_MIN.w, r.rect.w + event.clientX - r.x), area.w - r.rect.x);
      const h = mode === "e" ? r.rect.h : Math.min(Math.max(FLOAT_MIN.h, r.rect.h + event.clientY - r.y), area.h - r.rect.y);
      onResize({ ...r.rect, w, h }, false);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const r = resize.current;
      if (!r || r.pointerId !== event.pointerId) return;
      resize.current = null;
      onResize(rect, true);
    },
    onPointerCancel: () => {
      resize.current = null;
    },
  });
  return (
    <div
      role="region"
      aria-label={name}
      data-testid={`panel-float-${id}`}
      onPointerDownCapture={onFront}
      className={cx(
        "pointer-events-auto absolute flex flex-col overflow-hidden rounded-card border border-line-strong bg-surface shadow-[0_8px_24px_rgb(8_20_32/0.16)] transition-opacity",
        front ? "z-[2]" : "z-[1]",
        dimmed && "opacity-40",
      )}
      style={box(rect)}
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 z-[3] w-[3px] bg-primary" />
      {children}
      <span aria-hidden="true" data-testid={`panel-resize-e-${id}`} className="absolute top-2 right-0 bottom-3.5 z-[4] w-[7px] cursor-ew-resize touch-none" {...handle("e")} />
      <span aria-hidden="true" data-testid={`panel-resize-s-${id}`} className="absolute right-3.5 bottom-0 left-2 z-[4] h-[7px] cursor-ns-resize touch-none" {...handle("s")} />
      <span
        role="img"
        aria-label={t("main.panels.resize", { name })}
        data-testid={`panel-resize-se-${id}`}
        className="absolute right-0 bottom-0 z-[4] size-4 cursor-nwse-resize touch-none text-muted"
        {...handle("se")}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M13 6L6 13M13 10L10 13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </span>
    </div>
  );
}
