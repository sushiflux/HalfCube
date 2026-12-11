// The faces that mirror a surrounding (AnalysisLook "environment"): the picture follows the mirrored viewing direction alone, so a dent or a kink of a face
// shows as a break in the reflected picture. There is no light source in it and no angle to one.
//
// The surrounding is the one the environment light of the graphics options is made of: the generated room (three.js RoomEnvironment, no image file). The
// analysis has no access to the renderer or to the filtered map of the view, so the room is looked at once from its middle on the processor, ray by ray, into a
// picture that covers every direction (an equirectangular table, indexed by the world direction, Z up like the view). What a ray hits is what the room's own
// materials give: the area lights are emissive, every other surface is lit diffuse by the room's point light. The values are bright (the lamps far above 1),
// so the table holds them on a tone curve; it is a picture to look at, not light for shading.
//
// The shader mirrors the direction to the eye in the normal (view space, as the zebra does), turns it into the world with the camera's own matrix, so the
// picture stays where it is in the world while the camera moves, in the perspective and in the orthographic view, and looks it up. The formulas of the table
// (the world direction of a texel, the texel of a direction) are plain functions, tested in Node.
import * as THREE from "three/webgpu";
import { dot, normalize, normalView, positionView, select, texture, vec2, vec3, cameraProjectionMatrix, cameraWorldMatrix, transformDirection } from "three/tsl";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { plainMaterial } from "./analysis-part.ts";
import { dot as dot3, normalize as normalize3, type Vec3 } from "./math.ts";

type Vec3Node = THREE.Node<"vec3">;

/** The size of the table: about a degree per texel, which keeps the edges of the lamps clean without a long first start of the analysis. */
export const ENVIRONMENT_WIDTH = 384;
export const ENVIRONMENT_HEIGHT = 192;

/** The tone curve of the table: value * EXPOSURE / (1 + value * EXPOSURE), so the lamps are white and the walls a light grey. */
export const ENVIRONMENT_EXPOSURE = 0.2;

/** The world direction (Z up) a texel of the table stands for: u = 0.5 is +X and a growing u turns towards +Y, v the height from straight down to straight up. */
export function directionOfTexel(u: number, v: number): Vec3 {
  const longitude = (u - 0.5) * 2 * Math.PI;
  const latitude = (v - 0.5) * Math.PI;
  const c = Math.cos(latitude);
  return [c * Math.cos(longitude), c * Math.sin(longitude), Math.sin(latitude)];
}

/** The place of a world direction in the table, u and v in 0..1 (the shader evaluates the same formula). */
export function texelOfDirection(direction: Vec3): [number, number] {
  const [x, y, z] = direction;
  return [Math.atan2(y, x) / (2 * Math.PI) + 0.5, Math.asin(Math.max(-1, Math.min(1, z / Math.hypot(x, y, z)))) / Math.PI + 0.5];
}

/** The same direction in the room's own frame: the room is built with Y up and the view has Z up, as the environment light of the view turns it. */
export const roomFrame = (world: Vec3): Vec3 => [world[0], world[2], -world[1]];

/** The camera as the shader sees it: its axes in the world (the columns of the camera matrix are right, up and back). */
export interface MirrorCamera {
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
}

/**
 * The world direction the shader looks up for a surface point: V is the unit vector to the eye (perspective: from the point in view space; orthographic:
 * straight back along the view), R = 2 (N.V) N - V the mirrored direction in view space, turned into the world by the camera's axes. The formula of
 * the shader, for the tests.
 */
export function mirroredDirection(camera: MirrorCamera, normalInView: Vec3, positionInView: Vec3, orthographic: boolean): Vec3 {
  const n = normalize3(normalInView);
  const v: Vec3 = orthographic ? [0, 0, 1] : normalize3([-positionInView[0], -positionInView[1], -positionInView[2]]);
  const k = 2 * dot3(n, v);
  const r: Vec3 = [n[0] * k - v[0], n[1] * k - v[1], n[2] * k - v[2]];
  const back: Vec3 = [-camera.forward[0], -camera.forward[1], -camera.forward[2]];
  return normalize3([0, 1, 2].map((i) => camera.right[i]! * r[0] + camera.up[i]! * r[1] + back[i]! * r[2]) as unknown as Vec3);
}

