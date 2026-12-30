// The scene of a picture from the document and the shown model: a snapshot. takeSnapshot keeps what is there at that moment (the document, the bodies with
// their display meshes, the camera; none of them is ever changed in place), so what the user builds afterwards does not reach the picture. The fine meshes
// come from the engine after that; one that belongs to a newer body is not taken, the display mesh of the snapshot stands in for it.
//
// A body is one mesh, however often it is there: its places are instances. Everything is in metres about the middle of the scene, worked out in 64 bits.
import { placedBox, placesOfBodies, type PlacedBody } from "../assembly/placed-bodies.ts";
import { IDENTITY_PLACEMENT, applyPlacement, type Placement } from "../assembly/placement.ts";
import type { BoundingBox } from "../engine/generated/protocol.ts";
import { allBodies, opacityOfTransparency, transparencyOf } from "../document/body-transparency.ts";
import { renderSetupOf } from "../document/render-setup.ts";
import { picturesOfTexture } from "../document/surface.ts";
import type { Body, HalfCubeDocument, RenderSetup, SurfacePicture, SurfaceTexture } from "../document/types.ts";
import { isCommandError } from "../engine/errors.ts";
import { PLAIN_LOOK, viewLookOf, type AppearanceLook } from "../materials/appearance.ts";
import { POLISHED_ROUGHNESS } from "../materials/glass.ts";
import { finished, type Portioned } from "../materials/portions.ts";
import { brightnessWork, COAT_ROUGHNESS, pixelsFor, type SurfacePixels } from "../materials/surface-pixels.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { BodyView, ModelView } from "../model/editors.ts";
import { floats, uints } from "../model/payload.ts";
import { gradientColours, worldLights, type WorldLight } from "../lights/world-lights.ts";
import type { CameraPose } from "../viewport/types.ts";
import { cross, normalize, scale, type Vec3 } from "../viewport/math.ts";
import { quatRotate } from "../viewport/rotation.ts";
import { renderCamera, toScene } from "./camera.ts";
import { checkScene } from "./check.ts";
import { glowBoosts, type GlowingPart } from "./glow-light.ts";
import {
  MAX_RENDER_PAYLOAD_BYTES,
  MAX_RENDER_TEXTURE_PIXELS,
  RENDER_PAYLOAD_ALIGNMENT,
  RenderProtocolError,
  readToProgram,
  type RenderBuffer,
  type RenderColor,
  type RenderInstance,
  type RenderLook,
  type RenderMesh,
  type RenderOwnLamp,
  type RenderSurface,
  type RenderTexture,
  type RenderVec3,
  type SceneMessage,
} from "./generated/protocol.ts";
import { lightOf, linearColor, surroundingsLightOf } from "./light.ts";

export interface SceneSnapshot {
  readonly doc: HalfCubeDocument;
  readonly setup: Readonly<RenderSetup>;
  readonly bodies: ReadonlyMap<string, BodyView>;
  readonly places: readonly PlacedBody[];
  readonly pose: CameraPose;
  /** The vertical angle the pose is meant for (radians); absent: that of the 3D view. */
  readonly viewFovY?: number | undefined;
}

/** Points relative to an origin (mm), as the engine answers them. */
export interface FineMesh {
  origin: Vec3;
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  indices: ArrayLike<number>;
  triangleFace: ArrayLike<number>;
}

/** Meshes by the key of their body (BodyResult.meshKey stands for its geometry), so the next picture of the same bodies asks for nothing. */
export type FineMeshes = Map<string, FineMesh>;

/** A body without an appearance: one fixed neutral surface, not the colour of the interface. */
export { PLAIN_LOOK };
/** Clear matter has its colour after that much of it (m): a window of 4 mm lets 95 % through, the long way through its edge is green. */
const CLEAR_DEPTH = 0.05;
/** What the 3D view draws as polished is smooth here: the little roughness it needs for its soft highlights would make a pane milky. Frosted stays frosted. */
const polished = (roughness: number): number => Math.max(0, (roughness - POLISHED_ROUGHNESS) / (1 - POLISHED_ROUGHNESS));
const lighter = ({ r, g, b }: RenderColor, part: number): RenderColor => ({ r: r + (1 - r) * part, g: g + (1 - g) * part, b: b + (1 - b) * part });
const IOR = { glass: 1.5, acrylic: 1.49 } as const;

