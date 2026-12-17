// The computed steps of the documents opened last, kept on the user's own computer so that a document opens quickly the next time. The bytes
// come from the engine (model.saveSteps) and go back to it (model.loadSteps); the engine itself has no access to files.
//
// What protects them: every program of the user can read and change this folder. So each file is encrypted and sealed (AES-256-GCM) with a random key
// made once for this folder: a file that was cut off, damaged, changed, renamed, copied from another computer or written by another version of the
// engine does not open, is deleted and the document is computed as always. A program that also reads the key could still write a file of its own;
// the engine therefore checks everything in it again and runs in its sandbox. No name of a document or folder is visible: file names are
// made from the document's id and the key.
//
// Nothing here may disturb the work: a full disk, a file in use or a missing folder only means that there is nothing to load the next time.
// A file is taken out of the way while the engine reads it and put back when that went well, so a file the engine cannot stand is never
// given to it twice.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import * as nodeFsp from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { MAX_SAVED_STEPS_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import { removeAllFiles, type CacheFsPort } from "../print/print-cache.ts";

/** Most bytes all files together take; the ones not used for longest go first. */
export const STEPS_FOLDER_LIMIT = 2 * 1024 * 1024 * 1024;
/** Free space that stays on the disk: below it nothing is written. */
const FREE_SPACE_KEPT = 2 * 1024 * 1024 * 1024;
/** A file not used for this long goes at the next start. */
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
/** A half-written file or one the engine was reading when the program ended. */
const LEFTOVER_AGE_MS = 60 * 60 * 1000;

const MAGIC = Buffer.from("HCSTEPF1", "latin1");
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEAD_BYTES = MAGIC.byteLength + NONCE_BYTES + TAG_BYTES;
const KEY_FILE = "key";
const KEY_BYTES = 32;
const ENDING = ".steps";
/** Encrypted in pieces with a pause between them, so the windows stay responsive. */
const PIECE_BYTES = 8 * 1024 * 1024;

/** The parts of node:fs/promises used here (the tests make single ones fail). */
export type StepsFs = Pick<typeof nodeFsp, "mkdir" | "readdir" | "lstat" | "unlink" | "rename" | "open" | "readFile" | "utimes" | "statfs">;

export interface LoadedSteps {
  bytes: ArrayBuffer;
  /** The engine took them (ok) or refused them or ended on them: then the file is deleted. */
  done(ok: boolean): Promise<void>;
}

export interface StepsStoreOptions {
  folder: string;
  log: (line: string) => void;
  fs?: StepsFs;
  folderLimit?: number;
  freeSpaceKept?: number;
  now?: () => number;
}

