// The look of a body made of the triangles of a mesh file: its triangles show as fine lines in the colour of the body edges, thinner than those and below them,
// so it is told from an exact body at a glance. Where the triangles get small on the screen the lines fade out, so a fine mesh does not turn into a dark blot.
//
// This part has no content of its own: it draws the bodies of the host that are meshes. The lines are drawn by one more pass over the same triangles with
// the distance to the nearest side in the shader, so even a large mesh needs no list of its sides.
import * as THREE from "three/webgpu";
import { attribute, float, fwidth, materialOpacity, max, min, smoothstep, uniform, vec3 } from "three/tsl";
import { hangIn, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import { bodyDepthSlot, FACE_OFFSET_FACTOR, FACE_OFFSET_UNITS } from "./depth.ts";
import { rebase, xyzLike, type XyzArray } from "./render-origin.ts";
import { linearAlpha } from "./sketch/band-colour.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { REFLECT_PROPERTY } from "./three-quality.ts";
import type { BodyData } from "./types.ts";

/** How much of the edge colour is in a line; the rest is the face under it. */
export const MESH_LINE_SHARE = 0.62;
/** Half the width of a line, CSS px: each of the two triangles of a side draws its half. */
const HALF_WIDTH_PX = 0.45;
/** The lines are gone where the lowest height of a triangle is below the first number of CSS px, and full from the second on. */
const FADE_PX = [5, 12] as const;
/** Below the edges of the bodies (2), over their faces. */
const RENDER_ORDER = 1.9;
/**
 * A larger mesh is drawn without its lines. The pass holds 48 bytes per triangle on the GPU beside the 88 of the body; a mesh of this size fills the view
 * with triangles far below the size the lines fade out at.
 */
export const MAX_LINED_TRIANGLES = 1_500_000;

type Vec4Node = THREE.Node<"vec4">;

/** Corner after corner: 1 at the corner's own place of three, 0 at the others, as bytes (the fourth only fills up). */
export function cornerWeights(triangles: number): Uint8Array {
  const out = new Uint8Array(triangles * 12);
  for (let k = 0; k < triangles; k++) {
    out[12 * k] = 255;
    out[12 * k + 5] = 255;
    out[12 * k + 10] = 255;
  }
  return out;
}

/** The corners of all triangles one after the other. The bodies of the engine are like that already; any other is written out. */
export function ownCorners(body: Pick<BodyData, "positions" | "indices">): XyzArray {
  const { positions, indices } = body;
  if (positions.length === 3 * indices.length && indices.every((v, i) => v === i)) return positions;
  const out = xyzLike(positions, 3 * indices.length);
  for (let i = 0; i < indices.length; i++) for (let a = 0; a < 3; a++) out[3 * i + a] = positions[3 * indices[i]! + a]!;
  return out;
}

/** The bodies whose triangles are drawn as lines. */
export const linedBodies = (bodies: readonly BodyData[]): BodyData[] => bodies.filter((b) => b.mesh === true && b.indices.length > 0 && b.indices.length / 3 <= MAX_LINED_TRIANGLES);

interface Drawn {
  readonly data: BodyData;
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;
}

/** The widths are CSS px: `device` is the number of device pixels one of them has, kept up to date by the part. */
function lineMaterial(device: THREE.Node<"float">): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const weight = (attribute("meshCorner", "vec4") as unknown as Vec4Node).xyz;
  // How fast the weights change from pixel to pixel: the distance to a side in pixels, and the height of the triangle over it, follow from it.
  const change = max(fwidth(weight), vec3(1e-7));
  const near = weight.div(change);
  const distance = min(min(near.x, near.y), near.z);
  const height = float(1).div(max(max(change.x, change.y), change.z));
  const half = device.mul(HALF_WIDTH_PX);
  const line = float(1).sub(smoothstep(half.sub(0.5), half.add(0.5), distance));
  material.opacityNode = line.mul(smoothstep(device.mul(FADE_PX[0]), device.mul(FADE_PX[1]), height)).mul(materialOpacity);
  return material;
}

export function createMeshLinesPart(host: AnalysisHost): AnalysisPart<never> {
  const group = new THREE.Group();
  const cutGroup = new THREE.Group();
  const device = uniform(host.pixelRatio());
  let drawn: Drawn[] = [];

  const home = (data: BodyData): THREE.Group => (host.isCut(data.id) ? cutGroup : group);

  const look = (d: Drawn): void => {
    const style = host.style();
    d.material.color.set(style.lines.bodyEdge.color);
    d.material.opacity = linearAlpha(style.lines.bodyEdge.color, style.body.top, MESH_LINE_SHARE);
  };
  const make = (data: BodyData): Drawn => {
    const geometry = new THREE.BufferGeometry();
    const local = rebase(ownCorners(data));
    geometry.setAttribute("position", new THREE.BufferAttribute(local.positions, 3));
    geometry.setAttribute("meshCorner", new THREE.BufferAttribute(cornerWeights(data.indices.length / 3), 4, true));
    const material = lineMaterial(device);
    material.polygonOffset = true;
    material.polygonOffsetFactor = FACE_OFFSET_FACTOR - 1;
    material.polygonOffsetUnits = FACE_OFFSET_UNITS - 1;
    (material as unknown as Record<string, number>)[REFLECT_PROPERTY] = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(local.anchor[0], local.anchor[1], local.anchor[2]);
    mesh.frustumCulled = false;
    mesh.renderOrder = RENDER_ORDER;
    home(data).add(mesh);
    const d: Drawn = { data, mesh, geometry, material };
    look(d);
    return d;
  };
  const drop = (d: Drawn): void => {
    d.mesh.removeFromParent();
    d.geometry.dispose();
    d.material.dispose();
  };

  return {
    group,
    cutGroup,
    set: () => undefined,
    restyle: () => drawn.forEach(look),
    bodiesChanged() {
      // A body with the same triangles keeps what it has, also when its record is another one (its transparency or its component changed).
      const before = new Map(drawn.map((d) => [d.data.positions, d]));
      drawn = linedBodies(host.bodies()).map((data) => {
        const known = before.get(data.positions);
        before.delete(data.positions);
        return known ? { ...known, data } : make(data);
      });
      before.forEach(drop);
      for (const d of drawn) hangIn(home(d.data), d.mesh);
      for (const d of drawn) setDepthSlot(d.material, bodyDepthSlot(Math.max(0, host.bodyIndex(d.data.id))), host.reversedDepth());
    },
    shownChanged() {
      device.value = host.pixelRatio();
      for (const d of drawn) hangIn(home(d.data), d.mesh);
    },
    updateFrame: () => undefined,
    info: (): Readonly<Record<string, number>> => (drawn.length === 0 ? {} : { bodies: drawn.length, devicePixels: device.value, triangles: drawn.reduce((n, d) => n + d.data.indices.length / 3, 0) }),
    dispose() {
      drawn.forEach(drop);
      drawn = [];
      group.removeFromParent();
      cutGroup.removeFromParent();
    },
  };
}
