// The two files a film is calculated from, as the page writes them and the main process reads them back. Little-endian. Nothing in them is a path, and everything is
// read as foreign data: whoever can write to the user's folders can have changed them.
//
// scene: "HCFSCN01", length of the message (uint32), 0 (uint32), the message "scene" of the picture program as JSON in UTF-8, zeros up to a multiple of 16, its payload.
//
// motion: "HCFMOT01", pictures (uint32), instances (uint32), then the mesh of each instance (uint32), zeros up to a multiple of 8, then for every picture one record of
// the same length, so that a single one can be read: 18 float64 (projection, eye, forward, up, fovY, height, near, far, aperture, focus, number of the text or -1, its
// opacity), then for each instance 13 float32 (how much of it is there, its three rows), zeros up to a multiple of 8.
// With lamps of the user it begins with "HCFMOT02" and has after the instances the lamps (uint32) and 0 (uint32); each record then has, before its last zeros, for
// each lamp of the scene 10 float32: how much of it is there, its centre, right and up.
import { checkOwnLamps, checkScene, checkView } from "../render/check.ts";
import { MAX_RENDER_HEADER_BYTES, MAX_RENDER_INSTANCES, MAX_RENDER_OWN_LAMPS, MAX_RENDER_PAYLOAD_BYTES, MIN_RENDER_SIDE, readToProgram, type RenderCamera, type RenderInstance, type RenderMessage, type RenderOwnLamp, type RenderVec3, type SceneMessage } from "../render/generated/protocol.ts";
import { MAX_FILM_PICTURES } from "./settings.ts";

/** Less than this of a body nobody sees: it is left out. */
export const LEAST_THERE = 1 / 1024;

export class FilmFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FilmFileError";
  }
}

const upTo = (n: number, multiple: number): number => Math.ceil(n / multiple) * multiple;
const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));
const same = (bytes: Uint8Array, text: string): boolean => bytes.byteLength >= text.length && ascii(text).every((c, i) => bytes[i] === c);

// ---- scene ----------------------------------------------------------------------------------------------------------------

const SCENE_MAGIC = "HCFSCN01";
const SCENE_HEAD = 16;

/** The pieces of the file, in order. */
export function sceneFile(message: SceneMessage, payload: ArrayBuffer): Uint8Array[] {
  const header = new TextEncoder().encode(JSON.stringify(message));
  if (header.byteLength > MAX_RENDER_HEADER_BYTES) throw new FilmFileError(`The scene has a message of ${header.byteLength} bytes, allowed are ${MAX_RENDER_HEADER_BYTES}.`);
  const head = new Uint8Array(upTo(SCENE_HEAD + header.byteLength, 16));
  head.set(ascii(SCENE_MAGIC));
  new DataView(head.buffer).setUint32(8, header.byteLength, true);
  head.set(header, SCENE_HEAD);
  return [head, new Uint8Array(payload)];
}

/** Throws FilmFileError or RenderProtocolError when it is no scene the picture program takes. */
export function readSceneFile(bytes: Uint8Array): { message: SceneMessage; payload: Uint8Array } {
  if (!same(bytes, SCENE_MAGIC) || bytes.byteLength < SCENE_HEAD) throw new FilmFileError("This is not the scene of a film.");
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  const start = upTo(SCENE_HEAD + length, 16);
  if (length > MAX_RENDER_HEADER_BYTES || start > bytes.byteLength || bytes.byteLength - start > MAX_RENDER_PAYLOAD_BYTES) throw new FilmFileError("The scene of the film is cut off or too long.");
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(SCENE_HEAD, SCENE_HEAD + length)));
  } catch {
    throw new FilmFileError("The scene of the film is not readable.");
  }
  const payload = bytes.subarray(start);
  const message = readToProgram(value, payload.byteLength);
  if (message.type !== "scene") throw new FilmFileError(`The scene of the film is a message "${message.type}".`);
  checkScene(message);
  return { message, payload };
}

// ---- motion ---------------------------------------------------------------------------------------------------------------

const MOTION_MAGIC = "HCFMOT01";
const LAMP_MOTION_MAGIC = "HCFMOT02";
const MOTION_HEAD = 16;
/** The bytes motionHeadBytes needs; every motion has more. */
export const MOTION_FIRST_BYTES = MOTION_HEAD + 8;
const LAMP_NUMBERS = 10;
const CAMERA_NUMBERS = 18;
const INSTANCE_NUMBERS = 13;

const headBytes = (lamps: number): number => (lamps > 0 ? MOTION_FIRST_BYTES : MOTION_HEAD);
const recordsAt = (instances: number, lamps: number): number => upTo(headBytes(lamps) + instances * 4, 8);
const recordBytes = (instances: number, lamps: number): number => CAMERA_NUMBERS * 8 + upTo((instances * INSTANCE_NUMBERS + lamps * LAMP_NUMBERS) * 4, 8);

