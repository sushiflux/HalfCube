// The section on three.js. The GPU hides one side of the plane with a clipping plane on everything that belongs to a body (clipPlaneFor below, set on one clipping
// group); what closes the cut of a body (CapView) and the frame with its arrow (SectionHandleView) are made here. The outline and its area come from
// section-clip.ts and section-cap.ts: they are worked out again for every place of the plane, nothing is asked of the engine for the picture.
//
// A closed cut is unlit and carries a hatching at 45 degrees in the plane. The lines keep about the same distance on the screen: their spacing in mm is a
// power of two, and shortly before it changes the lines of the next finer spacing fade in between, so zooming never makes them jump.
import * as THREE from "three/webgpu";
import { abs, clamp, float, fract, fwidth, materialReference, max, mix, output, positionGeometry, vec4 } from "three/tsl";
import { plainMaterial } from "./analysis-part.ts";
import { FACE_OFFSET_FACTOR, FACE_OFFSET_UNITS } from "./depth.ts";
import { cameraBasis, type Lens, type ViewState } from "./camera.ts";
import { dot, type Vec3 } from "./math.ts";
import { outlineSegments, type CutPlane, type Outline } from "./section-clip.ts";
import { sectionArrow, sectionFrame, sectionHandleValid, type SectionHandle } from "./section-handle.ts";
import type { LineStyle, ViewportStyle } from "./style.ts";
import { axisDirections } from "./axis-style.ts";
import { blend, linearAlpha } from "./sketch/band-colour.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { LineLayer } from "./three-lines.ts";
import { REFLECT_PROPERTY } from "./three-quality.ts";

/** The clipping plane lies this share of the view distance on the shown side of the section: rounding on the GPU must not let a face that lies on the plane flicker through. The closed cut covers the slit, far below a pixel. */
const CLIP_MARGIN_SHARE = 4e-6;

/** Puts a section into a clipping plane of three.js, relative to the eye (the world is drawn around it), in 64-bit arithmetic. */
export function clipPlaneFor(target: THREE.Plane, plane: CutPlane, eye: Vec3, viewDistance: number, tolerance: number): void {
  const [nx, ny, nz] = plane.normal;
  target.normal.set(-nx, -ny, -nz);
  target.constant = (plane.point[0] - eye[0]) * nx + (plane.point[1] - eye[1]) * ny + (plane.point[2] - eye[2]) * nz - viewDistance * CLIP_MARGIN_SHARE - tolerance;
}

// --- the closed cut -----------------------------------------------------------------------------------------------------------

/** The spacing of the hatching on the screen stays between this many CSS pixels and twice as many. */
const HATCH_MIN_PX = 10;
const HATCH_LINE_PX = 1.5;

/** The spacing (mm) for this many pixels per mm, and how strongly the lines of half the spacing show already (0..1). */
export function hatchSpacing(pxPerMm: number): { spacing: number; finer: number } {
  const spacing = 2 ** Math.ceil(Math.log2(HATCH_MIN_PX / pxPerMm));
  const t = Math.min(1, Math.max(0, ((spacing * pxPerMm) / HATCH_MIN_PX - 1.6) / 0.4));
  return { spacing, finer: t * t * (3 - 2 * t) };
}

/** What the hatching shader reads from the material being drawn (not from uniform nodes: three.js shares one program between materials that look the same). */
interface HatchValues {
  hcHatchColor: THREE.Color;
  /** 1 or -1: which of the two diagonals. */
  hcHatchTurn: number;
  /** The place of the mesh's own origin across the lines, mm, within two spacings. */
  hcHatchShift: number;
  hcHatchSpacing: number;
  hcHatchFiner: number;
  /** Half the width of a line, mm. */
  hcHatchHalf: number;
}

type CapMaterial = THREE.MeshBasicNodeMaterial & HatchValues;
type FloatNode = THREE.Node<"float">;