/** The sRGB byte of a linear value. */
const encode = (linear: number): number => {
  const c = Math.max(0, Math.min(1, linear));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
};

export const toneCurve = (radiance: number): number => (radiance * ENVIRONMENT_EXPOSURE) / (1 + radiance * ENVIRONMENT_EXPOSURE);

/** A box of the room as a ray from the middle of the room sees it: the box is the cube from -0.5 to 0.5 in its own frame. */
interface RoomBox {
  /** Turns a direction of the room into the frame of the box, row by row. */
  readonly turn: Float64Array;
  /** The middle of the room in the frame of the box. */
  readonly start: readonly [number, number, number];
  /** Seen from inside (the walls of the room) instead of from outside. */
  readonly inside: boolean;
  /** The radiance of an area light, which shines by itself; null for a surface that is lit. */
  readonly glow: number | null;
  /** How much of the light a lit surface gives back, over pi. */
  readonly albedo: number;
  /** The unit normals of the two sides across each axis of the box, in the room: the one towards the positive end, the other is its opposite. */
  readonly normals: readonly (readonly [number, number, number])[];
}

interface Room {
  readonly boxes: readonly RoomBox[];
  readonly light: { readonly x: number; readonly y: number; readonly z: number; readonly intensity: number; readonly cutoff: number };
}

/** The room as three.js builds it, read off once: every mesh of it is a cube with a place, a size and a turn of its own. */
function openRoom(): Room {
  const scene = new RoomEnvironment();
  try {
    scene.updateMatrixWorld(true);
    const boxes: RoomBox[] = [];
    let light: Room["light"] | null = null;
    const grey = (c: THREE.Color): number => (c.r + c.g + c.b) / 3;
    for (const child of scene.children) {
      const lamp = child as THREE.PointLight;
      if (lamp.isPointLight) {
        const at = lamp.getWorldPosition(new THREE.Vector3());
        // The fall-off of the light of the room is the square of the distance (its decay is 2).
        light = { x: at.x, y: at.y, z: at.z, intensity: lamp.intensity, cutoff: lamp.distance };
        continue;
      }
      const mesh = child as THREE.InstancedMesh;
      const material = mesh.material as THREE.MeshStandardMaterial & THREE.MeshLambertMaterial;
      for (let i = 0; i < (mesh.isInstancedMesh ? mesh.count : 1); i++) {
        const matrix = mesh.matrixWorld.clone();
        if (mesh.isInstancedMesh) {
          const own = new THREE.Matrix4();
          mesh.getMatrixAt(i, own);
          matrix.multiply(own);
        }
        const inverse = matrix.clone().invert();
        const e = inverse.elements;
        const start = new THREE.Vector3(0, 0, 0).applyMatrix4(inverse);
        const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
        boxes.push({
          turn: Float64Array.of(e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]),
          start: [start.x, start.y, start.z],
          inside: material.side === THREE.BackSide,
          glow: material.isMeshLambertMaterial ? grey(material.emissive) * material.emissiveIntensity : null,
          albedo: grey(material.color) / Math.PI,
          normals: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((n) => {
            const v = new THREE.Vector3(...(n as [number, number, number])).applyMatrix3(normalMatrix).normalize();
            return [v.x, v.y, v.z] as const;
          }),
        });
      }
    }
    if (!light) throw new Error("The environment room has no light.");
    return { boxes, light };
  } finally {
    scene.dispose();
  }
}

