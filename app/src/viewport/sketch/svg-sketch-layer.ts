// The sketch layer of a drawing sheet: the same interface as the layer of the 3D view, drawn as SVG over the white paper. It
// draws the curves by solver state, the points, the origin as a small cross (no axes: they would cover the drawing), the dimension graphics, hover and selection and a tool's
// preview, and answers where things are on the drawing table. What is hit, snapped to and where symbols and numbers go comes from
// the same calculations as in the 3D view. Closed regions are neither filled nor picked: a sheet has no use for them.
//
// Nodes are kept by the id of what they show and only changed attributes are written. The drawing is in pixels around the origin of
// the sketch, so moving the paper moves one node; a zoom rewrites the geometry; moving the pointer redraws the highlight only.
// Constraint symbols, dimension numbers and value fields are HTML of the interface, placed at the anchors this layer reports.
import type { SketchView } from "../../model/editors.ts";
import type { SheetPlacement, Size } from "../../screens/main/drawing/sheet-view.ts";
import type { LineStyle, ViewportStyle } from "../style.ts";
import { constraintAnchors as placeConstraintAnchors, dimensionAnchors as placeDimensionAnchors, jointPositions } from "./anchors.ts";
import { snapCorner } from "./corners.ts";
import { displayOf, filterScene, hiddenParts, SHOW_ALL, type HiddenParts, type SketchDisplay } from "./display.ts";
import { arrowTriangle, dimensionGraphics, type DimensionGraphic, type Seg } from "./dimensions.ts";
import { snapFractions } from "./fractions.ts";
import type { SketchProjector } from "./frame.ts";
import {
  activeIds, boxOfElements, curveStyle, DEFAULT_SKETCH_OPTIONS, dimensionProblemStyle, hiddenIdsOf, hitId, hitKey, hoverGroupIds, liveColours, liveGraphicsOf,
  placingGraphic, pointLooks, previewDots, previewStyles, samePoints, sceneToShow,
} from "./layer-parts.ts";
import { pickSketch } from "./pick.ts";
import { hintSegments, previewPolylines } from "./preview.ts";
import { arcSweep, buildScene, curveKinds, curvePolylines, emptyScene, lineKindOf, type SceneCurve, type SketchScene, type UV } from "./scene.ts";
import { focusedPlacement, makeSheetProjector, type OnPaper } from "./sheet-projector.ts";
import type { CornerSnap, FractionSnap, LiveTone, ScreenAnchor, SketchHit, SketchLayer, SketchLayerOptions, SketchPreview } from "./types.ts";

