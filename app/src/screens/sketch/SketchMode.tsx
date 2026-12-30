// What the open sketch adds to the 3D view: the pointer and key input that drives the tools, the one-line prompt, the
// palette at its home place (SketchColumn.tsx; docked or floating it is drawn by the panel frame instead) and the HTML overlay of dimensions and constraints. It sits inside the view's container (the element the
// layer measures its coordinates in); the left button belongs to the tools unless a combination of the mouse view uses it (keys/mouse-input.ts), everything else still navigates; the right button cancels what is open.
import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { DocumentSettings } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { SketchView } from "../../model/index.ts";
import type { LineType } from "../../model/sketch-linetype.ts";
import type { FieldLook } from "../../prefs/settings.ts";
import { CLICK_SLOP_PX, mousePressOf } from "../../keys/mouse-input.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import type { SketchFullColour, SketchLayer, SketchLayerOptions } from "../../viewport/sketch/types.ts";
import type { ShownRow, SketchShown, SketchShownKey } from "./display-model.ts";
import { noticeKey, noticeLines } from "./notice-text.ts";
import { SketchCursor } from "./SketchCursor.tsx";
import { SketchOverlay } from "./SketchOverlay.tsx";
import { COLUMN_BOTTOM_PX, COLUMN_RIGHT_PX, COLUMN_WIDTH_PX, SketchColumn } from "./SketchColumn.tsx";
import { SketchLimitCard } from "./SketchLimitCard.tsx";
import { SketchToolOptions } from "./SketchToolOptions.tsx";
import { DimensionModeCard } from "./DimensionModeCard.tsx";
import { SplineCloseCard } from "./SplineCloseCard.tsx";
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
    // The number of a dimension covers little of the sketch, but the origin or a point can lie right under it: while a tool asks for geometry they win.
    const inOverlay = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || e.target.closest(OVERLAY_SELECTOR) === null) return false;
      if (e.target.closest("[data-dimension-number]") === null) return true;
      const p = rel(e);
      return !session.smallTargetAt(p.x, p.y);
    };
    let active: number | null = null;
    // A left press with the key that moves the view: it is a click of the sketch if the pointer does not move on (then the view takes it).
    let click: { id: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      click = null;
      if (e.button !== 0 || inOverlay(e)) return;
      const nav = mousePressOf(e);
      if (nav) {
        if (nav.deferred) click = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      host.setPointerCapture(e.pointerId);
      active = e.pointerId;
      const p = rel(e);
      void session.pointerDown(p.x, p.y, e.shiftKey, e.ctrlKey);
    };
    const move = (e: PointerEvent) => {
      if (click && Math.hypot(e.clientX - click.x, e.clientY - click.y) > CLICK_SLOP_PX) click = null;
      // The number of a dimension that is dragged is the overlay's own (SketchOverlay): its moves reach the session from there.
      if (active === null && inOverlay(e)) return session.getState().inProgress ? undefined : session.clearHover();
      const p = rel(e);
      session.pointerMove(p.x, p.y, e.shiftKey, e.ctrlKey);
    };
    const up = (e: PointerEvent) => {
      if (active !== e.pointerId) return;
      active = null;
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
      const p = rel(e);
      void session.pointerUp(p.x, p.y, e.shiftKey, e.ctrlKey);
    };
    const clickUp = (e: PointerEvent) => {
      if (click?.id !== e.pointerId) return;
      click = null;
      // Taken: the view picks nothing with it (three-viewport.ts).
      e.preventDefault();
      const p = rel(e);
      void session.pointerDown(p.x, p.y, e.shiftKey, e.ctrlKey).then(() => session.pointerUp(p.x, p.y, e.shiftKey, e.ctrlKey));
    };
    const leave = () => session.clearHover();
    // The right button cancels what is open but not confirmed yet, like Esc (and opens no menu then). With nothing open it does
    // what it did before: the event goes on to the view.
    const context = (e: MouseEvent) => {
      if (!session.cancelOpen()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Ctrl alone switches the snapping of a dragged dimension off and on, without waiting for the pointer to move.
    const ctrl = (e: KeyboardEvent) => {
      if (e.key === "Control") session.setCtrl(e.type === "keydown");
    };
    const key = (e: KeyboardEvent) => {
      ctrl(e);
      if (e.defaultPrevented) return;
      // Text fields and dialogs keep their keys; a ticked checkbox does not (the sketch keys work after clicking one).
      if (keysBelongToTarget(e.target)) return;
      // With a dialog on top and the focus on nothing in it, Delete or Esc would reach the sketch behind the dialog.
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      if (session.key({ key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, shift: e.shiftKey })) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    host.addEventListener("pointerdown", down, true);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", clickUp, true);
    host.addEventListener("pointerup", up);
    host.addEventListener("pointercancel", up);
    host.addEventListener("pointerleave", leave);
    host.addEventListener("contextmenu", context, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("keyup", ctrl, true);
    return () => {
      host.removeEventListener("pointerdown", down, true);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", clickUp, true);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("contextmenu", context, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("keyup", ctrl, true);
    };
  }, [host, session]);
}

/** The room kept between the column and the navigation bar where the two meet. */
const NAV_GAP_PX = 8;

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
    const nav = area.querySelector("[data-testid='navbar'],[data-testid='sheet-navbar']");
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

export interface SketchModeProps {
  session: SketchSession;
  layer: SketchLayer;
  view: SketchView;
  options: SketchLayerOptions;
  colour: SketchFullColour;
  fieldLook: FieldLook;
  /** The document settings: the unit and decimals of the lengths shown in the sketch. */
  settings: DocumentSettings;
  /** The display checkboxes of the palette: which are on, and the change of one. */
  shown: SketchShown;
  onShow: (key: SketchShownKey, on: boolean) => void;
  /** The line type choice of the palette: sets the line type of elements (the window runs the command sketch.element.linetype). */
  onLineType: (ids: string[], type: LineType) => void;
  onFinish: () => void;
  finishing: boolean;
  /** The palette at its home place under the axis navigator, with its header; null while it is docked or floating (the panel frame draws it). */
  palette: { head: ReactNode } | null;
  /** This view holds the context badge: the palette then stays under the badge's lower edge (it wraps to many rows in a narrow view). */
  badgeHere?: boolean;
  /** The sketch lies on a sheet of a drawing instead of in the 3D view. */
  sheet?: SheetLook | undefined;
}

/** What is different on a sheet: there is no axis navigator, values are plain numbers, and what lies on the paper has the light colours in every theme. */
export interface SheetLook {
  /** The style around the texts, signs and fields on the paper. */
  paper: CSSProperties;
  /** Where the palette starts, in pixels from the upper edge. */
  top: number;
  rows: readonly ShownRow[];
}

export function SketchMode({ session, layer, view, options, colour, fieldLook, settings, shown, onShow, onLineType, onFinish, finishing, palette, badgeHere, sheet }: SketchModeProps) {
  const { t, language } = useI18n();
  const state = useSessionState(session);
  // The element the layer measures in is the parent of this component's root.
  const [host, setHost] = useState<HTMLElement | null>(null);
  const rootRef = useCallback((el: HTMLDivElement | null) => setHost(el?.parentElement ?? null), []);
  useSketchInput(host, session);
  const columnBottom = useColumnBottom(host);
  // Value fields wait for the first character: a letter would start a tool, so the line says how a formula begins. Once Tab chose a field the prompt says it itself.
  const formulaHint = !sheet && state.typed !== null && !state.typed.typing && !state.dimEdit && state.prompt !== "fieldPicked";
  const waiting = `${t(`sketch.prompt.${state.waiting}`)}${sheet ? "" : ` ${t("sketch.overlay.formulaHint")}`}`;
  // Before the overlay, so the value fields and texts of the sketch lie over it.
  const onSketch = (
    <>
      <SketchCursor host={host} layer={layer} state={state} />
      <SketchOverlay layer={layer} session={session} view={view} state={state} options={options} decimalComma={usesDecimalComma(language)} settings={settings} look={fieldLook} />
    </>
  );
  return (
    <div ref={rootRef} className="contents">
      {/* The hint line and, under it, the dialog of the text tool: one column, so the dialog always stands under the real height of the line (it
          wraps in a narrow window) and the two never cover each other. The column takes no pointer, only its two children do. */}
      <div className="pointer-events-none absolute top-[var(--badge-clear,2.5rem)] left-3 z-[3] flex max-w-[calc(100%-176px)] flex-col items-start gap-2" style={sheet && palette ? { maxWidth: `calc(100% - ${COLUMN_WIDTH_PX + 2 * COLUMN_RIGHT_PX + 12}px)` } : undefined}>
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
          {/* While value fields stand there the line keeps the room of its waiting text (unseen, not read out), so the cards under it stay where they are when the typing begins. */}
          <span data-room={state.typed ? waiting : undefined} className={cx(state.typed && "grid items-center *:[grid-area:1/1] after:invisible after:[grid-area:1/1] after:content-[attr(data-room)]")}>
            <span>{state.notice ? noticeLines(t, state.notice).map((line, i) => <span key={i} className="block">{line}</span>) : `${t(`sketch.prompt.${state.prompt}`)}${formulaHint ? ` ${t("sketch.overlay.formulaHint")}` : ""}`}</span>
          </span>
        </div>
        {/* The switches of the active tool: move's "copy", offset's "chain" (nothing for the other tools). */}
        <SketchToolOptions session={session} state={state} />
        {/* The slider and "max." of the fillet's radius for the corners that are chosen (nothing for the other tools). */}
        <SketchLimitCard session={session} state={state} settings={settings} decimalComma={usesDecimalComma(language)} />
        {/* "Verknüpfung lösen" for selected projected geometry. */}
        <UnlinkCard session={session} state={state} view={view} />
        {/* "Als Referenzmaß" / "Als treibendes Maß" for one selected dimension. */}
        <DimensionModeCard session={session} state={state} view={view} />
        {/* "Spline schließen" / "Spline öffnen" for one selected spline. */}
        <SplineCloseCard session={session} state={state} view={view} />
        {/* The dialog of the text tool (nothing while another tool is active). */}
        <TextToolDialog session={session} settings={settings} />
      </div>
      {sheet ? <div className="contents" style={sheet.paper}>{onSketch}</div> : onSketch}
      {/* One column under the axis navigator, from its top down to the bottom margin of the view (above the navigation bar where that reaches under it). */}
      {palette ? (
        <SketchColumn
          session={session}
          view={view}
          colour={colour}
          settings={settings}
          shown={shown}
          onShow={onShow}
          rows={sheet?.rows}
          onLineType={onLineType}
          onFinish={onFinish}
          finishing={finishing}
          head={palette.head}
          placement={{ kind: "home", bottom: columnBottom, belowBadge: badgeHere, top: sheet?.top }}
        />
      ) : null}
    </div>
  );
}
