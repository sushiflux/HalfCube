// User coordinate systems on the screen: the three.js side of coordinate-system-view.ts (what is drawn, in which colour and state is decided there; this
// file uploads it). Per look of a plane (rest, ask, hover, selected) there are its fill and two line layers (frame and corner brackets); per state of
// an axis or the origin there is one line layer with a colour per segment (the axes in X red, Y green, Z blue, the rhombus's outline), the fill of the
// rhombus, and a dotted layer that shows what lies inside a body faintly, like the display of the other construction geometry (three-construction.ts).
//
// The letters in their discs and the name tag are not drawn here: they are text, set over the view by CoordinateSystemLabels.tsx from the marks this view
// returns. The planes and axes are built when the items, the style or a state change, the rhombus (a size in pixels) also when the camera moves. Nothing
// is created before the first system appears. Both render backends take the same layers (LineLayer and FillMesh work on WebGPU and WebGL2).
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { datumCamera, datumFills, datumStateLook, datumStates, datumWidths, type DatumState } from "./construction.ts";
import type { CoordinateSystemPart } from "./construction-pick.ts";
import {
  buildSystemGlyphs,
  buildSystemPlanes,
  planeLookOf,
  planeLookValues,
  planeLooks,
  sameMarks,
  systemMarks,
  systemRestColour,
  systemStates,
  type ColouredSegments,
  type CoordinateSystemGroup,
  type PlaneLook,
  type SystemMark,
} from "./coordinate-system-view.ts";
import { distance } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import { FillMesh } from "./three-fill-mesh.ts";
import { LineLayer } from "./three-lines.ts";
import type { EntityRef } from "./types.ts";

/** Render orders as in three-construction.ts: the lines over the body edges, the faint inside part before them. */
const LINE_ORDER = 19;
const HIDDEN_ORDER = 1;

/** What one drawing of the coordinate systems needs from the view. */
export interface CoordinateSystemInput {
  groups: readonly CoordinateSystemGroup[];
  hover: EntityRef | null;
  selection: readonly EntityRef[];
  /** The steps of the systems the pointer reveals the planes of (nextReveal). */
  revealed: ReadonlySet<string>;
  /** A command asks for a plane (a sketch plane is being chosen, or a dialog accepts construction geometry). */
  asking: boolean;
  /** False: no plane is drawn (the active field cannot take one). */
  takesPlanes: boolean;
  style: ViewportStyle;
  view: ViewState;
  lens: Lens;
}

interface PlaneParts {
  fill: FillMesh;
  frame: LineLayer;
  brackets: LineLayer;
}

interface GlyphParts {
  rhombus: FillMesh;
  lines: LineLayer;
  inside: LineLayer;
}

const EMPTY = (): { positions: Float32Array; colors: Float32Array; distanceStart: Float32Array; distanceEnd: Float32Array } => ({
  positions: new Float32Array(0),
  colors: new Float32Array(0),
  distanceStart: new Float32Array(0),
  distanceEnd: new Float32Array(0),
});

const colourCache = new Map<string, THREE.Color>();
/** A CSS colour in the working space of the renderer (what a vertex colour is read as). */
function linear(css: string): THREE.Color {
  let c = colourCache.get(css);
  if (!c) {
    c = new THREE.Color(css);
    colourCache.set(css, c);
  }
  return c;
}

/** The geometry of a layer with a colour per segment (r g b at both ends) and, for the dotted layer, the dash phases (each segment starts its own pattern). */
function coloured(s: ColouredSegments, withDistances: boolean): { positions: Float32Array; colors: Float32Array; distanceStart?: Float32Array; distanceEnd?: Float32Array } {
  const n = s.colors.length;
  const positions = Float32Array.from(s.positions.slice(0, n * 6));
  const colors = new Float32Array(n * 6);
  s.colors.forEach((css, i) => {
    const c = linear(css);
    colors.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
  });
  if (!withDistances) return { positions, colors };
  const distanceStart = new Float32Array(n);
  const distanceEnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    distanceEnd[i] = Math.hypot(positions[o + 3]! - positions[o]!, positions[o + 4]! - positions[o + 1]!, positions[o + 5]! - positions[o + 2]!);
  }
  return { positions, colors, distanceStart, distanceEnd };
}