/**
 * `places`: what is shown when that is not simply every visible body at its place (an isolation, the exploded view). Null when there is nothing to see.
 */
export function takeSnapshot(doc: HalfCubeDocument, view: Pick<ModelView, "bodies">, pose: CameraPose, places?: readonly PlacedBody[], viewFovY?: number): SceneSnapshot | null {
  const bodies = new Map(view.bodies.filter((b) => b.mesh.indices.length > 0).map((b) => [b.id, b]));
  const shown = (places ?? placesOfBodies(doc, [...bodies.keys()])).filter((p) => bodies.has(p.body));
  if (shown.length === 0) return null;
  return { doc, setup: renderSetupOf(doc), bodies, places: [...shown], pose: { ...pose, target: [...pose.target], eye: [...pose.eye], up: [...pose.up] }, viewFovY };
}

/** The body of a snapshot is not the one any more that the engine has. */
export class OtherBodyError extends Error {}

/**
 * Asks the engine for the fine mesh of every shown body that `known` does not have; returns those of this snapshot alone. Rejects with the engine's error. A body that is
 * another one by now has no fine mesh, its picture shows the display mesh; with `exact` it rejects with OtherBodyError instead.
 */
export async function fetchFineMeshes(
  snapshot: SceneSnapshot,
  analysis: Pick<AnalysisService, "request">,
  known: FineMeshes,
  { signal, progress, exact = false }: { signal?: AbortSignal; progress?: (part: number) => void; exact?: boolean } = {},
): Promise<FineMeshes> {
  const out: FineMeshes = new Map();
  const wanted = [...new Set(snapshot.places.map((p) => p.body))].map((id) => snapshot.bodies.get(id)!);
  for (const [i, body] of wanted.entries()) {
    signal?.throwIfAborted();
    progress?.(i / wanted.length);
    const have = known.get(body.meshKey);
    // The triangles of a mesh body are all there is of it.
    const mesh = have ?? (body.kind === "mesh" ? null : await fineMesh(body, analysis, exact, signal));
    if (mesh) out.set(body.meshKey, mesh);
  }
  signal?.throwIfAborted();
  return out;
}

export async function fineMesh(body: BodyView, analysis: Pick<AnalysisService, "request">, exact: boolean, signal?: AbortSignal): Promise<FineMesh | null> {
  const another = (): null => {
    if (exact) throw new OtherBodyError(`Body ${body.id} is not the one any more that is to be shown.`);
    return null;
  };
  let answer;
  try {
    answer = await analysis.request({ type: "render.mesh", body: body.id }, { signal });
  } catch (error) {
    // The body is another one by now, or gone: the snapshot has its display mesh.
    if (isCommandError(error) && (error.code === "unknown_body" || error.code === "unsuitable_body")) return another();
    throw error;
  }
  const { message: m, payload } = answer;
  if (m.meshKey !== body.meshKey) return another();
  if (m.triangleCount === 0) return null;
  const what = (name: string): string => `${name} of the fine mesh of body ${body.id}`;
  return {
    origin: [m.origin.x, m.origin.y, m.origin.z],
    positions: floats(payload, m.positions, what("positions")),
    normals: floats(payload, m.normals, what("normals")),
    indices: uints(payload, m.indices, what("indices")),
    triangleFace: uints(payload, m.triangleFace, what("triangleFace")),
  };
}

/** The middle and the half diagonal of what is shown, and its lowest point (mm). */
export interface SceneBounds {
  readonly center: Vec3;
  readonly radius: number;
  readonly bottom: number;
}

/** The box around everything that is added to it. */
export class BoundsOf {
  private readonly low: [number, number, number] = [Infinity, Infinity, Infinity];
  private readonly high: [number, number, number] = [-Infinity, -Infinity, -Infinity];

  add(box: BoundingBox, at: Placement | undefined): void {
    const { min, max } = placedBox(box, at);
    [min.x, min.y, min.z].forEach((v, i) => (this.low[i] = Math.min(this.low[i]!, v)));
    [max.x, max.y, max.z].forEach((v, i) => (this.high[i] = Math.max(this.high[i]!, v)));
  }

  get(): SceneBounds {
    const { low, high } = this;
    const center: Vec3 = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2];
    // Never nothing: the lamps are placed by it.
    return { center, radius: Math.max(Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2, 0.001), bottom: low[2] };
  }
}

