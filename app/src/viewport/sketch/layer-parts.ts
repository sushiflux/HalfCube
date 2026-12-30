// What every surface that draws a sketch decides in the same way, whatever it draws with: the ids a hit lights up, which points
// are shown now, how a point looks, the line styles of the curves and of a tool preview, the graphics of the dimension being placed
// and of the live values, and the box of elements that are to be brought into sight. Pure functions (no three.js, no DOM).
import type { SketchView } from "../../model/editors.ts";
import type { LineKind, LineStyle, ViewportStyle } from "../style.ts";
import { dimensionGraphic, liveDimensionGraphic, type DimensionGraphic } from "./dimensions.ts";
import { filterScene, type HiddenParts, type SketchDisplay } from "./display.ts";
import { curveBox, fullColour, pointsToShow, type ScenePoint, type SketchScene, type UV } from "./scene.ts";
import type { LiveTone, SketchFullColour, SketchHit, SketchLayerOptions, SketchPreview } from "./types.ts";

export const DEFAULT_SKETCH_OPTIONS: SketchLayerOptions = { highlight: "band", colour: "green", showConstraints: true, showDimensions: true };

/** The radius of a snap mark that is not the one a click would take, as a share of the radius of a point. */
export const SNAP_MARK_SCALE = 0.65;

/** The id a hit is highlighted by: the id of a point, curve or dimension, the key of a region, "@origin" and "@axisU/V". */
export function hitId(hit: SketchHit): string | null {
  switch (hit.kind) {
    case "point": case "line": case "circle": case "arc": case "ellipse": case "ellipseArc": case "spline": case "conic": case "text": case "dimension": return hit.id;
    case "region": return hit.key;
    case "origin": return "@origin";
    case "axis": return hit.axis === "u" ? "@axisU" : "@axisV";
  }
}

/** Two hovers with the same key look the same. */
export const hitKey = (hit: SketchHit | null): string => (hit === null ? "" : `${hit.kind}:${hitId(hit)}`);

/**
 * The ids drawn in the hover look: the hovered element plus the related ones (what a hovered symbol refers to), each once and without
 * the selected ones, which keep the selection look (the hover never covers the selection).
 */
export function hoverGroupIds(hoverId: string | null, related: readonly string[], selection: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const id of hoverId === null ? related : [hoverId, ...related]) if (!selection.has(id) && !out.includes(id)) out.push(id);
  return out;
}

/** The ids that wake quiet points: the selected ones, the hovered one and the related ones. */
export function activeIds(selection: ReadonlySet<string>, hover: SketchHit | null, related: readonly string[]): Set<string> {
  const ids = new Set(selection);
  const hovered = hover === null ? null : hitId(hover);
  if (hovered !== null) ids.add(hovered);
  for (const id of related) ids.add(id);
  return ids;
}

/** The scene that is picked and snapped to and whose points are drawn: the points that are awake (see pointsToShow), without what the display leaves out. */
export function sceneToShow(scene: SketchScene, hidden: HiddenParts | null, active: ReadonlySet<string>): SketchScene {
  return filterScene({ ...scene, points: pointsToShow(scene, active) }, hidden);
}

export const samePoints = (a: readonly ScenePoint[], b: readonly ScenePoint[]): boolean => a.length === b.length && a.every((p, i) => p === b[i]);

/** The regions the highlight and the picking work on (none while a drag skips them). */
export const shownProfiles = (view: SketchView): SketchView["profiles"] => (view.drag?.profilesSkipped ? [] : view.profiles);

/** The ids of the curves, points and regions the display checkboxes of the palette leave out. */
export function hiddenIdsOf(view: SketchView | null, hidden: HiddenParts | null, display: SketchDisplay): Set<string> {
  const ids = new Set<string>();
  if (!view) return ids;
  for (const id of hidden?.curves ?? []) ids.add(id);
  for (const id of hidden?.points ?? []) ids.add(id);
  if (!display.profile) for (const p of view.profiles) ids.add(p.key);
  return ids;
}

/** The box of the elements (point, line and circle ids ...) in sketch coordinates; null when none of them is in the sketch. */
export function boxOfElements(scene: SketchScene, ids: readonly string[]): { min: UV; max: UV } | null {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  const take = (u: number, v: number) => {
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  };
  for (const id of ids) {
    const curve = scene.curveById.get(id);
    const box = curve ? curveBox(curve) : null;
    if (box) { take(box.min[0], box.min[1]); take(box.max[0], box.max[1]); continue; }
    const point = scene.pointById.get(id);
    if (point) take(point.u, point.v);
  }
  return Number.isFinite(minU) ? { min: [minU, minV], max: [maxU, maxV] } : null;
}

// --- looks ------------------------------------------------------------------------------------------------------------

