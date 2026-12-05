// Construction planes, axes and points on the screen: the three.js side of construction.ts. Per state (rest, hover, selected) there are the fills
// of the planes and of the points' rhombi, three line layers (the frames of planes, their corner brackets, every other line) and one dashed layer
// that shows the part of an axis or a point inside a body faintly dotted. What is in each is decided by construction.ts; this file only uploads it.
//
// The planes are built when the items, the style or a state change; the axes and points (ticks and rhombi have a size in pixels) also when the
// camera moves. Nothing is created before the first item appears.
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { buildGlyphDrawing, buildPlaneDrawing, datumCamera, datumFills, datumStateLook, datumStateOf, datumStates, datumWidths, hasGlyphs, type DatumState } from "./construction.ts";
import type { ConstructionPickable } from "./construction-pick.ts";
import { distance } from "./math.ts";
import { rebase } from "./render-origin.ts";
import type { ViewportStyle } from "./style.ts";
import type { EntityRef } from "./types.ts";
import { LineLayer } from "./three-lines.ts";

/** Render orders: the fills lie with the origin planes (below the translucent bodies), the lines over the body edges, the faint inside part before them. */
const FILL_ORDER = 1.2;
const LINE_ORDER = 19;
const HIDDEN_ORDER = 1;

/** A flat fill: triangles in one colour and opacity. */
class FillMesh {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private geometry = new THREE.BufferGeometry();

  constructor() {
    this.material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.renderOrder = FILL_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Replaces the triangles (xyz per corner, world mm); an empty list hides the mesh. */
  set(triangles: readonly number[]): void {
    this.geometry.dispose();
    this.geometry = new THREE.BufferGeometry();
    this.mesh.visible = triangles.length >= 9;
    this.mesh.geometry = this.geometry;
    if (triangles.length < 9) return;
    // Stored relative to an anchor near the triangles, so the view can draw them camera-relative without jitter far from the origin.
    const r = rebase(Float32Array.from(triangles));
    this.mesh.position.set(r.anchor[0], r.anchor[1], r.anchor[2]);
    this.geometry.setAttribute("position", new THREE.BufferAttribute(r.positions, 3));
  }

  style(color: string, opacity: number): void {
    this.material.color.set(color);
    this.material.opacity = opacity;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Segments with dash phases for the faint inside part (each segment starts its own pattern): the distances are the segment lengths in mm. */
function withDistances(positions: readonly number[]): { positions: Float32Array; distanceStart: Float32Array; distanceEnd: Float32Array } {
  const n = Math.floor(positions.length / 6);
  const distanceStart = new Float32Array(n);
  const distanceEnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    distanceEnd[i] = Math.hypot(positions[o + 3]! - positions[o]!, positions[o + 4]! - positions[o + 1]!, positions[o + 5]! - positions[o + 2]!);
  }
  return { positions: Float32Array.from(positions.slice(0, n * 6)), distanceStart, distanceEnd };
}

interface StateParts {
  planeFill: FillMesh;
  pointFill: FillMesh;
  frame: LineLayer;
  brackets: LineLayer;
  lines: LineLayer;
  inside: LineLayer;
}

/** What one drawing of the construction geometry needs from the view. */
export interface ConstructionInput {
  items: readonly ConstructionPickable[];
  hover: EntityRef | null;
  selection: readonly EntityRef[];
  style: ViewportStyle;
  view: ViewState;
  lens: Lens;
}

export class ConstructionView {
  readonly group = new THREE.Group();
  private parts: Record<DatumState, StateParts> | null = null;
  private items: readonly ConstructionPickable[] | null = null;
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
      const line = () => LineLayer.empty({ renderOrder: LINE_ORDER, polygonOffset: true });
      const parts: StateParts = {
        planeFill: new FillMesh(),
        pointFill: new FillMesh(),
        frame: line(),
        brackets: line(),
        lines: line(),
        inside: LineLayer.empty({ renderOrder: HIDDEN_ORDER, behindSolids: true }, true),
      };
      this.group.add(parts.planeFill.mesh, parts.pointFill.mesh, parts.frame.group, parts.brackets.group, parts.lines.group, parts.inside.group);
      return parts;
    };
    this.parts = { rest: make(), hover: make(), selected: make() };
    for (const state of datumStates) {
      for (const layer of [this.parts[state].frame, this.parts[state].brackets, this.parts[state].lines, this.parts[state].inside]) layer.setReversedDepth(this.reversedDepth);
    }
    return this.parts;
  }

  setReversedDepth(reversed: boolean): void {
    this.reversedDepth = reversed;
    if (!this.parts) return;
    for (const p of Object.values(this.parts)) for (const layer of [p.frame, p.brackets, p.lines, p.inside]) layer.setReversedDepth(reversed);
  }

