// The material of shaded bodies and of a command's preview: three.js's standard (physically based) surface, lit only by the
// view's own sky and key light (never by the ground-shadow light, so a body's colour does not change when shadows are switched on),
// with the tone curve of graphics.ts applied to its lit colour. The tone curve lives here and not in the renderer's output pass:
// WebGPURenderer tone-maps the whole frame there (Renderer.js `needsFrameBufferTarget`, NodeManager.js `renderOutput`), which would
// change the theme colours of lines, grid, fills and the background as well.
//
// Bodies are drawn from both sides, and three.js lights the back of a face with its normal turned round. On a closed body nobody can see a
// back, but at the contour of a curved face one still gets through: the triangle that faces the eye is seen almost edge-on there, so the
// slope-scaled face offset (depth.ts) pushes it back by many times its own depth, behind the triangle next to it that already faces away. The
// turned normal made that splinter of a pixel nearly black on a light body. A body whose inside cannot be seen (insideVisible) is lit there
// with the normal of the contour itself: contourNormal.
//
// Glass and clear plastic are the same material with another last step (BodyMaterial.glass): the lit colour goes into the glass of three-glass.ts. A surface that is
// not glass runs the very shader it would run without it. The same goes for pictures and a clear coat (setSurface).
import * as THREE from "three/webgpu";
import { clearcoat, clearcoatRoughness, float, materialReference, max, min, mix, normalViewGeometry, positionViewDirection, select, uniform, vec3, vec4 } from "three/tsl";
import { GLASS, milkOf, softEdge } from "./glass.ts";
import { TONE_DESATURATION, TONE_KNEE } from "./graphics.ts";
import { BodyEnvironmentNode, BodyLightingModel } from "./three-body-light.ts";
import { glassOutput, makeGlassValues, type GlassValues, type RoomUniforms } from "./three-glass.ts";
import { nodesAlone, plainSurface, type SurfaceMaps, type SurfaceNodes, type SurfaceValues } from "./three-surface.ts";
import type { GlassKind } from "../materials/glass.ts";
import { glowInView } from "../materials/glow.ts";
import { COAT_ROUGHNESS } from "../materials/surface-pixels.ts";

type Vec3Node = THREE.Node<"vec3">;
type FloatNode = THREE.Node<"float">;

/** Uniforms shared by every body material of one viewport: one switch and one exposure for all bodies. */
export interface ToneUniforms {
  /** 1 = the tone curve is applied after the exposure, 0 = only the exposure (a hard cut at 1 where the lit colour is brighter). */
  enabled: THREE.UniformNode<"float", number>;
  exposure: THREE.UniformNode<"float", number>;
}

export function makeToneUniforms(): ToneUniforms {
  return { enabled: uniform(0), exposure: uniform(1) };
}

/** toneCurve of graphics.ts on the GPU (same formula; both branches are evaluated and the right one selected). */
function toneCurveNode(rgb: Vec3Node, exposure: FloatNode): Vec3Node {
  const c = rgb.mul(exposure);
  const peak = max(c.x, max(c.y, c.z));
  const d = float(1 - TONE_KNEE);
  const newPeak = float(1).sub(d.mul(d).div(peak.add(d).sub(TONE_KNEE)));
  const s = newPeak.div(max(peak, 1e-6));
  const g = float(1).sub(float(1).div(float(TONE_DESATURATION).mul(peak.sub(newPeak)).add(1)));
  const mapped = mix(c.mul(s), vec3(newPeak, newPeak, newPeak), g);
  return select(peak.lessThan(TONE_KNEE), c, mapped) as Vec3Node;
}

/**
 * BodyMaterial.insideVisible of the material being drawn. One node for every material: three.js tells node programs apart by the ids of
 * their nodes, so a node per material would give every body a program of its own.
 */
const insideVisible = materialReference("insideVisible", "float") as unknown as FloatNode;

/** How far contourNormal leans towards the eye, as a share of how far the surface looks away. */
const CONTOUR_LEAN = 1.3;

