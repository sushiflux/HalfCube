// The broken-out places of the views, to be chosen, moved and reached with the keyboard. Drawn inside of the edit layer of the sheet (edit/SheetEditLayer.tsx), in mm of
// paper; the line itself belongs to the sheet, only hover, focus and the choice can be seen here.
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";

export function BrokenOutHits({ t, edit, scene, k, off, viewName }: { t: Translate; edit: DrawingEdit; scene: SheetScene; k: number; off: boolean; viewName: (id: string) => string }) {
  const { views, selection } = edit;
  const press = useRef<{ pointer: number; x: number; y: number; moving: boolean } | null>(null);
  return [...(scene.brokenOuts ?? [])].flatMap(([view, outlines]) =>
    outlines.map((points, index) => {
      const chosen = selection?.kind === "brokenOut" && selection.view === view && selection.index === index;
      const choose = () => edit.select({ kind: "brokenOut", view, index });
      return (
        <polygon
          key={`${view} ${index}`}
          points={points.map((p) => `${p.x},${p.y}`).join(" ")}
          tabIndex={0}
          role="button"
          aria-label={t("main.drawingEdit.views.brokenOut", { view: viewName(view) })}
          aria-pressed={chosen}
          data-testid={`sheet-broken-out-${view}-${index}`}
          strokeWidth={1.5}
          strokeLinejoin="round"
          className="cursor-pointer fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]"
          style={{ pointerEvents: off ? "none" : "all", ...(chosen ? { stroke: SHEET_COLOURS.chosen, fill: "rgb(31 117 174 / 0.08)" } : {}) }}
          onPointerDown={(event: PointerEvent<SVGPolygonElement>) => {
            if (event.button !== 0) return;
            event.stopPropagation();
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: false };
          }}
          onPointerMove={(event) => {
            const p = press.current;
            if (!p || p.pointer !== event.pointerId) return;
            event.stopPropagation();
            if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
            p.moving = true;
            views.dragOutline(view, index, { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k });
          }}
          onPointerUp={(event) => {
            const p = press.current;
            if (!p || p.pointer !== event.pointerId) return;
            event.stopPropagation();
            press.current = null;
            if (p.moving) views.endDrag();
            else choose();
          }}
          onPointerCancel={() => {
            if (press.current?.moving) views.abortDrag();
            press.current = null;
          }}
          onKeyDown={(event: KeyboardEvent<SVGPolygonElement>) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === "Enter" || event.key === " ") choose();
            else if (!chosen || !arrowWay(event.key) || !edit.nudge(event.key, event.shiftKey)) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      );
    }),
  );
}