export function sceneBounds(snapshot: Pick<SceneSnapshot, "places" | "bodies">): SceneBounds {
  const bounds = new BoundsOf();
  for (const place of snapshot.places) bounds.add(snapshot.bodies.get(place.body)!.bbox, place.at);
  return bounds.get();
}

/** One buffer after the other, each at a multiple of the alignment. */
class Payload {
  private readonly parts: { offset: number; work: Portioned<Uint8Array> }[] = [];
  private length = 0;

  add(values: Float32Array | Uint32Array): RenderBuffer {
    return this.later(values.byteLength, ready(new Uint8Array(values.buffer, values.byteOffset, values.byteLength)));
  }

  /** Keeps room for bytes that are worked out when everything has its place. */
  later(byteLength: number, work: Portioned<Uint8Array>): RenderBuffer {
    const offset = Math.ceil(this.length / RENDER_PAYLOAD_ALIGNMENT) * RENDER_PAYLOAD_ALIGNMENT;
    this.length = offset + byteLength;
    if (this.length > MAX_RENDER_PAYLOAD_BYTES) throw new RenderProtocolError("scene", `has more than ${MAX_RENDER_PAYLOAD_BYTES} bytes`);
    this.parts.push({ offset, work });
    return { offset, byteLength };
  }

  *bytes(): Portioned<ArrayBuffer> {
    const out = new Uint8Array(this.length);
    for (const { offset, work } of this.parts) {
      out.set(yield* work, offset);
      yield;
    }
    return out.buffer;
  }
}

// oxlint-disable-next-line require-yield -- it is there already
function* ready(bytes: Uint8Array): Portioned<Uint8Array> {
  return bytes;
}

/** A picture as its use wants it: with its colours, or one brightness per pixel. */
function* textureBytes(t: SurfaceTexture, found: SurfacePixels, kind: RenderTexture["kind"]): Portioned<Uint8Array> {
  const pixels = yield* pixelsFor(t, found);
  return kind === "color" ? pixels.rgba : yield* brightnessWork(pixels);
}

/** The pictures of a scene, each use of one once: as a colour with its colours, as a roughness or a height with its brightness. */
class Textures {
  readonly list: RenderTexture[] = [];
  private readonly index = new Map<string, number>();
  private readonly pixels: ReadonlyMap<string, SurfacePixels>;
  private readonly payload: Payload;
  /** The pixels of all in the list. */
  private count = 0;

  constructor(pixels: ReadonlyMap<string, SurfacePixels>, payload: Payload) {
    this.pixels = pixels;
    this.payload = payload;
  }

  /** Undefined: the surface has no such picture, or it is not there; the plain value stands in for it, as in the 3D view. */
  private of(t: SurfaceTexture, picture: SurfacePicture | undefined, kind: RenderTexture["kind"]): number | undefined {
    const found = picture && this.pixels.get(picture.checksum);
    if (!found) return undefined;
    const key = `${kind}:${t.seamless ? "seamless:" : ""}${picture.checksum}`;
    let at = this.index.get(key);
    if (at === undefined) {
      // Asked before anything is made of it: a document may show each of its pictures in several ways, and all of them together would fill the memory.
      this.count += found.width * found.height;
      if (this.count > MAX_RENDER_TEXTURE_PIXELS) throw new RenderProtocolError("scene.textures", `have more than ${MAX_RENDER_TEXTURE_PIXELS} pixels together`);
      const { width, height } = found;
      at = this.list.push({ width, height, kind, pixels: this.payload.later(width * height * (kind === "color" ? 4 : 1), textureBytes(t, found, kind)) }) - 1;
      this.index.set(key, at);
    }
    return at;
  }

  surface(t: SurfaceTexture): RenderSurface | undefined {
    const strength = t.strength ?? 1;
    // At no strength only the plain values are left.
    if (strength === 0) return undefined;
    const color = this.of(t, t.color, "color"), roughness = this.of(t, t.roughness, "value"), height = t.relief ? this.of(t, t.height, "value") : undefined;
    if (color === undefined && roughness === undefined && height === undefined) return undefined;
    return {
      ...(color === undefined ? {} : { color }),
      ...(roughness === undefined ? {} : { roughness }),
      ...(height === undefined ? {} : { height }),
      tileWidth: t.tileWidth / 1000,
      tileHeight: t.tileHeight / 1000,
      rotation: t.rotation,
      relief: height === undefined ? 0 : (t.relief! * strength) / 1000,
      strength,
    };
  }
}

