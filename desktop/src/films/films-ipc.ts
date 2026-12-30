// The IPC of the films. Only the main frame of the program's own page may call, and every argument is read strictly here (the preload's coercion is no boundary).
// The page never sends and never gets a path: a film is an id, and only ids this program made lead to a folder.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  FILM_ID,
  IPC_FILM_BEGIN,
  IPC_FILM_COMMIT,
  IPC_FILM_DELETE,
  IPC_FILM_DISCARD,
  IPC_FILM_LIST,
  IPC_FILM_PAUSE,
  IPC_FILM_PICTURE,
  IPC_FILM_RESUME,
  IPC_FILM_WRITE,
  MAX_FILM_MOTION_BYTES,
  MAX_FILM_NAME,
  MAX_FILM_PIECE_BYTES,
  MAX_FILM_SCENE_BYTES,
  MAX_FILM_TEXT,
  MAX_FILM_TEXTS,
  type FilmBeginRequest,
  type FilmWriteRequest,
} from "../../../app/src/film/bridge.ts";
import { FILM_KINDS, FILM_SIZES, MAX_FILM_PICTURES } from "../../../app/src/film/settings.ts";
import { RENDER_QUALITIES } from "../../../app/src/render/output.ts";
import { isPlainObject, parseFlag, refuseUnknownKeys, type Frame } from "../files/files-ipc.ts";
import type { FilmService } from "./film-service.ts";

export function parseFilmId(what: string, value: unknown): string {
  if (typeof value !== "string" || !FILM_ID.test(value)) throw new TypeError(`${what}: not the id of a film.`);
  return value;
}

function parseWhole(what: string, value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new TypeError(`${what}: a whole number from ${min} to ${max} is expected.`);
  return value;
}

function parseOneOf<T extends string>(what: string, value: unknown, list: readonly T[]): T {
  if (!list.includes(value as T)) throw new TypeError(`${what}: one of ${list.join(", ")} is expected.`);
  return value as T;
}

function parseWords(what: string, value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max) throw new TypeError(`${what}: a text of at most ${max} characters is expected.`);
  return value;
}

export function parseFilmBegin(raw: unknown): FilmBeginRequest {
  if (!isPlainObject(raw)) throw new TypeError("film.begin: an object is expected.");
  refuseUnknownKeys("film.begin", raw, ["kind", "name", "project", "quality", "size", "count", "cpu", "texts", "sceneBytes", "motionBytes"]);
  if (!Array.isArray(raw.texts) || raw.texts.length > MAX_FILM_TEXTS) throw new TypeError(`film.begin.texts: a list of at most ${MAX_FILM_TEXTS} texts is expected.`);
  return {
    kind: parseOneOf("film.begin.kind", raw.kind, FILM_KINDS),
    name: parseWords("film.begin.name", raw.name, MAX_FILM_NAME),
    project: parseWords("film.begin.project", raw.project, MAX_FILM_NAME),
    quality: parseOneOf("film.begin.quality", raw.quality, RENDER_QUALITIES),
    size: parseOneOf("film.begin.size", raw.size, FILM_SIZES),
    count: parseWhole("film.begin.count", raw.count, 1, MAX_FILM_PICTURES),
    cpu: parseFlag("film.begin.cpu", raw.cpu),
    texts: raw.texts.map((text) => parseWords("film.begin.texts", text, MAX_FILM_TEXT)),
    sceneBytes: parseWhole("film.begin.sceneBytes", raw.sceneBytes, 1, MAX_FILM_SCENE_BYTES),
    motionBytes: parseWhole("film.begin.motionBytes", raw.motionBytes, 1, MAX_FILM_MOTION_BYTES),
  };
}

export function parseFilmWrite(raw: unknown): FilmWriteRequest {
  if (!isPlainObject(raw)) throw new TypeError("film.write: an object is expected.");
  refuseUnknownKeys("film.write", raw, ["id", "part", "position", "bytes"]);
  if (!(raw.bytes instanceof Uint8Array) || raw.bytes.byteLength === 0 || raw.bytes.byteLength > MAX_FILM_PIECE_BYTES) throw new TypeError(`film.write.bytes: 1 to ${MAX_FILM_PIECE_BYTES} bytes are expected.`);
  return {
    id: parseFilmId("film.write.id", raw.id),
    part: parseOneOf("film.write.part", raw.part, ["scene", "motion"]),
    position: parseWhole("film.write.position", raw.position, 0, MAX_FILM_SCENE_BYTES),
    bytes: raw.bytes,
  };
}

export function parseFilmPicture(raw: unknown): { id: string; index: number } {
  if (!isPlainObject(raw)) throw new TypeError("film.picture: an object is expected.");
  refuseUnknownKeys("film.picture", raw, ["id", "index"]);
  return { id: parseFilmId("film.picture.id", raw.id), index: parseWhole("film.picture.index", raw.index, 0, MAX_FILM_PICTURES - 1) };
}

export function installFilmsIpc({ service, isTrustedFrame, log }: { service: FilmService; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): void {
  const on = <T>(channel: string, parse: (raw: unknown) => T, run: (request: T) => Promise<unknown>): void => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, raw: unknown) => {
      if (!isTrustedFrame(event.senderFrame)) {
        log(`${channel} refused: request from an untrusted frame (${event.senderFrame?.url ?? "unknown"})`);
        throw new Error("Only the program's own page may work with films.");
      }
      let request: T;
      try {
        request = parse(raw);
      } catch (error) {
        log(`${channel} refused: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      return run(request);
    });
  };
  const id = (raw: unknown): string => parseFilmId("film", raw);
  on(IPC_FILM_LIST, () => undefined, () => service.list());
  on(IPC_FILM_BEGIN, parseFilmBegin, (request) => service.begin(request));
  on(IPC_FILM_WRITE, parseFilmWrite, (request) => service.write(request));
  on(IPC_FILM_COMMIT, id, (film) => service.commit(film));
  on(IPC_FILM_DISCARD, id, (film) => service.discard(film));
  on(IPC_FILM_PAUSE, id, (film) => service.pause(film));
  on(IPC_FILM_RESUME, id, (film) => service.resume(film));
  on(IPC_FILM_DELETE, id, (film) => service.delete(film));
  on(IPC_FILM_PICTURE, parseFilmPicture, ({ id: film, index }) => service.picture(film, index));
}