/** What the layer needs from the sheet view that owns it. */
export interface SheetSketchHost {
  /** An <svg> or <g> whose user units are CSS pixels of the drawing table, its origin at the table's upper left corner. */
  readonly element: SVGElement;
  /** Where the paper lies on the table now. */
  getPlacement(): SheetPlacement;
  /** Where the origin of the open sketch lies on the paper, and its scale. */
  getAt(): OnPaper;
  getTable(): Size;
  getPaper(): Size;
  /** The light look of the theme (see sheetSketchStyle). Asked once and again after styleChanged. */
  getStyle(): ViewportStyle;
  /** Moves the paper (null: the whole sheet again). The layer is told through placementChanged, like after any other move. */
  moveTo(place: SheetPlacement | null, animate: boolean): void;
  /** When to draw what changed; without it the next animation frame. */
  requestFrame?(draw: () => void): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const MITER_LIMIT = 2.5;

type Attrs = Record<string, string>;
type Shape = [tag: string, attrs: Attrs];

/** A number of an attribute: to a thousandth of a pixel. */
const n = (v: number): string => String(Math.round(v * 1000) / 1000);

/** A point of the sketch in the pixels of the drawing (y runs down there). */
const at = (p: UV, ppm: number): string => `${n(p[0] * ppm)} ${n(-p[1] * ppm)}`;

/** Polylines of the sketch as one path. */
const pathOf = (lines: readonly (readonly UV[])[], ppm: number): string =>
  lines.map((line) => (line.length < 2 ? "" : `M${line.map((p) => at(p, ppm)).join("L")}`)).join("");

const segmentsPath = (segs: readonly Seg[], ppm: number): string => segs.map(([a, b]) => `M${at(a, ppm)}L${at(b, ppm)}`).join("");

const arrowsPath = (list: readonly DimensionGraphic[], ppm: number): string =>
  list.flatMap((g) => g.arrows).map((a) => `M${arrowTriangle(a, 1 / ppm).map((p) => at(p, ppm)).join("L")}Z`).join("");

/** The native shape of a curve: lines, circles and arcs stay exact at every zoom, every other curve is a path of short lines. */
function curveShape(c: SceneCurve, ppm: number): Shape {
  if (c.type === "line") return ["line", { x1: n(c.a[0] * ppm), y1: n(-c.a[1] * ppm), x2: n(c.b[0] * ppm), y2: n(-c.b[1] * ppm) }];
  if (c.type === "circle") return ["circle", { cx: n(c.c[0] * ppm), cy: n(-c.c[1] * ppm), r: n(c.r * ppm) }];
  if (c.type === "arc") {
    const sweep = arcSweep(c.start, c.end);
    const point = (a: number): string => at([c.c[0] + c.r * Math.cos(a), c.c[1] + c.r * Math.sin(a)], ppm);
    const r = n(c.r * ppm);
    // Counter-clockwise in the sketch is counter-clockwise on the screen (sweep flag 0). An arc back to its start needs two halves.
    const to = (a: number, large: boolean): string => `A${r} ${r} 0 ${large ? 1 : 0} 0 ${point(a)}`;
    const full = sweep > Math.PI * 2 - 1e-9;
    return ["path", { d: `M${point(c.start)}${full ? `${to(c.start + Math.PI, false)}${to(c.start + Math.PI * 2, false)}` : to(c.start + sweep, sweep > Math.PI)}` }];
  }
  return ["path", { d: pathOf(curvePolylines(c, ppm), ppm) }];
}

const stroke = (style: LineStyle): Attrs => ({
  stroke: style.color,
  "stroke-width": n(style.width),
  "stroke-dasharray": style.dash.length === 0 ? "none" : style.dash.join(" "),
  // Round ends would lengthen the dashes.
  "stroke-linecap": style.dash.length === 0 ? "round" : "butt",
  "stroke-linejoin": "round",
});

const disc = (u: number, v: number, radiusPx: number, ppm: number, attrs: Attrs): Shape => ["circle", { cx: n(u * ppm), cy: n(-v * ppm), r: n(radiusPx), ...attrs }];

interface Node {
  el: SVGElement;
  tag: string;
}

/**
 * The ends of the edges of a view lie on its corners and cannot be named by a constraint; the corner can. So only the corner is a point to see and to snap to; the
 * edge still knows its ends.
 */
const withoutEdgeEnds = (scene: SketchScene): SketchScene => ({ ...scene, points: scene.points.filter((p) => !p.id.startsWith("@vertex:edge:")) });

/** The radius of the dot at a corner of the view the sketch lies on. */
const VIEW_CORNER_PX = 2.5;

export class SvgSketchLayer implements SketchLayer {
  private view: SketchView | null = null;
  private options: SketchLayerOptions = DEFAULT_SKETCH_OPTIONS;
  private display: SketchDisplay = SHOW_ALL;
  private scene: SketchScene = emptyScene();
  /** The scene with only the points that are shown now; what the points are drawn, picked and snapped from. */
  private shownScene: SketchScene = this.scene;
  private drawn: SketchScene = this.scene;
  private hidden: HiddenParts | null = null;
  private selection = new Set<string>();
  private hover: SketchHit | null = null;
  private related: readonly string[] = [];
  private preview: SketchPreview | null = null;

