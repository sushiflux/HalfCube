// The sketch rendering layer (U2a): draws the solved sketch of the model (curves by solver state, points, origin and plane
// axes, dimension graphics, the highlight of determined regions), hover and selection, and a tool's preview, and answers
// where things are on the screen (picking, anchors for the HTML overlays). Lines go through the same LineLayer as the rest
// of the view, with dash lengths in pixels from uniforms, never from a texture (so dashes keep their screen size at every zoom).
//
// Work is split by what changes it. A new sketch (or a drag step) replaces the curve geometry in place. A zoom changes
// everything that is sized in pixels (arrowheads, the band, hints, the axes' reach): that part is rebuilt when the scale
// changes and is cheap. Hover and selection rebuild only their small highlight, so moving the pointer over a sketch of
// hundreds of curves costs a few small buffers per change and nothing else.
import type * as THREE from "three/webgpu";
import type { SketchView } from "../../model/editors.ts";
import { cameraBasis, pixelsPerWorld, pixelsPerWorldAt, type Lens, type ViewState } from "../camera.ts";
import { arcScaleOfLevel, buildSegments, largestPixelScale, nextArcLevel, type Polyline } from "../geometry.ts";
import { emptyBounds, expandBounds, type Bounds, type Vec3 } from "../math.ts";
import type { LineKind, LineStyle, ViewportStyle } from "../style.ts";
import { LineLayer } from "../three-lines.ts";
import { constraintAnchors as placeConstraintAnchors, dimensionAnchors as placeDimensionAnchors, jointPositions } from "./anchors.ts";
import { bandOfLoops, determinedLoops, underLoops } from "./band.ts";
import { linearAlpha } from "./band-colour.ts";
import { displayOf, filterScene, hiddenParts, SHOW_ALL, type HiddenParts, type SketchDisplay } from "./display.ts";
import { arrowTriangle, dimensionGraphic, dimensionGraphics, liveDimensionGraphic, type DimensionGraphic, type Seg } from "./dimensions.ts";
import { focusedView, frameOfView, framesEqual, fittedViewOnto, makeProjector, sketchToWorld, viewLookingOnto, type Frame3, type SketchProjector } from "./frame.ts";
import { snapCorner } from "./corners.ts";
import { snapFractions } from "./fractions.ts";
import { pickSketch } from "./pick.ts";
import { hintSegments, previewPolylines } from "./preview.ts";
import { mergeMeshes, ribbonOfPolyline, type RibbonMesh } from "./ribbon.ts";
import { buildScene, curveBox, curveKinds, curvePolylines, curveSegments, emptyScene, fullColour, pointsToShow, isClosedCurve, isCurved, sketchExtent, type CurveSegments, type SketchScene, type UV } from "./scene.ts";
import { DiscSet } from "./three-discs.ts";
import { FlatMesh } from "./three-flat.ts";
import { filledProfiles, ProfileFill, unfilledProfiles } from "./three-profile-fill.ts"; // profile fill
import type { CornerSnap, FractionSnap, LiveTone, ScreenAnchor, SketchHit, SketchLayer, SketchLayerOptions, SketchPreview } from "./types.ts";

/** What the layer needs from the viewport that owns it. */
export interface SketchHost {
  readonly group: THREE.Group;
  getView(): ViewState;
  getLens(): Lens;
  getStyle(): ViewportStyle;
  requestRender(): void;
  moveTo(view: ViewState, animate: boolean): void;
  /** The grid lies in the sketch plane while a sketch is shown (null: back to the XY plane). */
  setGridFrame(frame: Frame3 | null): void;
}

/** The radius of a snap mark that is not the one a click would take, as a share of the radius of a point. */
const SNAP_MARK_SCALE = 0.65;

// Render order: the grid is at 10 to 12, body edges below 20.
const ORDER = { fill: 18, band: 19, regionHighlight: 19, halo: 20, axes: 21, curves: 22, dimensions: 23, points: 24, origin: 25, preview: 26 } as const;

// Every size in pixels (points, halos, the band, the origin cross) and every opacity comes from the ViewportStyle (style.sketch).

const DEFAULT_OPTIONS: SketchLayerOptions = { highlight: "band", colour: "green", showConstraints: true, showDimensions: true };

const empty = (): Bounds => emptyBounds();

/** The world axis a sketch axis points along most (its line takes that axis' colour: X red, Y green, Z blue). */
export function axisKindOf(direction: Vec3): "axisX" | "axisY" | "axisZ" {
  const a = [Math.abs(direction[0]), Math.abs(direction[1]), Math.abs(direction[2])];
  return a[0]! >= a[1]! && a[0]! >= a[2]! ? "axisX" : a[1]! >= a[2]! ? "axisY" : "axisZ";
}

function toLayerGeometry(frame: Frame3, polylines: readonly (readonly UV[])[]) {
  const lines: Polyline[] = polylines.map((pl, i) => ({ owner: i, points: pl.map((p) => sketchToWorld(frame, p[0], p[1])) }));
  const b = buildSegments(lines);
  return { positions: b.positions, distanceStart: b.distanceStart, distanceEnd: b.distanceEnd };
}

const segPolylines = (segs: readonly Seg[]): UV[][] => segs.map((s) => [s[0], s[1]]);

