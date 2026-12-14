// Construction planes, axes and points in the 3D view: what each is made of in
// lines and fills, in which colour and weight, in its three states. Pure functions (no three.js, no DOM), tested in Node; three-construction.ts
// puts the result on the screen.
//
//   plane  a light fill with a fine frame and strong corner brackets
//   axis   one solid line with a small cross tick at each end
//   point  a rhombus with a light fill
//
// At rest they take the theme's own colour (the line kind "datum", magenta); hovered and selected ones take the hover and selection colours
// like everything else, wider and (planes, points) with a stronger fill. Own colours only.
//
// The sizes of a plane and an axis come from the host (construction-pick.ts items; construction-extent.ts says how large). The parts that have a
// fixed size on the screen (the ticks, the rhombus) are measured in pixels here and need the camera; the rest is in world mm and does not.
import { cameraBasis, worldPerPixelAt, worldToScreen, type CameraBasis, type Lens, type ViewState } from "./camera.ts";
import type { ConstructionAxisItem, ConstructionPickable, ConstructionPlaneItem, ConstructionPointItem } from "./construction-pick.ts";
import { add, dot, lerp, scale, sub, type Vec3 } from "./math.ts";
import type { DatumLookValues, ViewportStyle } from "./style.ts";
import type { EntityRef } from "./types.ts";

export type DatumState = "rest" | "hover" | "selected";
export const datumStates: readonly DatumState[] = ["rest", "hover", "selected"];

// --- the origin axes as pick targets -----------------------------------------------------------------------------------------

/** The ids of the three origin axes as construction pick targets ("origin:x"): they are no steps, but a view pick names them like one. */
export const ORIGIN_AXIS_PREFIX = "origin:";
export type OriginAxisName = "x" | "y" | "z";
export const originAxisStepId = (axis: OriginAxisName): string => `${ORIGIN_AXIS_PREFIX}${axis}`;

/** The origin axis an id of a construction pick names, or null for the id of a step. */
export function originAxisOfStepId(stepId: string): OriginAxisName | null {
  if (!stepId.startsWith(ORIGIN_AXIS_PREFIX)) return null;
  const axis = stepId.slice(ORIGIN_AXIS_PREFIX.length);
  return axis === "x" || axis === "y" || axis === "z" ? axis : null;
}

/**
 * The id of the origin point as a construction pick: "origin:point". Like the origin axes it is no step, but a view pick names it like one; it is a
 * candidate only while a host restricts the pick kinds (a dialog) and allows "construction", and the origin point is shown.
 */
export const ORIGIN_POINT_STEP_ID = `${ORIGIN_AXIS_PREFIX}point`;

/** True when the id of a construction pick is that of the origin point. */
export const isOriginPointStepId = (stepId: string): boolean => stepId === ORIGIN_POINT_STEP_ID;

/** What the document stores for a pick of the origin point (GeomRef `originPoint`), or null when the pick is something else. */
export function originPointOfRef(ref: EntityRef | null): { kind: "originPoint" } | null {
  return ref?.kind === "construction" && isOriginPointStepId(ref.stepId) ? { kind: "originPoint" } : null;
}

/** What the document stores for a pick of an origin axis (GeomRef `originAxis`), or null when the pick is no origin axis. */
export function originAxisOfRef(ref: EntityRef | null): { kind: "originAxis"; axis: OriginAxisName } | null {
  if (!ref || ref.kind !== "construction") return null;
  const axis = originAxisOfStepId(ref.stepId);
  return axis === null ? null : { kind: "originAxis", axis };
}

// --- states and looks -----------------------------------------------------------------------------------------------------------

/** The state of a construction item: selected wins over hovered, everything else is at rest. */
export function datumStateOf(stepId: string, hover: EntityRef | null, selection: readonly EntityRef[]): DatumState {
  if (selection.some((r) => r.kind === "construction" && r.stepId === stepId)) return "selected";
  return hover?.kind === "construction" && hover.stepId === stepId ? "hover" : "rest";
}

/** How a state is drawn: the colour of its lines and fill, the factor of the line weights, and what its fills add to the rest opacity. */
export interface DatumStateLook {
  color: string;
  widthFactor: number;
  fillAdd: number;
}