  // What changes is counted: every part of the drawing and every calculation knows from the counts whether it is out of date.
  private content = 0;
  private points = 0;
  private highlight = 0;
  private previews = 0;
  private styles = 0;
  private style: ViewportStyle | null = null;

  private graphicsMemo: { key: string; list: DimensionGraphic[] } = { key: "", list: [] };
  private liveMemo: { key: string; list: { tone: LiveTone; graphic: DimensionGraphic }[] } = { key: "", list: [] };
  private symbolMemo: { key: string; list: ScreenAnchor[] } = { key: "", list: [] };

  private listeners = new Set<() => void>();
  private notifyPending = false;
  private framePending = false;
  private disposed = false;

  private readonly host: SheetSketchHost;
  private readonly root: SVGElement;
  /** The groups of the drawing, from the bottom to the top. */
  private readonly groups = new Map<string, SVGElement>();
  /** The nodes of a group by the key of what they show. */
  private readonly nodes = new Map<SVGElement, Map<string, Node>>();
  private readonly written = new WeakMap<SVGElement, Attrs>();
  private readonly paintedAt = new Map<string, string>();

  constructor(host: SheetSketchHost) {
    this.host = host;
    this.root = this.create("g");
    this.put(this.root, { "data-testid": "sheet-sketch", "aria-hidden": "true", fill: "none", "pointer-events": "none", "stroke-miterlimit": String(MITER_LIMIT) });
    for (const name of [
      "haloSelected", "haloHover", "haloPoints",
      ...curveKinds.map((kind) => `curves-${kind}`),
      "dimLines", "dimProblemLines", "dimArrows", "dimProblemArrows", "points", "origin",
      "removeGap", "removeMark", "previewSolid", "previewConstruction", "previewCentre", "previewGuides", "previewExtensions", "previewDimensionGuides", "previewHints",
      "live-active", "live-quiet", "live-invalid", "liveArrows-active", "liveArrows-quiet", "liveArrows-invalid", "previewArrows", "previewDots",
    ]) {
      const group = this.create("g");
      this.put(group, { "data-part": name });
      this.root.appendChild(group);
      this.groups.set(name, group);
    }
    host.element.appendChild(this.root);
  }

  // --- the SketchLayer interface --------------------------------------------------------------------------------------

  setSketch(view: SketchView | null, options: SketchLayerOptions): void {
    if (options.colour !== this.options.colour) this.styles++;
    this.options = options;
    this.display = displayOf(options);
    this.view = view;
    this.content++;
    if (!view) {
      this.related = [];
      this.scene = emptyScene();
      this.hidden = null;
      this.drawn = this.scene;
      this.shownScene = this.scene;
    } else {
      this.scene = withoutEdgeEnds(buildScene(view));
      this.hidden = hiddenParts(this.scene, view, this.display);
      this.drawn = filterScene(this.scene, this.hidden);
      this.shownScene = this.sceneNow();
    }
    this.points++;
    this.highlight++;
    this.changed(true);
  }

  setPreview(preview: SketchPreview | null): void {
    if (preview === null && this.preview === null) return;
    this.preview = preview;
    this.previews++;
    this.changed(true);
  }

  setHover(hit: SketchHit | null): void {
    if (hitKey(this.hover) === hitKey(hit)) return;
    this.hover = hit;
    this.highlight++;
    this.refreshShownPoints();
    this.changed(true); // overlays that follow the hovered element (constraint symbols) look again
  }

  hoveredId(): string | null {
    return this.hover === null ? null : hitId(this.hover);
  }

  setRelated(ids: readonly string[]): void {
    const next = [...new Set(ids)];
    if (next.length === this.related.length && next.every((id, i) => id === this.related[i])) return;
    this.related = next;
    this.highlight++;
    this.refreshShownPoints();
    this.changed(false);
  }

  setSelection(ids: string[]): void {
    const next = new Set(ids);
    if (next.size === this.selection.size && ids.every((i) => this.selection.has(i))) return;
    this.selection = next;
    this.highlight++;
    this.refreshShownPoints();
    this.changed(false);
  }