export class ThreeSketchLayer implements SketchLayer {
  private view: SketchView | null = null;
  private options: SketchLayerOptions = DEFAULT_OPTIONS;
  private scene: SketchScene = emptyScene();
  /** The scene with only the points that are shown now (see pointsToShow); what the points are drawn, picked and snapped from. */
  private shownScene: SketchScene = this.scene;
  /** What the display checkboxes of the palette leave out (see display.ts), null when nothing of the curves and points; the display itself. */
  private hidden: HiddenParts | null = null;
  private display: SketchDisplay = SHOW_ALL;
  /** The scene without the hidden curves and points: what is drawn as curves. */
  private drawn: SketchScene = this.scene;
  private frame: Frame3 | null = null;
  private curveSegs: CurveSegments[] = [];
  private graphics: DimensionGraphic[] = [];
  /** The live dimensions of the shape being drawn, with the graphics they got at the current scale. */
  private liveGraphics: { tone: LiveTone; graphic: DimensionGraphic }[] = [];
  private selection = new Set<string>();
  private hover: SketchHit | null = null;
  /** The elements a hovered constraint symbol refers to: highlighted like the hover, below the selection (see hoverGroupIds). */
  private related: readonly string[] = [];
  private preview: SketchPreview | null = null;
  private contentVersion = 0;
  private scaleKey = "";
  private projectorMemo: { key: string; projector: SketchProjector } | null = null;
  private axisReach = 1;
  /** The tessellation level of the circles (see nextArcLevel); null while no sketch is shown. */
  private arcLevel: number | null = null;
  private listeners = new Set<() => void>();
  private notifyPending = false;
  private disposed = false;
  private highlightDirty = false;