const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class StepsStore {
  private readonly folder: string;
  private readonly fs: StepsFs;
  private readonly log: (line: string) => void;
  private readonly limit: number;
  private readonly freeSpaceKept: number;
  private readonly now: () => number;
  private key: Promise<Buffer> | null = null;
  private readonly engines = new Map<string, Promise<string>>();
  /** Writing and clearing one after the other. */
  private turn: Promise<unknown> = Promise.resolve();
  /** Counts the clearings: what was asked for before one is not written after it. */
  private cleared = 0;

  constructor(opts: StepsStoreOptions) {
    this.folder = opts.folder;
    this.fs = opts.fs ?? nodeFsp;
    this.log = opts.log;
    this.limit = opts.folderLimit ?? STEPS_FOLDER_LIMIT;
    this.freeSpaceKept = opts.freeSpaceKept ?? FREE_SPACE_KEPT;
    this.now = opts.now ?? Date.now;
  }

  /** The saved steps of a document for the engine program `exe`, or null. Never rejects. */
  async load(document: string, accuracy: string, exe: string): Promise<LoadedSteps | null> {
    let taken: string | null = null;
    try {
      if (!(await this.isRealFolder())) return null;
      const key = await this.keyOf(false);
      if (!key) return null;
      const name = fileName(key, document, accuracy);
      const path = join(this.folder, name);
      const info = await this.fs.lstat(path).catch(() => null);
      if (!info) return null;
      if (!info.isFile() || info.size < HEAD_BYTES || info.size > MAX_SAVED_STEPS_BYTES + HEAD_BYTES) {
        if (info.isFile()) await this.fs.unlink(path);
        return null;
      }
      const open = join(this.folder, `${name}.${randomBytes(6).toString("hex")}.open`);
      await this.fs.rename(path, open);
      taken = open;
      const stamp = new Date(this.now());
      await this.fs.utimes(open, stamp, stamp);
      const bytes = await unseal(await this.fs.readFile(open), key, sealText(await this.engineOf(exe), name));
      return {
        bytes,
        done: async (ok) => {
          try {
            // Another window can have written a newer one meanwhile: that one stays.
            if (ok && !(await this.fs.lstat(path).catch(() => null))) await this.fs.rename(open, path);
            else await this.fs.unlink(open);
          } catch (e) {
            this.log(`saved steps: a file could not be put back: ${text(e)}`);
          }
        },
      };
    } catch (e) {
      this.log(`saved steps: not used: ${text(e)}`);
      if (taken) await this.fs.unlink(taken).catch(() => undefined);
      return null;
    }
  }

  /** Keeps the steps of a document in place of the ones before. Never rejects; false when nothing was written. */
  save(document: string, accuracy: string, exe: string, bytes: ArrayBuffer): Promise<boolean> {
    const cleared = this.cleared;
    return this.inTurn(async () => {
      if (cleared !== this.cleared || bytes.byteLength === 0 || bytes.byteLength > MAX_SAVED_STEPS_BYTES) return false;
      let temporary: string | null = null;
      try {
        await this.fs.mkdir(this.folder, { recursive: true });
        if (!(await this.isRealFolder())) return false;
        const space = await this.fs.statfs(this.folder);
        if (space.bavail * space.bsize < bytes.byteLength + this.freeSpaceKept) {
          this.log("saved steps: not written, the disk is nearly full");
          return false;
        }
        const key = await this.keyOf(true);
        if (!key) return false;
        const name = fileName(key, document, accuracy);
        const pieces = await seal(new Uint8Array(bytes), key, sealText(await this.engineOf(exe), name));
        temporary = join(this.folder, `${name}.${randomBytes(6).toString("hex")}.tmp`);
        // "wx": never onto something that is there, not through a link either.
        const file = await this.fs.open(temporary, "wx", 0o600);
        try {
          for (const piece of pieces) await file.writeFile(piece);
          await file.sync();
        } finally {
          await file.close();
        }
        await this.fs.rename(temporary, join(this.folder, name));
        temporary = null;
        await this.trim();
        return true;
      } catch (e) {
        this.log(`saved steps: not written: ${text(e)}`);
        if (temporary) await this.fs.unlink(temporary).catch(() => undefined);
        return false;
      }
    });
  }

  /** How much the folder holds now. */
  async size(): Promise<{ files: number; bytes: number }> {
    const files = (await this.files().catch(() => [])).filter((f) => f.name.endsWith(ENDING));
    return { files: files.length, bytes: files.reduce((sum, f) => sum + f.size, 0) };
  }

  /** Deletes everything, the key too. Rejects when a file could not go. Answers how many documents were kept. */
  clear(): Promise<number> {
    this.cleared++;
    return this.inTurn(async () => {
      const { files } = await this.size();
      this.key = null;
      const { failure } = await removeAllFiles(this.port(), this.folder, join);
      if (failure) throw failure;
      return files;
    });
  }

  /** At the start of the program: leftovers of an earlier run, files unused for long, and what is over the limit. Never rejects. */
  tidy(): Promise<void> {
    return this.inTurn(async () => {
      try {
        for (const f of await this.files()) {
          const age = this.now() - f.mtimeMs;
          const leftover = /\.(tmp|open)$/.test(f.name);
          if (leftover ? age > LEFTOVER_AGE_MS : f.name.endsWith(ENDING) && age > MAX_AGE_MS) await this.fs.unlink(join(this.folder, f.name)).catch(() => undefined);
        }
        await this.trim();
      } catch (e) {
        this.log(`saved steps: not tidied: ${text(e)}`);
      }
    });
  }

  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const run = this.turn.then(job);
    this.turn = run.catch(() => undefined);
    return run;
  }

  private async trim(): Promise<void> {
    const files = (await this.files()).filter((f) => f.name.endsWith(ENDING)).sort((a, b) => b.mtimeMs - a.mtimeMs);
    let sum = 0;
    for (const f of files) {
      sum += f.size;
      if (sum > this.limit) await this.fs.unlink(join(this.folder, f.name)).catch(() => undefined);
    }
  }

  /** Plain files directly in the folder; nothing when the folder is a link or a junction to somewhere else. */
  private async files(): Promise<{ name: string; size: number; mtimeMs: number }[]> {
    if (!(await this.isRealFolder())) return [];
    const out: { name: string; size: number; mtimeMs: number }[] = [];
    for (const name of await this.fs.readdir(this.folder)) {
      const info = await this.fs.lstat(join(this.folder, name)).catch(() => null);
      if (info?.isFile()) out.push({ name, size: info.size, mtimeMs: info.mtimeMs });
    }
    return out;
  }

  private async isRealFolder(): Promise<boolean> {
    const info = await this.fs.lstat(this.folder).catch(() => null);
    return info !== null && info.isDirectory() && !info.isSymbolicLink();
  }

  /** The key of this folder; with `make` a new one when there is none that can be used (files sealed with another one do not open any more). */
  private async keyOf(make: boolean): Promise<Buffer | null> {
    this.key ??= this.readKey();
    try {
      return await this.key;
    } catch {
      this.key = null;
      if (!make) return null;
    }
    const path = join(this.folder, KEY_FILE);
    const key = randomBytes(KEY_BYTES);
    await this.fs.unlink(path).catch(() => undefined);
    const file = await this.fs.open(path, "wx", 0o600);
    try {
      await file.writeFile(key);
    } finally {
      await file.close();
    }
    this.key = Promise.resolve(key);
    return key;
  }

  private async readKey(): Promise<Buffer> {
    const path = join(this.folder, KEY_FILE);
    const info = await this.fs.lstat(path);
    if (!info.isFile() || info.size !== KEY_BYTES) throw new Error("no key");
    return this.fs.readFile(path);
  }

  /** What tells one engine build from another: the bytes of the program and the libraries next to it. */
  private engineOf(exe: string): Promise<string> {
    let known = this.engines.get(exe);
    if (!known) {
      known = (async () => {
        const hash = createHash("sha256").update(await this.fs.readFile(exe));
        const folder = dirname(exe);
        for (const name of (await this.fs.readdir(folder)).filter((n) => /\.(dll|so|dylib)$/i.test(extname(n)) && n !== basename(exe)).sort()) {
          const info = await this.fs.lstat(join(folder, name));
          hash.update(`\0${name}\0${info.size}\0${Math.trunc(info.mtimeMs)}`);
        }
        return hash.digest("hex");
      })();
      known.catch(() => this.engines.delete(exe));
      this.engines.set(exe, known);
    }
    return known;
  }

  private port(): CacheFsPort {
    const fs = this.fs;
    return {
      async mkdirp(path) {
        await fs.mkdir(path, { recursive: true });
      },
      readdir: (path) => fs.readdir(path),
      unlink: (path) => fs.unlink(path),
      async lstat(path) {
        const info = await fs.lstat(path);
        return { isFile: info.isFile(), isSymbolicLink: info.isSymbolicLink(), isDirectory: info.isDirectory(), mtimeMs: info.mtimeMs };
      },
    };
  }
}

