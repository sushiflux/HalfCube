// The films on the disk, below the program's own local folder. Each has a folder of its own, named by its id:
//
//   film.json      what it is, with the lengths and sums of the next two; written last, so a folder without it is a film that was never begun
//   scene.bin      the scene of the picture program (app/src/film/files.ts)
//   motion.bin     where everything is in every picture
//   program.json   which picture program its pictures come from; written before the first of them
//   pictures/      000012.4512.<sum>.png: the number from 0, how long it took (ms), the beginning of the SHA-256 of the file
//
// Every file is written beside its place and flushed before it gets its name, so whatever happens it is there completely or not at all. What is read back is
// foreign data: names, numbers, lengths and sums are checked, and nothing in a file is ever used as a path.
import { createHash, randomBytes } from "node:crypto";
import type { Stats } from "node:fs";
import * as nodeFsp from "node:fs/promises";
import { join } from "node:path";
import { FILM_ID, MAX_FILM_MOTION_BYTES, MAX_FILM_NAME, MAX_FILM_SCENE_BYTES, MAX_FILM_TEXT, MAX_FILM_TEXTS, type FilmFacts } from "../../../app/src/film/bridge.ts";
import { FILM_KINDS, FILM_PIXELS, FILM_SIZES, MAX_FILM_PICTURES } from "../../../app/src/film/settings.ts";
import { MAX_RENDER_ID, MAX_RENDER_SAMPLES, MIN_RENDER_SIDE } from "../../../app/src/render/generated/protocol.ts";
import { RENDER_QUALITIES } from "../../../app/src/render/output.ts";

/** The parts of node:fs/promises used here (the tests make single ones fail). */
export type FilmFs = Pick<typeof nodeFsp, "mkdir" | "readdir" | "lstat" | "unlink" | "rename" | "open" | "readFile" | "statfs" | "rm">;

export interface StoredFile {
  bytes: number;
  sha256: string;
}

export interface FilmDescription extends FilmFacts {
  format: 1;
  createdAt: string;
  width: number;
  height: number;
  cpu: boolean;
  /** What the quality meant when the film was begun: it stays the same for all of its pictures. */
  samples: number;
  noiseThreshold: number;
  denoise: boolean;
  seed: number;
  texts: string[];
  scene: StoredFile;
  motion: StoredFile;
}

/** What says about itself which pictures it makes. */
export interface ProgramIdentity {
  program: string;
  version: string;
  revision: string;
  protocol: number;
}

export interface StoredPicture {
  /** The name of its file. */
  name: string;
  ms: number;
  bytes: number;
}

/** A film as it is on the disk. */
export interface StoredFilm {
  id: string;
  description: FilmDescription;
  program: ProgramIdentity | null;
  pictures: Map<number, StoredPicture>;
}

export type FoundFilm = { kind: "film"; film: StoredFilm } | { kind: "broken"; id: string; bytes: number };

/** A stored thing is not what it should be. Never said of a file the system only refuses to read right now: finished pictures would be calculated again. */
export class DamagedError extends Error {}

/** Nothing is there. Every other error of the system may pass: a virus scanner holds the file, too many files are open. */
const isAbsent = (error: unknown): boolean => ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException | null)?.code ?? "");

const PICTURE = /^(\d{6})\.(\d{1,10})\.([0-9a-f]{32})\.png$/;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IEND = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
const PART = ".part";
/** A film that is being deleted: what is left of one after a crash is deleted at the next start. */
const GONE = ".gone";
const MAX_JSON_BYTES = 4 * 1024 * 1024;
/** The largest film: whoever shows a picture needs memory for all of its pixels, however small its file is. */
const MAX_SIZE = FILM_PIXELS["4k"];
/** More than a picture of this size takes when nothing of it can be compressed. */
const mostPictureBytes = (width: number, height: number): number => (width * 4 + 1) * height * 1.01 + 4096;

const sumOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export class FilmDisk {
  private readonly root: string;
  private readonly fs: FilmFs;

  constructor(root: string, fs: FilmFs = nodeFsp) {
    this.root = root;
    this.fs = fs;
  }

  folderOf(id: string): string {
    if (!FILM_ID.test(id)) throw new TypeError("not the id of a film");
    return join(this.root, id);
  }

  /** Bytes a film could still take; null when the system does not say. */
  async free(): Promise<number | null> {
    try {
      await this.fs.mkdir(this.root, { recursive: true });
      const space = await this.fs.statfs(this.root);
      return space.bavail * space.bsize;
    } catch {
      return null;
    }
  }

  /** The ids of all folders that could be films. */
  async ids(): Promise<string[]> {
    if (!(await this.isFolder(this.root))) return [];
    return (await this.fs.readdir(this.root)).filter((name) => FILM_ID.test(name));
  }

  /** Null: there is nothing of a film here (a folder that was never finished, or none). Rejects when the system does not let it be read. */
  async read(id: string): Promise<FoundFilm | null> {
    const folder = this.folderOf(id);
    if (!(await this.isFolder(folder))) return null;
    const pictures = await this.pictures(folder);
    let description: FilmDescription;
    try {
      description = readDescription(await this.json(join(folder, "film.json")));
    } catch (error) {
      if (isAbsent(error) && pictures.size === 0) return null;
      if (!isAbsent(error) && !(error instanceof DamagedError)) throw error;
      let bytes = sumBytes(pictures);
      for (const name of ["scene.bin", "motion.bin"]) bytes += (await this.fs.lstat(join(folder, name)).catch(() => null))?.size ?? 0;
      return { kind: "broken", id, bytes };
    }
    for (const index of pictures.keys()) if (index >= description.count) pictures.delete(index);
    const program = await this.json(join(folder, "program.json"))
      .then(readIdentity)
      .catch((error: unknown) => {
        if (isAbsent(error) || error instanceof DamagedError) return null;
        throw error;
      });
    return { kind: "film", film: { id, description, program, pictures } };
  }

  /** Clears away what an end in the middle of a write or of a deletion left. Only for folders nobody works on. */
  async tidy(id: string): Promise<void> {
    const folder = this.folderOf(id);
    if (!(await this.isFolder(folder))) return;
    for (const dir of [folder, join(folder, "pictures")]) {
      if (!(await this.isFolder(dir))) continue;
      for (const name of await this.fs.readdir(dir)) if (name.endsWith(PART)) await this.fs.unlink(join(dir, name)).catch(() => undefined);
    }
    if ((await this.read(id)) === null) await this.remove(id);
  }

  async tidyDeleted(): Promise<void> {
    if (!(await this.isFolder(this.root))) return;
    for (const name of await this.fs.readdir(this.root))
      if (name.endsWith(GONE) && FILM_ID.test(name.slice(0, -GONE.length))) await this.fs.rm(join(this.root, name), { recursive: true, force: true }).catch(() => undefined);
  }

  newId(): string {
    return randomBytes(16).toString("hex");
  }

  /** Makes the folder of a new film. */
  async create(id: string): Promise<void> {
    await this.fs.mkdir(this.root, { recursive: true });
    await this.expectFolders(this.root);
    await this.fs.mkdir(join(this.folderOf(id), "pictures"), { recursive: true });
  }

  /** Opens one of the two files the page hands over in pieces. */
  async writer(id: string, part: "scene" | "motion"): Promise<PieceWriter> {
    const path = join(this.folderOf(id), `${part}.bin`);
    return new PieceWriter(this.fs, path, await this.fs.open(path + PART, "wx", 0o600));
  }

  async describe(id: string, description: FilmDescription): Promise<void> {
    await this.store(join(this.folderOf(id), "film.json"), Buffer.from(`${JSON.stringify(description, null, 1)}\n`));
  }

  async setProgram(id: string, program: ProgramIdentity): Promise<void> {
    await this.store(join(this.folderOf(id), "program.json"), Buffer.from(`${JSON.stringify(program, null, 1)}\n`));
  }

  /** The whole scene; throws DamagedError when it is not the one that was stored. */
  async scene(id: string, { bytes, sha256 }: StoredFile): Promise<Buffer> {
    const read = await this.whole(join(this.folderOf(id), "scene.bin"), bytes);
    if (sumOf(read) !== sha256) throw new DamagedError("The stored scene has been changed.");
    return read;
  }

  /** The motion, of which only pieces are read. The caller closes it. */
  async motion(id: string, { bytes, sha256 }: StoredFile): Promise<{ read(position: number, length: number): Promise<Buffer>; close(): Promise<void> }> {
    const path = join(this.folderOf(id), "motion.bin");
    await this.expectFile(path, bytes);
    const file = await this.fs.open(path, "r");
    const read = async (position: number, length: number): Promise<Buffer> => {
      const out = Buffer.alloc(length);
      let have = 0;
      while (have < length) {
        const { bytesRead } = await file.read(out, have, length - have, position + have);
        if (bytesRead === 0) throw new DamagedError("The stored motion is cut off.");
        have += bytesRead;
      }
      return out;
    };
    try {
      const sum = createHash("sha256");
      for (let at = 0; at < bytes; at += 8 * 1024 * 1024) sum.update(await read(at, Math.min(8 * 1024 * 1024, bytes - at)));
      if (sum.digest("hex") !== sha256) throw new DamagedError("The stored motion has been changed.");
    } catch (error) {
      await file.close();
      throw error;
    }
    return { read, close: () => file.close() };
  }

  /** Stores a finished picture, in the place of a broken one of the same number when there is one. */
  async addPicture(id: string, index: number, ms: number, png: Uint8Array, instead?: StoredPicture): Promise<StoredPicture> {
    const folder = join(this.folderOf(id), "pictures");
    await this.expectFolders(this.root, this.folderOf(id), folder);
    const name = `${String(index).padStart(6, "0")}.${Math.min(9_999_999_999, Math.max(0, Math.round(ms)))}.${sumOf(png).slice(0, 32)}.png`;
    await this.store(join(folder, name), png);
    if (instead && instead.name !== name) await this.fs.unlink(join(folder, instead.name)).catch(() => undefined);
    return { name, ms: Math.round(ms), bytes: png.byteLength };
  }

  /** Throws DamagedError when it is not the picture that was stored. */
  async picture(id: string, { name, bytes }: StoredPicture, width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
    if (bytes > mostPictureBytes(width, height)) throw new DamagedError("The stored picture is larger than it can be.");
    const read = await this.whole(join(this.folderOf(id), "pictures", name), bytes);
    if (sumOf(read).slice(0, 32) !== PICTURE.exec(name)?.[3]) throw new DamagedError("The stored picture has been changed.");
    if (!isPicture(read.subarray(0, 24), read.subarray(-12), width, height)) throw new DamagedError("The stored picture has another size.");
    return read;
  }

  /** Whether the picture looks whole from its beginning and its end, without reading all of it. Rejects when the system does not let it be read. */
  async looksWhole(id: string, { name, bytes }: StoredPicture, width: number, height: number): Promise<boolean> {
    if (bytes < 36 || bytes > mostPictureBytes(width, height)) return false;
    let file;
    try {
      file = await this.fs.open(join(this.folderOf(id), "pictures", name), "r");
      const head = Buffer.alloc(24), tail = Buffer.alloc(12);
      await file.read(head, 0, 24, 0);
      await file.read(tail, 0, 12, bytes - 12);
      return isPicture(head, tail, width, height);
    } catch (error) {
      if (isAbsent(error)) return false;
      throw error;
    } finally {
      await file?.close().catch(() => undefined);
    }
  }

  /** Deletes a film with everything in it. It is out of the list at once, also when that is interrupted. */
  async remove(id: string): Promise<void> {
    const folder = this.folderOf(id);
    if (!(await this.info(folder))) return;
    const gone = join(this.root, `${id}${GONE}`);
    await this.rename(folder, gone);
    await this.fs.rm(gone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  /** What is at this place, a link as what it is; null: nothing. */
  private async info(path: string): Promise<Stats | null> {
    try {
      return await this.fs.lstat(path);
    } catch (error) {
      if (isAbsent(error)) return null;
      throw error;
    }
  }

  private async isFolder(path: string): Promise<boolean> {
    // A link is none: nothing outside of the program's folder is ever read or deleted.
    return (await this.info(path))?.isDirectory() ?? false;
  }

  /** Before something is written into them: behind a link it would land outside of the program's folder. */
  private async expectFolders(...paths: string[]): Promise<void> {
    for (const path of paths) if (!(await this.isFolder(path))) throw Object.assign(new Error("There is no folder of the films here, or a link in its place."), { code: "ENOTDIR" });
  }

  private async expectFile(path: string, bytes: number): Promise<void> {
    const info = await this.info(path);
    if (!info) throw new DamagedError("A file of the film is missing.");
    if (!info.isFile() || info.size !== bytes) throw new DamagedError("A file of the film does not have its length any more.");
  }

  private async whole(path: string, bytes: number): Promise<Buffer<ArrayBuffer>> {
    await this.expectFile(path, bytes);
    // A buffer of its own: small ones otherwise share the memory of others.
    const read = await this.fs.readFile(path);
    if (read.byteOffset === 0 && read.buffer.byteLength === read.byteLength) return read;
    const own = Buffer.from(new ArrayBuffer(read.byteLength));
    read.copy(own);
    return own;
  }

  private async json(path: string): Promise<unknown> {
    const info = await this.fs.lstat(path);
    if (!info.isFile() || info.size > MAX_JSON_BYTES) throw new DamagedError("not a description");
    const text = await this.fs.readFile(path, "utf8");
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new DamagedError("not a description");
    }
  }

  private async pictures(folder: string): Promise<Map<number, StoredPicture>> {
    const out = new Map<number, StoredPicture>();
    const dir = join(folder, "pictures");
    if (!(await this.isFolder(dir))) return out;
    const names = (await this.fs.readdir(dir)).flatMap((name) => {
      const match = PICTURE.exec(name);
      return match && Number(match[1]) < MAX_FILM_PICTURES ? [{ name, index: Number(match[1]), ms: Number(match[2]) }] : [];
    });
    names.sort((a, b) => (a.name < b.name ? -1 : 1));
    // Several at once: a long film has thousands.
    for (let from = 0; from < names.length; from += 64) {
      const infos = await Promise.all(names.slice(from, from + 64).map(async (found) => ({ ...found, info: await this.info(join(dir, found.name)) })));
      for (const { name, index, ms, info } of infos) if (info?.isFile() && info.size > 0) out.set(index, { name, ms, bytes: info.size });
    }
    return out;
  }

  /** A virus scanner may hold a new file for a moment. */
  private async rename(from: string, to: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.fs.rename(from, to);
      } catch (error) {
        if (attempt >= 6 || !["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
      }
    }
  }

  /** Beside its place, flushed, then renamed; nothing is left of it when that fails. */
  private async store(path: string, bytes: Uint8Array): Promise<void> {
    const part = `${path}.${randomBytes(4).toString("hex")}${PART}`;
    try {
      const file = await this.fs.open(part, "wx", 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await this.rename(part, path);
    } catch (error) {
      await this.fs.unlink(part).catch(() => undefined);
      throw error;
    }
  }
}

/** Writes a file from pieces that follow each other, and sums it up on the way. */
export class PieceWriter {
  private readonly fs: FilmFs;
  private readonly path: string;
  private readonly file: nodeFsp.FileHandle;
  private readonly sum = createHash("sha256");
  length = 0;

  constructor(fs: FilmFs, path: string, file: nodeFsp.FileHandle) {
    this.fs = fs;
    this.path = path;
    this.file = file;
  }

  async write(bytes: Uint8Array): Promise<void> {
    let at = 0;
    while (at < bytes.byteLength) at += (await this.file.write(bytes, at, bytes.byteLength - at, this.length + at)).bytesWritten;
    this.sum.update(bytes);
    this.length += bytes.byteLength;
  }

  async finish(): Promise<StoredFile> {
    await this.file.sync();
    await this.file.close();
    await this.fs.rename(this.path + PART, this.path);
    return { bytes: this.length, sha256: this.sum.digest("hex") };
  }

  async abort(): Promise<void> {
    await this.file.close().catch(() => undefined);
  }
}

export const sumBytes = (pictures: ReadonlyMap<number, StoredPicture>): number => [...pictures.values()].reduce((n, p) => n + p.bytes, 0);

const isPicture = (head: Buffer, tail: Buffer, width: number, height: number): boolean =>
  head.byteLength === 24 && head.subarray(0, 8).equals(PNG) && head.toString("latin1", 12, 16) === "IHDR" && head.readUInt32BE(16) === width && head.readUInt32BE(20) === height && tail.equals(IEND);

// ---- the descriptions, read strictly ----------------------------------------------------------------------------------------

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown, names: readonly string[]): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new DamagedError("not a description");
  const keys = Object.keys(value);
  if (keys.length !== names.length || !names.every((n) => Object.hasOwn(value, n))) throw new DamagedError("a description with other fields");
  return value as Fields;
}
const bad = (name: string): never => {
  throw new DamagedError(`"${name}" of the description cannot be`);
};
const whole = (f: Fields, name: string, min: number, max: number): number => (Number.isSafeInteger(f[name]) && (f[name] as number) >= min && (f[name] as number) <= max ? (f[name] as number) : bad(name));
const textIn = (f: Fields, name: string, max: number): string => (typeof f[name] === "string" && f[name].length <= max ? f[name] : bad(name));
const flag = (f: Fields, name: string): boolean => (typeof f[name] === "boolean" ? f[name] : bad(name));
const among = <T extends string>(f: Fields, name: string, list: readonly T[]): T => (list.includes(f[name] as T) ? (f[name] as T) : bad(name));