  pick(x: number, y: number, tolerancePx?: number): SketchHit | null {
    const proj = this.projector();
    if (!proj) return null;
    const hit = pickSketch({ scene: this.shownScene, dimensions: this.graphics(proj), profiles: [], projector: proj }, x, y, tolerancePx);
    // The axes are not drawn on a sheet, so nothing is found there; the origin is, at its cross.
    return hit?.kind === "axis" ? null : hit;
  }

  hiddenIds(): ReadonlySet<string> {
    return hiddenIdsOf(this.view, this.hidden, this.display);
  }

  snapFractions(x: number, y: number): FractionSnap | null {
    const proj = this.projector();
    return proj ? snapFractions({ scene: this.shownScene, projector: proj }, x, y) : null;
  }

  snapCorner(x: number, y: number): CornerSnap | null {
    const proj = this.projector();
    return proj ? snapCorner({ scene: this.shownScene, projector: proj }, x, y) : null;
  }

  toSketch(x: number, y: number): { u: number; v: number } | null {
    return this.projector()?.toSketch(x, y) ?? null;
  }

  toScreen(u: number, v: number): { x: number; y: number } {
    return this.projector()?.toScreen(u, v) ?? { x: Number.NaN, y: Number.NaN };
  }

  pxPerMm(): number {
    return this.projector()?.pxPerMm ?? this.host.getPlacement().k * this.host.getAt().factor;
  }

  dimensionAnchors(): ScreenAnchor[] {
    const proj = this.projector();
    return proj ? placeDimensionAnchors(this.graphics(proj), proj) : [];
  }

  liveAnchors(): ScreenAnchor[] {
    const proj = this.projector();
    return proj ? placeDimensionAnchors(this.live(proj).map((l) => l.graphic), proj) : [];
  }