export const motionFileBytes = (pictures: number, instances: number, lamps = 0): number => recordsAt(instances, lamps) + pictures * recordBytes(instances, lamps);

/** What changes of a lamp from picture to picture; the rest is in the scene. */
export interface MovedLamp extends Pick<RenderOwnLamp, "center" | "right" | "up"> {
  readonly there: number;
}

export interface MotionRecord {
  readonly camera: RenderCamera;
  /** One for each instance: how much of it is there, and its three rows. */
  readonly instances: readonly { readonly there: number; readonly matrix: readonly number[] }[];
  /** One for each lamp of the user in the scene, in the same order. */
  readonly lamps?: readonly MovedLamp[];
  /** `index`: its place in the list of the texts of the film. */
  readonly text: { readonly index: number; readonly opacity: number } | null;
}

/** The file in pieces of at most `piece` bytes, and null after each picture: a place to pause at. `meshes`: the mesh of each instance; `lamps`: how many the scene has. */
export function* motionFile(pictures: number, meshes: readonly number[], at: (index: number) => MotionRecord, piece: number, lamps = 0): Generator<Uint8Array | null, void, void> {
  const head = new Uint8Array(recordsAt(meshes.length, lamps));
  head.set(ascii(lamps > 0 ? LAMP_MOTION_MAGIC : MOTION_MAGIC));
  const view = new DataView(head.buffer);
  view.setUint32(8, pictures, true);
  view.setUint32(12, meshes.length, true);
  if (lamps > 0) view.setUint32(MOTION_HEAD, lamps, true);
  meshes.forEach((mesh, i) => view.setUint32(headBytes(lamps) + i * 4, mesh, true));
  for (let from = 0; from < head.byteLength; from += piece) yield head.subarray(from, from + piece);
  const each = recordBytes(meshes.length, lamps);
  const together = Math.max(1, Math.floor(piece / each));
  for (let index = 0; index < pictures; index += together) {
    const count = Math.min(together, pictures - index);
    const bytes = new Uint8Array(count * each);
    for (let i = 0; i < count; i++) {
      putRecord(new DataView(bytes.buffer, i * each, each), at(index + i));
      yield null;
    }
    for (let from = 0; from < bytes.byteLength; from += piece) yield bytes.subarray(from, from + piece);
  }
}

function putRecord(to: DataView, { camera: c, instances, lamps, text }: MotionRecord): void {
  const numbers = [
    c.projection === "orthographic" ? 1 : 0, c.eye.x, c.eye.y, c.eye.z, c.forward.x, c.forward.y, c.forward.z, c.up.x, c.up.y, c.up.z,
    c.fovY, c.height, c.near, c.far, c.aperture, c.focus, text ? text.index : -1, text ? text.opacity : 0,
  ];
  numbers.forEach((v, i) => to.setFloat64(i * 8, v, true));
  let at = CAMERA_NUMBERS * 8;
  for (const { there, matrix } of instances) {
    to.setFloat32(at, there, true);
    for (let i = 0; i < 12; i++) to.setFloat32(at + 4 + i * 4, matrix[i]!, true);
    at += INSTANCE_NUMBERS * 4;
  }
  for (const { there, center, right, up } of lamps ?? []) {
    [there, center.x, center.y, center.z, right.x, right.y, right.z, up.x, up.y, up.z].forEach((v, i) => to.setFloat32(at + i * 4, v, true));
    at += LAMP_NUMBERS * 4;
  }
}

export interface MotionHead {
  readonly pictures: number;
  readonly meshes: readonly number[];
  /** How many lamps of the user the scene has to have. */
  readonly lamps: number;
  /** Where the record of a picture lies in the file. */
  record(index: number): { position: number; length: number };
}

/** The length of the beginning that readMotionHead needs, from its first MOTION_FIRST_BYTES bytes. Throws FilmFileError. */
export function motionHeadBytes(first: Uint8Array, fileBytes: number): number {
  if (first.byteLength < MOTION_FIRST_BYTES || !(same(first, MOTION_MAGIC) || same(first, LAMP_MOTION_MAGIC))) throw new FilmFileError("This is not the motion of a film.");
  const view = new DataView(first.buffer, first.byteOffset, first.byteLength);
  const pictures = view.getUint32(8, true), instances = view.getUint32(12, true);
  if (pictures < 1 || pictures > MAX_FILM_PICTURES || instances < 1 || instances > MAX_RENDER_INSTANCES) throw new FilmFileError(`The motion of the film has ${pictures} pictures and ${instances} instances.`);
  const lamps = lampsIn(first);
  if (same(first, LAMP_MOTION_MAGIC) && (lamps < 1 || lamps > MAX_RENDER_OWN_LAMPS)) throw new FilmFileError(`The motion of the film has ${lamps} lamps.`);
  if (motionFileBytes(pictures, instances, lamps) !== fileBytes) throw new FilmFileError("The motion of the film does not have the length it says.");
  return recordsAt(instances, lamps);
}