/** Says nothing about the document to someone without the key. */
function fileName(key: Buffer, document: string, accuracy: string): string {
  return createHmac("sha256", key).update(`name\0${accuracy}\0${document}`).digest("hex").slice(0, 40) + ENDING;
}

/** Sealed with the file: the same bytes under another name or for another engine do not open. */
const sealText = (engine: string, name: string) => Buffer.from(`${engine}\0${name}`, "utf8");

async function seal(plain: Uint8Array, key: Buffer, about: Buffer): Promise<Buffer[]> {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(about);
  const pieces: Buffer[] = [];
  for (let at = 0; at < plain.byteLength; at += PIECE_BYTES) {
    pieces.push(cipher.update(plain.subarray(at, at + PIECE_BYTES)));
    await pause();
  }
  pieces.push(cipher.final());
  return [Buffer.concat([MAGIC, nonce, cipher.getAuthTag()]), ...pieces];
}

async function unseal(file: Buffer, key: Buffer, about: Buffer): Promise<ArrayBuffer> {
  if (file.byteLength < HEAD_BYTES || !file.subarray(0, MAGIC.byteLength).equals(MAGIC)) throw new Error("the file has no valid header");
  const nonce = file.subarray(MAGIC.byteLength, MAGIC.byteLength + NONCE_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES }).setAAD(about);
  decipher.setAuthTag(file.subarray(MAGIC.byteLength + NONCE_BYTES, HEAD_BYTES));
  const plain = new Uint8Array(file.byteLength - HEAD_BYTES);
  for (let at = 0; at < plain.byteLength; at += PIECE_BYTES) {
    plain.set(decipher.update(file.subarray(HEAD_BYTES + at, HEAD_BYTES + at + PIECE_BYTES)), at);
    await pause();
  }
  // Nothing is given out before the seal is checked.
  try {
    decipher.final();
  } catch {
    throw new Error("the file was changed, is damaged or belongs to another engine");
  }
  return plain.buffer;
}