  constraintAnchors(): ScreenAnchor[] {
    const proj = this.projector();
    if (!proj || !this.view || !this.options.showConstraints) return [];
    const table = this.host.getTable(), origin = proj.toScreen(0, 0)!;
    // Placing the symbols compares each with all the others, and the overlay asks after every move of the pointer: kept until something moved.
    const key = [this.content, proj.pxPerMm, origin.x, origin.y, table.width, table.height].join("|");
    if (this.symbolMemo.key !== key) {
      this.symbolMemo = { key, list: placeConstraintAnchors(this.view.constraints, this.scene, this.graphics(proj), proj, table, jointPositions(this.view, this.scene)) };
    }
    return [...this.symbolMemo.list];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The sheet is always seen straight on; what there is to do is to bring the whole of it back. */
  alignToSketch(animate = true): void {
    if (this.view) this.host.moveTo(null, animate);
  }

  focusOn(ids: readonly string[], animate = true): boolean {
    if (!this.view) return false;
    const box = boxOfElements(this.scene, ids);
    if (!box) return false;
    this.host.moveTo(focusedPlacement(this.host.getPlacement(), this.host.getAt(), box, this.host.getTable(), this.host.getPaper()), animate);
    return true;
  }

  // --- called by the sheet view ---------------------------------------------------------------------------------------

  /** The paper moved or was zoomed, or the table changed its size: the drawing and the overlays have to follow. */
  placementChanged(): void {
    this.changed(true);
  }

  /** The theme or the user's line styles changed. */
  styleChanged(): void {
    this.style = null;
    this.styles++;
    this.changed(true);
  }

  /** Draws what changed now and tells the subscribers; otherwise done at the next frame. */
  flush(): void {
    this.framePending = false;
    if (this.disposed) return;
    this.paint();
    if (this.notifyPending) {
      this.notifyPending = false;
      for (const listener of [...this.listeners]) listener();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    this.root.remove();
    this.nodes.clear();
  }

  // --- calculations ---------------------------------------------------------------------------------------------------

  private projector(): SketchProjector | null {
    return this.view ? makeSheetProjector(this.host.getPlacement(), this.host.getAt()) : null;
  }

  private graphics(proj: SketchProjector): DimensionGraphic[] {
    const key = `${this.content}|${proj.pxPerMm}`;
    if (this.graphicsMemo.key !== key) {
      this.graphicsMemo = { key, list: this.view && this.options.showDimensions ? dimensionGraphics(this.view.dimensions, this.scene, proj.mmPerPx) : [] };
    }
    return this.graphicsMemo.list;
  }

  private live(proj: SketchProjector): { tone: LiveTone; graphic: DimensionGraphic }[] {
    const key = `${this.content}|${this.previews}|${proj.pxPerMm}`;
    if (this.liveMemo.key !== key) this.liveMemo = { key, list: liveGraphicsOf(this.preview, this.options, proj.mmPerPx) };
    return this.liveMemo.list;
  }

  private sceneNow(): SketchScene {
    return sceneToShow(this.scene, this.hidden, activeIds(this.selection, this.hover, this.related));
  }

  /** Hover or selection changed: shows or hides the poles of fixed splines. */
  private refreshShownPoints(): void {
    if (!this.view || this.scene.quietOwner.size === 0) return;
    const next = this.sceneNow();
    if (samePoints(next.points, this.shownScene.points)) return;
    this.shownScene = next;
    this.points++;
  }

  // --- drawing --------------------------------------------------------------------------------------------------------

  private changed(notify: boolean): void {
    if (notify) this.notifyPending = true;
    if (this.framePending || this.disposed) return;
    this.framePending = true;
    const draw = (): void => this.flush();
    if (this.host.requestFrame) this.host.requestFrame(draw);
    else requestAnimationFrame(draw);
  }

  private create(tag: string): SVGElement {
    return this.host.element.ownerDocument.createElementNS(SVG_NS, tag);
  }

  /** Writes the attributes that differ from what was written before. */
  private put(el: SVGElement, attrs: Attrs): void {
    let old = this.written.get(el);
    if (!old) this.written.set(el, (old = {}));
    for (const name in attrs) {
      const value = attrs[name]!;
      if (old[name] === value) continue;
      old[name] = value;
      el.setAttribute(name, value);
    }
  }

  private group(name: string): SVGElement {
    return this.groups.get(name)!;
  }

  /** The nodes of a group are exactly these: new ones are made, changed attributes written, the others removed. */
  private fill(name: string, wanted: readonly [key: string, ...shape: Shape][]): void {
    const group = this.group(name);
    let kept = this.nodes.get(group);
    if (!kept) this.nodes.set(group, (kept = new Map()));
    const seen = new Set<string>();
    for (const [key, tag, attrs] of wanted) {
      let node = kept.get(key);
      if (node && node.tag !== tag) {
        node.el.remove();
        node = undefined;
      }
      if (!node) {
        node = { el: this.create(tag), tag };
        kept.set(key, node);
        group.appendChild(node.el);
      }
      this.put(node.el, attrs);
      seen.add(key);
    }
    if (seen.size === kept.size) return;
    for (const [key, node] of kept) {
      if (seen.has(key)) continue;
      node.el.remove();
      kept.delete(key);
    }
  }

  /** A group that shows one path; no node while the path is empty. */
  private path(name: string, d: string, attrs: Attrs = {}): void {
    this.fill(name, d === "" ? [] : [["path", "path", { d, ...attrs }]]);
  }

  /** Runs a part of the drawing when what it depends on changed. */
  private part(name: string, key: string, draw: () => void): void {
    if (this.paintedAt.get(name) === key) return;
    this.paintedAt.set(name, key);
    draw();
  }

  private paint(): void {
    const proj = this.projector();
    const view = this.view;
    if (!proj || !view) {
      for (const [group, kept] of this.nodes) {
        for (const node of kept.values()) node.el.remove();
        this.nodes.delete(group);
      }
      this.paintedAt.clear();
      return;
    }
    const style = (this.style ??= this.host.getStyle());
    const ppm = proj.pxPerMm;
    const origin = proj.toScreen(0, 0)!;
    this.put(this.root, { transform: `translate(${n(origin.x)} ${n(origin.y)})` });

    this.part("style", String(this.styles), () => this.applyStyles(style));

    this.part("origin", String(this.styles), () => {
      const arm = n(style.sketch.originCrossPx);
      this.path("origin", `M-${arm} 0H${arm}M0 -${arm}V${arm}`);
    });

    this.part("curves", `${this.content}|${ppm}`, () => {
      const byKind = new Map<string, [string, ...Shape][]>(curveKinds.map((kind) => [kind, []]));
      for (const c of this.drawn.curves) byKind.get(lineKindOf(c))!.push([c.id, ...curveShape(c, ppm)]);
      for (const [kind, list] of byKind) this.fill(`curves-${kind}`, list);
    });

    this.part("dimensions", `${this.content}|${ppm}`, () => {
      const list = this.graphics(proj);
      for (const [lines, arrows, problem] of [["dimLines", "dimArrows", false], ["dimProblemLines", "dimProblemArrows", true]] as const) {
        const own = list.filter((g) => g.problem === problem);
        this.fill(lines, own.map((g) => [g.id, "path", { d: segmentsPath(g.segments, ppm) }]));
        this.fill(arrows, own.map((g) => [g.id, "path", { d: arrowsPath([g], ppm) }]));
      }
    });

    this.part("points", `${this.points}|${ppm}|${this.styles}`, () => {
      const looks = pointLooks(this.shownScene.points, style, this.options.colour);
      // The ring lies inside the outer radius: its stroke is centred on the radius of a point.
      const radius = style.sketch.pointRadiusPx;
      // The corners of a view are many and close to its dimensions: small dots until the pointer is over one.
      this.fill("points", looks.map((p, i) => {
        const { id, projected } = this.shownScene.points[i]!;
        return [id, ...disc(p.u, p.v, projected ? VIEW_CORNER_PX : radius, ppm, projected ? { fill: p.fill, stroke: "none" } : { fill: p.fill, stroke: p.ring })];
      }));
    });

    this.part("preview", `${this.content}|${this.previews}|${ppm}|${this.styles}`, () => this.paintPreview(proj, style));
    this.part("highlight", `${this.content}|${this.highlight}|${ppm}|${this.styles}`, () => this.paintHighlight(proj, style));
  }

  private applyStyles(style: ViewportStyle): void {
    const set = (name: string, attrs: Attrs): void => this.put(this.group(name), attrs);
    for (const kind of curveKinds) set(`curves-${kind}`, stroke(curveStyle(style, kind, this.options.colour)));
    set("origin", stroke(style.sketch.originCross));
    set("dimLines", stroke(style.lines.dimLine));
    set("dimProblemLines", stroke(dimensionProblemStyle(style)));
    set("dimArrows", { fill: style.lines.dimLine.color });
    set("dimProblemArrows", { fill: style.lines.sketchOver.color });
    set("points", { "stroke-width": n(style.sketch.pointStrokePx) });
    const preview = previewStyles(style);
    set("removeGap", stroke(preview.removeGap));
    set("removeMark", stroke(preview.removeMark));
    set("previewSolid", stroke(preview.solid));
    set("previewConstruction", stroke(preview.construction));
    set("previewCentre", stroke(preview.centre));
    set("previewGuides", stroke(preview.guides));
    set("previewExtensions", stroke(preview.extensions));
    set("previewDimensionGuides", stroke(preview.dimensionGuides));
    set("previewHints", stroke(preview.hints));
    set("previewArrows", { fill: style.sketch.preview });
    const colours = liveColours(style);
    for (const tone of ["active", "quiet", "invalid"] as const) {
      set(`live-${tone}`, stroke({ color: colours[tone], width: style.lines.dimLine.width, dash: [] }));
      set(`liveArrows-${tone}`, { fill: colours[tone] });
    }
  }

  private paintPreview(proj: SketchProjector, style: ViewportStyle): void {
    const p = this.preview;
    const ppm = proj.pxPerMm, mm = proj.mmPerPx;
    const lines = p ? previewPolylines(p, ppm) : { solid: [], construction: [], centre: [], removing: [] };
    // The dimension that is being placed: the graphics of a real dimension, drawn in the preview colour.
    const placing = placingGraphic(p, this.scene, mm);
    if (placing) for (const seg of placing.segments) lines.solid.push([seg[0], seg[1]]);
    this.path("previewSolid", pathOf(lines.solid, ppm));
    this.path("previewConstruction", pathOf(lines.construction, ppm));
    this.path("previewCentre", pathOf(lines.centre, ppm));
    this.path("removeGap", pathOf(lines.removing, ppm));
    this.path("removeMark", pathOf(lines.removing, ppm));
    this.path("previewGuides", pathOf((p?.guides ?? []).map((g) => [g.a, g.b]), ppm));
    this.path("previewExtensions", pathOf((p?.extensions ?? []).map((g) => [g.a, g.b]), ppm));
    this.path("previewDimensionGuides", pathOf((p?.dimensionGuides ?? []).map((g) => [g.a, g.b]), ppm));
    this.path("previewHints", segmentsPath(hintSegments(p?.hints ?? [], mm), ppm));
    this.path("previewArrows", arrowsPath(placing ? [placing] : [], ppm));
    const live = this.live(proj);
    for (const tone of ["active", "quiet", "invalid"] as const) {
      const list = live.filter((l) => l.tone === tone).map((l) => l.graphic);
      this.path(`live-${tone}`, segmentsPath(list.flatMap((g) => g.segments), ppm));
      this.path(`liveArrows-${tone}`, arrowsPath(list, ppm));
    }
    this.fill("previewDots", previewDots(p, style).map((d, i) => [String(i), ...disc(d.u, d.v, d.radiusPx, ppm, { fill: d.color })]));
  }

  private paintHighlight(proj: SketchProjector, style: ViewportStyle): void {
    const ppm = proj.pxPerMm;
    const s = style.sketch;
    const hoverId = this.hover === null ? null : hitId(this.hover);
    const groups: { name: string; ids: readonly string[]; colour: string }[] = [
      { name: "haloSelected", ids: [...this.selection], colour: style.lines.selection.color },
      { name: "haloHover", ids: hoverGroupIds(hoverId, this.related, this.selection), colour: style.lines.hover.color },
    ];
    const discs: [string, ...Shape][] = [];
    const graphics = this.graphics(proj);
    for (const group of groups) {
      const ribbon: Attrs = { stroke: group.colour, "stroke-width": n(s.haloWidthPx), "stroke-opacity": String(s.haloOpacity), "stroke-linecap": "square" };
      const shapes: [string, ...Shape][] = [];
      for (const id of group.ids) {
        // What the display leaves out is not lit up (it can be selected from before it was hidden, or be named by a hovered symbol).
        if (this.hidden?.curves.has(id) || this.hidden?.points.has(id)) continue;
        const curve = this.scene.curveById.get(id);
        const point = curve ? undefined : this.scene.pointById.get(id);
        const dimension = curve || point ? undefined : graphics.find((g) => g.id === id);
        const spot = point ?? (id === "@origin" ? { u: 0, v: 0 } : undefined);
        if (curve) {
          const [tag, attrs] = curveShape(curve, ppm);
          shapes.push([id, tag, { ...attrs, ...ribbon }]);
        } else if (spot) {
          discs.push([`${group.name} ${id}`, ...disc(spot.u, spot.v, s.pointHaloRadiusPx, ppm, { fill: group.colour, "fill-opacity": String(s.haloOpacity) })]);
        } else if (dimension) {
          shapes.push([id, "path", { d: segmentsPath(dimension.segments, ppm), ...ribbon }]);
        }
      }
      this.fill(group.name, shapes);
    }
    this.fill("haloPoints", discs);
  }
}
