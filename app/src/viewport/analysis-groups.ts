// The face groups of a mesh in the analysis view: the material that colours every group with its place in the theme's series of group colours
// (theme/group-colours.ts), lightly shaded so the shape can still be read, and the numbers on the faces. A number stands in a disc of the colour of its group,
// keeps its size on the screen, is hidden while its face looks away or something stands before it, and gives way to a number that is named before it.
import * as THREE from "three/webgpu";
import { abs, attribute, normalView, texture, vec2 } from "three/tsl";
import { worldPerPixelAt, isOrthographic } from "./camera.ts";
import { inkOn } from "../theme/group-colours.ts";
import { paintCanvas } from "./analysis-paint.ts";
import { pointOnScreen, type LayoutCamera, type Quad } from "./analysis-marker-layout.ts";
import { placeHidden, plainMaterial, type AnalysisFrame, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import { scaleTexels, scaleTexture } from "./analysis-scalar.ts";
import { add, boundsOfPositions, cross, dot, normalize, scale, sub, type Vec3 } from "./math.ts";
import { cutTolerance, restOfTriangle } from "./section-clip.ts";
import type { AnalysisNumber, NumberPlace, Triangle } from "./types.ts";

// ---- the colours ------------------------------------------------------------------------------------------------------------------

/** The colours of the groups of one view on the GPU; a theme change paints them again in place. */
export class GroupTable {
  readonly texture: THREE.DataTexture;
  readonly count: number;

  constructor(colours: readonly string[]) {
    this.count = colours.length;
    this.texture = scaleTexture({ kind: "bands", colours });
  }

  recolour(colours: readonly string[]): void {
    (this.texture.image.data as Uint8Array).set(scaleTexels({ kind: "bands", colours }).data);
    this.texture.needsUpdate = true;
  }
}

/** How bright a face is that is seen edge-on, and one that faces the viewer. */
const SHADE = { low: 0.74, high: 1 } as const;

export function groupsMaterial(table: GroupTable): THREE.MeshBasicNodeMaterial {
  // Both sides, also because a mesh may be open or turned inside out.
  const material = plainMaterial();
  const at = attribute<"float">("analysisValue", "float").add(0.5).div(table.count);
  const facing = abs(normalView.z);
  material.colorNode = texture(table.texture, vec2(at, 0.5)).rgb.mul(facing.mul(SHADE.high - SHADE.low).add(SHADE.low));
  return material;
}

// ---- the numbers ------------------------------------------------------------------------------------------------------------------

/** The size of a disc in CSS px: its radius for one or two digits, and the line around it. */
export const DISC_RADIUS_PX = 9.5;
export const DISC_LINE_PX = 1.2;
const CANVAS_PX = 26;
/** A face that is seen more slanted than this (the cosine of the angle) has no number: the disc would stand across its edge. */
const LEAST_FACING = 0.15;
/** Over the lines and stripes on the faces, below the marks at points. */
const RENDER_ORDER = 48;

const toEye = (camera: LayoutCamera, point: Vec3): Vec3 => {
  if (isOrthographic(camera.view)) return [-camera.forward[0], -camera.forward[1], -camera.forward[2]];
  const d = sub(camera.eye, point);
  const l = Math.hypot(...d) || 1;
  return [d[0] / l, d[1] / l, d[2] / l];
};

/** A face that is seen at least this directly keeps its number at the first place, also when another place of the group faces the viewer more. */
const ENOUGH_FACING = 0.45;

/**
 * Where a number stands for a camera: at its first place as long as that faces the viewer well, else at the place of its group that does so most. The places a
 * section hides do not count. Null when the viewer sees none of them.
 */
export function placeOfNumber(camera: LayoutCamera, number: AnalysisNumber, hidden: (place: NumberPlace) => boolean = () => false): NumberPlace | null {
  let best: NumberPlace | null = null;
  let most: number = LEAST_FACING;
  for (const place of [number, ...(number.others ?? [])]) {
    const facing = dot(place.normal, toEye(camera, place.point));
    if (facing < most || hidden(place)) continue;
    if (place === number && facing >= ENOUGH_FACING) return place;
    // The first place is left only for one that is clearly better, so a number does not jump between two places that are alike.
    best = place;
    most = place === number ? Math.min(1, facing + 0.1) : facing;
  }
  return best;
}

/** What a section leaves of a triangle, null for nothing. */
type Rest = (triangle: Triangle) => { middle: Vec3; area: number } | null;

/** Where a number stands when a section hides all its places: in the middle of the largest rest of its triangles that faces the viewer. */
export function placeOnRest(camera: LayoutCamera, number: AnalysisNumber, restOf: Rest): NumberPlace | null {
  let best: NumberPlace | null = null;
  let largest = 0;
  for (const triangle of number.triangles?.() ?? []) {
    const rest = restOf(triangle);
    if (!rest || rest.area <= largest) continue;
    const [a, b, c] = triangle;
    const normal = normalize(cross(sub(b, a), sub(c, a)));
    if (dot(normal, toEye(camera, rest.middle)) < LEAST_FACING) continue;
    best = { point: rest.middle, normal };
    largest = rest.area;
  }
  return best;
}

/** How many directions a group is looked at from: the six sides and the eight corners of a cube. */
const DIRECTIONS = 14;

/** The direction of those a normal of any length runs along most. */
export function directionOf(x: number, y: number, z: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const most = Math.max(ax, ay, az);
  // The share of the normal along the nearest corner direction (1, 1, 1) / sqrt 3 against the one along the nearest axis.
  if ((ax + ay + az) * Math.sqrt(1 / 3) > most) return 6 + (x < 0 ? 1 : 0) + (y < 0 ? 2 : 0) + (z < 0 ? 4 : 0);
  if (most === ax) return x < 0 ? 1 : 0;
  if (most === ay) return y < 0 ? 3 : 2;
  return z < 0 ? 5 : 4;
}

/**
 * For every wanted group of the triangles of a mesh the places its number can stand at: for each direction the group faces the middle of the largest triangle that
 * looks that way. `groupOf` gives the group of a triangle. A flat group has one place, a ball fourteen.
 */
export function numberPlaces(positions: ArrayLike<number>, indices: ArrayLike<number>, groupOf: ArrayLike<number>, wanted: ReadonlySet<number>): Map<number, NumberPlace[]> {
  // Per wanted group and direction the squared length of the largest normal and its triangle.
  const slots = new Map([...wanted].map((group, i) => [group, i]));
  const largest = new Float64Array(slots.size * DIRECTIONS), triangle = new Int32Array(slots.size * DIRECTIONS).fill(-1);
  for (let t = 0; t < indices.length / 3; t++) {
    const slot = slots.get(groupOf[t]!);
    if (slot === undefined) continue;
    const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
    const ux = positions[b]! - positions[a]!, uy = positions[b + 1]! - positions[a + 1]!, uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!, vy = positions[c + 1]! - positions[a + 1]!, vz = positions[c + 2]! - positions[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const size = x * x + y * y + z * z;
    const at = slot * DIRECTIONS + directionOf(x, y, z);
    if (!(size > largest[at]!)) continue;
    largest[at] = size;
    triangle[at] = t;
  }
  const placeOf = (t: number): NumberPlace => {
    const [a, b, c] = [0, 1, 2].map((k): Vec3 => {
      const i = indices[t * 3 + k]! * 3;
      return [positions[i]!, positions[i + 1]!, positions[i + 2]!];
    }) as [Vec3, Vec3, Vec3];
    return { point: scale(add(a, add(b, c)), 1 / 3), normal: normalize(cross(sub(b, a), sub(c, a))) };
  };
  return new Map([...slots].map(([group, slot]) => [group, [...triangle.subarray(slot * DIRECTIONS, (slot + 1) * DIRECTIONS)].filter((t) => t >= 0).map(placeOf)]));
}

/** The largest triangle of a group and the six that reach farthest along the axes. */
const KEPT = 7;

/**
 * For every wanted group a few of its triangles: the largest one, and for both directions of each axis the one that reaches farthest (of
 * several that do, the one that lies farthest out as a whole). A plane across an axis
 * that leaves anything of the group leaves something of one of them.
 */
export function numberTriangles(positions: ArrayLike<number>, indices: ArrayLike<number>, groupOf: ArrayLike<number>, wanted: ReadonlySet<number>): Map<number, Triangle[]> {
  const slots = new Map([...wanted].map((group, i) => [group, i]));
  const most = new Float64Array(slots.size * KEPT).fill(-Infinity), next = most.slice(), triangle = new Int32Array(slots.size * KEPT).fill(-1);
  const offer = (at: number, value: number, second: number, t: number): void => {
    if (value < most[at]! || (value === most[at] && second <= next[at]!)) return;
    most[at] = value;
    next[at] = second;
    triangle[at] = t;
  };
  const cornerOf = (t: number, k: number): Vec3 => {
    const i = indices[t * 3 + k]! * 3;
    return [positions[i]!, positions[i + 1]!, positions[i + 2]!];
  };
  for (let t = 0; t < indices.length / 3; t++) {
    const slot = slots.get(groupOf[t]!);
    if (slot === undefined) continue;
    const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
    const ux = positions[b]! - positions[a]!, uy = positions[b + 1]! - positions[a + 1]!, uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!, vy = positions[c + 1]! - positions[a + 1]!, vz = positions[c + 2]! - positions[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const size = x * x + y * y + z * z;
    // A triangle without an area has no side to stand on.
    if (!(size > 0)) continue;
    offer(slot * KEPT, size, 0, t);
    for (let k = 0; k < 3; k++) {
      const p = positions[a + k]!, q = positions[b + k]!, r = positions[c + k]!;
      offer(slot * KEPT + 1 + k, Math.max(p, q, r), p + q + r, t);
      offer(slot * KEPT + 4 + k, -Math.min(p, q, r), -(p + q + r), t);
    }
  }
  return new Map([...slots].map(([group, slot]) => {
    const kept = new Set(triangle.subarray(slot * KEPT, (slot + 1) * KEPT));
    return [group, [...kept].filter((t) => t >= 0).map((t): Triangle => [cornerOf(t, 0), cornerOf(t, 1), cornerOf(t, 2)])];
  }));
}

/**
 * The quads of the numbers for a camera, null for one that is not shown. The disc is moved towards the eye by its own size, so that the face it stands on does
 * not cut into it, and still lies behind what stands before that face. `hidden`: whether a section hides a place of a number. `restOf`: what
 * the section leaves of a triangle of a number; absent or null for a number it does not touch.
 */
export function layoutNumbers(camera: LayoutCamera, numbers: readonly AnalysisNumber[], hidden: (number: AnalysisNumber, place: NumberPlace) => boolean = () => false, restOf: (number: AnalysisNumber) => Rest | null = () => null): (Quad | null)[] {
  const taken: { x: number; y: number }[] = [];
  return numbers.map((number) => {
    const rest = restOf(number);
    const place = placeOfNumber(camera, number, (p) => hidden(number, p)) ?? (rest && placeOnRest(camera, number, rest));
    if (!place) return null;
    const { point, normal } = place;
    const eye = toEye(camera, point);
    const screen = pointOnScreen(camera, point);
    if (!screen || screen.x < -CANVAS_PX || screen.y < -CANVAS_PX || screen.x > camera.lens.width + CANVAS_PX || screen.y > camera.lens.height + CANVAS_PX) return null;
    if (taken.some((t) => Math.hypot(t.x - screen.x, t.y - screen.y) < 2 * DISC_RADIUS_PX + DISC_LINE_PX)) return null;
    taken.push(screen);
    const shift = Math.min((DISC_RADIUS_PX + DISC_LINE_PX) * screen.wpp / Math.max(LEAST_FACING, dot(normal, eye)), screen.depth / 2);
    const centre: Vec3 = [point[0] + eye[0] * shift, point[1] + eye[1] * shift, point[2] + eye[2] * shift];
    const size = CANVAS_PX * worldPerPixelAt(camera.view, camera.lens, dot(sub(centre, camera.eye), camera.forward));
    return { centre, width: size, height: size };
  });
}

function paintNumber(ctx: CanvasRenderingContext2D, n: number, fill: string, line: string): void {
  const middle = CANVAS_PX / 2;
  ctx.beginPath();
  ctx.arc(middle, middle, DISC_RADIUS_PX, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = DISC_LINE_PX;
  ctx.strokeStyle = line;
  ctx.stroke();
  ctx.font = `700 ${n < 10 ? 12 : n < 100 ? 11 : 9}px Geist, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = inkOn(fill);
  ctx.fillText(String(n), middle, middle + 0.5);
}

export function createNumbersPart(host: AnalysisHost): AnalysisPart<AnalysisNumber> {
  const group = new THREE.Group();
  const quad = new THREE.PlaneGeometry(1, 1);
  let content: readonly AnalysisNumber[] = [];
  let discs: { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial }[] = [];
  let frame: AnalysisFrame | null = null;
  const orientation = new THREE.Quaternion();
  const basis = new THREE.Matrix4();

  const clear = (): void => {
    for (const { mesh, material } of discs) {
      mesh.removeFromParent();
      material.map?.dispose();
      material.dispose();
    }
    discs = [];
  };
  const build = (): void => {
    clear();
    const style = host.style();
    const colours = style.analysis.groups;
    discs = content.map((item) => {
      const map = paintCanvas(CANVAS_PX, CANVAS_PX, host.pixelRatio(), (ctx) => paintNumber(ctx, item.number, colours[item.colour % colours.length]!, style.lines.bodyEdge.color));
      const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(quad, material);
      mesh.renderOrder = RENDER_ORDER;
      mesh.frustumCulled = false;
      mesh.visible = false;
      group.add(mesh);
      return { mesh, material };
    });
    if (frame) updateFrame(frame);
  };
  function updateFrame(next: AnalysisFrame): void {
    frame = next;
    if (discs.length === 0) return;
    const { right, up, forward } = next;
    orientation.setFromRotationMatrix(basis.makeBasis(new THREE.Vector3(...right), new THREE.Vector3(...up), new THREE.Vector3(-forward[0], -forward[1], -forward[2])));
    const plane = host.cut();
    const rest: Rest | null = plane && ((t) => restOfTriangle(t, plane, cutTolerance(boundsOfPositions(t.flat()))));
    const hidden = (number: AnalysisNumber, place: NumberPlace): boolean => number.bodyId !== undefined && placeHidden(host, place.point, [number.bodyId]);
    layoutNumbers(next, content, hidden, (number) => (number.bodyId !== undefined && host.isCut(number.bodyId) ? rest : null)).forEach((q, i) => {
      const { mesh } = discs[i]!;
      mesh.visible = q !== null;
      if (!q) return;
      mesh.position.set(...q.centre);
      mesh.quaternion.copy(orientation);
      mesh.scale.set(q.width, q.height, 1);
    });
  }

  return {
    group,
    set(next) {
      content = next;
      build();
    },
    restyle: build,
    bodiesChanged: () => undefined,
    // Which numbers a section hides is looked at in every frame.
    shownChanged: () => undefined,
    updateFrame,
    info: (): Readonly<Record<string, number>> => (discs.length === 0 ? {} : { numbers: discs.length, shown: discs.filter((d) => d.mesh.visible).length }),
    dispose() {
      clear();
      quad.dispose();
      group.removeFromParent();
    },
  };
}