  /** Forces everything to be built again at the next update (after a style change). */
  invalidate(): void {
    this.style = null;
  }

  /**
   * Brings the drawing up to date: cheap when nothing changed (a comparison of the inputs), the planes again when the items, the style or a state
   * changed, the axes and points again also when the camera moved. Returns true when something was uploaded.
   */
  update(input: ConstructionInput): boolean {
    const { items, style, view, lens } = input;
    if (items.length === 0) {
      if (this.items !== null && this.items.length > 0) this.clear();
      this.items = items;
      return false;
    }
    const states = items.map((i) => datumStateOf(i.stepId, input.hover, input.selection));
    const signature = states.map((s) => s[0]).join("");
    const structural = items !== this.items || style !== this.style || signature !== this.signature;
    const glyphs = hasGlyphs(items);
    const cameraKey = glyphs ? `${view.target.join(",")}|${view.azimuth}|${view.elevation}|${view.roll ?? 0}|${view.distance}|${view.projection ?? ""}|${lens.width}|${lens.height}|${lens.fovY}` : "";
    if (!structural && cameraKey === this.cameraKey) {
      this.updateDashScale(view, lens);
      return false;
    }
    const parts = this.ensure();
    const stateAt = new Map(items.map((i, k) => [i.stepId, states[k]!] as const));
    const stateOf = (id: string): DatumState => stateAt.get(id) ?? "rest";
    if (structural) {
      const planes = buildPlaneDrawing(items, stateOf, style.datum.bracketShare);
      for (const state of datumStates) {
        const p = parts[state];
        p.planeFill.set(planes[state].fill);
        p.frame.replaceGeometry({ positions: Float32Array.from(planes[state].frame) });
        p.brackets.replaceGeometry({ positions: Float32Array.from(planes[state].brackets) });
        this.applyStyle(state, p, style);
      }
    }
    const glyph = buildGlyphDrawing(items, stateOf, datumCamera(view, lens), style);
    for (const state of datumStates) {
      const p = parts[state];
      p.lines.replaceGeometry({ positions: Float32Array.from(glyph[state].lines) });
      p.inside.replaceGeometry(withDistances(glyph[state].lines));
      p.pointFill.set(glyph[state].pointFill);
      if (structural) this.applyStyle(state, p, style);
    }
    this.items = items;
    this.style = style;
    this.signature = signature;
    this.cameraKey = cameraKey;
    this.group.visible = true;
    this.updateDashScale(view, lens);
    return true;
  }

  /** The colours, widths and fills of one state. */
  private applyStyle(state: DatumState, p: StateParts, style: ViewportStyle): void {
    const look = datumStateLook(style, state);
    const widths = datumWidths(style, state);
    const fills = datumFills(style, state);
    const base = style.lines.datum;
    p.frame.applyStyle({ color: look.color, width: widths.frame, dash: base.dash });
    p.brackets.applyStyle({ color: look.color, width: widths.brackets, dash: [] });
    p.lines.applyStyle({ color: look.color, width: widths.line, dash: [] });
    p.inside.applyStyle({ color: look.color, width: widths.line, dash: style.datum.hiddenDash });
    p.inside.setOpacity(style.datum.hiddenOpacity);
    p.planeFill.style(look.color, fills.plane);
    p.pointFill.style(look.color, fills.point);
  }

  /** The faint dots keep their length in pixels at every zoom. */
  private updateDashScale(view: ViewState, lens: Lens): void {
    if (!this.parts) return;
    for (const state of datumStates) {
      const layer = this.parts[state].inside;
      const center = layer.center;
      const eye = cameraBasis(view).eye;
      const depth = distance(eye, [center.x, center.y, center.z]);
      layer.updateDashScale(pixelsPerWorldAt(view, lens, Math.max(1e-6, depth)));
    }
  }

  private clear(): void {
    if (!this.parts) return;
    for (const p of Object.values(this.parts)) {
      p.planeFill.set([]);
      p.pointFill.set([]);
      for (const layer of [p.frame, p.brackets, p.lines, p.inside]) layer.replaceGeometry({ positions: new Float32Array(0) });
    }
    this.group.visible = false;
    this.signature = "";
    this.cameraKey = "";
  }

  dispose(): void {
    if (!this.parts) return;
    for (const p of Object.values(this.parts)) {
      p.planeFill.dispose();
      p.pointFill.dispose();
      for (const layer of [p.frame, p.brackets, p.lines, p.inside]) layer.dispose();
    }
    this.group.clear();
    this.parts = null;
  }
}

