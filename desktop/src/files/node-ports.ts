// The real file system, user, process and timer behind the file service's ports (file-service.ts).
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants, lstatSync, readFileSync, unlinkSync, type BigIntStats } from "node:fs";
import * as fsp from "node:fs/promises";
import { hostname, uptime, userInfo } from "node:os";
import type { RecoveryFsPort } from "../recovery/recovery-service.ts";
import { powershellProgram, systemProgram } from "../system-program.ts";
import type { FsPort, SystemPort } from "./file-service.ts";
import type { DriveFacts, DriveKind, DrivesPort } from "./source-files.ts";
import type { PathFacts, ProbeFsPort } from "./source-probe.ts";
import type { VideoFsPort } from "./video-ipc.ts";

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
  async heldByOther(path) {
    // Only Windows keeps an open file from being replaced.
    if (process.platform !== "win32") return false;
    // Opening it for writing (nothing is written) tells the two reasons apart: without the permission, or with the read-only attribute, that is refused
    // with EPERM; a file the other program does not share is EBUSY; one it shares for writing opens, so only its being open can stand in the way.
    try {
      await (await fsp.open(path, constants.O_RDWR)).close();
      return true;
    } catch (error) {
      return (error as { code?: string }).code === "EBUSY";
    }
  },
  unlink: (path) => fsp.unlink(path),
  isLink: (path) => fsp.lstat(path).then((info) => info.isSymbolicLink(), () => false),
  readFileSync: (path) => readFileSync(path),
  unlinkSync: (path) => unlinkSync(path),
  isLinkSync: (path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false,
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

/** The file system with the part file of a video: written piece by piece at given positions (numbers up to 2^53, so files over 4 GiB work). */
export const nodeVideoFs: VideoFsPort = {
  ...nodeFs,
  async createPart(path) {
    // Readable too: the start of the file is checked before it takes the place of the target.
    const handle = await fsp.open(path, constants.O_RDWR | constants.O_CREAT | constants.O_EXCL, 0o666);
    return {
      async write(bytes, position) {
        // The system may take only a part of the bytes in one call.
        for (let done = 0; done < bytes.byteLength; ) {
          const { bytesWritten } = await handle.write(bytes, done, bytes.byteLength - done, position + done);
          if (bytesWritten === 0) throw Object.assign(new Error("The drive took no more bytes."), { code: "ENOSPC" });
          done += bytesWritten;
        }
      },
      async read(length, position) {
        const { buffer, bytesRead } = await handle.read(new Uint8Array(length), 0, length, position);
        return buffer.subarray(0, bytesRead);
      },
      truncate: (size) => handle.truncate(size),
      sync: () => handle.sync(),
      close: () => handle.close(),
    };
  },
};

function pathFacts(info: BigIntStats): PathFacts {
  const kind = info.isSymbolicLink() ? "link" : info.isFile() ? "file" : info.isDirectory() ? "folder" : "other";
  // A junction and a folder that is another drive count as links for Node. Blocks are always 512 bytes.
  return { kind, size: Number(info.size), mtimeMs: Number(info.mtimeNs) / 1e6, stored: Number(info.blocks) * 512, id: `${info.dev}:${info.ino}` };
}

/** The file system for looking at the files of linked parts (source-probe.ts). */
export const nodeProbeFs: ProbeFsPort = {
  lstat: async (path) => pathFacts(await fsp.lstat(path, { bigint: true })),
  async open(path) {
    const handle = await fsp.open(path, "r");
    return {
      facts: async () => pathFacts(await handle.stat({ bigint: true })),
      async read(length, position) {
        const bytes = new Uint8Array(length);
        // The system may give less than asked for in one call.
        let done = 0;
        while (done < length) {
          const { bytesRead } = await handle.read(bytes, done, length - done, position + done);
          if (bytesRead === 0) break;
          done += bytesRead;
        }
        return bytes.subarray(0, done);
      },
      close: () => handle.close(),
    };
  },
};

/**
 * Node cannot tell a network drive with a letter from one of the computer, and only the path of a file behind it would show it, after it was touched. Windows knows
 * without touching it (GetDriveType, which .NET calls DriveInfo.DriveType), and lists the folders of cloud services in its registry. The answer comes as Base64,
 * because a pipe has the code page of the console.
 */
const DRIVES_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$drives = @([IO.DriveInfo]::GetDrives() | ForEach-Object { $_.Name.Substring(0, 1) + [string][int]$_.DriveType })",
  "$cloud = @(Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\SyncRootManager' | ForEach-Object { $k = $_.OpenSubKey('UserSyncRoots'); if ($k) { foreach ($n in $k.GetValueNames()) { [string]$k.GetValue($n) } } })",
  "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress @{ drives = $drives; cloud = $cloud })))",
].join("; ");

/** Win32 GetDriveType: 2 removable, 3 fixed, 4 network, 6 RAM disk. */
const DRIVE_KINDS: Record<string, DriveKind> = { "2": "own", "3": "own", "4": "network", "6": "own" };

export function parseDrives(output: string, env: NodeJS.ProcessEnv = process.env): DriveFacts | null {
  try {
    const value = JSON.parse(Buffer.from(output.trim(), "base64").toString("utf8")) as { drives?: unknown; cloud?: unknown };
    if (!Array.isArray(value.drives) || !Array.isArray(value.cloud)) return null;
    const drives = new Map<string, DriveKind>();
    for (const drive of value.drives) if (typeof drive === "string" && /^[A-Za-z]\d$/.test(drive)) drives.set(drive[0]!.toUpperCase(), DRIVE_KINDS[drive[1]!] ?? "other");
    const folders = [...value.cloud, env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial];
    return { drives, cloudFolders: folders.filter((f): f is string => typeof f === "string" && f !== "") };
  } catch {
    return null;
  }
}

export const nodeDrives: DrivesPort = {
  read() {
    if (process.platform !== "win32") return Promise.resolve(null);
    return new Promise((resolve) => {
      execFile(powershellProgram(), ["-NoProfile", "-NonInteractive", "-Command", DRIVES_SCRIPT], { windowsHide: true, timeout: 10_000, encoding: "utf8" }, (error, stdout) => resolve(error ? null : parseDrives(stdout)));
    });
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
      execFile(systemProgram("attrib.exe"), ["+h", path], { windowsHide: true, timeout: 5000 }, (error) => (error ? reject(error) : resolve()));
    });
  },
  randomHex: (bytes) => randomBytes(bytes).toString("hex"),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
