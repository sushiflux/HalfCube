// The 3D curves on the screen (curve3d steps): each curve as solid lines in the line type "curve3d" on a halo of the view colour, so
// it stays apart from the faces and edges it lies on. Hovered it takes the hover colour, selected the selection colour, both wider; only then a dot
// marks where it starts and an arrow at its end which way it runs (a closed curve has no end: the arrow stands just after the start). At rest it
// shows neither, so a model with many curves stays quiet.
//
// What is drawn where is decided by curveDrawing (pure, tested in Node); this file only uploads it. The lines are built when the items, the style
// or a state change; the dot and the arrow (sizes in pixels) also when the camera moves while one is shown.
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { datumStateOf, datumStates, type DatumState } from "./construction.ts";
import type { ConstructionCurveItem } from "./construction-pick.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import { CURVE_DEPTH_SLOT } from "./depth.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { FillMesh } from "./three-fill-mesh.ts";
import { xyzFrom, type XyzArray } from "./render-origin.ts";
import { LineLayer } from "./three-lines.ts";
import type { EntityRef } from "./types.ts";

/** Render orders: the halo first, the curve over it (both with the construction lines), the marks on top of the curve. */
const HALO_ORDER = 18.5;
const LINE_ORDER = 19;
const MARK_ORDER = 19.5;

/** How much wider a hovered or selected curve is than at rest (2.6 px at rest, 3.8 px marked), and how far the halo reaches beyond the line on each side (CSS px). */
export const CURVE_MARKED_WIDTH_FACTOR = 3.8 / 2.6;
export const CURVE_HALO_PX = 1.2;
/** The start dot (radius) and the arrow (length, half width) in CSS px. */
export const CURVE_DOT_RADIUS_PX = 3.4;
export const CURVE_ARROW_LENGTH_PX = 11;
export const CURVE_ARROW_HALF_WIDTH_PX = 4.2;

/** The segments of every curve, by the state it is drawn in. */
export function curveSegments(items: readonly ConstructionCurveItem[], stateOf: (stepId: string) => DatumState): Record<DatumState, number[]> {
  const out: Record<DatumState, number[]> = { rest: [], hover: [], selected: [] };
  for (const item of items) {
    const target = out[stateOf(item.stepId)];
    for (const line of item.polylines) for (let i = 0; i + 1 < line.length; i += 1) target.push(...line[i]!, ...line[i + 1]!);
  }
  return out;
}

/** The segments of a state as the buffer a line layer takes: float32 near the origin, float64 where float32 would round the coordinates (render-origin.ts). */
export function curveBuffer(segments: readonly number[]): XyzArray {
  return xyzFrom(segments);
}

/** The start of a curve and the direction it leaves there, and the end and the direction it arrives there (null for a curve without length). */
export function curveEnds(item: ConstructionCurveItem): { start: Vec3; startDir: Vec3; end: Vec3; endDir: Vec3 } | null {
  const first = item.polylines.find((l) => l.length >= 2);
  const last = [...item.polylines].reverse().find((l) => l.length >= 2);
  if (!first || !last) return null;
  const startDir = normalize(sub(first[1]!, first[0]!));
  const endDir = normalize(sub(last[last.length - 1]!, last[last.length - 2]!));
  if (length(startDir) === 0 || length(endDir) === 0) return null;
  return { start: first[0]!, startDir, end: last[last.length - 1]!, endDir };
}

/** What the camera gives the marks: the eye, its view direction and how many pixels one mm is at a point. */
export interface MarkCamera {
  forward: Vec3;
  pixelsPerMmAt: (p: Vec3) => number;
}

/**
 * The triangles of the start dot and the arrow of a marked curve, facing the camera: a disc of CURVE_DOT_RADIUS_PX at the start, an arrow head of
 * CURVE_ARROW_LENGTH_PX at the end pointing along the curve (for a closed curve a short way after the start, pointing on).
 */
