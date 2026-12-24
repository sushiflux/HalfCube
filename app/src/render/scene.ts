// The scene of a picture from the document and the shown model: a snapshot. takeSnapshot keeps what is there at that moment (the document, the bodies with
// their display meshes, the camera; none of them is ever changed in place), so what the user builds afterwards does not reach the picture. The fine meshes
// come from the engine after that; one that belongs to a newer body is not taken, the display mesh of the snapshot stands in for it.
//
// A body is one mesh, however often it is there: its places are instances. Everything is in metres about the middle of the scene, worked out in 64 bits.
import { placedBox, placesOfBodies, type PlacedBody } from "../assembly/placed-bodies.ts";
import { IDENTITY_PLACEMENT, applyPlacement } from "../assembly/placement.ts";
import { allBodies, opacityOfTransparency, transparencyOf } from "../document/body-transparency.ts";
import { renderSetupOf } from "../document/render-setup.ts";
import type { Body, HalfCubeDocument, RenderSetup } from "../document/types.ts";
import { isCommandError } from "../engine/errors.ts";
import { viewLookOf, type AppearanceLook } from "../materials/appearance.ts";
import { POLISHED_ROUGHNESS } from "../materials/glass.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { BodyView, ModelView } from "../model/editors.ts";
import { floats, uints } from "../model/payload.ts";
import type { CameraPose } from "../viewport/types.ts";
import type { Vec3 } from "../viewport/math.ts";
import { quatRotate } from "../viewport/rotation.ts";
import { renderCamera, toScene } from "./camera.ts";
import { checkScene } from "./check.ts";
import {
  MAX_RENDER_PAYLOAD_BYTES,
  RENDER_PAYLOAD_ALIGNMENT,
  RenderProtocolError,
  readToProgram,
  type RenderBuffer,
  type RenderColor,
  type RenderInstance,
  type RenderLook,
  type RenderMesh,
  type SceneMessage,
} from "./generated/protocol.ts";
import { lightOf, linearColor } from "./light.ts";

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
export const PLAIN_LOOK: Readonly<Pick<AppearanceLook, "color" | "metalness" | "roughness">> = { color: "#b8bec6", metalness: 0, roughness: 0.5 };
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

/** Asks the engine for the fine mesh of every shown body that `known` does not have; returns those of this snapshot alone. Rejects with the engine's error. */
export async function fetchFineMeshes(
  snapshot: SceneSnapshot,
  analysis: Pick<AnalysisService, "request">,
  known: FineMeshes,
  { signal, progress }: { signal?: AbortSignal; progress?: (part: number) => void } = {},
): Promise<FineMeshes> {
  const out: FineMeshes = new Map();
  const wanted = [...new Set(snapshot.places.map((p) => p.body))].map((id) => snapshot.bodies.get(id)!);
  for (const [i, body] of wanted.entries()) {
    signal?.throwIfAborted();
    progress?.(i / wanted.length);
    const have = known.get(body.meshKey);
    // The triangles of a mesh body are all there is of it.
    const mesh = have ?? (body.kind === "mesh" ? null : await fineMesh(body, analysis, signal));
    if (mesh) out.set(body.meshKey, mesh);
  }
  signal?.throwIfAborted();
  return out;
}

async function fineMesh(body: BodyView, analysis: Pick<AnalysisService, "request">, signal?: AbortSignal): Promise<FineMesh | null> {
  let answer;
  try {
    answer = await analysis.request({ type: "render.mesh", body: body.id }, { signal });
  } catch (error) {
    // The body is another one by now, or gone: the snapshot has its display mesh.
    if (isCommandError(error) && (error.code === "unknown_body" || error.code === "unsuitable_body")) return null;
    throw error;
  }
  const { message: m, payload } = answer;
  if (m.meshKey !== body.meshKey || m.triangleCount === 0) return null;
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
export function sceneBounds(snapshot: SceneSnapshot): { center: Vec3; radius: number; bottom: number } {
  const low: [number, number, number] = [Infinity, Infinity, Infinity], high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const place of snapshot.places) {
    const { min, max } = placedBox(snapshot.bodies.get(place.body)!.bbox, place.at);
    [min.x, min.y, min.z].forEach((v, i) => (low[i] = Math.min(low[i]!, v)));
    [max.x, max.y, max.z].forEach((v, i) => (high[i] = Math.max(high[i]!, v)));
  }
  const center: Vec3 = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2];
  // Never nothing: the lamps are placed by it.
  return { center, radius: Math.max(Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2, 0.001), bottom: low[2] };
}

