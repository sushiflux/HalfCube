// Over the sheet, in millimetres of paper: the notes with a line (words and end can be taken and dragged) and, while a note waits for its line, the lines it can be
// attached to.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { sheetPath } from "../sheet-paths.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import type { CalloutPart, SmallEdit } from "./use-small.ts";

const HIT = 10;
const CHOSEN_FILL = "rgb(31 117 174 / 0.13)";
const hitClass =
  "fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]";

export interface SmallLayerProps {
  t: Translate;
  small: SmallEdit;
  scene: SheetScene;
  k: number;
  /** Panning, zooming or a tool of the sheet is on: nothing here is taken. */
  off: boolean;
  viewName: (id: string) => string;
}

export function SmallLayer({ t, small, scene, k, off, viewName }: SmallLayerProps) {
  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<{ pointer: number; id: string; part: CalloutPart; x: number; y: number; moving: boolean } | null>(null);
  const [roving, setRoving] = useState(0);
  const attaching = small.attaching !== null;
  const notes = [...(scene.callouts ?? [])];
  if (!attaching && notes.length === 0) return null;
  const events = off ? "none" : "all";
  const at = (event: { clientX: number; clientY: number }) => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k };
  };

  const handlers = (id: string, part: CalloutPart) => ({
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
      small.drag(p.id, p.part, { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k }, at(event));
    },
    onPointerUp: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      press.current = null;
      event.stopPropagation();
      if (p.moving) small.endDrag();
      else small.choose(p.id);
    },
    onPointerCancel: () => {
      if (press.current?.moving) small.abortDrag();
      press.current = null;
    },
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        small.choose(id);
      } else if (arrowWay(event.key) && small.chosen === id && small.nudge(part, event.key, event.shiftKey)) {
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
      const next = (index + (way.x + way.y > 0 ? 1 : -1) + small.edges.length) % small.edges.length;
      setRoving(next);
      svg.current?.querySelector<SVGElement>(`[data-attach="${next}"]`)?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      small.place(small.edges[index]!, null);
    }
  };

  return (
    <svg
      ref={svg}
      data-testid="sheet-small"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="group"
      aria-label={t("main.drawingWorkspace.small.calloutName")}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none" }}
    >
      {attaching
        ? small.edges.map((edge, index) => {
            const d = sheetPath(edge.curves).d;
            return (
              <g
                key={edge.key}
                data-attach={index}
                data-testid="sheet-attach-edge"
                data-cut={edge.cut}
                tabIndex={index === Math.min(roving, small.edges.length - 1) ? 0 : -1}
                role="button"
                aria-label={t(edge.cut ? "main.drawingEdit.edge.cut" : "main.drawingEdit.edge.other", { number: index + 1, view: viewName(edge.view) })}
                onFocus={() => setRoving(index)}
                onKeyDown={edgeKeys(index)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  event.preventDefault();
                  small.place(edge, at(event));
                }}
                className="group cursor-crosshair outline-none"
              >
                <path d={d} fill="none" strokeLinecap="round" strokeWidth={(HIT * 0.6) / k} className="stroke-transparent group-hover:stroke-[rgb(31_117_174/0.45)] group-focus-visible:stroke-[#1f75ae]" />
                <path d={d} fill="none" stroke="transparent" strokeWidth={HIT / k} style={{ pointerEvents: off ? "none" : "stroke" }} />
              </g>
            );
          })
        : notes.map(([id, note]) => {
            const chosen = small.chosen === id;
            const text = small.callouts.find((c) => c.id === id)?.text ?? "";
            return (
              <g key={id}>
                {note.box ? (
                  <rect
                    x={note.box.x - 0.8}
                    y={note.box.y - 0.8}
                    width={note.box.width + 1.6}
                    height={note.box.height + 1.6}
                    rx={0.8}
                    tabIndex={0}
                    role="button"
                    aria-label={t("main.drawingWorkspace.small.calloutLabel", { text })}
                    aria-pressed={chosen}
                    data-testid="sheet-callout"
                    data-id={id}
                    data-state={note.state}
                    strokeWidth={1.5}
                    className={hitClass}
                    style={{ pointerEvents: events, cursor: "move", ...(chosen ? { stroke: SHEET_COLOURS.chosen, fill: CHOSEN_FILL } : {}) }}
                    {...handlers(id, "words")}
                  />
                ) : null}
                {note.touch ? (
                  <circle
                    cx={note.touch.x}
                    cy={note.touch.y}
                    r={5 / k}
                    tabIndex={chosen ? 0 : -1}
                    role="button"
                    aria-label={t("main.drawingWorkspace.small.calloutEnd")}
                    data-testid="sheet-callout-end"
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