/** Every different surface once. */
class Looks {
  readonly list: RenderLook[] = [];
  private readonly index = new Map<string, number>();
  private readonly textures: Textures;

  constructor(textures: Textures) {
    this.textures = textures;
  }

  /** `fades`: the body comes or goes in the course of a film. `boost`: of its glow (glow-light.ts). */
  of(look: AppearanceLook | null, body: Pick<Body, "transparency">, fades = false, boost = 1): number {
    const { color, metalness, roughness } = look ?? PLAIN_LOOK;
    const through = transparencyOf(body);
    // Glass is glass by itself (clear) or as soon as the body is see-through; any other see-through body is partly not there.
    const glass = look?.glass !== undefined && (look.clear !== undefined || through > 0) ? look.glass : null;
    const own = linearColor(color);
    // Clear matter takes its colour with its thickness: a pane hardly, a block or an edge clearly. Matter the user made see-through has the colour he sees.
    const clear = glass !== null && look?.clear !== undefined;
    const entry: RenderLook = {
      color: glass && !clear ? lighter(own, through / 100) : own,
      metalness,
      roughness: glass ? polished(roughness) : roughness,
      ...(clear ? { depth: CLEAR_DEPTH / opacityOfTransparency(through) } : {}),
      transmission: glass ? 1 : 0,
      ior: glass ? IOR[glass] : 1.45,
      opacity: glass ? 1 : opacityOfTransparency(through),
      ...(fades ? { fades } : {}),
    };
    const surface = look?.texture && this.textures.surface(look.texture);
    if (surface) entry.surface = surface;
    if (look?.clearcoat) entry.coat = { weight: look.clearcoat, roughness: COAT_ROUGHNESS };
    if (look?.glow) {
      const { r, g, b } = linearColor(look.glow.color), strength = look.glow.strength * boost;
      entry.glow = { r: r * strength, g: g * strength, b: b * strength };
    }
    const key = JSON.stringify(entry);
    let at = this.index.get(key);
    if (at === undefined) {
      at = this.list.push(entry) - 1;
      this.index.set(key, at);
    }
    return at;
  }
}

/**
 * The scene message and its payload. Throws RenderProtocolError when the scene is beyond a limit of the protocol: it is read by the same reader as in the
 * main process, so what is returned is taken there. `pictures`: the decoded pictures of the surfaces by checksum (picturesIn).
 */
export const buildScene = (snapshot: SceneSnapshot, fine: ReadonlyMap<string, FineMesh>, id: number, pictures?: ReadonlyMap<string, SurfacePixels>, around?: LightPixels): BuiltScene => finished(sceneWork(snapshot, fine, id, pictures, undefined, around));

export interface BuiltScene {
  message: SceneMessage;
  payload: ArrayBuffer;
  /** Of every instance: where the origin of its mesh lies in the coordinates of the body (mm). */
  origins: readonly Vec3[];
}

/** What a film adds to the scene its pictures are made from. */
export interface FilmScene {
  /** What the bodies reach in all pictures together: light and ground stand by it and stay where they are. */
  readonly bounds: SceneBounds;
  /** The bodies that are only partly there in some picture. */
  readonly fading: ReadonlySet<string>;
}

/** The three rows of an instance: how a mesh is turned and where it lies, in metres about the middle of the scene. */
export function instanceMatrix(at: Placement, origin: Vec3, center: Vec3): number[] {
  const [tx, ty, tz] = toScene(applyPlacement(at, origin), center);
  const x = quatRotate(at.turn, [1, 0, 0]), y = quatRotate(at.turn, [0, 1, 0]), z = quatRotate(at.turn, [0, 0, 1]);
  return [x[0], y[0], z[0], tx, x[1], y[1], z[1], ty, x[2], y[2], z[2], tz];
}

/** The lamps of the user for the picture program, in metres about the middle of the scene. `there`: how much of the place a lamp hangs on is there, in a film. */
export function ownLamps(lights: readonly WorldLight[], center: Vec3, there: (place: number) => number = () => 1): RenderOwnLamp[] {
  return lights.flatMap((light): RenderOwnLamp[] => {
    const part = there(light.place), n = scale(light.direction, -1);
    if (part <= 0) return [];
    const flat = "radiance" in light;
    const right = flat ? light.right : normalize(cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n));
    const [r, g, b] = flat ? light.radiance : light.intensity;
    // In square metres.
    const factor = (part * (flat ? light.width * light.height : 1)) / 1e6;
    return [
      {
        kind: flat ? "area" : light.kind === "spot" ? "spot" : "ball",
        center: vector(toScene(light.position, center)),
        right: vector(right),
        up: vector(cross(n, right)),
        width: (flat ? light.width : 2 * light.radius) / 1000,
        height: (flat ? light.height : 2 * light.radius) / 1000,
        ...("cone" in light && light.cone !== undefined ? { angle: light.cone } : {}),
        intensity: { r: r * factor, g: g * factor, b: b * factor },
      },
    ];
  });
}

