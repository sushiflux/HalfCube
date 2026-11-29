// The pointer over the sketch while a drawing tool is active: a small empty square with a fine cross through its centre and, at its
// lower right, a small symbol of the active tool (the tool's own toolbar icon, one colour). It replaces the system pointer over the
// bare view (the stylesheet hides that pointer while the host carries data-sketch-cursor), and its centre sits on the snapped point.
// It is an overlay (absolute, no layout space, ignores the pointer) that moves with one transform per pointer move, the symbol
// inside the same transform; it never asks the 3D view to draw again.
import { createElement, useEffect, type ReactNode } from "react";
import {
  CURSOR_ARM_PX,
  CURSOR_HALF_PX,
  CURSOR_RIM_PX,
  CURSOR_STROKE_PX,
  CURSOR_SYMBOL_OFFSET_PX,
  CURSOR_SYMBOL_PX,
  cursorCentre,
} from "../../viewport/sketch/sketch-cursor.ts";
import type { SketchLayer } from "../../viewport/sketch/types.ts";
import { glyphData, type GlyphNode } from "../../ui/glyph-data.ts";
import type { SessionState } from "./session.ts";
import { drawToolGlyph } from "./tools.ts";

/** The host carries this attribute while the pointer shows; index.css hides the system pointer over the view then. */
export const CURSOR_ATTRIBUTE = "data-sketch-cursor";

/** The pointer stays away while the view is in a navigation mode (orbit, pan, zoom): the grab hand is the pointer then. */
const inNavigationMode = (host: HTMLElement): boolean => host.closest("[data-nav-mode]") !== null;

const SYMBOL_SCALE = CURSOR_SYMBOL_PX / 24;
/** Extra width of the rim over a symbol line, in px (the same quarter pixel per side as the square's rim). */
const SYMBOL_RIM_EXTRA_PX = CURSOR_RIM_PX - CURSOR_STROKE_PX;

/**
 * One toolbar icon in one colour: outlines get the stroke colour, filled dots the fill colour (the icon's two-tone accent is dropped).
 * The rim copy draws the same shapes in the colour of the view, a little wider.
 */
function symbolNodes(nodes: readonly GlyphNode[], rim: boolean): ReactNode[] {
  return nodes.map((node, i) => {
    const a = node.a ?? {};
    const outline = a.fill === "none";
    const width = Number(a.strokeWidth ?? 0);
    const props: Record<string, unknown> = { key: i, ...a };
    if (rim) {
      props.className = "stroke-viewport";
      props.strokeOpacity = 0.7;
      props.fill = "none";
      props.strokeWidth = (outline ? width : 0) + SYMBOL_RIM_EXTRA_PX / SYMBOL_SCALE;
      props.strokeLinecap = "round";
      props.strokeLinejoin = "round";
    } else if (outline) {
      props.className = "stroke-fg";
    } else {
      props.className = "fill-fg stroke-none";
    }
    return createElement(node.t, props, ...(node.c ? symbolNodes(node.c, rim) : []));
  });
}

export interface SketchCursorProps {
  /** The element the layer measures in (the view's cell). */
  host: HTMLElement | null;
  layer: SketchLayer;
  state: SessionState;
}

export function SketchCursor({ host, layer, state }: SketchCursorProps) {
  const cursor = state.cursor;
  const shown = cursor !== null && host !== null && !inNavigationMode(host);
  useEffect(() => {
    if (!host || !shown) return;
    host.setAttribute(CURSOR_ATTRIBUTE, "");
    return () => host.removeAttribute(CURSOR_ATTRIBUTE);
  }, [host, shown]);
  if (!cursor || !shown) return null;
  const centre = cursorCentre(layer.toScreen(cursor.at[0], cursor.at[1]), cursor.snapped);
  const glyph = drawToolGlyph[state.tool];
  const arm = CURSOR_ARM_PX;
  const half = CURSOR_HALF_PX;
  const cross = `M${-arm} 0H${arm}M0 ${-arm}V${arm}`;
  return (
    <div
      aria-hidden="true"
      data-testid="sketch-cursor"
      data-snapped={cursor.snapped || undefined}
      data-x={centre.x}
      data-y={centre.y}
      style={{ transform: `translate(${centre.x}px, ${centre.y}px)` }}
      className="pointer-events-none absolute top-0 left-0 size-0"
    >
      {/* A 1 px SVG whose user units are screen pixels from the centre; everything is drawn outside its box. */}
      <svg width={1} height={1} viewBox="0 0 1 1" className="absolute top-0 left-0 overflow-visible fill-none">
        {/* A thin rim in the colour of the view keeps the strokes readable over lines and the grid. */}
        <g data-testid="sketch-cursor-rim" className="stroke-viewport" strokeOpacity={0.7} strokeWidth={CURSOR_RIM_PX}>
          <rect x={-half} y={-half} width={2 * half} height={2 * half} />
          <path d={cross} />
        </g>
        <g className="stroke-fg" strokeWidth={CURSOR_STROKE_PX}>
          <rect x={-half} y={-half} width={2 * half} height={2 * half} data-testid="sketch-cursor-square" />
          <path d={cross} data-testid="sketch-cursor-cross" />
        </g>
        {glyph ? (
          <g data-testid="sketch-cursor-tool" data-glyph={glyph} transform={`translate(${CURSOR_SYMBOL_OFFSET_PX} ${CURSOR_SYMBOL_OFFSET_PX}) scale(${SYMBOL_SCALE})`}>
            {symbolNodes(glyphData[glyph], true)}
            {symbolNodes(glyphData[glyph], false)}
          </g>
        ) : null}
      </svg>
    </div>
  );
}