function makeCapMaterial(): CapMaterial {
  const material = plainMaterial({ polygonOffset: true, polygonOffsetFactor: FACE_OFFSET_FACTOR, polygonOffsetUnits: FACE_OFFSET_UNITS }) as CapMaterial;
  const values: HatchValues = { hcHatchColor: new THREE.Color(), hcHatchTurn: 1, hcHatchShift: 0, hcHatchSpacing: 1, hcHatchFiner: 0, hcHatchHalf: 0.1 };
  Object.assign(material, values, { [REFLECT_PROPERTY]: 0 });
  const value = (name: keyof HatchValues) => materialReference(name, "float") as unknown as FloatNode;
  // The way across the lines of the first diagonal (mm) at this point of the plane.
  const across = positionGeometry.x.add(positionGeometry.y.mul(value("hcHatchTurn"))).mul(Math.SQRT1_2).add(value("hcHatchShift")) as FloatNode;
  const pixel = max(fwidth(across), float(1e-9)) as FloatNode;
  const line = (shift: number): FloatNode => {
    const spacing = value("hcHatchSpacing");
    const distance = abs(fract(across.div(spacing).add(shift)).sub(0.5)).mul(spacing);
    return clamp(value("hcHatchHalf").sub(distance).div(pixel).add(0.5), 0, 1);
  };
  // The lines stand at whole spacings, the finer ones half way between: halving the spacing makes both of them the lines at whole ones.
  const strength = max(line(0.5), line(0).mul(value("hcHatchFiner")));
  // On the finished colour, not as the colour node: the shadow pass takes over the colour node of a material, but none of the values read here.
  material.outputNode = vec4(mix(output.rgb, materialReference("hcHatchColor", "color") as unknown as THREE.Node<"vec3">, strength), output.a);
  return material;
}

/** The closed cut of one body: the hatched face and the line around it, with the extra passes the see-through look needs. */
export class CapView {
  readonly group = new THREE.Group();
  readonly material = makeCapMaterial();
  readonly mesh: THREE.Mesh;
  /** How the material is set up now; the view keeps it the same as the body's. */
  mode: "opaque" | "translucent" | "ghost" = "opaque";
  /** Marks of the selection lying on the cut. */
  private readonly marks = new Set<THREE.Mesh>();
  /** The line around the cut, and the part of it behind a face. Nothing closes the cut where the section is shown open: the line stays. */
  private readonly edge: LineLayer;
  private readonly hiddenEdge: LineLayer;
  private readonly geometry = new THREE.BufferGeometry();
  private ghost: { depth: THREE.Mesh; reset: THREE.Mesh } | null = null;
  private outline: Outline | null = null;
  private hiddenFor: Outline | null = null;
  private showsHidden = false;