const lampsIn = (head: Uint8Array): number => (same(head, LAMP_MOTION_MAGIC) ? new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(MOTION_HEAD, true) : 0);

export function readMotionHead(head: Uint8Array): MotionHead {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const pictures = view.getUint32(8, true), instances = view.getUint32(12, true), lamps = lampsIn(head);
  const meshes = Array.from({ length: instances }, (_, i) => view.getUint32(headBytes(lamps) + i * 4, true));
  const length = recordBytes(instances, lamps);
  return { pictures, meshes, lamps, record: (index) => ({ position: recordsAt(instances, lamps) + index * length, length }) };
}

/** What a picture shows: the camera, and the instances and lamps that are there. `lamps`: those of the scene. Throws FilmFileError or RenderProtocolError when the picture program would not take it. */
export function readMotionRecord(bytes: Uint8Array, meshes: readonly number[], lamps: readonly RenderOwnLamp[] = []): { camera: RenderCamera; instances: RenderInstance[]; lamps?: RenderOwnLamp[]; text: MotionRecord["text"] } {
  if (bytes.byteLength !== recordBytes(meshes.length, lamps.length)) throw new FilmFileError("A picture of the motion is cut off.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Array.from({ length: CAMERA_NUMBERS }, (_, i) => view.getFloat64(i * 8, true)) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  const camera: RenderCamera = {
    projection: n[0] === 1 ? "orthographic" : "perspective",
    eye: { x: n[1], y: n[2], z: n[3] },
    forward: { x: n[4], y: n[5], z: n[6] },
    up: { x: n[7], y: n[8], z: n[9] },
    fovY: n[10], height: n[11], near: n[12], far: n[13], aperture: n[14], focus: n[15],
  };
  const instances: RenderInstance[] = [];
  let at = CAMERA_NUMBERS * 8;
  for (const mesh of meshes) {
    const there = view.getFloat32(at, true);
    if (!(there >= 0 && there <= 1)) throw new FilmFileError("The motion of the film holds a number that cannot be.");
    if (there >= LEAST_THERE) instances.push({ mesh, matrix: Array.from({ length: 12 }, (_, i) => view.getFloat32(at + 4 + i * 4, true)), ...(there < 1 ? { opacity: there } : {}) });
    at += INSTANCE_NUMBERS * 4;
  }
  const shining: RenderOwnLamp[] = [];
  for (const lamp of lamps) {
    const v = Array.from({ length: LAMP_NUMBERS }, (_, i) => view.getFloat32(at + i * 4, true));
    const there = v[0]!, from = (i: number): RenderVec3 => ({ x: v[i]!, y: v[i + 1]!, z: v[i + 2]! });
    if (!(there >= 0 && there <= 1)) throw new FilmFileError("The motion of the film holds a number that cannot be.");
    const { r, g, b } = lamp.intensity;
    if (there >= LEAST_THERE) shining.push({ ...lamp, center: from(1), right: from(4), up: from(7), intensity: { r: r * there, g: g * there, b: b * there } });
    at += LAMP_NUMBERS * 4;
  }
  // Without lamps in the scene the message says nothing about them.
  const own = lamps.length > 0 ? { lamps: shining } : {};
  // The limits of its message, whatever else that says.
  const read = readToProgram({ type: "render", job: 1, scene: 1, size: { width: MIN_RENDER_SIDE, height: MIN_RENDER_SIDE }, samples: 1, noiseThreshold: 0, denoise: false, seconds: 0, instances, camera, ...own }, 0) as RenderMessage;
  checkView(read.instances!, read.camera!);
  checkOwnLamps(read.lamps);
  return { camera, instances, ...own, text: readMotionText(bytes) };
}

/** The beginning of a record, enough for readMotionText. */
export const MOTION_CAMERA_BYTES = CAMERA_NUMBERS * 8;

export function readMotionText(record: Uint8Array): MotionRecord["text"] {
  const view = new DataView(record.buffer, record.byteOffset, MOTION_CAMERA_BYTES);
  const index = view.getFloat64(16 * 8, true), opacity = view.getFloat64(17 * 8, true);
  return Number.isInteger(index) && index >= 0 && opacity > 0 && opacity <= 1 ? { index, opacity } : null;
}