/**
 * The surface normal, and where it looks away from the eye the one on the contour nearest to it: turned until it is edge-on. On a curved face
 * that is hardly any turn and the shading runs on evenly. At a sharp edge the splinter takes the place of the face on the other side of the
 * edge, which is seen at a flat angle but not edge-on; leaning towards the eye gives it about that face's light. With a lean of 0.7 the rim of a drum came out up to 60 levels darker than
 * the face next to it under the present light, with 1.3 up to about 45; the smooth ring of a torus differs by up to 13 either way.
 * Measured against the picture of the same body without the triangles that face away (tests/e2e/specs/edges-contour.spec.ts).
 */
function contourNormal(): Vec3Node {
  const normal = normalViewGeometry, eye = positionViewDirection as unknown as Vec3Node;
  const away = min(normal.dot(eye), 0).negate() as unknown as FloatNode;
  // A hair more than edge-on, so that a surface looking straight away keeps a direction.
  const edgeOn = normal.add(eye.mul(away.mul(1.001))).normalize() as unknown as Vec3Node;
  return edgeOn.add(eye.mul(away.mul(CONTOUR_LEAN))).normalize();
}

const coatWeight = materialReference("hcCoat", "float") as unknown as FloatNode;

export class BodyMaterial extends THREE.MeshStandardNodeMaterial {
  private readonly tone: ToneUniforms;
  private readonly room: RoomUniforms;
  /** The surface is drawn as glass (three-glass.ts): in the full or the simple room. "" = a plain lit surface. Changing it makes the shader again. */
  glass: "" | "full" | "simple" = "";
  /**
   * 1 = the backs of the faces can really be seen (a cut, translucent or open body) and are lit as the inside they are; 0 = they cannot, and
   * what gets through at a contour is lit like the contour (contourNormal). Read at draw time: changing it compiles nothing.
   */
  insideVisible = 1;
  /** The clear coat over the surface, 0 to 1. */
  hcCoat = 0;
  /** Names the pictures, the coat and the glow, for bodies that can share a chunk; how the pictures lie may differ among them ("" = none of it). Not a property the shader depends on. */
  _surfaceKey = "";

  constructor(tone: ToneUniforms, room: RoomUniforms, lightsNode: THREE.LightsNode, parameters: THREE.MeshStandardNodeMaterialParameters) {
    super(parameters);
    this.tone = tone;
    this.room = room;
    this.lightsNode = lightsNode;
    Object.assign(this, makeGlassValues(), plainSurface());
  }

  /**
   * The pictures on the surface (null: none), the clear coat and the glow. Values change without a new shader; one is made when a kind of picture or the coat is
   * there for the first time or gone.
   */
  setSurface(maps: SurfaceMaps | null, coat: number, glow: { color: string; strength: number } | null): void {
    const v = this as unknown as SurfaceValues;
    const kinds = (): string => [v.hcColorMap, v.hcRoughnessMap, v.hcSlopeMap, this.hcCoat > 0].map((k) => (k ? 1 : 0)).join("");
    const before = kinds();
    v.hcColorMap = maps?.color ?? null;
    v.hcRoughnessMap = maps?.roughness ?? null;
    v.hcSlopeMap = maps?.slope ?? null;
    if (maps) v.hcTiling.set(maps.tiling.cos, maps.tiling.sin, maps.tiling.across, maps.tiling.up);
    v.hcRelief = maps?.relief ?? 0;
    v.hcStrength = maps?.strength ?? 1;
    this.hcCoat = coat;
    if (glow) this.emissive.set(glow.color).multiplyScalar(glowInView(glow.strength));
    else this.emissive.setRGB(0, 0, 0);
    const pictures = [v.hcColorMap, v.hcRoughnessMap, v.hcSlopeMap].map((t) => t?.uuid ?? "");
    this._surfaceKey = maps || coat > 0 || glow ? JSON.stringify([pictures, coat, glow]) : "";
    if (kinds() === before) return;
    this.colorNode = v.hcColorMap ? this.surfaceNodes().color : this.plainColour();
    this.roughnessNode = v.hcRoughnessMap ? this.surfaceNodes().roughness : this.plainRoughness();
    this.needsUpdate = true;
  }