  constructor(orders: { edge: number; hidden: number }) {
    this.edge = LineLayer.empty({ renderOrder: orders.edge }, true);
    this.hiddenEdge = LineLayer.empty({ renderOrder: orders.hidden, behindSolids: true }, true);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    // The box would have to follow every place of the plane; one flat face per body is cheaper to draw than to leave out.
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh, this.edge.group, this.hiddenEdge.group);
  }

  /** The cut that is drawn; null while the plane misses the body. */
  get shape(): Outline | null {
    return this.outline;
  }

  get triangles(): number {
    return (this.outline?.fill.length ?? 0) / 6;
  }

  get segments(): number {
    return (this.outline?.pieces.length ?? 0) / 4;
  }

  get filled(): boolean {
    return this.triangles > 0;
  }

  /** The cut at another place (null: the plane misses the body). The buffers are used again as long as they are large enough. */
  set(outline: Outline | null): void {
    this.outline = outline;
    this.group.visible = outline !== null;
    if (!outline) return;
    const count = outline.fill.length / 2;
    const position = this.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!position || position.count < count) {
      const room = Math.max(96, Math.ceil(count * 1.5));
      const normals = new Float32Array(room * 3);
      for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
      this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(room * 3), 3));
      this.geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    }
    const target = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const p = target.array as Float32Array;
    for (let i = 0; i < count; i++) {
      p[i * 3] = outline.fill[i * 2]!;
      p[i * 3 + 1] = outline.fill[i * 2 + 1]!;
    }
    target.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
    for (const m of this.marks) m.visible = count > 0;
    const { u, v, anchor } = outline;
    const n = new THREE.Vector3(...u).cross(new THREE.Vector3(...v));
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), n));
    for (const m of this.faces()) {
      m.position.set(...anchor);
      m.quaternion.copy(turn);
    }
    const segments = outlineSegments(outline);
    this.edge.replaceGeometry(segments);
    if (this.showsHidden) this.fillHidden(segments);
  }

  private fillHidden(segments = this.outline && outlineSegments(this.outline)): void {
    if (!segments || this.hiddenFor === this.outline) return;
    this.hiddenFor = this.outline;
    this.hiddenEdge.replaceGeometry(segments);
  }

  private faces(): THREE.Mesh[] {
    return [this.mesh, ...(this.ghost ? [this.ghost.depth, this.ghost.reset] : []), ...this.marks];
  }

  /** Draws the cut once more in the material of a mark of the selection; it follows the plane until it is disposed of. */
  mark(material: THREE.Material, renderOrder: number): { dispose(): void } {
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    mesh.position.copy(this.mesh.position);
    mesh.quaternion.copy(this.mesh.quaternion);
    mesh.visible = this.filled;
    this.marks.add(mesh);
    this.group.add(mesh);
    return {
      dispose: () => {
        this.marks.delete(mesh);
        mesh.removeFromParent();
      },
    };
  }

  /** The two extra passes of the see-through look (three-viewport.ts, syncGhostPasses), made when they are first needed. */
  showGhost(on: boolean, make: (geometry: THREE.BufferGeometry) => { depth: THREE.Mesh; reset: THREE.Mesh }): void {
    if (on && !this.ghost) {
      this.ghost = make(this.geometry);
      for (const pass of [this.ghost.depth, this.ghost.reset]) {
        pass.frustumCulled = false;
        pass.position.copy(this.mesh.position);
        pass.quaternion.copy(this.mesh.quaternion);
        this.group.add(pass);
      }
    }
    if (this.ghost) this.ghost.depth.visible = this.ghost.reset.visible = on && this.filled;
  }

  /** Which part of the line shows: the visible one always, the one behind a face where the display style draws hidden edges. */
  showHiddenEdge(on: boolean): void {
    this.showsHidden = on;
    this.hiddenEdge.visible = on;
    if (on) this.fillHidden();
  }

  /** The line writes depth on a translucent body, like its other edges (LineLayer.setWritesDepth). */
  setWritesDepth(on: boolean): void {
    this.edge.setWritesDepth(on);
  }

  /**
   * `index`: the place of the body in the list. Two tints take turns; from the third body on the hatching runs along the other diagonal, so four neighbours
   * differ. `fade`: how much of the colour of the view lies over the cut, as over the faces of a body that is faded.
   */
  applyStyle(style: ViewportStyle, index: number, reversedDepth: boolean, depthSlot: number, fade = 0): void {
    const { caps, edge } = style.analysis.section;
    const look = caps[index % caps.length]!;
    this.material.color.set(blend(style.background, look.fill, fade));
    this.material.hcHatchColor.set(blend(style.background, look.hatch, fade));
    this.material.hcHatchTurn = Math.floor(index / caps.length) % 2 === 0 ? 1 : -1;
    setDepthSlot(this.material, depthSlot, reversedDepth);
    this.edge.applyStyle(edge);
    this.hiddenEdge.applyStyle(style.lines.hiddenEdge);
  }

  /** Before every frame: the hatching and the dashes for this zoom. */
  updateFrame(pxPerMm: number): void {
    const o = this.outline;
    if (!o) return;
    const { spacing, finer } = hatchSpacing(pxPerMm);
    const m = this.material;
    m.hcHatchSpacing = spacing;
    m.hcHatchFiner = finer;
    m.hcHatchHalf = HATCH_LINE_PX / 2 / pxPerMm;
    // All bodies share one pattern in the plane: the place of this mesh in it, short enough for the precision of the GPU.
    const across = (dot(o.anchor, o.u) + m.hcHatchTurn * dot(o.anchor, o.v)) * Math.SQRT1_2;
    m.hcHatchShift = across - Math.floor(across / spacing) * spacing;
    this.hiddenEdge.updateDashScale(pxPerMm);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.edge.dispose();
    this.hiddenEdge.dispose();
  }
}

// --- the frame and the arrow --------------------------------------------------------------------------------------------------

const FILL_ORDER = 36;
const FRAME_ORDER = 37;
const RIM_ORDER = 42;
const ARROW_ORDER = 43;
/** The rim in the colour of the view on each side of the arrow, CSS px. */
const RIM_PX = 1.5;
const AXIS_KINDS = ["axisX", "axisY", "axisZ"] as const;