const vector = ([x, y, z]: Vec3): RenderVec3 => ({ x, y, z });

/** The pixels of the picture that gives the light (RenderSurroundings.pixels). */
export interface LightPixels {
  readonly width: number;
  readonly height: number;
  readonly rgbe: Uint8Array;
}

/** The same in portions: large pictures take seconds. `around`: the picture of snapshot.setup.surroundings, which has to be there when that is. */
export function* sceneWork(snapshot: SceneSnapshot, fine: ReadonlyMap<string, FineMesh>, id: number, pictures: ReadonlyMap<string, SurfacePixels> = new Map(), film?: FilmScene, around?: LightPixels): Portioned<BuiltScene> {
  const { center, radius, bottom } = film?.bounds ?? sceneBounds(snapshot);
  const byId = new Map(allBodies(snapshot.doc).map((b) => [b.id, b]));
  const payload = new Payload();
  const textures = new Textures(pictures, payload);
  const looks = new Looks(textures);
  const meshes: RenderMesh[] = [];
  const meshOf = new Map<string, { index: number; origin: Vec3 }>();
  const instances: RenderInstance[] = [];
  const origins: Vec3[] = [];
  const boosts = lampBoosts(snapshot, fine, byId, radius);
  const tints = gradientColours(snapshot.doc, snapshot.bodies).lights;
  for (const { body, at = IDENTITY_PLACEMENT } of snapshot.places) {
    let mesh = meshOf.get(body);
    if (!mesh) {
      const view = snapshot.bodies.get(body)!;
      const from = fine.get(view.meshKey) ?? displayMesh(view);
      mesh = { index: meshes.length, origin: from.origin };
      meshOf.set(body, mesh);
      meshes.push(meshMessage(from, view, byId.get(body), snapshot.doc, looks, payload, boosts.get(body) ?? 1, film?.fading.has(body), tints));
    }
    origins.push(mesh.origin);
    instances.push({ mesh: mesh.index, matrix: instanceMatrix(at, mesh.origin, center) });
  }
  const { light, ground } = lightOf(snapshot.setup, radius / 1000, (bottom - center[2]) / 1000);
  const own = surroundingsLightOf(snapshot.setup);
  if (own) {
    if (!around) throw new Error("The picture that gives the light is not there.");
    light.surroundings = { width: around.width, height: around.height, pixels: payload.later(around.rgbe.byteLength, ready(around.rgbe)), ...own };
  }
  const lamps = ownLamps(worldLights({ doc: snapshot.doc, bodies: snapshot.bodies, places: snapshot.places, radius }), center);
  const message: SceneMessage = { type: "scene", scene: id, meshes, instances, looks: looks.list, textures: textures.list, light, ground, camera: renderCamera(snapshot.pose, snapshot.setup, { center, radius }, snapshot.viewFovY), ...(lamps.length > 0 ? { lamps } : {}), ...(film ? { radius: radius / 1000 } : {}) };
  checkScene(message);
  const bytes = yield* payload.bytes();
  return { message: readToProgram(message, bytes.byteLength) as SceneMessage, payload: bytes, origins };
}

/** The checksums of the pictures on the surfaces that are shown. */
export function picturesIn(snapshot: SceneSnapshot): Set<string> {
  const byId = new Map(allBodies(snapshot.doc).map((b) => [b.id, b]));
  const out = new Set<string>();
  for (const id of new Set(snapshot.places.map((p) => p.body))) {
    const look = viewLookOf(snapshot.doc, byId.get(id) ?? {}, snapshot.bodies.get(id)!.faces.map((f) => f.name));
    for (const l of [look.body, ...look.faces.values()]) for (const p of picturesOfTexture(l?.texture)) out.add(p.checksum);
  }
  return out;
}