  /** Takes over the pictures, the coat and the glow of another material. */
  copySurface(from: BodyMaterial): void {
    const v = from as unknown as SurfaceValues, { x, y, z, w } = v.hcTiling;
    this.setSurface({ color: v.hcColorMap, roughness: v.hcRoughnessMap, slope: v.hcSlopeMap, tiling: { cos: x, sin: y, across: z, up: w }, relief: v.hcRelief, strength: v.hcStrength }, from.hcCoat, null);
    this.emissive.copy(from.emissive);
    this._surfaceKey = from._surfaceKey;
  }

  /** Whether the shader needs to know where on the body it draws. */
  get hasPictures(): boolean {
    const v = this as unknown as SurfaceValues;
    return v.hcColorMap !== null || v.hcRoughnessMap !== null || v.hcSlopeMap !== null;
  }

  /** Where the origin of the vertices lies in the coordinates of the body. */
  setAnchor([x, y, z]: readonly [number, number, number]): void {
    (this as unknown as SurfaceValues).hcAnchor.set(x, y, z);
  }

  protected surfaceNodes(): SurfaceNodes {
    return nodesAlone();
  }

  /** The colour and the roughness without a picture; null: the properties of the material. */
  protected plainColour(): THREE.Node<"vec4"> | null {
    return null;
  }
  protected plainRoughness(): FloatNode | null {
    return null;
  }

  /** The values of the glass shader (nothing is compiled again): what the matter is and the opacity the body is drawn with. */
  setGlassValues(kind: GlassKind, opacity: number): void {
    const v = this as unknown as GlassValues;
    const edge = GLASS.edge[kind];
    v.hcGlassOpacity = opacity;
    // Never 0: three.js makes the program of a material again when one of its numbers becomes zero.
    v.hcGlassMilk = Math.max(milkOf(opacity, this.roughness), 1e-6);
    v.hcGlassSoft = softEdge(this.roughness);
    v.hcGlassEdge.setRGB(...edge.color, THREE.LinearSRGBColorSpace);
    v.hcGlassCover = edge.cover;
  }

  override setupNormal(): THREE.Node<"vec3"> {
    const smooth = this.smoothNormal();
    return (this as unknown as SurfaceValues).hcSlopeMap ? this.surfaceNodes().tilted(smooth) : smooth;
  }

  private smoothNormal(): Vec3Node {
    return select(this.insideNode().greaterThan(0.5), super.setupNormal(), contourNormal()) as Vec3Node;
  }

  override setupLightingModel(): THREE.PhysicalLightingModel {
    return new BodyLightingModel(this.hcCoat > 0);
  }

  override setupEnvironment(builder: THREE.NodeBuilder): THREE.EnvironmentNode | null {
    const environment = super.setupEnvironment(builder);
    return environment && new BodyEnvironmentNode(environment.envNode);
  }

  override setupVariants(builder: THREE.NodeBuilder): void {
    super.setupVariants(builder);
    if (this.hcCoat <= 0) return;
    // A lacquer flows over the relief under it: it keeps the smooth normal.
    (builder.context as { setupClearcoatNormal: () => Vec3Node }).setupClearcoatNormal = () => this.smoothNormal();
    clearcoat.assign(coatWeight);
    clearcoatRoughness.assign(float(COAT_ROUGHNESS));
  }

  /** Where the shader reads insideVisible. */
  protected insideNode(): FloatNode {
    return insideVisible;
  }

  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<"vec4">): THREE.Node {
    const rgb = outputNode.xyz as Vec3Node;
    const toned = select(this.tone.enabled.greaterThan(0.5), toneCurveNode(rgb, this.tone.exposure), rgb.mul(this.tone.exposure)) as Vec3Node;
    if (this.glass !== "") return super.setupOutput(builder, glassOutput(toned, this.room, this.glass === "simple"));
    return super.setupOutput(builder, vec4(toned, outputNode.w));
  }
}
