// Over the sheet, in millimetres of paper: the tolerance frames, datum letters and surface signs (body and end can be taken and dragged), the place where a new one is
// being filled in, and while one waits for its line, the lines that can be picked.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DrawingSymbol } from "../../../../engine/generated/protocol.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { sheetPath } from "../sheet-paths.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import { frameValue, surfaceText } from "../../../../drawing/symbols/words.ts";
import type { DimensionFormat } from "../../../../drawing/tolerance.ts";
import { draftBox, type SymbolPart, type SymbolsEdit } from "./use-symbols.ts";

const HIT = 10;
const CHOSEN_FILL = "rgb(31 117 174 / 0.13)";
const hitClass =
  "fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]";

export interface SymbolsLayerProps {
  t: Translate;
  symbols: SymbolsEdit;
  scene: SheetScene;
  k: number;
  /** Panning, zooming or a tool of the sheet is on: nothing here is taken. */
  off: boolean;
  viewName: (id: string) => string;
  format: DimensionFormat;
}

export function symbolName(t: Translate, symbol: DrawingSymbol, format: DimensionFormat): string {
  if (symbol.kind === "datum") return t("main.drawingSymbols.mark.datum", { letter: symbol.letter });
  if (symbol.kind === "surface") return t("main.drawingSymbols.mark.surface", { value: surfaceText(symbol, format.decimalComma) });
  return t("main.drawingSymbols.mark.frame", { sign: t(`main.drawingSymbols.sign.${symbol.sign}`), value: frameValue(symbol, format) });
}

export function SymbolsLayer({ t, symbols, scene, k, off, viewName, format }: SymbolsLayerProps) {
  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<{ pointer: number; id: string; part: SymbolPart; x: number; y: number; moving: boolean } | null>(null);
  const [roving, setRoving] = useState(0);
  const attaching = symbols.attaching !== null;
  const placed = [...(scene.symbols ?? [])];
  const { draft } = symbols;
  if (!attaching && !draft && placed.length === 0) return null;
  const events = off ? "none" : "all";
  const at = (event: { clientX: number; clientY: number }) => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k };
  };

  const handlers = (id: string, part: SymbolPart) => ({
    onPointerDown: (event: PointerEvent<SVGElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      press.current = { pointer: event.pointerId, id, part, x: event.clientX, y: event.clientY, moving: false };
    },
    onPointerMove: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
      p.moving = true;
      symbols.drag(p.id, p.part, { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k }, at(event));
    },
    onPointerUp: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      press.current = null;
      event.stopPropagation();
      if (p.moving) symbols.endDrag();
      else symbols.choose(p.id);
    },
    onPointerCancel: () => {
      if (press.current?.moving) symbols.abortDrag();
      press.current = null;
    },
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        symbols.choose(id);
      } else if (arrowWay(event.key) && symbols.chosen === id && symbols.nudge(part, event.key, event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  });

  const edgeKeys = (index: number) => (event: KeyboardEvent<SVGElement>) => {
    const way = arrowWay(event.key);
    if (way) {
      event.preventDefault();
      event.stopPropagation();
      const next = (index + (way.x + way.y > 0 ? 1 : -1) + symbols.edges.length) % symbols.edges.length;
      setRoving(next);
      svg.current?.querySelector<SVGElement>(`[data-symbol-edge="${next}"]`)?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      symbols.place(symbols.edges[index]!, null);
    }
  };

  const waiting = draft ? draftBox(draft) : null;

  return (
    <svg
      ref={svg}
      data-testid="sheet-symbols"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="group"
      aria-label={t("main.drawingSymbols.card.sign")}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none" }}
    >
      {draft && waiting ? (
        <g data-testid="sheet-symbol-draft" stroke={SHEET_COLOURS.chosen} strokeWidth={0.35} fill="none">
          <circle cx={draft.touch.x} cy={draft.touch.y} r={0.9} fill={SHEET_COLOURS.chosen} />
          <path d={`M${draft.touch.x} ${draft.touch.y}L${draft.touch.x + draft.to.x} ${draft.touch.y + draft.to.y}`} />
          <rect x={waiting.x} y={waiting.y} width={waiting.width} height={waiting.height} strokeDasharray="1.4 0.8" />
        </g>
      ) : null}
      {attaching
        ? symbols.edges.map((edge, index) => {
            const d = sheetPath(edge.curves).d;
            return (
              <g
                key={edge.key}
                data-symbol-edge={index}
                data-testid="sheet-symbol-edge"
                data-view={edge.view}
                tabIndex={index === Math.min(roving, symbols.edges.length - 1) ? 0 : -1}
                role="button"
                aria-label={t(edge.cut ? "main.drawingEdit.edge.cut" : "main.drawingEdit.edge.other", { number: index + 1, view: viewName(edge.view) })}
                onFocus={() => setRoving(index)}
                onKeyDown={edgeKeys(index)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  event.preventDefault();
                  symbols.place(edge, at(event));
                }}
                className="group cursor-crosshair outline-none"
              >
                <path d={d} fill="none" strokeLinecap="round" strokeWidth={(HIT * 0.6) / k} className="stroke-transparent group-hover:stroke-[rgb(31_117_174/0.45)] group-focus-visible:stroke-[#1f75ae]" />
                <path d={d} fill="none" stroke="transparent" strokeWidth={HIT / k} style={{ pointerEvents: off ? "none" : "stroke" }} />
              </g>
            );
          })
        : placed.map(([id, found]) => {
            const own = symbols.symbols.find((s) => s.id === id);
            if (!own) return null;
            const chosen = symbols.chosen === id;
            return (
              <g key={id}>
                {found.box ? (
                  <rect
                    x={found.box.x - 0.8}
                    y={found.box.y - 0.8}
                    width={found.box.width + 1.6}
                    height={found.box.height + 1.6}
                    rx={0.8}
                    tabIndex={0}
                    role="button"
                    aria-label={symbolName(t, own, format)}
                    aria-pressed={chosen}
                    data-testid="sheet-symbol"
                    data-id={id}
                    data-kind={own.kind}
                    data-state={found.state}
                    strokeWidth={1.5}
                    className={hitClass}
                    style={{ pointerEvents: events, cursor: "move", ...(chosen ? { stroke: SHEET_COLOURS.chosen, fill: CHOSEN_FILL } : {}) }}
                    {...handlers(id, "body")}
                  />
                ) : null}
                {found.touch ? (
                  <circle
                    cx={found.touch.x}
                    cy={found.touch.y}
                    r={5 / k}
                    tabIndex={chosen ? 0 : -1}
                    role="button"
                    aria-label={t("main.drawingSymbols.mark.end")}
                    data-testid="sheet-symbol-end"
                    strokeWidth={1.5}
                    className={hitClass}
                    style={{ pointerEvents: events, cursor: "move", ...(chosen ? { stroke: SHEET_COLOURS.chosen, fill: "#ffffff" } : {}) }}
                    {...handlers(id, "end")}
                  />
                ) : null}
              </g>
            );
          })}
    </svg>
  );
}