/** The plane of the selected section: a frame with a light fill, hidden by the bodies in front of it, and the arrow that moves it, on top of everything. */
export class SectionHandleView {
  readonly group = new THREE.Group();
  private readonly fillMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  private readonly fill = new THREE.Mesh(new THREE.BufferGeometry(), this.fillMaterial);
  private readonly frame = LineLayer.empty({ renderOrder: FRAME_ORDER });
  private readonly arrow = LineLayer.empty({ renderOrder: ARROW_ORDER, onTop: true });
  private readonly rim = LineLayer.empty({ renderOrder: RIM_ORDER, onTop: true });
  private handle: SectionHandle | null = null;
  private hovered = false;
  private style: ViewportStyle | null = null;
  private drawn = "";

  constructor() {
    this.fill.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(12), 3));
    this.fill.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.fill.frustumCulled = false;
    this.fill.renderOrder = FILL_ORDER;
    this.group.add(this.fill, this.frame.group, this.rim.group, this.arrow.group);
    this.group.visible = false;
  }

  get current(): SectionHandle | null {
    return this.handle;
  }

  get isHovered(): boolean {
    return this.hovered;
  }

  setStyle(style: ViewportStyle): void {
    this.style = style;
    this.applyLook();
  }

  setHandle(handle: SectionHandle | null): void {
    this.handle = handle && sectionHandleValid(handle) ? handle : null;
    this.group.visible = this.handle !== null;
    if (!this.handle) return;
    const corners = sectionFrame(this.handle);
    // Relative to the first corner, which goes into the position: exact at any distance from the origin.
    const [ox, oy, oz] = corners[0]!;
    const position = this.fill.geometry.getAttribute("position") as THREE.BufferAttribute;
    corners.forEach((c, i) => position.setXYZ(i, c[0] - ox, c[1] - oy, c[2] - oz));
    position.needsUpdate = true;
    this.fill.position.set(ox, oy, oz);
    this.frame.replaceGeometry({ positions: Float32Array.from(corners.flatMap((c, i) => [...c, ...corners[(i + 1) % 4]!])) });
    this.applyLook();
  }

  setHovered(hovered: boolean): void {
    if (this.hovered === hovered) return;
    this.hovered = hovered;
    this.applyLook();
  }

  /** The colour of the axis the plane moves along; the colour of the handles for any other direction. */
  private arrowColour(s: ViewportStyle): string {
    const n = this.handle?.normal;
    const axis = n ? axisDirections.findIndex((d) => Math.abs(dot(d, n)) > 1 - 1e-9) : -1;
    return axis >= 0 ? s.lines[AXIS_KINDS[axis as 0 | 1 | 2]].color : s.handle.color;
  }

  private applyLook(): void {
    const s = this.style;
    if (!s) return;
    const look = s.analysis.section;
    const frame: LineStyle = this.hovered ? look.frameHover : look.frame;
    const width = this.hovered ? look.arrowHoverWidth : look.arrowWidth;
    this.frame.applyStyle(frame);
    this.fillMaterial.color.set(frame.color);
    this.fillMaterial.opacity = linearAlpha(frame.color, s.background, look.planeOpacity);
    this.arrow.applyStyle({ color: this.hovered ? s.lines.hover.color : this.arrowColour(s), width, dash: [] });
    this.rim.applyStyle({ color: s.background, width: width + 2 * RIM_PX, dash: [] });
    this.drawn = "";
  }

  /** Before every frame: the arrow keeps its size on the screen. Only uploaded when the camera or the plane moved. */
  update(view: ViewState, lens: Lens): void {
    const h = this.handle;
    if (!h) return;
    const key = [...view.target, view.azimuth, view.elevation, view.roll ?? 0, view.distance, view.projection ?? "", lens.width, lens.height, lens.fovY, ...h.point, ...h.normal, h.offset, this.hovered].join("|");
    if (key === this.drawn) return;
    this.drawn = key;
    const a = sectionArrow(view, lens, h, this.hovered ? 1.15 : 1, cameraBasis(view));
    const positions = a ? Float32Array.from([...a.from, ...a.tip, ...a.tip, ...a.armA, ...a.tip, ...a.armB]) : new Float32Array(0);
    this.arrow.replaceGeometry({ positions });
    this.rim.replaceGeometry({ positions });
  }

  dispose(): void {
    this.group.removeFromParent();
    this.fill.geometry.dispose();
    this.fillMaterial.dispose();
    this.frame.dispose();
    this.arrow.dispose();
    this.rim.dispose();
  }
}