export function curveMarks(item: ConstructionCurveItem, cam: MarkCamera): number[] {
  const ends = curveEnds(item);
  if (!ends) return [];
  const out: number[] = [];
  // The dot: a fan of 16 triangles in the plane facing the camera.
  const mmStart = 1 / Math.max(1e-9, cam.pixelsPerMmAt(ends.start));
  const helper: Vec3 = Math.abs(cam.forward[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = normalize(cross(cam.forward, helper));
  const v = normalize(cross(cam.forward, u));
  const r = CURVE_DOT_RADIUS_PX * mmStart;
  for (let k = 0; k < 16; k += 1) {
    const a0 = (k / 16) * 2 * Math.PI;
    const a1 = ((k + 1) / 16) * 2 * Math.PI;
    out.push(...ends.start, ...add(ends.start, add(scale(u, r * Math.cos(a0)), scale(v, r * Math.sin(a0)))), ...add(ends.start, add(scale(u, r * Math.cos(a1)), scale(v, r * Math.sin(a1)))));
  }
  // The arrow: its tip on the end (or a little after the start of a closed curve), its base back along the curve, its width across it on the screen.
  const tipAt = item.closed ? add(ends.start, scale(ends.startDir, (CURVE_DOT_RADIUS_PX + CURVE_ARROW_LENGTH_PX + 4) * mmStart)) : ends.end;
  const dir = item.closed ? ends.startDir : ends.endDir;
  const mm = 1 / Math.max(1e-9, cam.pixelsPerMmAt(tipAt));
  let side = cross(dir, cam.forward);
  if (length(side) < 1e-9) side = u;
  side = normalize(side);
  const base = sub(tipAt, scale(dir, CURVE_ARROW_LENGTH_PX * mm));
  out.push(...tipAt, ...add(base, scale(side, CURVE_ARROW_HALF_WIDTH_PX * mm)), ...sub(base, scale(side, CURVE_ARROW_HALF_WIDTH_PX * mm)));
  return out;
}

/** The colour and width (CSS px) of a curve in a state. */
export function curveLook(style: ViewportStyle, state: DatumState): { color: string; width: number } {
  const base = style.lines.curve3d;
  if (state === "rest") return { color: base.color, width: base.width };
  return { color: (state === "hover" ? style.lines.hover : style.lines.selection).color, width: base.width * CURVE_MARKED_WIDTH_FACTOR };
}

interface StateParts {
  halo: LineLayer;
  line: LineLayer;
  marks: FillMesh;
}

/** What one drawing of the curves needs from the view. */
export interface CurveInput {
  items: readonly ConstructionCurveItem[];
  hover: EntityRef | null;
  selection: readonly EntityRef[];
  style: ViewportStyle;
  view: ViewState;
  lens: Lens;
}

export class CurveView {
  readonly group = new THREE.Group();
  private parts: Record<DatumState, StateParts> | null = null;
  private items: readonly ConstructionCurveItem[] | null = null;
  private style: ViewportStyle | null = null;
  private signature = "";
  private cameraKey = "";
  private reversedDepth = true;

  constructor() {
    this.group.visible = false;
  }

  private ensure(): Record<DatumState, StateParts> {
    if (this.parts) return this.parts;
    const make = (): StateParts => {
      const parts: StateParts = {
        // Pulled towards the eye (CURVE_DEPTH_SLOT): the curve lies on faces, and the face that rises from it must not cover half the line.
        halo: LineLayer.empty({ renderOrder: HALO_ORDER, polygonOffset: true, depthSlot: CURVE_DEPTH_SLOT }),
        line: LineLayer.empty({ renderOrder: LINE_ORDER, polygonOffset: true, depthSlot: CURVE_DEPTH_SLOT }),
        marks: new FillMesh(),
      };
      parts.marks.mesh.renderOrder = MARK_ORDER;
      setDepthSlot(parts.marks.mesh.material as THREE.MeshBasicNodeMaterial, CURVE_DEPTH_SLOT, this.reversedDepth);
      parts.halo.setReversedDepth(this.reversedDepth);
      parts.line.setReversedDepth(this.reversedDepth);
      this.group.add(parts.halo.group, parts.line.group, parts.marks.mesh);
      return parts;
    };
    this.parts = { rest: make(), hover: make(), selected: make() };
    return this.parts;
  }

  setReversedDepth(reversed: boolean): void {
    this.reversedDepth = reversed;
    if (!this.parts) return;
    for (const p of Object.values(this.parts)) {
      p.halo.setReversedDepth(reversed);
      p.line.setReversedDepth(reversed);
      setDepthSlot(p.marks.mesh.material as THREE.MeshBasicNodeMaterial, CURVE_DEPTH_SLOT, reversed);
    }
  }

  invalidate(): void {
    this.style = null;
  }

  /** Brings the drawing up to date; cheap when nothing changed. Returns true when something was uploaded. */
  update(input: CurveInput): boolean {
    const { items, style, view, lens } = input;
    if (items.length === 0) {
      if (this.items !== null && this.items.length > 0) this.clear();
      this.items = items;
      return false;
    }
    const states = items.map((i) => datumStateOf(i.stepId, input.hover, input.selection));
    const signature = states.map((s) => s[0]).join("");
    const structural = items !== this.items || style !== this.style || signature !== this.signature;
    const marked = states.some((s) => s !== "rest");
    const cameraKey = marked ? `${view.target.join(",")}|${view.azimuth}|${view.elevation}|${view.roll ?? 0}|${view.distance}|${view.projection ?? ""}|${lens.width}|${lens.height}|${lens.fovY}` : "";
    if (!structural && cameraKey === this.cameraKey) return false;
    const parts = this.ensure();
    const stateAt = new Map(items.map((i, k) => [i.stepId, states[k]!] as const));
    const stateOf = (id: string): DatumState => stateAt.get(id) ?? "rest";
    if (structural) {
      const segments = curveSegments(items, stateOf);
      for (const state of datumStates) {
        const p = parts[state];
        // The numbers are the engine's doubles; the layers get them as they are (float64 far from the origin) and anchor them near the curve
        // themselves, so a curve a long way out does not wobble.
        p.halo.replaceGeometry({ positions: curveBuffer(segments[state]) });
        p.line.replaceGeometry({ positions: curveBuffer(segments[state]) });
        const look = curveLook(style, state);
        p.halo.applyStyle({ color: style.background, width: look.width + 2 * CURVE_HALO_PX, dash: [] });
        p.line.applyStyle({ color: look.color, width: look.width, dash: [] });
        p.marks.style(look.color, 1);
      }
    }
    const basis = cameraBasis(view);
    const cam: MarkCamera = { forward: basis.forward, pixelsPerMmAt: (q) => pixelsPerWorldAt(view, lens, Math.max(1e-6, dot(sub(q, basis.eye), basis.forward))) };
    const marks: Record<DatumState, number[]> = { rest: [], hover: [], selected: [] };
    for (const item of items) {
      const state = stateOf(item.stepId);
      if (state !== "rest") marks[state].push(...curveMarks(item, cam));
    }
    for (const state of datumStates) parts[state].marks.set(marks[state]);
    this.items = items;
    this.style = style;
    this.signature = signature;
    this.cameraKey = cameraKey;
    this.group.visible = true;
    return true;
  }

  private clear(): void {
    if (!this.parts) return;
    for (const p of Object.values(this.parts)) {
      p.halo.replaceGeometry({ positions: new Float32Array(0) });
      p.line.replaceGeometry({ positions: new Float32Array(0) });
      p.marks.set([]);
    }
    this.group.visible = false;
    this.signature = "";
    this.cameraKey = "";
  }

  dispose(): void {
    if (!this.parts) return;
    for (const p of Object.values(this.parts)) {
      p.halo.dispose();
      p.line.dispose();
      p.marks.dispose();
    }
    this.group.clear();
    this.parts = null;
  }
}