export const fullColourOf = (s: ViewportStyle, choice: SketchFullColour): string => fullColour(s.lines.sketchFull.color, s.sketch.fullBlue, choice);

/** The line style a curve of this kind is drawn with. */
export const curveStyle = (s: ViewportStyle, kind: LineKind, choice: SketchFullColour): LineStyle => (kind === "sketchFull" ? { ...s.lines.sketchFull, color: fullColourOf(s, choice) } : s.lines[kind]);

/** The dimension lines of a dimension with a problem: the colour of over-constrained geometry at the width of a dimension line. */
export const dimensionProblemStyle = (s: ViewportStyle): LineStyle => ({ ...s.lines.sketchOver, width: s.lines.dimLine.width });

/** The line styles of a tool preview. */
export function previewStyles(s: ViewportStyle) {
  const colour = s.sketch.preview;
  return {
    solid: { color: colour, width: s.lines.sketchUnder.width, dash: [] },
    construction: { color: colour, width: s.lines.construction.width, dash: s.lines.construction.dash },
    /** The rubber band of a centre line: the centre line pattern in the preview colour. */
    centre: { color: colour, width: s.lines.centre.width, dash: s.lines.centre.dash },
    guides: s.sketch.guide,
    extensions: s.sketch.extension,
    dimensionGuides: s.sketch.dimensionGuide,
    /** What a click would take away: a gap in the view colour, and a dashed line in the error colour on it. */
    removeGap: { color: s.background, width: s.sketch.haloWidthPx + 2, dash: [] },
    removeMark: { color: s.sketch.liveInvalid, width: s.lines.sketchUnder.width, dash: s.lines.construction.dash },
    hints: s.sketch.hint,
  } satisfies Record<string, LineStyle>;
}

/** The colours of the live values of a shape being drawn, per tone. */
export const liveColours = (s: ViewportStyle): Record<LiveTone, string> => ({ active: s.sketch.preview, quiet: s.sketch.liveQuiet, invalid: s.sketch.liveInvalid });

export interface PointLook {
  u: number;
  v: number;
  /** The outer radius in CSS pixels. */
  radiusPx: number;
  ring: string;
  fill: string;
}

/**
 * How the points are drawn: a point that is not fully determined is hollow (the colour of the view inside); determined and conflicting
 * points are filled; a projected point is filled in the colour of the projected lines.
 */
export function pointLooks(points: readonly ScenePoint[], s: ViewportStyle, choice: SketchFullColour): PointLook[] {
  const radiusPx = s.sketch.pointRadiusPx + s.sketch.pointStrokePx / 2;
  const full = fullColourOf(s, choice);
  return points.map((p) => {
    const ring = p.projected ? s.lines.projected.color : p.state === "full" ? full : p.state === "over" ? s.lines.sketchOver.color : s.lines.sketchUnder.color;
    return { u: p.u, v: p.v, radiusPx, ring, fill: p.state === "under" && !p.projected ? s.background : ring };
  });
}

/** The dots of a tool preview: its points, and the snap points of the curve under the pointer (the one a click would take as big as a point). */
export function previewDots(preview: SketchPreview | null, s: ViewportStyle): { u: number; v: number; radiusPx: number; color: string }[] {
  const radius = s.sketch.pointRadiusPx, color = s.sketch.preview;
  return [
    ...(preview?.points ?? []).map((q) => ({ u: q[0], v: q[1], radiusPx: radius, color })),
    ...(preview?.marks ?? []).map((m) => ({ u: m.at[0], v: m.at[1], radiusPx: m.active ? radius : radius * SNAP_MARK_SCALE, color })),
  ];
}

// --- graphics of the preview ------------------------------------------------------------------------------------------

/** The dimension that is being placed, with the graphics of a real dimension; null when none is being placed. */
export function placingGraphic(preview: SketchPreview | null, scene: SketchScene, mmPerPx: number): DimensionGraphic | null {
  const d = preview?.dimension;
  if (!d) return null;
  return dimensionGraphic(
    {
      id: "preview", kind: d.kind, refs: d.refs, value: { value: 0, unit: d.kind === "angle" ? "deg" : "mm" },
      driving: true, state: "ok", label: { x: d.label[0], y: d.label[1] },
      ...(d.reverse ? { reverse: d.reverse } : {}),
    },
    scene,
    mmPerPx,
  );
}

/** The measuring graphics of the values of the shape being drawn. */
export function liveGraphicsOf(preview: SketchPreview | null, options: SketchLayerOptions, mmPerPx: number): { tone: LiveTone; graphic: DimensionGraphic }[] {
  if (options.liveDimensions === false) return [];
  return (preview?.live ?? []).map((item) => ({ tone: item.tone, graphic: liveDimensionGraphic(item.id, item.dim, mmPerPx, item.tone === "invalid") }));
}
