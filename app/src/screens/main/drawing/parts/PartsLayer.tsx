// Over the sheet, in millimetres of paper: what changed in the rows of the parts list and at the numbers, and the places that take the pointer and the keyboard.
// The marks are on the screen only; nothing of them is printed.
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import type { PartsEdit } from "./use-parts.ts";

const HIT = 10;
const CHOSEN_FILL = "rgb(31 117 174 / 0.13)";
const hitClass =
  "cursor-pointer fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]";

/** The mark of a row or a number that is not as it was accepted. Multiplied onto the paper, so the print under it stays black. */
function stateStyle(state: string | undefined) {
  if (state === "changed" || state === "new") return { fill: SHEET_COLOURS.changedFill, stroke: SHEET_COLOURS.changed, strokeWidth: 1, mixBlendMode: "multiply" as const };
  if (state === "lost") return { fill: SHEET_COLOURS.lostFill, stroke: SHEET_COLOURS.lost, strokeWidth: 1, strokeDasharray: "4 3", mixBlendMode: "multiply" as const };
  return null;
}

export interface PartsLayerProps {
  t: Translate;
  parts: PartsEdit;
  /** The page as it is drawn. */
  scene: SheetScene;
  /** Pixels per mm of paper. */
  k: number;
  /** Panning, zooming or a tool of the sheet is on: nothing here is taken. */
  off: boolean;
}

export function PartsLayer({ t, parts, scene, k, off }: PartsLayerProps) {
  const press = useRef<{ pointer: number; id: string; x: number; y: number; moving: boolean } | null>(null);
  const rows = [...(scene.rows ?? [])];
  const balloons = [...(scene.balloons ?? [])];
  if (rows.length === 0 && balloons.length === 0) return null;
  const events = off ? "none" : "all";
  const chosen = parts.selection;
  const byKey = new Map(parts.rows.map((r) => [r.key, r]));
  const listNumber = new Map(parts.rows.filter((r) => !r.off).map((r, i) => [r.key, r.number ?? i + 1]));

  const onPointerDown = (id: string) => (event: PointerEvent<SVGCircleElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = { pointer: event.pointerId, id, x: event.clientX, y: event.clientY, moving: false };
  };
  const onPointerMove = (event: PointerEvent<SVGCircleElement>) => {
    const p = press.current;
    if (!p || p.pointer !== event.pointerId) return;
    if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
    p.moving = true;
    parts.dragBalloon(p.id, { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k });
  };
  const onPointerUp = (event: PointerEvent<SVGCircleElement>) => {
    const p = press.current;
    if (!p || p.pointer !== event.pointerId) return;
    press.current = null;
    event.stopPropagation();
    if (p.moving) parts.endDrag();
    else parts.select({ kind: "balloon", id: p.id });
  };
  const onPointerCancel = () => {
    if (press.current?.moving) parts.abortDrag();
    press.current = null;
  };

  const enter = (action: () => void) => (event: KeyboardEvent<SVGElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      action();
    } else if (arrowWay(event.key) && parts.nudge(event.key, event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <svg
      data-testid="sheet-parts"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="group"
      aria-label={t("main.drawingWorkspace.sheets.list")}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none" }}
    >
      {rows.map(([key, box]) => {
        const row = byKey.get(key);
        const state = row && stateStyle(row.state);
        const selected = chosen?.kind === "row" && chosen.key === key;
        const name = row ? (row.state === "new" ? t("main.drawingWorkspace.parts.rowNew", { name: row.name }) : t("main.drawingWorkspace.parts.row", { number: listNumber.get(key) ?? "", name: row.name })) : key;
        return (
          <g key={key} data-testid="sheet-row" data-key={key} data-state={row?.state}>
            {state ? <rect x={box.x} y={box.y} width={box.width} height={box.height} style={{ ...state, vectorEffect: "non-scaling-stroke" }} aria-hidden="true" /> : null}
            <rect
              {...box}
              tabIndex={0}
              role="button"
              aria-label={name}
              aria-pressed={selected}
              data-testid="sheet-row-hit"
              className={hitClass}
              strokeWidth={1.5}
              style={{ pointerEvents: events, ...(selected ? { stroke: SHEET_COLOURS.chosen, fill: CHOSEN_FILL } : {}) }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.preventDefault();
                e.currentTarget.focus({ preventScroll: true });
              }}
              onClick={() => parts.select({ kind: "row", key })}
              onKeyDown={enter(() => parts.select({ kind: "row", key }))}
            />
          </g>
        );
      })}
      {balloons.map(([id, circle]) => {
        const selected = chosen?.kind === "balloon" && chosen.id === id;
        const state = circle.state === "lost" ? stateStyle("lost") : null;
        const radius = Math.max(circle.radius, HIT / k);
        const number = scene.marks.find((m) => m.kind === "text" && m.owner.kind === "table" && m.owner.id === id);
        const row = number && number.kind === "text" ? parts.rows.find((r) => String(r.number) === number.text) : undefined;
        const rowState = row?.state === "changed" ? stateStyle("changed") : null;
        const label = t("main.drawingWorkspace.parts.numberLabel", { number: row?.number ?? "", name: row?.name ?? "" });
        return (
          <g key={id}>
            {state || rowState ? <circle cx={circle.centre.x} cy={circle.centre.y} r={circle.radius} style={{ ...(state ?? rowState)!, vectorEffect: "non-scaling-stroke" }} aria-hidden="true" /> : null}
            <circle
              cx={circle.centre.x}
              cy={circle.centre.y}
              r={radius}
              tabIndex={0}
              role="button"
              aria-label={label}
              aria-pressed={selected}
              data-testid="sheet-balloon"
              data-id={id}
              data-state={circle.state}
              className={hitClass}
              strokeWidth={1.5}
              style={{ pointerEvents: events, cursor: parts.dragging ? "grabbing" : "grab", ...(selected ? { stroke: SHEET_COLOURS.chosen, fill: CHOSEN_FILL } : {}) }}
              onPointerDown={onPointerDown(id)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onKeyDown={enter(() => parts.select({ kind: "balloon", id }))}
            />
          </g>
        );
      })}
    </svg>
  );
}