export function datumStateLook(style: ViewportStyle, state: DatumState): DatumStateLook {
  const v = style.datum;
  switch (state) {
    case "rest": return { color: style.lines.datum.color, widthFactor: 1, fillAdd: 0 };
    case "hover": return { color: style.lines.hover.color, widthFactor: v.hoverWidthFactor, fillAdd: v.hoverFillAdd };
    case "selected": return { color: style.lines.selection.color, widthFactor: v.selectedWidthFactor, fillAdd: v.selectedFillAdd };
  }
}

/** The widths (CSS px) of the three kinds of line of a state: the frame of a plane, its corner brackets, and every other line (axis, tick, rhombus). */
export interface DatumWidths {
  frame: number;
  brackets: number;
  line: number;
}

export function datumWidths(style: ViewportStyle, state: DatumState): DatumWidths {
  const base = style.lines.datum.width * datumStateLook(style, state).widthFactor;
  const v = style.datum;
  return { frame: base * v.planeFrameFactor, brackets: base * v.bracketFactor, line: base };
}

/** The fill opacities of a state: of a plane and of a point's rhombus (encoded as in CSS, at most 1). */
export function datumFills(style: ViewportStyle, state: DatumState): { plane: number; point: number } {
  const add = datumStateLook(style, state).fillAdd;
  return { plane: Math.min(1, style.datum.fillOpacity + add), point: Math.min(1, style.datum.pointFillOpacity + add) };
}

// --- planes -----------------------------------------------------------------------------------------------------------------------

/** The four corners of a plane item, in order around it. */
export function planeCorners(item: ConstructionPlaneItem): [Vec3, Vec3, Vec3, Vec3] {
  const { origin, xAxis, yAxis } = item.frame;
  const x = scale(xAxis, item.halfWidth);
  const y = scale(yAxis, item.halfHeight);
  return [sub(sub(origin, x), y), sub(add(origin, x), y), add(add(origin, x), y), add(sub(origin, x), y)];
}

/** The buffers of a plane in world mm: the fill as triangles (xyz each corner) and the frame and the corner brackets as segments (x0 y0 z0 x1 y1 z1). */
export interface PlaneBuffers {
  fill: number[];
  frame: number[];
  brackets: number[];
}

const push = (out: number[], ...points: Vec3[]): void => {
  for (const p of points) out.push(p[0], p[1], p[2]);
};

export function planeBuffers(item: ConstructionPlaneItem, bracketShare: number): PlaneBuffers {
  const c = planeCorners(item);
  const out: PlaneBuffers = { fill: [], frame: [], brackets: [] };
  push(out.fill, c[0], c[1], c[2], c[0], c[2], c[3]);
  for (let i = 0; i < 4; i++) {
    const a = c[i]!, next = c[(i + 1) % 4]!, previous = c[(i + 3) % 4]!;
    push(out.frame, a, next);
    // A bracket is the two arms that meet in the corner: one along each of the two edges that end there.
    push(out.brackets, a, lerp(a, next, bracketShare), a, lerp(a, previous, bracketShare));
  }
  return out;
}

// --- axes and points (sizes in pixels) -----------------------------------------------------------------------------------

/** The camera of one drawing: what turns a size in pixels into mm at a place of the world. */
export interface DatumCamera {
  view: ViewState;
  lens: Lens;
  basis: CameraBasis;
}

export const datumCamera = (view: ViewState, lens: Lens): DatumCamera => ({ view, lens, basis: cameraBasis(view) });

/** mm per pixel at a world point (the same at every depth in the orthographic projection); null for a point behind the camera. */
function mmPerPixel(cam: DatumCamera, p: Vec3): number | null {
  const depth = dot(sub(p, cam.basis.eye), cam.basis.forward);
  return depth > 0 ? worldPerPixelAt(cam.view, cam.lens, depth) : null;
}

/** The world point `px` pixels to the right and `py` pixels up of `p` on the screen. */
function offsetPx(cam: DatumCamera, p: Vec3, mm: number, px: number, py: number): Vec3 {
  return add(p, add(scale(cam.basis.right, px * mm), scale(cam.basis.up, py * mm)));
}

