// What the open sketch adds to the 3D view: the pointer and key input that drives the tools, the one-line prompt, the
// floating palette and the HTML overlay of dimensions and constraints. It sits inside the view's container (the element the
// layer measures its coordinates in); left button without Alt belongs to the tools, everything else still navigates; the right button cancels what is open.
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import type { DocumentSettings } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { SketchView } from "../../model/index.ts";
import type { LineType } from "../../model/sketch-linetype.ts";
import type { FieldLook } from "../../prefs/settings.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import type { SketchFullColour, SketchLayer, SketchLayerOptions } from "../../viewport/sketch/types.ts";
import { noticeKey, noticeLines } from "./notice-text.ts";
import { SketchCursor } from "./SketchCursor.tsx";
import { SketchOverlay } from "./SketchOverlay.tsx";
import { MISSING_LIST_ID, MissingChip, SketchMissing } from "./SketchMissing.tsx";
import { SketchPalette } from "./SketchPalette.tsx";
import { SketchPartlyFixed } from "./SketchPartlyFixed.tsx";
import { SketchToolOptions } from "./SketchToolOptions.tsx";
import { UnlinkCard } from "./project/UnlinkCard.tsx";
import { TextToolDialog } from "./TextDialog.tsx";
import type { SketchSession } from "./session.ts";
import { useSessionState } from "./use-session.ts";

const OVERLAY_SELECTOR = "[data-testid='axis-navigator'],[data-overlay]";

