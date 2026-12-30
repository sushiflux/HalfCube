// Films small enough for a test: a scene and a motion as the page makes them, and a main process that keeps them in a folder of the test.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { MAX_FILM_PIECE_BYTES, type FilmBeginRequest, type FilmListing, type FilmRecord } from "../../../app/src/film/bridge.ts";
import { MOTION_FIRST_BYTES, motionHeadBytes, motionFileBytes, readMotionHead } from "../../../app/src/film/files.ts";
import { prepareFilm, takeFilm, type PreparedFilm, type TakenFilm } from "../../../app/src/film/prepare.ts";
import { DEFAULT_FILM_SETTINGS, type FilmSettings } from "../../../app/src/film/settings.ts";
import type { FilmView } from "../../../app/src/film/types.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { withLightChange } from "../../../app/src/lights/light-edit.ts";
import { RENDER_PROTOCOL_VERSION, type RenderMessage, type SceneMessage } from "../../../app/src/render/generated/protocol.ts";
import { FilmDisk, type FilmFs } from "../../../desktop/src/films/film-disk.ts";
import { systemFilmLocks, type FilmLocks } from "../../../desktop/src/films/film-lock.ts";
import type { FilmProgram } from "../../../desktop/src/films/film-program.ts";
import { FilmService, type FilmServiceOptions } from "../../../desktop/src/films/film-service.ts";
import { boxView, docWith, modelView } from "../render/helpers.ts";

export const POSE: FilmView["pose"] = { target: [20, 20, 10], eye: [20, -160, 90], up: [0, 0, 1], projection: "perspective", orthoHeight: 120 };
export const noEngine = { request: () => Promise.reject(new Error("no engine")) } as never;

/** Two boxes, one of them standing outside of the middle. */
export const boxes = () => modelView(boxView("b1", [0, 0, 0], [40, 40, 20], { kind: "mesh" } as never), boxView("b2", [50, 10, 0], [10, 20, 40], { kind: "mesh" } as never));
export const boxesDoc = () => docWith([{ id: "b1" }, { id: "b2" }]);

/** The two boxes with a lamp in front of the first one, straight above the ground. */
export function litBoxesDoc(): HalfCubeDocument {
  const seat = { body: "b1", face: "f1:side2", point: { x: 20, y: 0, z: 15 } };
  const edit = withLightChange(boxesDoc(), new Map(boxes().bodies.map((b) => [b.id, b])), { command: "lamp.create", params: { kind: "bulb", seat, lift: 25, size: 4, color: "#ff0000", strength: 30 } }, (letter) => `${letter}90`);
  if (!edit.ok) throw new Error(JSON.stringify(edit));
  return edit.doc;
}

export const turntable = (over: Partial<FilmSettings> = {}, view: Partial<FilmView> = {}, doc = boxesDoc()): TakenFilm =>
  takeFilm({ ...DEFAULT_FILM_SETTINGS, quality: "draft", size: "hd", seconds: 3, ...over }, { pose: POSE, project: "Regal", ...view }, doc, boxes());

export const prepared = (taken: TakenFilm = turntable()): Promise<PreparedFilm> => prepareFilm(taken, { analysis: noEngine, signal: new AbortController().signal, progress: () => undefined });