/** What a ray from the middle of the room sees along a unit direction of the room's frame: radiance as a number (the room is grey). */
function radianceAlong(room: Room, x: number, y: number, z: number): number {
  let near = Infinity, seen: RoomBox | null = null, side = 0;
  for (const box of room.boxes) {
    const m = box.turn;
    // Where the ray goes into the box and out of it again, and across which axis.
    let enter = -Infinity, leave = Infinity, enterAxis = 0, leaveAxis = 0;
    for (let k = 0; k < 3; k++) {
      const d = m[3 * k]! * x + m[3 * k + 1]! * y + m[3 * k + 2]! * z;
      const o = box.start[k]!;
      if (d === 0) {
        if (o < -0.5 || o > 0.5) leave = -Infinity;
        continue;
      }
      const a = (-0.5 - o) / d, b = (0.5 - o) / d;
      const first = a < b ? a : b, last = a < b ? b : a;
      if (first > enter) {
        enter = first;
        enterAxis = k;
      }
      if (last < leave) {
        leave = last;
        leaveAxis = k;
      }
    }
    if (enter > leave) continue;
    const t = box.inside ? leave : enter;
    if (t <= 0 || t >= near) continue;
    near = t;
    seen = box;
    side = box.inside ? leaveAxis : enterAxis;
  }
  if (!seen) return 0;
  if (seen.glow !== null) return seen.glow;
  // Every other surface: diffuse, lit by the point light of the room (its own cut-off and fall-off with the distance, no shadows), seen from the side the ray comes from.
  const [nx, ny, nz] = seen.normals[side]!;
  const turn = nx * x + ny * y + nz * z > 0 ? -1 : 1;
  const { light } = room;
  const lx = light.x - near * x, ly = light.y - near * y, lz = light.z - near * z;
  const square = lx * lx + ly * ly + lz * lz;
  const cosine = Math.max(0, (turn * (nx * lx + ny * ly + nz * lz)) / Math.sqrt(square));
  const share = light.cutoff > 0 ? square / (light.cutoff * light.cutoff) : 0;
  const fade = Math.max(0, 1 - share * share);
  return (seen.albedo * light.intensity * cosine * fade * fade) / Math.max(square, 0.01);
}

/** The table of the room: RGBA bytes, row 0 straight down, the sRGB encoding of the toned radiance (grey). */
export function bakeRoom(width: number = ENVIRONMENT_WIDTH, height: number = ENVIRONMENT_HEIGHT): Uint8Array {
  const room = openRoom();
  const data = new Uint8Array(width * height * 4);
  for (let j = 0, at = 0; j < height; j++) {
    for (let i = 0; i < width; i++, at += 4) {
      const [x, y, z] = roomFrame(directionOfTexel((i + 0.5) / width, (j + 0.5) / height));
      data[at] = data[at + 1] = data[at + 2] = encode(toneCurve(radianceAlong(room, x, y, z)));
      data[at + 3] = 255;
    }
  }
  return data;
}

/** The table of the room on the GPU; it is made on first use and shared by every view (a texture is uploaded by each renderer on its own). */
let shared: THREE.DataTexture | null = null;

export function environmentTexture(): THREE.DataTexture {
  if (shared) return shared;
  shared = new THREE.DataTexture(bakeRoom(), ENVIRONMENT_WIDTH, ENVIRONMENT_HEIGHT, THREE.RGBAFormat, THREE.UnsignedByteType);
  shared.colorSpace = THREE.SRGBColorSpace;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearFilter;
  shared.generateMipmaps = false;
  // The seam of the longitude closes, the poles do not.
  shared.wrapS = THREE.RepeatWrapping;
  shared.wrapT = THREE.ClampToEdgeWrapping;
  shared.needsUpdate = true;
  return shared;
}

/**
 * The unlit material of the look; the caller places it in the depth order of the body and disposes of it (not of the table, which stays for the next one).
 * V is the unit vector from the surface point to the eye (perspective: from the point in view space, orthographic: straight along the view), N the unit vertex
 * normal, R = 2 (N.V) N - V the mirrored direction; the camera's matrix turns it into the world, where the table is looked up.
 */
export function environmentMaterial(_environment: "room"): THREE.MeshBasicNodeMaterial {
  const n = normalize(normalView as Vec3Node);
  // The projection is perspective when its third column has -1 in the w row (the check three.js's own line material makes).
  const projection = cameraProjectionMatrix as unknown as { element(i: number): { element(j: number): THREE.Node<"float"> } };
  const perspective = projection.element(2).element(3).equal(-1);
  const toEye = select(perspective, normalize(positionView.negate()), vec3(0, 0, 1)) as Vec3Node;
  const reflection = n.mul(dot(n, toEye).mul(2)).sub(toEye) as Vec3Node;
  const world = transformDirection(reflection, cameraWorldMatrix) as Vec3Node;
  const longitude = world.y.atan(world.x).mul(1 / (2 * Math.PI)).add(0.5);
  const latitude = world.z.clamp(-1, 1).asin().mul(1 / Math.PI).add(0.5);
  const material = plainMaterial();
  material.colorNode = texture(environmentTexture(), vec2(longitude, latitude)).rgb;
  return material;
}
