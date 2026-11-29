// The analysis displays on three.js: coloured surfaces (zebra, curvature map) and comb lines.
//
// A surface is the engine's analysis mesh of the target faces, drawn with an unlit material (MeshBasicNodeMaterial) whose colour comes
// from the analysis alone. Being unlit it takes no part in the lighting of the view: the soft light, ambient occlusion, the environment
// light, the ground shadow and the tone curve of the graphics options never touch it (they act on the lit body material only), and its
// layer is not in the depth and normal pass of the rest pipeline. So the stripes and colours are the same while the camera moves and in the
// rest image, apart from the sub-pixel averaging that smooths every edge in the same way. The edges of the stripes are anti-aliased in the
// shader itself (zebraDarkness), so a moving frame is as smooth as the rest image.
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
import { scaleTable, SCALE_LUT_SIZE, ZEBRA_DARK, ZEBRA_LIGHT, zebraAxisForFrame, type CameraAxes } from "./analysis-math.ts";
import { rebase } from "./render-origin.ts";
import { FACE_OFFSET_FACTOR, FACE_OFFSET_UNITS, bodyDepthSlot } from "./depth.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { LineLayer } from "./three-lines.ts";
import { PREPASS_LAYER, REFLECT_PROPERTY } from "./three-quality.ts";
import type { LineStyle } from "./style.ts";
import type { AnalysisComb, AnalysisContent, AnalysisSurface } from "./types.ts";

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
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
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
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
  material.colorNode = texture(lut, vec2(u, 0.5)).rgb;
  return { material, uniforms: { lo, hi } };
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

/** What the analysis view needs to know from the viewport. */
export interface AnalysisHost {
  /** The theme's lines for the comb. */
  combStyles(): { tooth: LineStyle; envelope: LineStyle };
  reversedDepth(): boolean;
  /** The place of a body in the list (its depth slot is the one of its own faces), or -1 when there is no such body. */
  bodyIndex(bodyId: string): number;
}

/** The analysis surfaces and comb lines of one viewport. `group` goes under the world group. */
export class AnalysisView {
  readonly group = new THREE.Group();
  private surfaces: SurfaceItem[] = [];
  private combs: CombItem[] = [];
  private readonly host: AnalysisHost;
  private luts: { diverging: THREE.DataTexture; sequential: THREE.DataTexture } | null = null;

  constructor(host: AnalysisHost) {
    this.host = host;
  }

  private lutsFor(): { diverging: THREE.DataTexture; sequential: THREE.DataTexture } {
    this.luts ??= { diverging: makeLut("diverging"), sequential: makeLut("sequential") };
    return this.luts;
  }

  /** The surfaces now shown, by body: the first surface of a body is the one that replaces its faces. */
  get surfaceList(): readonly AnalysisSurface[] {
    return this.surfaces.map((s) => s.surface);
  }

  /** Replaces the content; nothing of the previous content stays on the GPU. */
  set(content: AnalysisContent | null): void {
    this.clear();
    if (!content) return;
    for (const surface of content.surfaces) this.surfaces.push(this.makeSurface(surface));
    for (const comb of content.combs) this.combs.push(this.makeComb(comb));
  }