  private readonly curveLayers = new Map<LineKind, LineLayer>();
  private readonly axisU = LineLayer.empty({ renderOrder: ORDER.axes, polygonOffset: true });
  private readonly axisV = LineLayer.empty({ renderOrder: ORDER.axes, polygonOffset: true });
  private readonly originCross = LineLayer.empty({ renderOrder: ORDER.origin, polygonOffset: true });
  private readonly dimLines = LineLayer.empty({ renderOrder: ORDER.dimensions, polygonOffset: true });
  private readonly dimProblemLines = LineLayer.empty({ renderOrder: ORDER.dimensions, polygonOffset: true });
  private readonly dimArrows = new FlatMesh({ renderOrder: ORDER.dimensions });
  private readonly dimProblemArrows = new FlatMesh({ renderOrder: ORDER.dimensions });
  private readonly band = new FlatMesh({ renderOrder: ORDER.band, translucent: true });
  private readonly bandUnder = new FlatMesh({ renderOrder: ORDER.band, translucent: true });
  private readonly fill = new ProfileFill(); // profile fill
  private readonly fillUnder = new ProfileFill(); // profile fill
  private readonly regionSelected = new FlatMesh({ renderOrder: ORDER.regionHighlight });
  private readonly regionHover = new FlatMesh({ renderOrder: ORDER.regionHighlight });
  private readonly haloSelected = new FlatMesh({ renderOrder: ORDER.halo, translucent: true });
  private readonly haloHover = new FlatMesh({ renderOrder: ORDER.halo, translucent: true });
  private readonly pointHalos = new DiscSet({ renderOrder: ORDER.halo, translucent: true });
  private readonly pointDiscs = new DiscSet({ renderOrder: ORDER.points });
  private readonly pointRings = new DiscSet({ renderOrder: ORDER.points + 0.5, ring: true });
  private readonly previewSolid = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  private readonly previewConstruction = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  /** The rubber band of a centre line: the centre line pattern in the preview colour. */
  private readonly previewCentre = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  private readonly previewGuides = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  /** The extension hints of an imagined sharp corner: thin dashed lines from the ends of the rounding to the corner (a look of their own, not the guides'). */
  private readonly previewExtensions = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  /** The guides of a dimension that is dragged: dashed lines through the row or the number it rests on, in the colour of dimension texts. */
  private readonly previewDimensionGuides = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  /** What a click would take away: a gap in the view colour, and a dashed line in the error colour on it. */
  private readonly removeGap = LineLayer.empty({ renderOrder: ORDER.preview - 1, polygonOffset: true });
  private readonly removeMark = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }, true);
  private readonly previewHints = LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true });
  private readonly previewPoints = new DiscSet({ renderOrder: ORDER.preview });
  /** The arrowheads of the dimension that is being placed (its lines go with the solid preview lines). */
  private readonly previewArrows = new FlatMesh({ renderOrder: ORDER.preview });
  /** The lines and arrowheads of the live dimensions, one set per tone (active, quiet, invalid). */
  private readonly liveLines: Record<LiveTone, LineLayer> = {
    active: LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }),
    quiet: LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }),
    invalid: LineLayer.empty({ renderOrder: ORDER.preview, polygonOffset: true }),
  };
  private readonly liveArrows: Record<LiveTone, FlatMesh> = {
    active: new FlatMesh({ renderOrder: ORDER.preview }),
    quiet: new FlatMesh({ renderOrder: ORDER.preview }),
    invalid: new FlatMesh({ renderOrder: ORDER.preview }),
  };
  private readonly dashLayers: LineLayer[];
  private readonly lineLayers: LineLayer[];

  private readonly host: SketchHost;

  constructor(host: SketchHost) {
    this.host = host;
    for (const kind of curveKinds) this.curveLayers.set(kind, LineLayer.empty({ renderOrder: ORDER.curves, polygonOffset: true }, true));
    this.dashLayers = [...this.curveLayers.values(), this.previewSolid, this.previewConstruction, this.previewCentre, this.previewGuides, this.previewExtensions, this.previewDimensionGuides, this.removeMark];
    this.lineLayers = [
      ...this.curveLayers.values(), this.axisU, this.axisV, this.originCross, this.dimLines, this.dimProblemLines,
      this.removeGap, this.removeMark, this.previewSolid, this.previewConstruction, this.previewCentre, this.previewGuides, this.previewExtensions, this.previewDimensionGuides, this.previewHints, ...Object.values(this.liveLines),
    ];
    const g = host.group;
    for (const l of this.lineLayers) g.add(l.group);
    for (const m of [this.dimArrows, this.dimProblemArrows, this.previewArrows, ...Object.values(this.liveArrows), this.band, this.bandUnder, this.fill, this.fillUnder, this.regionSelected, this.regionHover, this.haloSelected, this.haloHover]) g.add(m.mesh);
    for (const d of [this.pointHalos, this.pointDiscs, this.pointRings, this.previewPoints]) g.add(d.group);
    this.applyStyles();
  }

  // --- the SketchLayer interface --------------------------------------------------------------------------------------

  setSketch(view: SketchView | null, options: SketchLayerOptions): void {
    this.options = options;
    this.display = displayOf(options);
    this.view = view;
    this.contentVersion++;
    this.scaleKey = "";
    if (!view) {
      this.related = [];
      this.frame = null;
      this.scene = emptyScene();
      this.shownScene = this.scene;
      this.drawn = this.scene;
      this.hidden = null;
      this.curveSegs = [];
      this.graphics = [];
      this.arcLevel = null;
      for (const l of this.curveLayers.values()) l.replaceGeometry({ positions: new Float32Array(0) });
      for (const l of [this.axisU, this.axisV, this.originCross, this.dimLines, this.dimProblemLines, ...Object.values(this.liveLines)]) l.replaceGeometry({ positions: new Float32Array(0) });
      this.liveGraphics = [];
      for (const m of [this.dimArrows, this.dimProblemArrows, this.previewArrows, ...Object.values(this.liveArrows), this.band, this.bandUnder, this.regionSelected, this.regionHover, this.haloSelected, this.haloHover]) m.clear();
      this.fill.clear();
      this.fillUnder.clear(); // profile fill
      for (const d of [this.pointHalos, this.pointDiscs, this.pointRings]) d.set([]);
      this.host.setGridFrame(null);
    } else {
      const frame = frameOfView(view);
      if (!framesEqual(this.frame, frame)) this.host.setGridFrame(frame);
      this.frame = frame;
      this.scene = buildScene(view);
      this.hidden = hiddenParts(this.scene, view, this.display);
      this.drawn = filterScene(this.scene, this.hidden);
      this.shownScene = this.sceneToShow();
      this.arcLevel = nextArcLevel(this.arcLevel, this.arcScaleNow(frame));
      this.curveSegs = curveSegments(frame, this.drawn, arcScaleOfLevel(this.arcLevel));
      this.applyStyles();
      this.updateCurveLayers(frame);
      this.updatePointItems();
      this.updateFill(view, frame); // profile fill
    }
    this.notifyPending = true;
    this.host.requestRender();
  }

  setPreview(preview: SketchPreview | null): void {
    this.preview = preview;
    this.scaleKey = "";
    this.notifyPending = true;
    this.host.requestRender();
  }

  setHover(hit: SketchHit | null): void {
    if (hitKey(this.hover) === hitKey(hit)) return;
    this.hover = hit;
    this.highlightDirty = true;
    this.notifyPending = true; // overlays that follow the hovered element (constraint symbols) look again
    this.refreshShownPoints();
    this.host.requestRender();
  }

  hoveredId(): string | null {
    return this.hover === null ? null : hitId(this.hover);
  }

  setRelated(ids: readonly string[]): void {
    const next = [...new Set(ids)];
    if (next.length === this.related.length && next.every((id, i) => id === this.related[i])) return;
    this.related = next;
    this.highlightDirty = true;
    this.refreshShownPoints();
    this.host.requestRender();
  }

  setSelection(ids: string[]): void {
    const next = new Set(ids);
    if (next.size === this.selection.size && ids.every((i) => this.selection.has(i))) return;
    this.selection = next;
    this.highlightDirty = true;
    this.refreshShownPoints();
    this.host.requestRender();
  }

  pick(x: number, y: number, tolerancePx?: number): SketchHit | null {
    const proj = this.ensureScale();
    if (!this.view || !proj) return null;
    return pickSketch({ scene: this.shownScene, dimensions: this.graphics, profiles: this.display.profile ? this.shownProfiles(this.view) : [], projector: proj }, x, y, tolerancePx);
  }

  hiddenIds(): ReadonlySet<string> {
    const ids = new Set<string>();
    if (!this.view) return ids;
    for (const id of this.hidden?.curves ?? []) ids.add(id);
    for (const id of this.hidden?.points ?? []) ids.add(id);
    if (!this.display.profile) for (const p of this.view.profiles) ids.add(p.key);
    return ids;
  }

  snapFractions(x: number, y: number): FractionSnap | null {
    const proj = this.ensureScale();
    if (!this.view || !proj) return null;
    return snapFractions({ scene: this.shownScene, projector: proj }, x, y);
  }

  snapCorner(x: number, y: number): CornerSnap | null {
    const proj = this.ensureScale();
    if (!this.view || !proj) return null;
    return snapCorner({ scene: this.shownScene, projector: proj }, x, y);
  }

  toSketch(x: number, y: number): { u: number; v: number } | null {
    const proj = this.projector();
    return proj ? proj.toSketch(x, y) : null;
  }

  toScreen(u: number, v: number): { x: number; y: number } {
    const proj = this.projector();
    return proj?.toScreen(u, v) ?? { x: Number.NaN, y: Number.NaN };
  }

  pxPerMm(): number {
    return this.projector()?.pxPerMm ?? pixelsPerWorld(this.host.getLens(), this.host.getView().distance);
  }

  dimensionAnchors(): ScreenAnchor[] {
    const proj = this.ensureScale();
    return proj ? placeDimensionAnchors(this.graphics, proj) : [];
  }

  liveAnchors(): ScreenAnchor[] {
    const proj = this.ensureScale();
    return proj ? placeDimensionAnchors(this.liveGraphics.map((l) => l.graphic), proj) : [];
  }

  constraintAnchors(): ScreenAnchor[] {
    const proj = this.ensureScale();
    if (!proj || !this.view || !this.options.showConstraints) return [];
    const lens = this.host.getLens();
    return placeConstraintAnchors(this.view.constraints, this.scene, this.graphics, proj, { width: lens.width, height: lens.height }, jointPositions(this.view, this.scene));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** The direction that looks straight onto the open sketch, or null when none is open. */
  straightDirection(): { azimuth: number; elevation: number } | null {
    if (!this.frame) return null;
    const { azimuth, elevation } = viewLookingOnto(this.frame, this.host.getView());
    return { azimuth, elevation };
  }

  alignToSketch(animate = true): void {
    if (!this.frame) return;
    const frame = this.frame;
    const extent = sketchExtent(this.scene);
    let bounds: Bounds | null = null;
    if (extent) {
      let b = empty();
      for (const u of [extent.min[0], extent.max[0]]) for (const v of [extent.min[1], extent.max[1]]) b = expandBounds(b, sketchToWorld(frame, u, v));
      bounds = b;
    }
    this.host.moveTo(fittedViewOnto(frame, this.host.getView(), this.host.getLens(), bounds), animate);
  }

  focusOn(ids: readonly string[], animate = true): boolean {
    const frame = this.frame;
    if (!frame) return false;
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    const take = (u: number, v: number) => {
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    };
    for (const id of ids) {
      const curve = this.scene.curveById.get(id);
      const box = curve ? curveBox(curve) : null;
      if (box) { take(box.min[0], box.min[1]); take(box.max[0], box.max[1]); continue; }
      const point = this.scene.pointById.get(id);
      if (point) take(point.u, point.v);
    }
    if (!Number.isFinite(minU)) return false;
    let b = empty();
    for (const u of [minU, maxU]) for (const v of [minV, maxV]) b = expandBounds(b, sketchToWorld(frame, u, v));
    this.host.moveTo(focusedView(this.host.getView(), this.host.getLens(), b), animate);
    return true;
  }

  // --- called by the viewport ---------------------------------------------------------------------------------------------

  /** World bounds of the sketch's own content, for fit-all. */
  bounds(): Bounds {
    const extent = sketchExtent(this.scene);
    if (!this.frame || !extent) return empty();
    let b = empty();
    for (const u of [extent.min[0], extent.max[0]]) for (const v of [extent.min[1], extent.max[1]]) b = expandBounds(b, sketchToWorld(this.frame, u, v));
    return b;
  }

  /** The camera or the size of the view changed: overlays have to follow. */
  cameraChanged(): void {
    this.notifyPending = true;
  }

  styleChanged(): void {
    this.applyStyles();
    // Points carry their colours with them (the hollow ones the colour of the view).
    if (this.view) this.updatePointItems();
    this.scaleKey = "";
    this.updateFillColour();
    this.highlightDirty = true;
  }

  /** Before every frame: sizes in pixels, dash scales, highlights, and the notice to the subscribers. */
  beforeRender(): void {
    if (this.disposed) return;
    const proj = this.ensureScale();
    if (this.highlightDirty && proj) this.rebuildHighlights(proj);
    const lens = this.host.getLens(), view = this.host.getView();
    if (this.frame) {
      for (const d of [this.pointHalos, this.pointDiscs, this.pointRings, this.previewPoints]) d.update(this.frame, view, lens);
      const basis = cameraBasis(view);
      for (const layer of this.dashLayers) {
        if (!layer.dashed) continue;
        const c = layer.center;
        const depth = Math.max(1e-3, (c.x - basis.eye[0]) * basis.forward[0] + (c.y - basis.eye[1]) * basis.forward[1] + (c.z - basis.eye[2]) * basis.forward[2]);
        layer.updateDashScale(pixelsPerWorldAt(view, lens, depth));
      }
    }
    if (this.notifyPending) {
      this.notifyPending = false;
      for (const l of [...this.listeners]) l();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
    for (const l of this.lineLayers) { l.group.removeFromParent(); l.dispose(); }
    for (const m of [this.dimArrows, this.dimProblemArrows, this.previewArrows, ...Object.values(this.liveArrows), this.band, this.bandUnder, this.regionSelected, this.regionHover, this.haloSelected, this.haloHover]) m.dispose();
    this.fill.dispose(); // profile fill
    this.fillUnder.dispose(); // profile fill
    for (const d of [this.pointHalos, this.pointDiscs, this.pointRings, this.previewPoints]) { d.group.removeFromParent(); d.dispose(); }
  }

  // --- projection ---------------------------------------------------------------------------------------------------------

  private projector(): SketchProjector | null {
    if (!this.frame) return null;
    const v = this.host.getView(), lens = this.host.getLens();
    const key = [v.target[0], v.target[1], v.target[2], v.azimuth, v.elevation, v.roll ?? 0, v.projection ?? "perspective", v.distance, lens.width, lens.height, lens.fovY, this.contentVersion].join("|");
    if (this.projectorMemo?.key !== key) this.projectorMemo = { key, projector: makeProjector(v, lens, this.frame) };
    return this.projectorMemo.projector;
  }

  // --- styles ---------------------------------------------------------------------------------------------------------------

  private fullColourNow(): string {
    const s = this.host.getStyle();
    return fullColour(s.lines.sketchFull.color, s.sketch.fullBlue, this.options.colour);
  }

  private lineStyleOf(kind: LineKind): LineStyle {
    const s = this.host.getStyle();
    return kind === "sketchFull" ? { ...s.lines.sketchFull, color: this.fullColourNow() } : s.lines[kind];
  }

  private applyStyles(): void {
    const s = this.host.getStyle();
    for (const [kind, layer] of this.curveLayers) layer.applyStyle(this.lineStyleOf(kind));
    const uKind = this.frame ? axisKindOf(this.frame.u) : "axisX";
    const vKind = this.frame ? axisKindOf(this.frame.v) : "axisY";
    this.axisU.applyStyle(s.lines[uKind]);
    this.axisV.applyStyle(s.lines[vKind]);
    this.originCross.applyStyle(s.sketch.originCross);
    this.dimLines.applyStyle(s.lines.dimLine);
    this.dimProblemLines.applyStyle({ ...s.lines.sketchOver, width: s.lines.dimLine.width });
    const preview = s.sketch.preview;
    this.previewSolid.applyStyle({ color: preview, width: s.lines.sketchUnder.width, dash: [] });
    this.previewConstruction.applyStyle({ color: preview, width: s.lines.construction.width, dash: s.lines.construction.dash });
    this.previewCentre.applyStyle({ color: preview, width: s.lines.centre.width, dash: s.lines.centre.dash });
    this.previewGuides.applyStyle(s.sketch.guide);
    this.previewExtensions.applyStyle(s.sketch.extension);
    this.previewDimensionGuides.applyStyle(s.sketch.dimensionGuide);
    this.removeGap.applyStyle({ color: s.background, width: s.sketch.haloWidthPx + 2, dash: [] });
    this.removeMark.applyStyle({ color: s.sketch.liveInvalid, width: s.lines.sketchUnder.width, dash: s.lines.construction.dash });
    this.previewHints.applyStyle(s.sketch.hint);
    const liveColour: Record<LiveTone, string> = { active: s.sketch.preview, quiet: s.sketch.liveQuiet, invalid: s.sketch.liveInvalid };
    for (const tone of Object.keys(liveColour) as LiveTone[]) {
      this.liveLines[tone].applyStyle({ color: liveColour[tone], width: s.lines.dimLine.width, dash: [] });
      this.liveArrows[tone].setColour(liveColour[tone]);
    }
    this.dimArrows.setColour(s.lines.dimLine.color);
    this.previewArrows.setColour(preview);
    this.dimProblemArrows.setColour(s.lines.sketchOver.color);
    this.updateFillColour();
    this.regionSelected.setColour(s.lines.selection.color);
    this.regionSelected.setOpacity(s.opacity.selection);
    this.regionHover.setColour(s.lines.hover.color);
    this.regionHover.setOpacity(s.opacity.hover);
    this.haloSelected.setColour(s.lines.selection.color);
    this.haloHover.setColour(s.lines.hover.color);
    // Translucent parts keep the intended look (encoded colours mixed) on the renderer's linear blending.
    this.haloSelected.setOpacity(linearAlpha(s.lines.selection.color, s.background, s.sketch.haloOpacity));
    this.haloHover.setOpacity(linearAlpha(s.lines.hover.color, s.background, s.sketch.haloOpacity));
    this.pointHalos.setOpacity(linearAlpha(s.lines.selection.color, s.background, s.sketch.haloOpacity));
    // The ring of a point: its stroke lies inside the outer radius (the radius plus half the stroke).
    const outer = s.sketch.pointRadiusPx + s.sketch.pointStrokePx / 2;
    this.pointRings.setRingInner((outer - s.sketch.pointStrokePx) / outer);
  }

  private updateFillColour(): void {
    const s = this.host.getStyle();
    this.fill.setColour(this.fullColourNow()); // profile fill
    this.fill.setOpacity(linearAlpha(this.fullColourNow(), s.background, s.sketch.fillOpacity)); // profile fill
    this.fillUnder.setColour(s.lines.sketchUnder.color); // profile fill
    this.fillUnder.setOpacity(linearAlpha(s.lines.sketchUnder.color, s.background, s.sketch.fillOpacity)); // profile fill
    this.bandUnder.setColour(s.sketch.band.under);
    this.bandUnder.setOpacity(linearAlpha(s.sketch.band.under, s.background, s.sketch.bandOpacity));
    this.band.setColour(s.sketch.band[this.options.colour]);
    this.band.setOpacity(linearAlpha(s.sketch.band[this.options.colour], s.background, s.sketch.bandOpacity));
  }

  // --- content that changes with the sketch ---------------------------------------------------------------------------------

  private updateCurveLayers(_frame: Frame3): void {
    for (const [kind, layer] of this.curveLayers) {
      const found = this.curveSegs.find((c) => c.kind === kind);
      if (!found) layer.replaceGeometry({ positions: new Float32Array(0) });
      else layer.replaceGeometry({ positions: found.buffers.positions, distanceStart: found.buffers.distanceStart, distanceEnd: found.buffers.distanceEnd });
    }
  }

  /** The ids that wake quiet points: the hovered one and the selected ones. */
  private activeIds(): Set<string> {
    const ids = new Set(this.selection);
    const hover = this.hover === null ? null : hitId(this.hover);
    if (hover !== null) ids.add(hover);
    for (const id of this.related) ids.add(id);
    return ids;
  }

  /** Hover or selection changed: shows or hides the poles of fixed splines, and redraws the points when that changed anything. */
  private refreshShownPoints(): void {
    if (!this.view || this.scene.quietOwner.size === 0) return;
    const next = this.sceneToShow();
    const old = this.shownScene.points;
    if (next.points.length === old.length && next.points.every((p, i) => p === old[i])) return;
    this.shownScene = next;
    this.updatePointItems();
  }

  /** The scene that is picked and snapped to and whose points are drawn: the points that are awake (see pointsToShow), without what the display leaves out. */
  private sceneToShow(): SketchScene {
    return filterScene({ ...this.scene, points: pointsToShow(this.scene, this.activeIds()) }, this.hidden);
  }

  private updatePointItems(): void {
    const s = this.host.getStyle();
    const outer = s.sketch.pointRadiusPx + s.sketch.pointStrokePx / 2;
    const stroke = (state: string) => (state === "full" ? this.fullColourNow() : state === "over" ? s.lines.sketchOver.color : s.lines.sketchUnder.color);
    // A point that is not fully determined is hollow (the colour of the view inside); determined and conflicting points are filled.
    // A projected point is filled in the colour of the projected lines.
    const colour = (p: { state: string; projected?: boolean }) => (p.projected ? s.lines.projected.color : stroke(p.state));
    this.pointRings.set(this.shownScene.points.map((p) => ({ u: p.u, v: p.v, radiusPx: outer, color: colour(p) })));
    this.pointDiscs.set(this.shownScene.points.map((p) => ({ u: p.u, v: p.v, radiusPx: outer, color: p.state === "under" && !p.projected ? s.background : colour(p) })));
  }

  /** The regions the highlight works on (none while a drag skips them); which loops or regions it marks is decided per mode. */
  private shownProfiles(view: SketchView): SketchView["profiles"] {
    return view.drag?.profilesSkipped ? [] : view.profiles;
  }

  private updateFill(view: SketchView, frame: Frame3): void { // profile fill
    // profile fill: the lines below are all of it on this side.
    this.fill.set(frame, this.options.highlight === "fill" && this.display.profile ? filledProfiles(this.shownProfiles(view)) : []);
    // The closed loops that are not fully constrained get the same fill in the colour of the under-constrained lines.
    this.fillUnder.set(frame, this.options.highlight === "fill" && this.display.profile ? unfilledProfiles(this.shownProfiles(view)) : []);
  }

  // --- content that depends on the scale -----------------------------------------------------------------------------------

  /**
   * The largest pixel scale at which a curve that follows the scale is seen: circles, arcs, ellipses, splines, conics and texts (the box
   * around them only, like finished sketches; a long straight line reaching towards the eye does not refine them).
   */
  private arcScaleNow(frame: Frame3): number {
    let b = empty();
    for (const c of this.scene.curves) {
      if (!isCurved(c)) continue; // a straight line is exact at every scale
      const box = curveBox(c);
      if (!box) continue;
      for (const u of [box.min[0], box.max[0]]) for (const v of [box.min[1], box.max[1]]) b = expandBounds(b, sketchToWorld(frame, u, v));
    }
    return largestPixelScale(this.host.getView(), this.host.getLens(), b);
  }

  /**
   * Tessellates the circles again when the zoom has moved the scale past their level (see nextArcLevel): zoomed in they never look
   * faceted, and orbiting or small zoom steps rebuild nothing.
   */
  private updateArcLevel(frame: Frame3): void {
    if (this.scene.curves.every((c) => c.type === "line")) return;
    const next = nextArcLevel(this.arcLevel, this.arcScaleNow(frame));
    if (next === this.arcLevel) return;
    this.arcLevel = next;
    this.curveSegs = curveSegments(frame, this.drawn, arcScaleOfLevel(next));
    this.updateCurveLayers(frame);
    this.highlightDirty = true;
  }

  /** The level the circles are tessellated for now (null without a sketch); for the tests. */
  get arcTessellationLevel(): number | null {
    return this.arcLevel;
  }

  /** Rebuilds what is sized in pixels when the scale (or the content) changed. Returns the projector, null without a sketch. */
  private ensureScale(): SketchProjector | null {
    const proj = this.projector();
    if (!proj || !this.view || !this.frame) return proj;
    this.updateArcLevel(this.frame);
    const lens = this.host.getLens();
    const diagMm = Math.hypot(lens.width, lens.height) * proj.mmPerPx;
    const mid = proj.toSketch(lens.width / 2, lens.height / 2) ?? { u: 0, v: 0 };
    const bucket = Math.max(diagMm * 0.25, 1e-6);
    const key = [this.contentVersion, Math.round(proj.pxPerMm * 1000), lens.width, lens.height, Math.round(mid.u / bucket), Math.round(mid.v / bucket), this.options.highlight, this.options.showDimensions, this.options.liveDimensions, this.options.colour].join("|");
    if (key === this.scaleKey) return proj;
    this.scaleKey = key;
    const frame = this.frame, view = this.view;
    const mm = proj.mmPerPx;
    const s = this.host.getStyle();

    // Dimensions.
    this.graphics = this.options.showDimensions ? dimensionGraphics(view.dimensions, this.scene, mm) : [];
    const normal = this.graphics.filter((g) => !g.problem), problem = this.graphics.filter((g) => g.problem);
    const segsOf = (list: DimensionGraphic[]) => list.flatMap((g) => g.segments);
    this.dimLines.replaceGeometry(toLayerGeometry(frame, segPolylines(segsOf(normal))));
    this.dimProblemLines.replaceGeometry(toLayerGeometry(frame, segPolylines(segsOf(problem))));
    const arrows = (list: DimensionGraphic[], target: FlatMesh) => this.setArrows(target, frame, list, mm);
    arrows(normal, this.dimArrows);
    arrows(problem, this.dimProblemArrows);

    // Axes and origin. The axes reach a bit beyond the view; they are rebuilt when the view moved far or zoomed.
    this.axisReach = diagMm * 1.2 + Math.max(Math.abs(mid.u), Math.abs(mid.v));
    const L = this.axisReach;
    this.axisU.replaceGeometry(toLayerGeometry(frame, [[[-L, 0], [L, 0]]]));
    this.axisV.replaceGeometry(toLayerGeometry(frame, [[[0, -L], [0, L]]]));
    const c = s.sketch.originCrossPx * mm;
    this.originCross.replaceGeometry(toLayerGeometry(frame, [[[-c, 0], [c, 0]], [[0, -c], [0, c]]]));

    // The highlight of determined regions: the band is sized in pixels, the fill was built with the sketch.
    if (this.options.highlight === "band" && this.display.profile) {
      const mesh = bandOfLoops(determinedLoops(this.shownProfiles(view)), s.sketch.bandWidthPx * mm);
      this.band.set(frame, mesh.positions, mesh.indices);
      // The closed loops that are not fully constrained: the same band in the colour of the under-constrained lines.
      const under = bandOfLoops(underLoops(this.shownProfiles(view)), s.sketch.bandWidthPx * mm);
      this.bandUnder.set(frame, under.positions, under.indices);
    } else {
      this.band.clear();
      this.bandUnder.clear();
    }

    this.rebuildPreview(frame, mm);
    this.highlightDirty = true;
    return proj;
  }

  /** The arrowheads of dimension graphics as triangles in a flat mesh. */
  private setArrows(target: FlatMesh, frame: Frame3, list: readonly DimensionGraphic[], mm: number): void {
    const tris = list.flatMap((g) => g.arrows.map((a) => arrowTriangle(a, mm)));
    const uv = new Float32Array(tris.length * 6);
    const idx = new Uint32Array(tris.length * 3);
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) { uv[i * 6 + k * 2] = t[k]![0]; uv[i * 6 + k * 2 + 1] = t[k]![1]; idx[i * 3 + k] = i * 3 + k; }
    });
    target.set(frame, uv, idx);
  }

  private rebuildPreview(frame: Frame3, mm: number): void {
    const p = this.preview;
    const lines = p ? previewPolylines(p, 1 / mm) : { solid: [], construction: [], centre: [], removing: [] };
    // The dimension that is being placed: the graphics of a real dimension, drawn in the preview colour.
    const placing = p?.dimension
      ? dimensionGraphic(
          {
            id: "preview", kind: p.dimension.kind, refs: p.dimension.refs, value: { value: 0, unit: p.dimension.kind === "angle" ? "deg" : "mm" },
            driving: true, state: "ok", label: { x: p.dimension.label[0], y: p.dimension.label[1] },
            ...(p.dimension.reverse ? { reverse: p.dimension.reverse } : {}),
          },
          this.scene,
          mm,
        )
      : null;
    if (placing) for (const seg of placing.segments) lines.solid.push([seg[0], seg[1]]);
    this.setArrows(this.previewArrows, frame, placing ? [placing] : [], mm);
    // The values of the shape being drawn: the measuring graphics of a finished dimension, one colour per tone.
    this.liveGraphics = (this.options.liveDimensions === false ? [] : (p?.live ?? [])).map((item) => ({ tone: item.tone, graphic: liveDimensionGraphic(item.id, item.dim, mm, item.tone === "invalid") }));
    for (const tone of ["active", "quiet", "invalid"] as const) {
      const list = this.liveGraphics.filter((l) => l.tone === tone).map((l) => l.graphic);
      this.liveLines[tone].replaceGeometry(toLayerGeometry(frame, segPolylines(list.flatMap((g) => g.segments))));
      this.setArrows(this.liveArrows[tone], frame, list, mm);
    }
    this.previewSolid.replaceGeometry(toLayerGeometry(frame, lines.solid));
    this.previewConstruction.replaceGeometry(toLayerGeometry(frame, lines.construction));
    this.previewCentre.replaceGeometry(toLayerGeometry(frame, lines.centre));
    this.removeGap.replaceGeometry(toLayerGeometry(frame, lines.removing));
    this.removeMark.replaceGeometry(toLayerGeometry(frame, lines.removing));
    this.previewGuides.replaceGeometry(toLayerGeometry(frame, (p?.guides ?? []).map((g) => [g.a, g.b])));
    this.previewExtensions.replaceGeometry(toLayerGeometry(frame, (p?.extensions ?? []).map((g) => [g.a, g.b])));
    this.previewDimensionGuides.replaceGeometry(toLayerGeometry(frame, (p?.dimensionGuides ?? []).map((g) => [g.a, g.b])));
    this.previewHints.replaceGeometry(toLayerGeometry(frame, segPolylines(hintSegments(p?.hints ?? [], mm))));
    const s = this.host.getStyle();
    // The snap points of the curve under the pointer: small quiet dots in the preview colour, the one a click would take as big as a point.
    const marks = (p?.marks ?? []).map((m) => ({ u: m.at[0], v: m.at[1], radiusPx: m.active ? s.sketch.pointRadiusPx : s.sketch.pointRadiusPx * SNAP_MARK_SCALE, color: s.sketch.preview }));
    this.previewPoints.set([...(p?.points ?? []).map((q) => ({ u: q[0], v: q[1], radiusPx: s.sketch.pointRadiusPx, color: s.sketch.preview })), ...marks]);
  }

  // --- hover and selection --------------------------------------------------------------------------------------------------

  private rebuildHighlights(proj: SketchProjector): void {
    this.highlightDirty = false;
    const frame = this.frame, view = this.view;
    if (!frame || !view) return;
    const mm = proj.mmPerPx;
    const s = this.host.getStyle();
    const half = (s.sketch.haloWidthPx / 2) * mm;
    const arcScale = this.arcLevel === null ? undefined : arcScaleOfLevel(this.arcLevel);

    const hoverId = this.hover === null ? null : hitId(this.hover);
    const ids = [...this.selection];
    const kinds: { ids: string[]; ribbons: FlatMesh; region: FlatMesh; colour: string }[] = [
      { ids, ribbons: this.haloSelected, region: this.regionSelected, colour: s.lines.selection.color },
    ];
    const hovered = hoverGroupIds(hoverId, this.related, this.selection);
    if (hovered.length > 0) kinds.push({ ids: hovered, ribbons: this.haloHover, region: this.regionHover, colour: s.lines.hover.color });
    this.haloHover.clear();
    this.regionHover.clear();

    const discs: { u: number; v: number; radiusPx: number; color: string }[] = [];
    for (const group of kinds) {
      const ribbons: RibbonMesh[] = [];
      const regions: RibbonMesh[] = [];
      for (const id of group.ids) {
        // What the display leaves out is not lit up (it can be selected from before it was hidden, or be named by a hovered symbol).
        if (this.hidden?.curves.has(id) || this.hidden?.points.has(id)) continue;
        const curve = this.scene.curveById.get(id);
        if (curve) {
          const closed = isClosedCurve(curve);
          for (const line of curvePolylines(curve, arcScale)) {
            const r = ribbonOfPolyline(line, closed, half);
            if (r) ribbons.push(r);
          }
          continue;
        }
        const point = this.scene.pointById.get(id);
        if (point) {
          discs.push({ u: point.u, v: point.v, radiusPx: s.sketch.pointHaloRadiusPx, color: group.colour });
          continue;
        }
        const dim = this.graphics.find((g) => g.id === id);
        if (dim) {
          for (const [a, b] of dim.segments) {
            const r = ribbonOfPolyline([a, b], false, half);
            if (r) ribbons.push(r);
          }
          continue;
        }
        const profile = view.profiles.find((p) => p.key === id);
        if (profile && !view.drag?.profilesSkipped && this.display.profile) {
          regions.push({ positions: profile.fill.positions, indices: profile.fill.indices });
          continue;
        }
        if (id === "@origin") discs.push({ u: 0, v: 0, radiusPx: s.sketch.pointHaloRadiusPx, color: group.colour });
        else if (id === "@axisU" || id === "@axisV") {
          const L = this.axisReach;
          const r = ribbonOfPolyline(id === "@axisU" ? [[-L, 0], [L, 0]] : [[0, -L], [0, L]], false, half);
          if (r) ribbons.push(r);
        }
      }
      const rm = mergeMeshes(ribbons);
      group.ribbons.set(frame, rm.positions, rm.indices);
      const rg = mergeMeshes(regions);
      group.region.set(frame, rg.positions, rg.indices);
    }
    this.pointHalos.set(discs);
  }
}

/** The id a hit is highlighted by: the id of a point, curve or dimension, the key of a region, "@origin" and "@axisU/V". */
export function hitId(hit: SketchHit): string | null {
  switch (hit.kind) {
    case "point": case "line": case "circle": case "arc": case "ellipse": case "ellipseArc": case "spline": case "conic": case "text": case "dimension": return hit.id;
    case "region": return hit.key;
    case "origin": return "@origin";
    case "axis": return hit.axis === "u" ? "@axisU" : "@axisV";
  }
}

/**
 * The ids drawn in the hover look: the hovered element plus the related ones (what a hovered symbol refers to), each once and without
 * the selected ones, which keep the selection look (the hover never covers the selection).
 */
export function hoverGroupIds(hoverId: string | null, related: readonly string[], selection: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const id of hoverId === null ? related : [hoverId, ...related]) if (!selection.has(id) && !out.includes(id)) out.push(id);
  return out;
}

function hitKey(hit: SketchHit | null): string {
  return hit === null ? "" : `${hit.kind}:${hitId(hit)}`;
}

