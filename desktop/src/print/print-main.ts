// Puts "3D drucken" together for the Electron main process: the real registry (reg.exe), file system, native file dialog, file manager and
// process start behind the print service, the IPC, and the clean-up of the cache folder at the start. main.ts only calls installPrint().
//
// Two settings for the end-to-end tests, honoured only in an unpackaged build (like HALFCUBE_ENGINE_EXE):
//   HALFCUBE_PRINT_PROGRAMS_DIR  look for the slicers only in this folder (as if it were Program Files), never in the registry
//   HALFCUBE_PRINT_SPAWN_LOG     start nothing; append the program and its arguments to this file as one JSON line
import { BrowserWindow, dialog, shell, webContents } from "electron";
import { execFile } from "node:child_process";
import * as fsp from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { MAX_PRINT_BYTES } from "../../../app/src/print/print-types.ts";
import type { Frame } from "../files/files-ipc.ts";
import { nodeFs, nodeSystem } from "../files/node-ports.ts";
import { loggingLauncher, nodeLauncher } from "./launcher.ts";
import type { CacheFsPort } from "./print-cache.ts";
import { installPrintIpc } from "./print-ipc.ts";
import { PrintService } from "./print-service.ts";
import { PRINT_STORE_FILE } from "./print-store.ts";
import { detectSlicers } from "./slicer-detect.ts";

/** The cache folder below the data folder. */
export const PRINT_CACHE_FOLDER = "print-cache";
/** reg.exe's output for an uninstall root is some hundred kilobytes; this leaves room and stops a runaway. */
const REG_MAX_BYTES = 32 * 1024 * 1024;

const nodeCacheFs: CacheFsPort = {
  mkdirp: async (path) => {
    await fsp.mkdir(path, { recursive: true });
  },
  readdir: (path) => fsp.readdir(path),
  async lstat(path) {
    const info = await fsp.lstat(path);
    return { isFile: info.isFile(), isSymbolicLink: info.isSymbolicLink(), isDirectory: info.isDirectory(), mtimeMs: info.mtimeMs };
  },
  unlink: (path) => fsp.unlink(path),
};

async function isFile(path: string): Promise<boolean> {
  try {
    return (await fsp.stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * `reg query <root> /s` through the system's reg.exe, without a shell; "" when the key does not exist or reg.exe fails. reg.exe writes to a pipe in the
 * console's code page, so a folder with letters outside ASCII can come out wrong: the program file is then not found there and the standard folders
 * below still apply.
 */
function readRegistry(root: string): Promise<string> {
  const systemRoot = process.env["SystemRoot"] ?? "C:\\Windows";
  const reg = join(systemRoot, "System32", "reg.exe");
  return new Promise((resolveText) => {
    execFile(reg, ["query", root, "/s"], { windowsHide: true, timeout: 15_000, maxBuffer: REG_MAX_BYTES, encoding: "utf8" }, (error, stdout) => resolveText(error ? "" : stdout));
  });
}

/** The window that belongs to a web contents id, so the dialog is modal to it. */
function parentWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  return (contents && BrowserWindow.fromWebContents(contents)) ?? undefined;
}

/** An absolute path from the test environment, or undefined (unpackaged builds only). */
function testPath(packaged: boolean, value: string | undefined): string | undefined {
  return !packaged && value && isAbsolute(value) ? resolve(value) : undefined;
}

export function installPrint(opts: { dataFolder: string; packaged: boolean; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): PrintService {
  const programsDir = testPath(opts.packaged, process.env["HALFCUBE_PRINT_PROGRAMS_DIR"]);
  const spawnLog = testPath(opts.packaged, process.env["HALFCUBE_PRINT_SPAWN_LOG"]);
  if (programsDir) opts.log(`HALFCUBE_PRINT_PROGRAMS_DIR gilt: Slicer werden nur in ${programsDir} gesucht`);
  if (spawnLog) opts.log(`HALFCUBE_PRINT_SPAWN_LOG gilt: kein Programm wird gestartet, Aufrufe gehen nach ${spawnLog}`);

  const service = new PrintService({
    platform: process.platform,
    cacheDir: join(opts.dataFolder, PRINT_CACHE_FOLDER),
    storeFile: join(opts.dataFolder, PRINT_STORE_FILE),
    fs: nodeFs,
    cacheFs: nodeCacheFs,
    system: nodeSystem,
    detect: () =>
      detectSlicers({
        platform: process.platform,
        env: process.env,
        isFile,
        ...(programsDir ? { programFolders: [programsDir] } : { registry: readRegistry }),
      }),
    isFile,
    launch: spawnLog ? loggingLauncher(spawnLog) : nodeLauncher(),
    async pickProgram(ownerId, labels) {
      const options: Electron.OpenDialogOptions = {
        title: labels?.title,
        properties: ["openFile"],
        // On Windows only programs (.exe) can be picked; elsewhere any file (an executable has no extension there).
        ...(process.platform === "win32" ? { filters: [{ name: labels?.filterName ?? "Programs", extensions: ["exe"] }] } : {}),
      };
      const parent = parentWindow(ownerId);
      const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    showItem: (path) => shell.showItemInFolder(path),
    openFolder: (path) => shell.openPath(path),
    log: opts.log,
  });
  installPrintIpc({ service, isTrustedFrame: opts.isTrustedFrame, maxBytes: MAX_PRINT_BYTES, log: opts.log });
  // Files of the cache folder older than 30 days go at the start; a failure there is only logged.
  void service.removeOld().catch((error: unknown) => opts.log(`3D drucken: Aufräumen fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`));
  return service;
}