export class CoordinateSystemView {
  readonly group = new THREE.Group();
  private planes: Record<PlaneLook, PlaneParts> | null = null;
  private glyphs: Record<DatumState, GlyphParts> | null = null;
  private groups: readonly CoordinateSystemGroup[] | null = null;
  private style: ViewportStyle | null = null;
  private signature = "";
  private cameraKey = "";
  private marks: SystemMark[] = [];
  private reversedDepth = true;

  constructor() {
    this.group.visible = false;
  }

  private ensure(): { planes: Record<PlaneLook, PlaneParts>; glyphs: Record<DatumState, GlyphParts> } {
    if (this.planes && this.glyphs) return { planes: this.planes, glyphs: this.glyphs };
    const line = () => new LineLayer(EMPTY(), { renderOrder: LINE_ORDER, polygonOffset: true });
    const planes = Object.fromEntries(
      planeLooks.map((look) => {
        const parts: PlaneParts = { fill: new FillMesh(), frame: LineLayer.empty({ renderOrder: LINE_ORDER, polygonOffset: true }), brackets: LineLayer.empty({ renderOrder: LINE_ORDER, polygonOffset: true }) };
        this.group.add(parts.fill.mesh, parts.frame.group, parts.brackets.group);
        return [look, parts];
      }),
    ) as Record<PlaneLook, PlaneParts>;
    const glyphs = Object.fromEntries(
      datumStates.map((state) => {
        const parts: GlyphParts = { rhombus: new FillMesh(), lines: line(), inside: new LineLayer(EMPTY(), { renderOrder: HIDDEN_ORDER, behindSolids: true }) };
        this.group.add(parts.rhombus.mesh, parts.lines.group, parts.inside.group);
        return [state, parts];
      }),
    ) as Record<DatumState, GlyphParts>;
    this.planes = planes;
    this.glyphs = glyphs;
    this.applyDepth();
    return { planes, glyphs };
  }

  private applyDepth(): void {
    if (!this.planes || !this.glyphs) return;
    for (const p of Object.values(this.planes)) for (const l of [p.frame, p.brackets]) l.setReversedDepth(this.reversedDepth);
    for (const g of Object.values(this.glyphs)) for (const l of [g.lines, g.inside]) l.setReversedDepth(this.reversedDepth);
  }

  setReversedDepth(reversed: boolean): void {
    this.reversedDepth = reversed;
    this.applyDepth();
  }

  /** Forces everything to be built again at the next update (after a style change). */
  invalidate(): void {
    this.style = null;
  }