/** The buffers of the parts with a size in pixels: segments (axis lines, ticks, outlines of a rhombus) and the triangles of the rhombus fills. */
export interface GlyphBuffers {
  lines: number[];
  pointFill: number[];
}

/**
 * An axis: its line and a small tick across it at each end. The tick lies across the line as it is seen on the screen, so it reads at every
 * angle; `tickHalf` is its half length in pixels. An axis seen head-on (both ends on one pixel) has no tick.
 */
export function axisGlyph(item: ConstructionAxisItem, cam: DatumCamera, tickHalf: number, out: GlyphBuffers): void {
  push(out.lines, item.from, item.to);
  const a = worldToScreen(cam.view, cam.lens, item.from, cam.basis);
  const b = worldToScreen(cam.view, cam.lens, item.to, cam.basis);
  if (!a || !b) return;
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 2) return;
  // The normal on the screen (y runs down there, up in the camera's frame).
  const nx = -dy / length, ny = dx / length;
  for (const end of [item.from, item.to] as const) {
    const mm = mmPerPixel(cam, end);
    if (mm === null) continue;
    push(out.lines, offsetPx(cam, end, mm, -nx * tickHalf, ny * tickHalf), offsetPx(cam, end, mm, nx * tickHalf, -ny * tickHalf));
  }
}

/** A point: a rhombus of half diagonal `half` pixels, as an outline and as a fill. */
export function pointGlyph(item: ConstructionPointItem, cam: DatumCamera, half: number, out: GlyphBuffers): void {
  const mm = mmPerPixel(cam, item.point);
  if (mm === null) return;
  const c = [offsetPx(cam, item.point, mm, 0, half), offsetPx(cam, item.point, mm, half, 0), offsetPx(cam, item.point, mm, 0, -half), offsetPx(cam, item.point, mm, -half, 0)] as const;
  for (let i = 0; i < 4; i++) push(out.lines, c[i]!, c[(i + 1) % 4]!);
  push(out.pointFill, c[0], c[1], c[2], c[0], c[2], c[3]);
}

// --- everything of one drawing ---------------------------------------------------------------------------------------------

export type PlaneDrawing = Record<DatumState, PlaneBuffers>;
export type GlyphDrawing = Record<DatumState, GlyphBuffers>;

const perState = <T>(make: () => T): Record<DatumState, T> => ({ rest: make(), hover: make(), selected: make() });

/** The planes of `items`, each in the buffers of its state. `stateOf` says the state of a step. */
export function buildPlaneDrawing(items: readonly ConstructionPickable[], stateOf: (stepId: string) => DatumState, bracketShare: number): PlaneDrawing {
  const out = perState<PlaneBuffers>(() => ({ fill: [], frame: [], brackets: [] }));
  for (const item of items) {
    if (item.type !== "plane") continue;
    const b = planeBuffers(item, bracketShare);
    const target = out[stateOf(item.stepId)];
    target.fill.push(...b.fill);
    target.frame.push(...b.frame);
    target.brackets.push(...b.brackets);
  }
  return out;
}

/** The axes and points of `items` (the parts measured in pixels), each in the buffers of its state; depends on the camera. */
export function buildGlyphDrawing(items: readonly ConstructionPickable[], stateOf: (stepId: string) => DatumState, cam: DatumCamera, style: ViewportStyle): GlyphDrawing {
  const out = perState<GlyphBuffers>(() => ({ lines: [], pointFill: [] }));
  const v: DatumLookValues = style.datum;
  for (const item of items) {
    // A 3D curve is drawn by three-curves.ts in its own line type.
    if (item.type === "plane" || item.type === "curve") continue;
    const state = stateOf(item.stepId);
    const grow = datumStateLook(style, state).widthFactor - 1;
    if (item.type === "axis") axisGlyph(item, cam, v.tickPx + 2 * (1 + grow), out[state]);
    else pointGlyph(item, cam, v.rhombusPx * (1 + 0.54 * grow), out[state]);
  }
  return out;
}

/** True when the items hold anything that depends on the camera (an axis or a point), so a moving camera needs the glyphs built again. */
export const hasGlyphs = (items: readonly ConstructionPickable[]): boolean => items.some((i) => i.type !== "plane");