function storedFile(f: Fields, name: string, max: number): StoredFile {
  const file = fieldsOf(f[name], ["bytes", "sha256"]);
  if (typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256)) return bad(name);
  return { bytes: whole(file, "bytes", 1, max), sha256: file.sha256 };
}

const DESCRIPTION = ["format", "kind", "name", "project", "quality", "size", "count", "createdAt", "width", "height", "cpu", "samples", "noiseThreshold", "denoise", "seed", "texts", "scene", "motion"];

export function readDescription(value: unknown): FilmDescription {
  const f = fieldsOf(value, DESCRIPTION);
  if (f.format !== 1) return bad("format");
  const { createdAt, noiseThreshold, texts } = f;
  if (typeof createdAt !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(createdAt) || Number.isNaN(Date.parse(createdAt))) return bad("createdAt");
  if (typeof noiseThreshold !== "number" || !(noiseThreshold >= 0 && noiseThreshold <= 1)) return bad("noiseThreshold");
  if (!Array.isArray(texts) || texts.length > MAX_FILM_TEXTS || !texts.every((t): t is string => typeof t === "string" && t.length <= MAX_FILM_TEXT)) return bad("texts");
  return {
    format: 1,
    kind: among(f, "kind", FILM_KINDS),
    name: textIn(f, "name", MAX_FILM_NAME),
    project: textIn(f, "project", MAX_FILM_NAME),
    quality: among(f, "quality", RENDER_QUALITIES),
    size: among(f, "size", FILM_SIZES),
    count: whole(f, "count", 1, MAX_FILM_PICTURES),
    createdAt,
    width: whole(f, "width", MIN_RENDER_SIDE, MAX_SIZE.width),
    height: whole(f, "height", MIN_RENDER_SIDE, MAX_SIZE.height),
    cpu: flag(f, "cpu"),
    samples: whole(f, "samples", 1, MAX_RENDER_SAMPLES),
    noiseThreshold,
    denoise: flag(f, "denoise"),
    seed: whole(f, "seed", 0, MAX_RENDER_ID),
    texts,
    scene: storedFile(f, "scene", MAX_FILM_SCENE_BYTES),
    motion: storedFile(f, "motion", MAX_FILM_MOTION_BYTES),
  };
}

function readIdentity(value: unknown): ProgramIdentity {
  const f = fieldsOf(value, ["program", "version", "revision", "protocol"]);
  return { program: textIn(f, "program", 200), version: textIn(f, "version", 200), revision: textIn(f, "revision", 200), protocol: whole(f, "protocol", 1, 1_000_000) };
}