/** The display mesh about the middle of its body, so that its numbers stay small in 32 bits. */
function displayMesh(view: BodyView): FineMesh {
  const { min, max } = view.bbox;
  return { ...view.mesh, origin: [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2], positions: shifted(view) };
}

function shifted(view: BodyView): Float64Array {
  const { min, max } = view.bbox;
  const middle = [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2];
  return Float64Array.from(view.mesh.positions, (v, i) => v - middle[i % 3]!);
}

/** The surface of a mesh that glows: its area (mm²) and the box around it, in the coordinates of the mesh. Null: nothing of it glows. */
function glowingSurface(mesh: FineMesh, view: BodyView, body: Body | undefined, doc: HalfCubeDocument): { area: number; min: Vec3; max: Vec3 } | null {
  const look = viewLookOf(doc, body ?? {}, view.faces.map((f) => f.name));
  if (!look.body?.glow && ![...look.faces.values()].some((l) => l?.glow)) return null;
  const { positions: p, indices, triangleFace } = mesh, min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let area = 0;
  for (let t = 0; t < triangleFace.length; t++) {
    if (!(look.faces.get(triangleFace[t]!) ?? look.body)?.glow) continue;
    const a = indices[3 * t]! * 3, b = indices[3 * t + 1]! * 3, c = indices[3 * t + 2]! * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    for (const at of [a, b, c]) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis]!, p[at + axis]!);
        max[axis] = Math.max(max[axis]!, p[at + axis]!);
      }
    }
  }
  return area > 0 ? { area, min, max } : null;
}

/** How much brighter the glow of every shown body is made (glow-light.ts), by body. */
function lampBoosts(snapshot: SceneSnapshot, fine: ReadonlyMap<string, FineMesh>, byId: ReadonlyMap<string, Body>, radius: number): ReadonlyMap<string, number> {
  const surfaces = new Map<string, { origin: Vec3; surface: ReturnType<typeof glowingSurface> }>();
  const parts: GlowingPart[] = [];
  for (const { body, at = IDENTITY_PLACEMENT } of snapshot.places) {
    let found = surfaces.get(body);
    if (!found) {
      const view = snapshot.bodies.get(body)!, from = fine.get(view.meshKey) ?? displayMesh(view);
      found = { origin: from.origin, surface: glowingSurface(from, view, byId.get(body), snapshot.doc) };
      surfaces.set(body, found);
    }
    const { origin, surface } = found;
    if (!surface) continue;
    const corners = Array.from({ length: 8 }, (_, corner) => applyPlacement(at, [0, 1, 2].map((axis) => origin[axis]! + ((corner >> axis) & 1 ? surface.max : surface.min)[axis]!) as unknown as Vec3));
    const along = (pick: (...v: number[]) => number): Vec3 => [0, 1, 2].map((axis) => pick(...corners.map((c) => c[axis]!))) as unknown as Vec3;
    parts.push({ key: body, area: surface.area, min: along(Math.min), max: along(Math.max) });
  }
  return glowBoosts(parts, radius);
}

function meshMessage(mesh: FineMesh, view: BodyView, body: Body | undefined, doc: HalfCubeDocument, looks: Looks, payload: Payload, boost: number, fades: boolean | undefined, tints: ReadonlyMap<string, string>): RenderMesh {
  // A body of a running preview may not be in the document yet.
  const own: Body | Pick<Body, "transparency"> = body ?? {};
  const look = viewLookOf(doc, body ?? {}, view.faces.map((f) => f.name), tints);
  const main = looks.of(look.body, own, fades, boost);
  const byFace = new Map([...look.faces].map(([face, l]) => [face, looks.of(l, own, fades, boost)]));
  return {
    vertexCount: mesh.positions.length / 3,
    triangleCount: mesh.indices.length / 3,
    positions: payload.add(Float32Array.from(mesh.positions, (v) => v / 1000)),
    normals: payload.add(Float32Array.from(mesh.normals)),
    indices: payload.add(Uint32Array.from(mesh.indices)),
    look: main,
    ...([main, ...byFace.values()].some((at) => looks.list[at]!.surface) ? { origin: { x: mesh.origin[0] / 1000, y: mesh.origin[1] / 1000, z: mesh.origin[2] / 1000 } } : {}),
    ...(byFace.size > 0 ? { triangleLooks: payload.add(Uint32Array.from(mesh.triangleFace, (face) => byFace.get(face) ?? main)) } : {}),
  };
}
