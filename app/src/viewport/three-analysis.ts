// The analysis displays on three.js: coloured surfaces (zebra, curvature map) and comb lines.
//
// A surface is the engine's analysis mesh of the target faces, drawn with a material whose colour comes from the analysis alone
// (plainMaterial, analysis-part.ts). It takes no part in the lighting of the view: the soft light, ambient occlusion, the environment
// light, the ground shadow and the tone curve of the graphics options never touch it. So the stripes and colours are the same while the camera moves and in the
// rest image, apart from the sub-pixel averaging that smooths every edge in the same way. The edges of the stripes are anti-aliased in the
// shader itself (zebraDarkness), so a moving frame is as smooth as the rest image.
//
// Under a section everything that belongs to a body goes with it: what lies on a body that is cut hangs in the group the plane cuts (cutGroup), everything else
// in the one it does not (group), also while the section is set for one component only.
//
// Zebra shader (the formulas of analysis-math.ts, evaluated in view space, where the eye is at the origin):
//   V = unit vector from the surface point to the eye (perspective: normalize(-position); orthographic: (0, 0, 1)),
//   N = the unit vertex normal of the engine mesh,
//   R = 2 (N.V) N - V,   s = clamp(R . a, -1, 1),   phase = asin(s) in degrees / spacing + 0.25,
//   the colour is the light or dark stripe colour from a smooth triangle wave of the phase.
// `a` is the unit stripe axis in view space (the frame's value of zebraAxisForFrame). No light source, no angle between the normal and a
// light, and the stripe colours replace the surface colour.
import * as THREE from "three/webgpu";
import {
  abs, asin, attribute, cameraProjectionMatrix, clamp, dot, float, fract, fwidth, mix, min, normalize, normalView, positionView, select, smoothstep, texture, uniform, vec2, vec3,
} from "three/tsl";
import { scaleTable, SCALE_LUT_SIZE, ZEBRA_DARK, ZEBRA_LIGHT, zebraAxisForFrame } from "./analysis-math.ts";
import { rebase, type XyzArray } from "./render-origin.ts";
import { FACE_OFFSET_FACTOR, FACE_OFFSET_UNITS, bodyDepthSlot } from "./depth.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { LineLayer } from "./three-lines.ts";
import { PREPASS_LAYER, REFLECT_PROPERTY } from "./three-quality.ts";
import type { LineStyle } from "./style.ts";
import { environmentMaterial } from "./analysis-envmap.ts";
import { createVolumesPart } from "./analysis-interference.ts";
import { createNumbersPart, groupsMaterial, GroupTable } from "./analysis-groups.ts";
import { createGuidesPart } from "./analysis-guides.ts";
import { createLinesPart } from "./analysis-lines.ts";
import { createMarkersPart } from "./analysis-marker.ts";
import { createMeshLinesPart } from "./analysis-mesh-lines.ts";
import { hangIn, plainMaterial, type AnalysisFrame, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import { scalarMaterial, scaleTexture } from "./analysis-scalar.ts";
import type { AnalysisComb, AnalysisContent, AnalysisLook, AnalysisScale, AnalysisSurface, ScreenBox } from "./types.ts";

type FloatNode = THREE.Node<"float">;
type Vec3Node = THREE.Node<"vec3">;

function makeLut(scale: "diverging" | "sequential"): THREE.DataTexture {
  const t = new THREE.DataTexture(scaleTable(scale), SCALE_LUT_SIZE, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

/** Uniforms of the zebra material: the stripe axis in view space and the spacing in degrees. */
interface ZebraUniforms {
  axis: THREE.UniformNode<"vec3", THREE.Vector3>;
  spacing: THREE.UniformNode<"float", number>;
}

/**
 * The unlit zebra material: the stripe colour replaces the surface colour. In view space (the eye at the origin) it works out
 *   V = unit vector from the point to the eye, R = 2 (N.V) N - V, s = clamp(R . a, -1, 1), phase = asin(s) in degrees / spacing + 0.25
 * and shows the light or the dark stripe colour from a smooth triangle wave of the phase. `a` is the unit stripe axis in view space.
 * The result depends on the reflection R and the axis a only: there is no light source in it and nothing of the surface colour.
 */
function zebraMaterial(): { material: THREE.MeshBasicNodeMaterial; uniforms: ZebraUniforms } {
  const axis = uniform(new THREE.Vector3(0, 1, 0));
  const spacing = uniform(14);
  const n = normalize(normalView as Vec3Node);
  // The projection is perspective when its third column has -1 in the w row (the check three.js's own line material makes).
  const projection = cameraProjectionMatrix as unknown as { element(i: number): { element(j: number): THREE.Node<"float"> } };
  const perspective = projection.element(2).element(3).equal(-1);
  const toEye = select(perspective, normalize(positionView.negate()), vec3(0, 0, 1)) as Vec3Node;
  const reflection = n.mul(dot(n, toEye).mul(2)).sub(toEye);
  const s = clamp(dot(reflection, axis), -1, 1);
  const phase = asin(s).mul(180 / Math.PI).div(spacing as unknown as FloatNode).add(0.25) as FloatNode;
  const triangle = abs(fract(phase).sub(0.5)).mul(2);
  const width = min(float(0.5), fwidth(phase).mul(0.6).add(0.03));
  const dark = smoothstep(float(0.5).sub(width), float(0.5).add(width), triangle);
  const light = uniform(new THREE.Color(ZEBRA_LIGHT));
  const darkColour = uniform(new THREE.Color(ZEBRA_DARK));
  const material = plainMaterial();
  material.colorNode = mix(light as unknown as Vec3Node, darkColour as unknown as Vec3Node, dark);
  return { material, uniforms: { axis, spacing } };
}

interface CurvatureUniforms {
  lo: THREE.UniformNode<"float", number>;
  hi: THREE.UniformNode<"float", number>;
}

/** The unlit curvature material: the per-vertex value, placed on the colour bar and looked up in the scale. */
function curvatureMaterial(lut: THREE.DataTexture): { material: THREE.MeshBasicNodeMaterial; uniforms: CurvatureUniforms } {
  const lo = uniform(0);
  const hi = uniform(1);
  const value = attribute<"float">("analysisValue", "float");
  const t = clamp(value.sub(lo as unknown as FloatNode).div((hi as unknown as FloatNode).sub(lo as unknown as FloatNode).max(1e-12)), 0, 1);
  // The centre of the first and of the last texel are the two ends of the bar.
  const u = t.mul((SCALE_LUT_SIZE - 1) / SCALE_LUT_SIZE).add(0.5 / SCALE_LUT_SIZE);
  const material = plainMaterial();
  material.colorNode = texture(lut, vec2(u, 0.5)).rgb;
  return { material, uniforms: { lo, hi } };
}

/** What the analysis view draws, as counts. */
export interface AnalysisInfo {
  surfaces: number;
  triangles: number;
  combSegments: number;
  /** By the name of the part; absent while no part draws anything. */
  parts?: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

interface SurfaceItem {
  surface: AnalysisSurface;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicNodeMaterial;
  zebra: ZebraUniforms | null;
}

interface CombItem {
  comb: AnalysisComb;
  teeth: LineLayer | null;
  envelope: LineLayer | null;
}

/** A part with the list of the content it draws; the list it was given last is kept, so an unchanged one is not uploaded again. */
interface Hooked {
  readonly name: string;
  readonly part: Omit<AnalysisPart<never>, "set">;
  /** Hands the part its list of a content; an unchanged list (the same items) is left as it is. */
  give(content: AnalysisContent | null): void;
}

function hook<T>(name: string, part: AnalysisPart<T>, listOf: (content: AnalysisContent) => readonly T[] | undefined): Hooked {
  let given: readonly T[] = [];
  return {
    name,
    part,
    give(content) {
      const next = (content && listOf(content)) ?? [];
      if (next.length === given.length && next.every((item, i) => item === given[i])) return;
      given = next;
      part.set(next);
    },
  };
}

/** The parts of a view, one per kind of content beyond the surfaces and the comb lines. A section is the view's own matter (three-viewport.ts). */
const hookedParts = (host: AnalysisHost): readonly Hooked[] => [
  hook("volumes", createVolumesPart(host), (c) => c.volumes),
  hook("lines", createLinesPart(host), (c) => c.lines),
  hook("markers", createMarkersPart(host), (c) => c.markers),
  hook("guides", createGuidesPart(host), (c) => c.guides),
  hook("numbers", createNumbersPart(host), (c) => c.numbers),
  // No content of its own: it draws the triangles of the mesh bodies that are shown.
  hook("meshLines", createMeshLinesPart(host), () => undefined),
];

/** The analysis displays of one viewport: the surfaces, the comb lines and the parts. Both groups go under the world group. */
export class AnalysisView {
  readonly group = new THREE.Group();
  /** What lies on the bodies a section cuts: the plane cuts this group. */
  readonly cutGroup = new THREE.Group();
  private surfaces: SurfaceItem[] = [];
  private combs: CombItem[] = [];
  private readonly host: AnalysisHost;
  private luts: { diverging: THREE.DataTexture; sequential: THREE.DataTexture } | null = null;
  /** The tables of the scales of scalar looks, one per scale object, until the view ends. */
  private readonly scales = new Map<AnalysisScale, THREE.DataTexture>();
  /** The colours of face groups, from the first such surface until the view ends. */
  private groupTable: GroupTable | null = null;
  private readonly parts: readonly Hooked[];
  /** The size of a pixel the painted textures were made for. */
  private pixelRatio: number;
  /** Whether the shaded faces are shown (setSurfacesVisible): the coloured surfaces stand in for them. */
  private surfacesShown = true;

  constructor(host: AnalysisHost) {
    this.host = host;
    this.parts = hookedParts(host);
    this.pixelRatio = host.pixelRatio();
    for (const { part } of this.parts) {
      this.group.add(part.group);
      if (part.cutGroup) this.cutGroup.add(part.cutGroup);
    }
  }

  /** Where something that lies on this body hangs; what lies on none (a comb on a sketch) is never cut. */
  /**
   * Whether the view has this body (a body the eye or an isolation leaves out is not in its list): what lies on a body the view does not show is not
   * drawn, whatever content came with it. What lies on no body (a comb on a sketch) is always there.
   */
  private hasBody(bodyId: string | undefined): boolean {
    return bodyId === undefined || this.host.bodyIndex(bodyId) >= 0;
  }

  private home(bodyId: string | undefined): THREE.Group {
    return bodyId !== undefined && this.host.isCut(bodyId) ? this.cutGroup : this.group;
  }

  private lutsFor(): { diverging: THREE.DataTexture; sequential: THREE.DataTexture } {
    this.luts ??= { diverging: makeLut("diverging"), sequential: makeLut("sequential") };
    return this.luts;
  }

  /** The surfaces now shown, by body: the first surface of a body is the one that replaces its faces. */
  get surfaceList(): readonly AnalysisSurface[] {
    return this.surfaces.map((s) => s.surface);
  }

  /** Replaces the content. What is the same object as before stays as it is (a section that is dragged leaves the colours alone); nothing else of the previous content stays on the GPU. */
  set(content: AnalysisContent | null): void {
    const surfaces = content?.surfaces ?? [], combs = content?.combs ?? [];
    const oldSurfaces = new Map(this.surfaces.map((s) => [s.surface, s])), oldCombs = new Map(this.combs.map((c) => [c.comb, c]));
    for (const hooked of this.parts) hooked.give(content);
    const take = <K, V>(known: Map<K, V>, key: K, make: (key: K) => V): V => {
      const item = known.get(key) ?? make(key);
      known.delete(key);
      return item;
    };
    this.surfaces = surfaces.map((s) => take(oldSurfaces, s, (x) => this.makeSurface(x)));
    this.combs = combs.map((c) => take(oldCombs, c, (x) => this.makeComb(x)));
    this.drop([...oldSurfaces.values()], [...oldCombs.values()]);
  }

  private makeSurface(surface: AnalysisSurface): SurfaceItem {
    const geometry = new THREE.BufferGeometry();
    const local = rebase(surface.positions);
    geometry.setAttribute("position", new THREE.BufferAttribute(local.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(surface.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(surface.indices, 1));
    const look = surface.look;
    const { material, zebra } = this.makeMaterial(look);
    // The value per vertex the curvature and the scalar material read.
    if (look.kind === "curvature" || look.kind === "scalar" || look.kind === "groups") geometry.setAttribute("analysisValue", new THREE.BufferAttribute(look.values, 1));
    // It lies where the faces it replaces lay: the same depth slot and the same offset, so the edge lines of the body win over it.
    material.polygonOffset = true;
    material.polygonOffsetFactor = FACE_OFFSET_FACTOR;
    material.polygonOffsetUnits = FACE_OFFSET_UNITS;
    const index = this.host.bodyIndex(surface.bodyId);
    setDepthSlot(material, bodyDepthSlot(Math.max(0, index)), this.host.reversedDepth());
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(local.anchor[0], local.anchor[1], local.anchor[2]);
    mesh.frustumCulled = false;
    mesh.visible = this.surfacesShown && this.hasBody(surface.bodyId);
    // The surface stands in for the faces of its body in the depth and normal pass too: other bodies are still occluded by it (ambient
    // occlusion), but it reflects nothing and is itself never darkened (plainMaterial).
    mesh.layers.enable(PREPASS_LAYER);
    // And for the shadow on the ground: the faces it replaces are not drawn, so they cast none.
    mesh.castShadow = true;
    (material as unknown as Record<string, number>)[REFLECT_PROPERTY] = 0;
    this.home(surface.bodyId).add(mesh);
    return { surface, mesh, geometry, material, zebra };
  }

  private makeMaterial(look: AnalysisLook): { material: THREE.MeshBasicNodeMaterial; zebra: ZebraUniforms | null } {
    switch (look.kind) {
      case "zebra": {
        const { material, uniforms } = zebraMaterial();
        uniforms.spacing.value = look.spacingDeg;
        return { material, zebra: uniforms };
      }
      case "curvature": {
        const luts = this.lutsFor();
        const { material, uniforms } = curvatureMaterial(look.sequential ? luts.sequential : luts.diverging);
        uniforms.lo.value = look.range.lo;
        uniforms.hi.value = look.range.hi;
        return { material, zebra: null };
      }
      case "scalar": {
        const table = this.scales.get(look.scale) ?? scaleTexture(look.scale);
        this.scales.set(look.scale, table);
        return { material: scalarMaterial(look.scale, table, look.range), zebra: null };
      }
      case "environment":
        return { material: environmentMaterial(look.environment), zebra: null };
      case "groups":
        this.groupTable ??= new GroupTable(this.host.style().analysis.groups);
        return { material: groupsMaterial(this.groupTable), zebra: null };
    }
  }

  private makeComb(comb: AnalysisComb): CombItem {
    const styles = this.host.combStyles();
    const make = (positions: XyzArray | null, style: LineStyle): LineLayer | null => {
      if (!positions || positions.length < 6) return null;
      const layer = new LineLayer({ positions }, { renderOrder: 20, polygonOffset: true });
      layer.setReversedDepth(this.host.reversedDepth());
      layer.applyStyle(style);
      this.home(comb.bodyId).add(layer.group);
      layer.visible = this.hasBody(comb.bodyId);
      return layer;
    };
    return { comb, teeth: make(comb.teeth, styles.tooth), envelope: make(comb.envelope, styles.envelope) };
  }

  /** The comb lines and the parts take the style of the theme again (a theme change). */
  restyle(): void {
    for (const { part } of this.parts) part.restyle();
    this.groupTable?.recolour(this.host.style().analysis.groups);
    const styles = this.host.combStyles();
    for (const c of this.combs) {
      for (const layer of [c.teeth, c.envelope]) layer?.setReversedDepth(this.host.reversedDepth());
      c.teeth?.applyStyle(styles.tooth);
      c.envelope?.applyStyle(styles.envelope);
    }
  }

  /** What the view shows of the bodies changed (the section, the display style, the opacity of a body): everything goes where it belongs now. */
  shownChanged(): void {
    for (const { part } of this.parts) part.shownChanged();
    for (const s of this.surfaces) hangIn(this.home(s.surface.bodyId), s.mesh);
    for (const c of this.combs) for (const layer of [c.teeth, c.envelope]) if (layer) hangIn(this.home(c.comb.bodyId), layer.group);
  }

  /** Shows or hides the coloured surfaces (they need shaded faces); the comb lines do not depend on it. */
  setSurfacesVisible(visible: boolean): void {
    this.surfacesShown = visible;
    for (const s of this.surfaces) s.mesh.visible = visible && this.hasBody(s.surface.bodyId);
  }

  /** The depth slot of a surface follows the body it belongs to (bodies come and go). */
  refreshDepthSlots(): void {
    for (const { part } of this.parts) part.bodiesChanged();
    // The content may have come before the bodies it lies on, or the bodies go while it stays: it is drawn exactly where the view has the body.
    for (const s of this.surfaces) s.mesh.visible = this.surfacesShown && this.hasBody(s.surface.bodyId);
    for (const c of this.combs) for (const layer of [c.teeth, c.envelope]) if (layer) layer.visible = this.hasBody(c.comb.bodyId);
    for (const s of this.surfaces) setDepthSlot(s.material, bodyDepthSlot(Math.max(0, this.host.bodyIndex(s.surface.bodyId))), this.host.reversedDepth());
  }

  /** Before every frame: the zebra's stripe axis in the view space of this frame's camera, and the parts. */
  updateFrame(camera: AnalysisFrame): void {
    // Another monitor or render resolution: the marks and numbers are painted again for its pixels, the widths of the lines follow.
    const ratio = this.host.pixelRatio();
    if (ratio !== this.pixelRatio) {
      this.pixelRatio = ratio;
      this.restyle();
      this.shownChanged();
    }
    for (const { part } of this.parts) part.updateFrame(camera);
    for (const s of this.surfaces) {
      if (!s.zebra || s.surface.look.kind !== "zebra") continue;
      const look = s.surface.look;
      const a = zebraAxisForFrame(look.direction, look.fixedTo, camera);
      s.zebra.axis.value.set(a[0], a[1], a[2]);
    }
  }

  /** The text cards of the last frame on the screen. */
  cards(): readonly ScreenBox[] {
    return this.parts.flatMap(({ part }) => part.cards?.() ?? []);
  }

  private drop(surfaces: readonly SurfaceItem[], combs: readonly CombItem[]): void {
    for (const s of surfaces) {
      s.mesh.removeFromParent();
      s.geometry.dispose();
      s.material.dispose();
    }
    for (const c of combs) {
      for (const layer of [c.teeth, c.envelope]) {
        if (!layer) continue;
        layer.group.removeFromParent();
        layer.dispose();
      }
    }
  }

  /** How many triangles and comb segments are drawn, and the counts of the parts that have any (tests). */
  info(): AnalysisInfo {
    const parts = Object.fromEntries(this.parts.map(({ name, part }) => [name, part.info()] as const).filter(([, counts]) => Object.keys(counts).length > 0));
    return {
      ...(Object.keys(parts).length > 0 ? { parts } : {}),
      surfaces: this.surfaces.length,
      triangles: this.surfaces.reduce((n, s) => n + s.surface.indices.length / 3, 0),
      combSegments: this.combs.reduce((n, c) => n + c.comb.teeth.length / 6 + (c.comb.envelope?.length ?? 0) / 6, 0),
    };
  }

  dispose(): void {
    this.set(null);
    for (const { part } of this.parts) part.dispose();
    for (const table of this.scales.values()) table.dispose();
    this.groupTable?.texture.dispose();
    this.scales.clear();
    if (this.luts) {
      this.luts.diverging.dispose();
      this.luts.sequential.dispose();
      this.luts = null;
    }
  }
}
