// The open sketch over the drawing table: its drawing on the paper, the tools with their prompt, fields and palette (sketch/SketchMode.tsx, the same as in the 3D view), what is
// being edited at the upper left corner, and a pointer for the keyboard. It is a child of the table, whose upper left corner is the origin of all pixels here.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DocumentSettings } from "../../../../document/types.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { keymap } from "../../../../keys/keymap-runtime.ts";
import type { LineType } from "../../../../model/sketch-linetype.ts";
import type { FieldLook } from "../../../../prefs/settings.ts";
import { useLineOverrides } from "../../../../theme/line-styles-runtime.ts";
import { useTheme } from "../../../../theme/runtime.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { keysBelongToTarget, menuIsOpen } from "../../../../ui/typing-target.ts";
import { sheetSketchStyle, sheetSketchVars } from "../../../../viewport/sketch/sheet-look.ts";
import type { OnPaper } from "../../../../viewport/sketch/sheet-projector.ts";
import { SvgSketchLayer } from "../../../../viewport/sketch/svg-sketch-layer.ts";
import type { SketchFullColour } from "../../../../viewport/sketch/types.ts";
import { COLUMN_RIGHT_PX, COLUMN_WIDTH_PX } from "../../../sketch/SketchColumn.tsx";
import { SketchMode } from "../../../sketch/SketchMode.tsx";
import type { SketchShown, SketchShownKey } from "../../../sketch/display-model.ts";
import { SHEET_SHOWN_ROWS } from "../../../sketch/sheet-tools.ts";
import { useSessionState } from "../../../sketch/use-session.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import type { SheetSketch } from "./use-sheet-sketch.ts";

/** What the window gives the open sketch besides the sketch itself. */
export interface SheetSketchDesk extends SheetSketch {
  readonly name: string;
  /** Within a sentence: "an der Vorderansicht". */
  readonly phrase: string;
  readonly colour: SketchFullColour;
  readonly fieldLook: FieldLook;
  readonly settings: DocumentSettings;
  readonly shown: SketchShown;
  readonly onShow: (key: SketchShownKey, on: boolean) => void;
  readonly onLineType: (ids: string[], type: LineType) => void;
  readonly onFinish: () => void;
  readonly finishing: boolean;
  /** The palette stands at its place over the sheet; null while it is docked or floats. */
  readonly palette: { readonly head: ReactNode } | null;
}

export interface SheetSketchModeProps {
  t: Translate;
  desk: SheetSketchDesk;
  place: SheetPlacement;
  size: Size;
  paper: Size;
  /** Where the origin of the sketch lies on the paper. */
  at: OnPaper;
  moveTo: (place: SheetPlacement | null) => void;
  panBy: (dx: number, dy: number) => void;
  /** "Verschieben" or "Zoom" is on: the left button moves the sheet. */
  navigating: boolean;
}

/** Where the palette starts below the upper edge of the table; there is no axis navigator above it. */
const PALETTE_TOP = 12;
/** The arrows move the pointer of the keyboard by this much, with Shift by ten times as much, in mm of paper. */
const KEY_STEP = 1;
/** The pointer of the keyboard stays this far inside of the table; the sheet follows it. */
const EDGE = 40;

const table = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-testid="drawing-table"]');

