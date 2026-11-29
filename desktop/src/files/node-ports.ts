// The real file system, user, process and timer behind the file service's ports (file-service.ts).
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants, readFileSync, unlinkSync } from "node:fs";
import * as fsp from "node:fs/promises";
import { hostname, uptime, userInfo } from "node:os";
import type { RecoveryFsPort } from "../recovery/recovery-service.ts";
import type { FsPort, SystemPort } from "./file-service.ts";

/** Size of one read of a bounded readFile. */
const READ_CHUNK_BYTES = 4 * 1024 * 1024;

export const nodeFs: FsPort = {
  async stat(path) {
    const info = await fsp.stat(path);
    // On Windows Node reports the read-only attribute as a missing write bit.
    return { size: info.size, isFile: info.isFile(), readOnly: (info.mode & 0o200) === 0 };
  },
  async readFile(path, maxBytes) {
    if (maxBytes === undefined) return fsp.readFile(path);
    const handle = await fsp.open(path, "r");
    try {
      // Chunk by chunk, so a small file does not allocate the limit and a huge one stops at it.
      const chunks: Buffer[] = [];
      let total = 0;
      while (total < maxBytes) {
        const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, maxBytes - total));
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
        if (bytesRead === 0) break;
        chunks.push(chunk.subarray(0, bytesRead));
        total += bytesRead;
      }
      return new Uint8Array(Buffer.concat(chunks, total));
    } finally {
      await handle.close();
    }
  },
  async createExclusive(path) {
    // "wx": create, and fail with EEXIST when the name is taken.
    const handle = await fsp.open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o666);
    return {
      writeFile: (data) => handle.writeFile(data),
      sync: () => handle.sync(),
      close: () => handle.close(),
    };
  },
  rename: (from, to) => fsp.rename(from, to),
  unlink: (path) => fsp.unlink(path),
  readFileSync: (path) => readFileSync(path),
  unlinkSync: (path) => unlinkSync(path),
};

/** The file system with what crash recovery needs besides it: folders, listing and modification times. */
export const nodeRecoveryFs: RecoveryFsPort = {
  ...nodeFs,
  async mkdirp(path) {
    await fsp.mkdir(path, { recursive: true });
  },
  readdir: (path) => fsp.readdir(path),
  async mtimeMs(path) {
    return (await fsp.stat(path)).mtimeMs;
  },
};

/** When the operating system started, in ms since the epoch (libuv's uptime counts the time asleep, too). */
export function systemBootTimeMs(): number {
  return Date.now() - uptime() * 1000;
}

function currentUserName(): string {
  try {
    return userInfo().username;
  } catch {
    return process.env.USERNAME ?? process.env.USER ?? "";
  }
}

export const nodeSystem: SystemPort = {
  userName: currentUserName,
  hostName: () => hostname(),
  pid: () => process.pid,
  isProcessRunning(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0); // signal 0 only checks that the process exists
      return true;
    } catch (error) {
      // EPERM: the process exists but belongs to someone else.
      return (error as { code?: string }).code === "EPERM";
    }
  },
  now: () => new Date(),
  hide(path) {
    if (process.platform !== "win32") return Promise.resolve(); // the "~$" name is the hint elsewhere
    return new Promise((resolve, reject) => {
      execFile("attrib", ["+h", path], { windowsHide: true, timeout: 5000 }, (error) => (error ? reject(error) : resolve()));
    });
  },
  randomHex: (bytes) => randomBytes(bytes).toString("hex"),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