/** Pointer and keyboard input of the tools. */
function useSketchInput(host: HTMLElement | null, session: SketchSession): void {
  useEffect(() => {
    if (!host) return;
    const rel = (e: MouseEvent) => {
      const r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inOverlay = (target: EventTarget | null) => target instanceof Element && target.closest(OVERLAY_SELECTOR) !== null;
    let active: number | null = null;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.altKey || inOverlay(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      host.setPointerCapture(e.pointerId);
      active = e.pointerId;
      const p = rel(e);
      void session.pointerDown(p.x, p.y, e.shiftKey);
    };
    const move = (e: PointerEvent) => {
      if (active === null && inOverlay(e.target)) return session.clearHover();
      const p = rel(e);
      session.pointerMove(p.x, p.y, e.shiftKey);
    };
    const up = (e: PointerEvent) => {
      if (active !== e.pointerId) return;
      active = null;
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      const p = rel(e);
      void session.pointerUp(p.x, p.y, e.shiftKey);
    };
    const leave = () => session.clearHover();
    // The right button cancels what is open but not confirmed yet, like Esc (and opens no menu then). With nothing open it does
    // what it did before: the event goes on to the view.
    const context = (e: MouseEvent) => {
      if (!session.cancelOpen()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Text fields and dialogs keep their keys; a ticked checkbox does not (the sketch keys work after clicking one).
      if (keysBelongToTarget(e.target)) return;
      if (session.key({ key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, shift: e.shiftKey })) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    host.addEventListener("pointerdown", down, true);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", up);
    host.addEventListener("pointercancel", up);
    host.addEventListener("pointerleave", leave);
    host.addEventListener("contextmenu", context, true);
    window.addEventListener("keydown", key, true);
    return () => {
      host.removeEventListener("pointerdown", down, true);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("contextmenu", context, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [host, session]);
}

// The column under the axis navigator (palette, list of what is missing, note): its place in the view, in pixels.
const COLUMN_TOP_PX = 152;
const COLUMN_RIGHT_PX = 12;
const COLUMN_WIDTH_PX = 236;
const COLUMN_BOTTOM_PX = 12;
/** The room kept between the column and the navigation bar where the two meet. */
const NAV_GAP_PX = 8;
const COLUMN_SCROLL_ID = "sketch-column-scroll";

/**
 * How far the bottom of the column stays above the bottom edge of its view: the usual margin, or - where the navigation bar (bottom centre of the view area)
 * reaches under the column because the window is narrow - up to above the bar. The column then never lies behind the bar; what does not fit scrolls (the
 * column is one scroll area). Measured in the page, so it follows the window, the width of the bar in either language and the layout of the views.
 */
function useColumnBottom(host: HTMLElement | null): number {
  const [bottom, setBottom] = useState(COLUMN_BOTTOM_PX);
  useLayoutEffect(() => {
    if (!host) return;
    const area = host.closest("[data-view-area]") ?? host;
    const nav = area.querySelector("[data-testid='navbar']");
    const measure = () => {
      if (!nav) return setBottom(COLUMN_BOTTOM_PX);
      const h = host.getBoundingClientRect();
      const n = nav.getBoundingClientRect();
      const columnLeft = h.right - COLUMN_RIGHT_PX - COLUMN_WIDTH_PX;
      const meets = n.right + NAV_GAP_PX > columnLeft && n.left < h.right && n.top < h.bottom;
      setBottom(meets ? Math.max(COLUMN_BOTTOM_PX, Math.ceil(h.bottom - n.top + NAV_GAP_PX)) : COLUMN_BOTTOM_PX);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    observer.observe(area);
    if (nav) observer.observe(nav);
    return () => observer.disconnect();
  }, [host]);
  return bottom;
}

/** Brings the list of what is missing into the visible part of the column after the user opened it (the column scrolls when it does not fit). */
function showList(): void {
  const scroll = document.querySelector<HTMLElement>(`[data-testid='${COLUMN_SCROLL_ID}']`);
  const list = document.getElementById(MISSING_LIST_ID);
  if (!scroll || !list) return;
  const s = scroll.getBoundingClientRect();
  const l = list.getBoundingClientRect();
  // Up to the end of the list if it fits, otherwise up to its top; never further.
  const down = l.bottom - s.bottom;
  if (down > 0) scroll.scrollTop += Math.min(down, l.top - s.top);
}

export interface SketchModeProps {
  session: SketchSession;
  layer: SketchLayer;
  view: SketchView;
  options: SketchLayerOptions;
  name: string;
  planeLabel: string;
  colour: SketchFullColour;
  fieldLook: FieldLook;
  /** The document settings: the unit and decimals of the lengths shown in the sketch. */
  settings: DocumentSettings;
  onShowConstraints: (on: boolean) => void;
  onShowDimensions: (on: boolean) => void;
  /** The line type choice of the palette: sets the line type of elements (the window runs the command sketch.element.linetype). */
  onLineType: (ids: string[], type: LineType) => void;
  onFinish: () => void;
  finishing: boolean;
}

export function SketchMode({ session, layer, view, options, name, planeLabel, colour, fieldLook, settings, onShowConstraints, onShowDimensions, onLineType, onFinish, finishing }: SketchModeProps) {
  const { t, language } = useI18n();
  const state = useSessionState(session);
  // The element the layer measures in is the parent of this component's root.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const rootRef = useCallback((el: HTMLDivElement | null) => setHost(el?.parentElement ?? null), []);
  useSketchInput(host, session);
  const columnBottom = useColumnBottom(host);
  // "What is still missing" starts collapsed in every sketch session and is never opened by itself; Esc closes it.
  const [missingOpen, setMissingOpen] = useState(false);
  useEffect(() => {
    if (!missingOpen) return;
    showList();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setMissingOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [missingOpen]);
  return (
    <div ref={rootRef} className="contents">
      {/* The hint line and, under it, the dialog of the text tool: one column, so the dialog always stands under the real height of the line (it
          wraps in a narrow window) and the two never cover each other. The column takes no pointer, only its two children do. */}
      <div className="pointer-events-none absolute top-[var(--badge-clear,2.5rem)] left-3 z-[3] flex max-w-[calc(100%-176px)] flex-col items-start gap-2">
        <div
          role="status"
          data-overlay=""
          data-testid="sketch-prompt"
          data-prompt={state.notice ? noticeKey(state.notice) : state.prompt}
          className="pointer-events-auto flex items-center gap-2 rounded-ctl border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium shadow-card"
        >
          <span className="text-[16px] text-primary">
            <Glyph name="pencil" />
          </span>
          <span>{state.notice ? noticeLines(t, state.notice).map((line, i) => <span key={i} className="block">{line}</span>) : t(`sketch.prompt.${state.prompt}`)}</span>
        </div>
        {/* The switches of the active tool: move's "copy", offset's "chain" (nothing for the other tools). */}
        <SketchToolOptions session={session} state={state} />
        {/* "Verknüpfung lösen" for selected projected geometry. */}
        <UnlinkCard session={session} state={state} view={view} />
        {/* The dialog of the text tool (nothing while another tool is active). */}
        <TextToolDialog session={session} settings={settings} />
      </div>
      {/* Before the overlay, so the value fields and texts of the sketch lie over it. */}
      <SketchCursor host={host} layer={layer} state={state} />
      <SketchOverlay layer={layer} session={session} view={view} state={state} options={options} decimalComma={language === "de"} settings={settings} look={fieldLook} />
      {/* One column under the axis navigator, from its top down to the bottom margin of the view (above the navigation bar where that reaches under it). The
          palette keeps its size; the list of what is missing opens directly under it and the note about constraints that are partly determined already comes
          last, so neither of them moves anything else when it appears. Where the height does not fit, the whole column scrolls (a slim bar over the content,
          no room taken). */}
      <div className="pointer-events-none absolute z-[3] flex flex-col" style={{ top: COLUMN_TOP_PX, right: COLUMN_RIGHT_PX, width: COLUMN_WIDTH_PX, bottom: columnBottom }} data-testid="sketch-column">
        <ScrollArea className="pointer-events-auto" viewportClassName="flex flex-col gap-2" data-testid={COLUMN_SCROLL_ID}>
          <SketchPalette
            name={name}
            planeLabel={planeLabel}
            view={view}
            drawing={state.inProgress}
            colour={colour}
            showConstraints={options.showConstraints}
            showDimensions={options.showDimensions}
            onShowConstraints={onShowConstraints}
            onShowDimensions={onShowDimensions}
            selection={state.selection}
            onLineType={onLineType}
            onFinish={onFinish}
            finishing={finishing}
            missingChip={<MissingChip view={view} open={missingOpen} onToggle={() => setMissingOpen((on) => !on)} />}
          />
          <SketchMissing session={session} view={view} open={missingOpen} onClose={() => setMissingOpen(false)} />
          {/* A rare note of its own (not reserved room inside the palette), last in the column so that its appearing moves nothing. */}
          <SketchPartlyFixed view={view} settings={settings} />
        </ScrollArea>
      </div>
    </div>
  );
}