/** All pieces of a file, one behind the other. */
export function joined(pieces: Iterable<Uint8Array | null>): Uint8Array {
  const all = [...pieces].filter((p) => p !== null);
  const out = new Uint8Array(all.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

export interface Files {
  request: FilmBeginRequest;
  scene: Uint8Array;
  motion: Uint8Array;
}

/** The motion cut down to its first pictures. */
function shortened(motion: Uint8Array, count?: number): Uint8Array {
  if (count === undefined) return motion;
  const view = new DataView(motion.buffer, motion.byteOffset, motion.byteLength);
  const out = motion.slice(0, motionFileBytes(count, view.getUint32(12, true), readMotionHead(motion.subarray(0, motionHeadBytes(motion.subarray(0, MOTION_FIRST_BYTES), motion.byteLength))).lamps));
  new DataView(out.buffer).setUint32(8, count, true);
  return out;
}

/** What the page hands over. A film has at least 90 pictures; `count` keeps the first ones only, so a test does not wait for all. */
export function filesOf(film: PreparedFilm, count?: number): Files {
  const scene = joined(film.scene), motion = shortened(joined(film.motion(MAX_FILM_PIECE_BYTES)), count);
  film.dispose();
  return { scene, motion, request: { ...film.facts, count: count ?? film.facts.count, project: "Regal", texts: [...film.texts], cpu: true, sceneBytes: scene.byteLength, motionBytes: motion.byteLength } };
}

const folders: string[] = [];
const services: FilmService[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) {
    service.kill();
    for (const film of (await service.list()).films) await service.pause(film.id);
  }
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

export async function folder(): Promise<string> {
  const made = await mkdtemp(join(tmpdir(), "hc-film-"));
  folders.push(made);
  return made;
}

export interface Desk {
  service: FilmService;
  /** Every list that was told, the newest last. */
  told: FilmListing[];
  log: string[];
  film(id: string): FilmRecord;
}

export const SMALL = { width: 64, height: 36 };

/** A main process with its films in this folder. */
export function desk(root: string, program: () => FilmProgram, over: Partial<FilmServiceOptions> & { fs?: FilmFs; locks?: FilmLocks } = {}): Desk {
  const { fs, ...rest } = over;
  const told: FilmListing[] = [], log: string[] = [];
  const service = new FilmService({
    disk: new FilmDisk(root, fs), locks: systemFilmLocks, program, rendering: () => false, onState: (l) => void told.push(l), log: (line) => void log.push(line), pixelsOf: () => ({ ...SMALL }), reserve: 0, retryMs: 5, ...rest,
  });
  services.push(service);
  const film = (id: string): FilmRecord => {
    const found = told.at(-1)?.films.find((f) => f.id === id);
    if (!found) throw new Error(`film ${id} is not in the list: ${log.join("\n")}`);
    return found;
  };
  return { service, told, log, film };
}

/** Hands a film over as the page does and starts it. */
export async function begin({ service }: Pick<Desk, "service">, { request, scene, motion }: Files): Promise<string> {
  const begun = await service.begin(request);
  if (!begun.ok) throw new Error(JSON.stringify(begun));
  const { id } = begun;
  for (const [part, bytes] of [["scene", scene], ["motion", motion]] as const)
    for (let position = 0; position < bytes.byteLength; position += 50_000) {
      const stored = await service.write({ id, part, position, bytes: bytes.subarray(position, position + 50_000) });
      if (!stored.ok) throw new Error(JSON.stringify(stored));
    }
  const committed = await service.commit(id);
  if (!committed.ok) throw new Error(JSON.stringify(committed));
  return id;
}

/** A picture program that answers at once; what a picture shows is its own message, summed up. */
export class ScriptedProgram {
  static readonly IDENTITY = { program: "stand-in", version: "1", revision: "a" };
  readonly pictures: RenderMessage[] = [];
  readonly scenes: SceneMessage[] = [];
  readonly payloads: ArrayBuffer[] = [];
  opened = 0;
  closed = 0;
  identity = { ...ScriptedProgram.IDENTITY };
  /** Called before each picture; what it throws is what happens to that picture. */
  before: (message: RenderMessage) => void | Promise<void> = () => undefined;

  /** One program after the other, as the service asks for them; all of them write into this one. */
  make = (): FilmProgram => {
    let reject: ((error: Error) => void) | null = null;
    return {
      pid: 1,
      open: () => {
        this.opened++;
        return Promise.resolve({ type: "ready", ...this.identity, protocolVersion: RENDER_PROTOCOL_VERSION, devices: [{ id: "cpu", kind: "cpu", name: "CPU", usable: true }] });
      },
      scene: (message: SceneMessage, payload: ArrayBuffer) => {
        this.scenes.push(message);
        this.payloads.push(payload);
        return Promise.resolve();
      },
      picture: async (message: RenderMessage) => {
        this.pictures.push(message);
        const ended = new Promise<never>((_resolve, no) => (reject = no));
        ended.catch(() => undefined);
        await Promise.race([this.before(message), ended]);
        const { width, height } = message.size;
        const value = Math.round(Math.abs((message.instances![0]!.matrix[0] ?? 0) * 255));
        return { pixels: new Uint8Array(width * height * 4).fill(value) };
      },
      close: () => {
        this.closed++;
        reject?.(new Error("closed"));
      },
    } as unknown as FilmProgram;
  };
}