export function SheetSketchMode({ t, desk, place, size, paper, at, moveTo, panBy, navigating }: SheetSketchModeProps) {
  const { session, layer, setLayer, view } = desk;
  const { theme } = useTheme();
  const overrides = useLineOverrides(theme, "light");
  const style = useMemo(() => sheetSketchStyle(theme, overrides), [theme, overrides]);
  const look = useMemo(() => ({ paper: sheetSketchVars(theme, overrides), top: PALETTE_TOP, rows: SHEET_SHOWN_ROWS }), [theme, overrides]);

  // ---------------------------------------------------------------------------------------------- the layer
  const svg = useRef<SVGSVGElement>(null);
  const now = useRef({ place, size, paper, at, style, moveTo, panBy });
  const made = useRef<SvgSketchLayer | null>(null);
  useLayoutEffect(() => {
    now.current = { place, size, paper, at, style, moveTo, panBy };
  });
  useLayoutEffect(() => {
    const element = svg.current;
    if (!element) return;
    const layer = new SvgSketchLayer({
      element,
      getPlacement: () => now.current.place,
      getAt: () => now.current.at,
      getTable: () => now.current.size,
      getPaper: () => now.current.paper,
      getStyle: () => now.current.style,
      moveTo: (to) => now.current.moveTo(to),
    });
    made.current = layer;
    setLayer(layer);
    return () => {
      made.current = null;
      setLayer(null);
      layer.dispose();
    };
  }, [setLayer]);
  useLayoutEffect(() => {
    made.current?.placementChanged();
  }, [place.x, place.y, place.k, size.width, size.height, paper.width, paper.height, at]);
  useLayoutEffect(() => {
    made.current?.styleChanged();
  }, [style]);

  // ---------------------------------------------------------------------------------------------- the keyboard
  const { tool, cursor } = useSessionState(session);
  /** Where the pointer of the keyboard is, in mm of paper; null while the mouse is used. */
  const [pointer, setPointer] = useState<FlatPoint | null>(null);
  const keys = useRef({ session, pointer });
  useEffect(() => {
    keys.current = { session, pointer };
  });
  const hand = desk.palette ? COLUMN_WIDTH_PX + COLUMN_RIGHT_PX : 0;

  useEffect(() => {
    table()?.focus({ preventScroll: true });
    // The button that finished the sketch is gone with it; the shortcuts and the keys of the sheet go on from the table.
    return () => void requestAnimationFrame(() => (document.activeElement === document.body || document.activeElement === null) && table()?.focus({ preventScroll: true }));
  }, []);
  // A tool that was started from its button is used on the sheet.
  useEffect(() => {
    if (tool !== "select" && document.activeElement?.closest('[data-testid="tool-row"]')) table()?.focus({ preventScroll: true });
  }, [tool]);

  // By its numbers: the table hands over a new object with every render, and moving the pointer renders the table.
  const { x, y, k } = place;
  // The pointer stays where it is on the paper when the sheet is moved or zoomed.
  useEffect(() => {
    if (pointer) session?.pointerMove(x + pointer.x * k, y + pointer.y * k);
  }, [session, pointer, x, y, k]);

  const step = useCallback(
    (way: { x: number; y: number }, far: boolean) => {
      const { place, size, paper } = now.current;
      const within = (v: number, most: number): number => Math.min(Math.max(v, 0), most);
      const from = keys.current.pointer ?? { x: within((size.width / 2 - place.x) / place.k, paper.width), y: within((size.height / 2 - place.y) / place.k, paper.height) };
      const by = far ? 10 * KEY_STEP : KEY_STEP;
      // The first arrow shows the pointer, in the middle of what is seen of the paper.
      const next = keys.current.pointer ? { x: within(Math.round(from.x + way.x * by), paper.width), y: within(Math.round(from.y + way.y * by), paper.height) } : { x: Math.round(from.x), y: Math.round(from.y) };
      keys.current.pointer = next;
      setPointer(next);
      const x = place.x + next.x * place.k, y = place.y + next.y * place.k;
      const over = (v: number, from: number, to: number): number => (v < from ? from - v : v > to ? to - v : 0);
      const dx = over(x, EDGE, size.width - EDGE - hand), dy = over(y, EDGE, size.height - EDGE);
      if (dx !== 0 || dy !== 0) now.current.panBy(dx, dy);
    },
    [hand],
  );

  useEffect(() => {
    // After the tools of the sketch, which take their keys first, and before the shortcuts of the window.
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.getElementById("root")?.hasAttribute("inert") || keysBelongToTarget(event.target) || menuIsOpen(document)) return;
      // The keys that start a function of the part do nothing here.
      const swallow = keymap.commandOf(event, "body")?.startsWith("body:") === true;
      const onTable = event.target === document.body || event.target === table();
      const way = onTable ? arrowWay(event.key) : null;
      const { session, pointer } = keys.current;
      if (way) step(way, event.shiftKey);
      else if (onTable && event.key === "Enter" && pointer && session) {
        const { place } = now.current;
        const x = place.x + pointer.x * place.k, y = place.y + pointer.y * place.k;
        void session.pointerDown(x, y, event.shiftKey).then(() => session.pointerUp(x, y, event.shiftKey));
      } else if (!swallow) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onMouse = (event: PointerEvent) => {
      if (event.movementX !== 0 || event.movementY !== 0) setPointer(null);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("pointermove", onMouse, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("pointermove", onMouse, true);
    };
  }, [step]);

  const px = pointer ? x + pointer.x * k : 0, py = pointer ? y + pointer.y * k : 0;
  const cross = `M${px - 9} ${py}H${px + 9}M${px} ${py - 9}V${py + 9}`;
  return (
    <>
      <svg ref={svg} data-testid="sheet-sketch" aria-hidden="true" width={size.width} height={size.height} className="pointer-events-none absolute top-0 left-0" />
      {pointer && cursor === null ? (
        // The tools that draw show their own pointer.
        <svg aria-hidden="true" data-testid="sheet-sketch-pointer" width={size.width} height={size.height} className="pointer-events-none absolute top-0 left-0">
          <path d={cross} stroke="#ffffff" strokeWidth={4} />
          <path d={cross} stroke="#1f75ae" strokeWidth={1.5} />
        </svg>
      ) : null}
      <div
        data-testid="sheet-sketch-badge"
        className="pointer-events-none absolute top-2 left-3 z-[3] flex h-6 items-center gap-1.5 rounded-ctl border border-l-[3px] border-line-strong border-l-primary bg-surface px-2.5 text-[12px] whitespace-nowrap text-muted"
        style={{ maxWidth: `calc(100% - ${hand + 24}px)` }}
      >
        <span>{t("main.drawingSheetSketch.badge")}</span>
        <span aria-hidden="true" className="flex-none text-[14px] text-primary">
          <Glyph name="pencil" />
        </span>
        <b className="font-semibold text-fg">{desk.name}</b>
        <span className="min-w-0 truncate">{desk.phrase}</span>
      </div>
      {session && layer && view ? (
        <SketchMode
          session={session}
          layer={layer}
          view={view}
          options={desk.options}
          colour={desk.colour}
          fieldLook={desk.fieldLook}
          settings={desk.settings}
          shown={desk.shown}
          onShow={desk.onShow}
          onLineType={desk.onLineType}
          onFinish={desk.onFinish}
          finishing={desk.finishing}
          palette={desk.palette}
          sheet={look}
        />
      ) : null}
      {/* While the left button moves the sheet, it does not draw: the press goes on to the table. */}
      {navigating ? <div data-overlay="" className="absolute inset-0 z-[2]" /> : null}
    </>
  );
}
