// The sheet while a section or a detail is drawn: every place takes the pointer, and what is being drawn lies over it, in mm of paper. With the keyboard the arrows
// move a cross and Enter sets a point there.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { FlatPoint, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { cx } from "../../../../ui/cx.ts";
import type { SheetPens } from "../sheet-pens.ts";
import { Mark, SHEET_COLOURS } from "../SheetSvg.tsx";
import type { SectionEdit } from "./use-section.ts";

/** Pixels on the screen. */
const DOT = 3.5;
const CROSS = 8;

const noPicture = () => undefined;

export function SectionToolLayer({ t, section, scene, pens, k, off }: { t: Translate; section: SectionEdit; scene: SheetScene; pens: SheetPens; k: number; off: boolean }) {
  const area = useRef<SVGRectElement>(null);
  const press = useRef<{ pointer: number; x: number; y: number } | null>(null);
  /** The mouse draws: the frame that shows the focus of the keyboard would only stand around the whole sheet. */
  const [mouse, setMouse] = useState(false);
  // The arrows, Enter and Esc go to the sheet as soon as the tool is chosen.
  useEffect(() => area.current?.focus({ preventScroll: true }), []);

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
    section.press(at(event), k);
  };
  const onPointerUp = (event: PointerEvent<SVGRectElement>) => {
    const p = press.current;
    if (!p || p.pointer !== event.pointerId) return;
    press.current = null;
    section.release(at(event), k, Math.hypot(event.clientX - p.x, event.clientY - p.y) > CLICK_SLOP_PX);
  };
  const onKeyDown = (event: KeyboardEvent<SVGRectElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !section.keys(event.key, event.shiftKey, k)) return;
    setMouse(false);
    event.preventDefault();
    event.stopPropagation();
  };

  const { overlay } = section;
  const cross = overlay?.cross, arm = CROSS / k;
  return (
    <svg
      data-testid="sheet-section-tool"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="group"
      aria-label={t("main.drawingEdit.layer")}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none", fontFamily: "Geist, system-ui, sans-serif", fontKerning: "none", fontVariantLigatures: "none", whiteSpace: "pre" }}
    >
      <g color={SHEET_COLOURS.ink} data-testid="sheet-section-draft">
        {overlay?.marks.map((mark, i) => (
          <Mark key={i} mark={mark} pens={pens} picture={noPicture} />
        ))}
      </g>
      {overlay?.dots.map((dot, i) => <circle key={i} cx={dot.x} cy={dot.y} r={DOT / k} fill={SHEET_COLOURS.chosen} />)}
      {cross ? <path d={`M${cross.x - arm} ${cross.y}h${2 * arm}M${cross.x} ${cross.y - arm}v${2 * arm}`} stroke={SHEET_COLOURS.chosen} strokeWidth={1.5} className="[vector-effect:non-scaling-stroke]" /> : null}
      <rect
        ref={area}
        width={scene.width}
        height={scene.height}
        fill="transparent"
        tabIndex={0}
        role="button"
        aria-label={t("main.drawingEdit.section.keys", { hint: section.hint ?? "" })}
        data-testid="sheet-section-area"
        className={cx("cursor-crosshair stroke-transparent outline-none [vector-effect:non-scaling-stroke]", !mouse && "focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2]")}
        style={{ pointerEvents: off ? "none" : "all" }}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          setMouse(true);
          section.point(at(event), k);
        }}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = null)}
        onKeyDown={onKeyDown}
      />
    </svg>
  );
}
