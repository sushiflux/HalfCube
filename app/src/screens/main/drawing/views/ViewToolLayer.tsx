// The sheet while something is drawn for a view: an outline, a stretch that is left out, a slanted face that is chosen, or a new view that is put down. Every place takes
// the pointer, and what is being drawn lies over the sheet, in mm of paper. With the keyboard the arrows move a cross and Enter sets a point there.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { FlatPoint, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { cx } from "../../../../ui/cx.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import type { ViewsEdit } from "./use-views.ts";

/** Pixels on the screen. */
const DOT = 3.5;
const CROSS = 8;
const FILL = "rgb(31 117 174 / 0.13)";

export function ViewToolLayer({ t, views, scene, k, off }: { t: Translate; views: ViewsEdit; scene: SheetScene; k: number; off: boolean }) {
  const area = useRef<SVGRectElement>(null);
  const press = useRef<{ pointer: number; x: number; y: number } | null>(null);
  /** The mouse draws: the frame that shows the focus of the keyboard would only stand around the whole sheet. */
  const [mouse, setMouse] = useState(false);
  const { overlay, takesPlaces } = views;
  // The arrows, Enter and Esc go to the sheet as soon as the tool is chosen.
  useEffect(() => {
    if (takesPlaces) area.current?.focus({ preventScroll: true });
  }, [takesPlaces]);

  const at = (event: { clientX: number; clientY: number }): FlatPoint => {
    const rect = area.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k };
  };
  const onPointerDown = (event: PointerEvent<SVGRectElement>) => {
    if (event.button !== 0) return;
    // The table below would take the press for moving the sheet.
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    views.press(at(event), k);
  };
  const onPointerUp = (event: PointerEvent<SVGRectElement>) => {
    const p = press.current;
    if (!p || p.pointer !== event.pointerId) return;
    press.current = null;
    views.release(at(event), k, Math.hypot(event.clientX - p.x, event.clientY - p.y) > CLICK_SLOP_PX);
  };
  const onKeyDown = (event: KeyboardEvent<SVGRectElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !views.keys(event.key, event.shiftKey, k)) return;
    setMouse(false);
    event.preventDefault();
    event.stopPropagation();
  };

  if (!overlay && !takesPlaces) return null;
  const cross = overlay?.cross, arm = CROSS / k, line = { fill: "none", stroke: SHEET_COLOURS.chosen, strokeWidth: 1.5, className: "[vector-effect:non-scaling-stroke]" };
  return (
    <svg
      data-testid="sheet-view-tool"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="group"
      aria-label={t("main.drawingEdit.layer")}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none" }}
    >
      {overlay?.area ? <path data-testid="sheet-view-area" d={overlay.area} fill={FILL} fillRule="nonzero" /> : null}
      {overlay?.band ? (
        <g data-testid="sheet-view-band">
          <rect {...overlay.band} {...line} fill={FILL} />
        </g>
      ) : null}
      {overlay?.line ? <path d={overlay.line} strokeLinejoin="round" {...line} /> : null}
      {overlay?.parts ? <path data-testid="sheet-view-parts" d={overlay.parts} {...line} strokeWidth={1} /> : null}
      {overlay?.dots.map((dot, i) => <circle key={i} cx={dot.x} cy={dot.y} r={DOT / k} fill={SHEET_COLOURS.chosen} />)}
      {cross ? <path d={`M${cross.x - arm} ${cross.y}h${2 * arm}M${cross.x} ${cross.y - arm}v${2 * arm}`} {...line} /> : null}
      {takesPlaces ? (
        <rect
          ref={area}
          width={scene.width}
          height={scene.height}
          fill="transparent"
          tabIndex={0}
          role="button"
          aria-label={t("main.drawingEdit.section.keys", { hint: views.hint ?? "" })}
          data-testid="sheet-view-tool-area"
          className={cx("cursor-crosshair stroke-transparent outline-none [vector-effect:non-scaling-stroke]", !mouse && "focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2]")}
          style={{ pointerEvents: off ? "none" : "all" }}
          onPointerDown={onPointerDown}
          onPointerMove={(event) => {
            setMouse(true);
            views.point(at(event), k, press.current !== null);
          }}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (press.current = null)}
          onKeyDown={onKeyDown}
        />
      ) : null}
    </svg>
  );
}
