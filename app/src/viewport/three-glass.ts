// The glass of glass.ts as shader nodes: the light of the glass room, and one surface of a pane as what it lets through per channel (the colour) and the light on
// top (the alpha), which setGlassBlending puts together in one draw call. Everything that differs between bodies is a plain value of the material read at draw time, so all panes of a view
// share one program; only the finer or the simple room is a program of its own.
import * as THREE from "three/webgpu";
import { abs, attribute, cameraWorldMatrix, float, materialColor, materialReference, max, min, mix, normalViewGeometry, positionViewDirection, positionWorld, reflect, select, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import { GLASS, GLASS_ROOM, LEAST_THROUGH, panelDirection, type LightPanel } from "./glass.ts";
import type { Vec3 } from "./math.ts";

type Vec3Node = THREE.Node<"vec3">;
type FloatNode = THREE.Node<"float">;

/** The vertex attribute with the share of a cut edge (glass.ts, edgeShares). */
export const EDGE_ATTRIBUTE = "hcGlassEdge";

/** The place of the glass room relative to the eye of the frame (the world is drawn around the eye), and its size. Shared by every body of one view. */
export interface RoomUniforms {
  center: THREE.UniformNode<"vec3", THREE.Vector3>;
  radius: THREE.UniformNode<"float", number>;
}

export function makeRoomUniforms(): RoomUniforms {
  return { center: uniform(new THREE.Vector3()), radius: uniform(1) };
}

/** What the shader reads from the material being drawn. */
export interface GlassValues {
  /** Opacity the body is drawn with. */
  hcGlassOpacity: number;
  /** glass.ts, milkOf and softEdge of that opacity and the roughness. */
  hcGlassMilk: number;
  hcGlassSoft: number;
  /** Colour (linear) and cover of a cut edge. */
  hcGlassEdge: THREE.Color;
  hcGlassCover: number;
}

export const makeGlassValues = (): GlassValues => ({ hcGlassOpacity: 1, hcGlassMilk: 1, hcGlassSoft: GLASS_ROOM.edge, hcGlassEdge: new THREE.Color(), hcGlassCover: 1 });

const value = (name: keyof GlassValues): FloatNode => materialReference(name, "float") as unknown as FloatNode;
const opacityValue = value("hcGlassOpacity"), milkValue = value("hcGlassMilk"), softValue = value("hcGlassSoft"), coverValue = value("hcGlassCover");
const edgeColour = materialReference("hcGlassEdge", "color") as unknown as Vec3Node;
const edgeShare = attribute<"float">(EDGE_ATTRIBUTE, "float");

/** roomLight of glass.ts for a unit direction. */
function roomLightNode(d: Vec3Node, edge: FloatNode, simple: boolean): FloatNode {
  const r = GLASS_ROOM;
  const flat = max(d.xy.length(), 1e-3) as FloatNode;
  const rise = d.z.div(flat) as FloatNode;
  const band = (v: FloatNode, half: number): FloatNode => smoothstep(edge.negate(), edge, float(half).sub(abs(v)));
  let light = mix(float(r.floor), float(r.ceiling), smoothstep(-0.7, 0.7, d.z)) as FloatNode;
  const panel = (p: LightPanel): FloatNode => {
    const [cx, cy] = panelDirection(p);
    const ahead = d.x.mul(cx).add(d.y.mul(cy)).div(flat) as FloatNode;
    const side = d.y.mul(cx).sub(d.x.mul(cy)).div(flat).div(max(ahead, 0.05)).add(rise.mul(r.lean)) as FloatNode;
    const lit = band(side, p.halfWidth).mul(band(rise.sub((p.high + p.low) / 2), (p.high - p.low) / 2)).mul(mix(r.foot, 1, smoothstep(p.low, p.high, rise))).mul(p.light);
    return select(ahead.greaterThan(0), lit, float(0));
  };
  for (const p of simple ? r.panels : [...r.panels, ...r.strips]) light = light.add(panel(p));
  if (simple) return light;
  const up = max(d.z, 0.05);
  const u = d.x.div(up) as FloatNode, v = d.y.div(up) as FloatNode;
  const bars = float(1).sub(band(u, r.window.bar)).mul(float(1).sub(band(v, r.window.bar)));
  const window = band(u, r.window.halfX).mul(band(v, r.window.halfY)).mul(bars).mul(r.window.light);
  return light.add(select(d.z.greaterThan(0.05), window, float(0)));
}

const mean = (c: Vec3Node): FloatNode => c.dot(vec3(1 / 3));
const hueOf = (c: Vec3Node): Vec3Node => {
  const m = mean(c);
  return select(m.greaterThan(1e-4), c.div(max(m, 1e-4)), vec3(1));
};

/** glassShade of glass.ts: what shows through (the colour) and the light on top (the alpha). `lit`: the surface as a plain lit body shows it. */
export function glassOutput(lit: Vec3Node, room: RoomUniforms, simple: boolean): THREE.Node<"vec4"> {
  const eye = positionViewDirection as unknown as Vec3Node;
  const towards = normalViewGeometry.dot(eye) as FloatNode;
  const outside = towards.greaterThanEqual(0);
  const normal = select(outside, normalViewGeometry, normalViewGeometry.negate()) as unknown as Vec3Node;
  const facing = min(abs(towards), 1) as FloatNode;

  // Where the mirrored ray meets the walls of the room, seen from its middle.
  const mirrored = cameraWorldMatrix.mul(vec4(reflect(eye.negate(), normal), 0)).xyz as Vec3Node;
  const place = positionWorld.sub(room.center).div(room.radius.mul(GLASS_ROOM.distance));
  const light = roomLightNode(mirrored.add(place).normalize(), softValue, simple);

  const share = float(1).sub(facing).pow(GLASS.steep).mul(GLASS.grazing - GLASS.reflectance).add(GLASS.reflectance);
  const reflected = share.mul(select(outside, float(1), float(GLASS.inner))) as FloatNode;

  const color = materialColor as unknown as Vec3Node;
  const cover = edgeShare.mul(coverValue) as FloatNode;
  const pass = float(1).sub(milkValue).mul(float(1).sub(cover)).mul(float(1).sub(reflected)) as FloatNode;
  const edge = edgeColour.mul(color) as Vec3Node;
  const tinted = mix(vec3(1), color, opacityValue).mul(mix(vec3(1), hueOf(lit), milkValue)).mul(mix(vec3(1), hueOf(edge), edgeShare.mul(GLASS.edgeHue))).mul(pass) as Vec3Node;
  const matter = mix(mean(lit).mul(milkValue), mean(edge), cover).mul(float(1).sub(reflected)) as FloatNode;
  const bright = reflected.mul(light) as FloatNode;
  const mirroredLight = bright.div(bright.mul(GLASS.rollOff).add(1)) as FloatNode;
  const middle = max(mean(tinted), LEAST_THROUGH) as FloatNode;
  const grey = mirroredLight.div(mirroredLight.add(middle)).mul(float(1).sub(edgeShare)) as FloatNode;
  return vec4(mix(tinted, vec3(middle), grey), matter.add(mirroredLight).div(middle));
}

/**
 * The blending of glassOutput: behind * colour + colour * alpha, which is (behind + light) * through. The alpha is light and may be above 1: the targets the view
 * draws into hold half floats. Colour factors only: the alpha channel of the canvas stays as it is.
 */
export function setGlassBlending(m: THREE.Material): void {
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.SrcColorFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
}

/** Puts the room where it belongs for a frame seen from `eye`. */
export function placeRoom(room: RoomUniforms, at: { center: Vec3; radius: number }, eye: Vec3): void {
  room.center.value.set(at.center[0] - eye[0], at.center[1] - eye[1], at.center[2] - eye[2]);
  room.radius.value = at.radius;
}