/** One buffer after the other, each at a multiple of the alignment. */
class Payload {
  private readonly parts: { offset: number; bytes: Uint8Array }[] = [];
  private length = 0;

  add(values: Float32Array | Uint32Array): RenderBuffer {
    const offset = Math.ceil(this.length / RENDER_PAYLOAD_ALIGNMENT) * RENDER_PAYLOAD_ALIGNMENT;
    this.length = offset + values.byteLength;
    if (this.length > MAX_RENDER_PAYLOAD_BYTES) throw new RenderProtocolError("scene", `has more than ${MAX_RENDER_PAYLOAD_BYTES} bytes`);
    this.parts.push({ offset, bytes: new Uint8Array(values.buffer, values.byteOffset, values.byteLength) });
    return { offset, byteLength: values.byteLength };
  }

  bytes(): ArrayBuffer {
    const out = new Uint8Array(this.length);
    for (const { offset, bytes } of this.parts) out.set(bytes, offset);
    return out.buffer;
  }
}

/** Every different surface once. */
class Looks {
  readonly list: RenderLook[] = [];
  private readonly index = new Map<string, number>();

  of(look: AppearanceLook | null, body: Pick<Body, "transparency">): number {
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
    };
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
 * main process, so what is returned is taken there.
 */
export function buildScene(snapshot: SceneSnapshot, fine: ReadonlyMap<string, FineMesh>, id: number): { message: SceneMessage; payload: ArrayBuffer } {
  const { center, radius, bottom } = sceneBounds(snapshot);
  const byId = new Map(allBodies(snapshot.doc).map((b) => [b.id, b]));
  const payload = new Payload();
  const looks = new Looks();
  const meshes: RenderMesh[] = [];
  const meshOf = new Map<string, { index: number; origin: Vec3 }>();
  const instances: RenderInstance[] = [];
  for (const { body, at = IDENTITY_PLACEMENT } of snapshot.places) {
    let mesh = meshOf.get(body);
    if (!mesh) {
      const view = snapshot.bodies.get(body)!;
      const from = fine.get(view.meshKey) ?? displayMesh(view);
      mesh = { index: meshes.length, origin: from.origin };
      meshOf.set(body, mesh);
      meshes.push(meshMessage(from, view, byId.get(body), snapshot.doc, looks, payload));
    }
    const [tx, ty, tz] = toScene(applyPlacement(at, mesh.origin), center);
    const x = quatRotate(at.turn, [1, 0, 0]), y = quatRotate(at.turn, [0, 1, 0]), z = quatRotate(at.turn, [0, 0, 1]);
    instances.push({ mesh: mesh.index, matrix: [x[0], y[0], z[0], tx, x[1], y[1], z[1], ty, x[2], y[2], z[2], tz] });
  }
  const { light, ground } = lightOf(snapshot.setup, radius / 1000, (bottom - center[2]) / 1000);
  const message: SceneMessage = { type: "scene", scene: id, meshes, instances, looks: looks.list, light, ground, camera: renderCamera(snapshot.pose, snapshot.setup, { center, radius }, snapshot.viewFovY) };
  checkScene(message);
  const bytes = payload.bytes();
  return { message: readToProgram(message, bytes.byteLength) as SceneMessage, payload: bytes };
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

function meshMessage(mesh: FineMesh, view: BodyView, body: Body | undefined, doc: HalfCubeDocument, looks: Looks, payload: Payload): RenderMesh {
  // A body of a running preview may not be in the document yet.
  const own: Body | Pick<Body, "transparency"> = body ?? {};
  const look = viewLookOf(doc, body ?? {}, view.faces.map((f) => f.name));
  const main = looks.of(look.body, own);
  const byFace = new Map([...look.faces].map(([face, l]) => [face, looks.of(l, own)]));
  return {
    vertexCount: mesh.positions.length / 3,
    triangleCount: mesh.indices.length / 3,
    positions: payload.add(Float32Array.from(mesh.positions, (v) => v / 1000)),
    normals: payload.add(Float32Array.from(mesh.normals)),
    indices: payload.add(Uint32Array.from(mesh.indices)),
    look: main,
    ...(byFace.size > 0 ? { triangleLooks: payload.add(Uint32Array.from(mesh.triangleFace, (face) => byFace.get(face) ?? main)) } : {}),
  };
}