  /**
   * Brings the drawing up to date: cheap when nothing changed, the planes and axes again when the systems, the style, a state or a reveal changed, the
   * rhombus again also when the camera moved. Returns the marks for the labels over the view (the same array while they look the same).
   */
  update(input: CoordinateSystemInput): { marks: SystemMark[]; changed: boolean } {
    const { groups, style, view, lens } = input;
    if (groups.length === 0) {
      const had = this.marks.length > 0;
      if (this.groups !== null && this.groups.length > 0) this.clear();
      this.groups = groups;
      this.marks = [];
      return { marks: this.marks, changed: had };
    }
    const states = new Map(groups.map((g) => [g.step, systemStates(g.step, input.hover, input.selection)] as const));
    const looks = new Map(groups.map((g) => [g.step, (["xy", "xz", "yz"] as const).map((p) => (input.takesPlanes ? planeLookOf(states.get(g.step)!, p, input.revealed.has(g.step), input.asking) : null) ?? "-")] as const));
    const signature = groups.map((g) => `${g.step}=${Object.values(states.get(g.step)!).map((s) => s[0]).join("")}/${looks.get(g.step)!.map((l) => l[0]).join("")}`).join(";");
    const structural = groups !== this.groups || style !== this.style || signature !== this.signature;
    const cameraKey = `${view.target.join(",")}|${view.azimuth}|${view.elevation}|${view.roll ?? 0}|${view.distance}|${view.projection ?? ""}|${lens.width}|${lens.height}|${lens.fovY}`;
    if (!structural && cameraKey === this.cameraKey) {
      this.updateDashScale(view, lens);
      return { marks: this.marks, changed: false };
    }
    const parts = this.ensure();
    const cam = datumCamera(view, lens);
    const stateOf = (g: CoordinateSystemGroup, part: CoordinateSystemPart): DatumState => states.get(g.step)![part];
    if (structural) {
      const built = buildSystemPlanes(groups, (g, plane) => (input.takesPlanes ? planeLookOf(states.get(g.step)!, plane, input.revealed.has(g.step), input.asking) : null), style.datum.bracketShare);
      for (const look of planeLooks) {
        const p = parts.planes[look];
        p.fill.set(built[look].fill);
        p.frame.replaceGeometry({ positions: Float32Array.from(built[look].frame) });
        p.brackets.replaceGeometry({ positions: Float32Array.from(built[look].brackets) });
        const v = planeLookValues(style, look);
        p.fill.style(v.color, v.fill);
        p.frame.applyStyle({ color: v.color, width: v.frame, dash: style.lines.datum.dash });
        p.brackets.applyStyle({ color: v.color, width: v.brackets, dash: [] });
      }
    }
    const glyph = buildSystemGlyphs(groups, stateOf, cam, style);
    for (const state of datumStates) {
      const g = parts.glyphs[state];
      g.lines.replaceGeometry(coloured(glyph.lines[state], false));
      g.inside.replaceGeometry(coloured(glyph.lines[state], true));
      g.rhombus.set(glyph.rhombusFill[state]);
      if (structural) {
        const width = datumWidths(style, state).line;
        g.lines.applyStyle({ color: systemRestColour(style), width, dash: [] });
        g.inside.applyStyle({ color: systemRestColour(style), width, dash: style.datum.hiddenDash });
        g.inside.setOpacity(style.datum.hiddenOpacity);
        g.rhombus.style(state === "rest" ? systemRestColour(style) : datumStateLook(style, state).color, datumFills(style, state).point);
      }
    }
    const marks = systemMarks(groups, (g) => states.get(g.step)!, cam);
    const changed = !sameMarks(this.marks, marks);
    if (changed) this.marks = marks;
    this.groups = groups;
    this.style = style;
    this.signature = signature;
    this.cameraKey = cameraKey;
    this.group.visible = true;
    this.updateDashScale(view, lens);
    return { marks: this.marks, changed };
  }

  /** The faint dots keep their length in pixels at every zoom. */
  private updateDashScale(view: ViewState, lens: Lens): void {
    if (!this.glyphs) return;
    const eye = cameraBasis(view).eye;
    for (const state of datumStates) {
      const layer = this.glyphs[state].inside;
      const center = layer.center;
      layer.updateDashScale(pixelsPerWorldAt(view, lens, Math.max(1e-6, distance(eye, [center.x, center.y, center.z]))));
    }
  }

  private clear(): void {
    if (!this.planes || !this.glyphs) return;
    for (const p of Object.values(this.planes)) {
      p.fill.set([]);
      for (const l of [p.frame, p.brackets]) l.replaceGeometry({ positions: new Float32Array(0) });
    }
    for (const g of Object.values(this.glyphs)) {
      g.rhombus.set([]);
      g.lines.replaceGeometry({ positions: new Float32Array(0), colors: new Float32Array(0) });
      g.inside.replaceGeometry({ positions: new Float32Array(0), colors: new Float32Array(0), distanceStart: new Float32Array(0), distanceEnd: new Float32Array(0) });
    }
    this.group.visible = false;
    this.signature = "";
    this.cameraKey = "";
  }

  dispose(): void {
    if (this.planes) for (const p of Object.values(this.planes)) for (const o of [p.fill, p.frame, p.brackets]) o.dispose();
    if (this.glyphs) for (const g of Object.values(this.glyphs)) for (const o of [g.rhombus, g.lines, g.inside]) o.dispose();
    this.group.clear();
    this.planes = null;
    this.glyphs = null;
  }
}