  private makeSurface(surface: AnalysisSurface): SurfaceItem {
    const geometry = new THREE.BufferGeometry();
    const local = rebase(surface.positions);
    geometry.setAttribute("position", new THREE.BufferAttribute(local.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(surface.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(surface.indices, 1));
    const look = surface.look;
    let material: THREE.MeshBasicNodeMaterial;
    let zebra: ZebraUniforms | null = null;
    if (look.kind === "zebra") {
      const made = zebraMaterial();
      material = made.material;
      zebra = made.uniforms;
      made.uniforms.spacing.value = look.spacingDeg;
    } else {
      const luts = this.lutsFor();
      const made = curvatureMaterial(look.sequential ? luts.sequential : luts.diverging);
      material = made.material;
      made.uniforms.lo.value = look.range.lo;
      made.uniforms.hi.value = look.range.hi;
      geometry.setAttribute("analysisValue", new THREE.BufferAttribute(look.values, 1));
    }
    // It lies where the faces it replaces lay: the same depth slot and the same offset, so the edge lines of the body win over it.
    material.polygonOffset = true;
    material.polygonOffsetFactor = FACE_OFFSET_FACTOR;
    material.polygonOffsetUnits = FACE_OFFSET_UNITS;
    const index = this.host.bodyIndex(surface.bodyId);
    setDepthSlot(material, bodyDepthSlot(Math.max(0, index)), this.host.reversedDepth());
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(local.anchor[0], local.anchor[1], local.anchor[2]);
    mesh.frustumCulled = false;
    // The surface stands in for the faces of its body in the depth and normal pass too: other bodies are still occluded by it (ambient
    // occlusion), but it reflects nothing and is itself never darkened (it is unlit, so the occlusion has nothing to multiply).
    mesh.layers.enable(PREPASS_LAYER);
    (material as unknown as Record<string, number>)[REFLECT_PROPERTY] = 0;
    this.group.add(mesh);
    return { surface, mesh, geometry, material, zebra };
  }

  private makeComb(comb: AnalysisComb): CombItem {
    const styles = this.host.combStyles();
    const make = (positions: Float32Array | null, style: LineStyle): LineLayer | null => {
      if (!positions || positions.length < 6) return null;
      const layer = new LineLayer({ positions }, { renderOrder: 20, polygonOffset: true });
      layer.applyStyle(style);
      this.group.add(layer.group);
      return layer;
    };
    return { comb, teeth: make(comb.teeth, styles.tooth), envelope: make(comb.envelope, styles.envelope) };
  }

  /** The comb lines take the style of the theme again (a theme change). */
  restyle(): void {
    const styles = this.host.combStyles();
    for (const c of this.combs) {
      c.teeth?.applyStyle(styles.tooth);
      c.envelope?.applyStyle(styles.envelope);
    }
  }

  /** Shows or hides the coloured surfaces (they need shaded faces); the comb lines do not depend on it. */
  setSurfacesVisible(visible: boolean): void {
    for (const s of this.surfaces) s.mesh.visible = visible;
  }

  /** The depth slot of a surface follows the body it belongs to (bodies come and go). */
  refreshDepthSlots(): void {
    for (const s of this.surfaces) setDepthSlot(s.material, bodyDepthSlot(Math.max(0, this.host.bodyIndex(s.surface.bodyId))), this.host.reversedDepth());
  }

  /** Before every frame: the zebra's stripe axis in the view space of this frame's camera. */
  updateFrame(camera: CameraAxes): void {
    for (const s of this.surfaces) {
      if (!s.zebra || s.surface.look.kind !== "zebra") continue;
      const look = s.surface.look;
      const a = zebraAxisForFrame(look.direction, look.fixedTo, camera);
      s.zebra.axis.value.set(a[0], a[1], a[2]);
    }
  }

  private clear(): void {
    for (const s of this.surfaces) {
      s.mesh.removeFromParent();
      s.geometry.dispose();
      s.material.dispose();
    }
    this.surfaces = [];
    for (const c of this.combs) {
      for (const layer of [c.teeth, c.envelope]) {
        if (!layer) continue;
        layer.group.removeFromParent();
        layer.dispose();
      }
    }
    this.combs = [];
  }

  /** How many triangles and comb segments are drawn (tests). */
  info(): { surfaces: number; triangles: number; combSegments: number } {
    return {
      surfaces: this.surfaces.length,
      triangles: this.surfaces.reduce((n, s) => n + s.surface.indices.length / 3, 0),
      combSegments: this.combs.reduce((n, c) => n + c.comb.teeth.length / 6 + (c.comb.envelope?.length ?? 0) / 6, 0),
    };
  }

  dispose(): void {
    this.clear();
    if (this.luts) {
      this.luts.diverging.dispose();
      this.luts.sequential.dispose();
      this.luts = null;
    }
  }
}
