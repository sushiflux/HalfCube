// Launches the real Electron program (the build in _build/e2e/desktop) for a test: visible on the secondary monitor, but a
// window that can never be activated, so it never becomes the foreground window and has no taskbar button
// (HALFCUBE_WINDOW=inactive, HALFCUBE_WINDOW_DISPLAY=secondary), with its own empty user data folder, a first-start
// file, and a check that no engine process is left behind when it is closed. Keyboard, focus and clicks of the tests go
// through the DevTools protocol and Playwright's focus emulation, never through the operating system's focus.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { desktopDir, repoRoot } from "./paths.ts";

export interface ElectronOptions {
  /** Language the first-start file hands to the program (what the installer would write). */
  language?: "de" | "en";
  colorMode?: "light" | "dark";
  /** Extra environment for this launch. */
  env?: Record<string, string>;
  /**
   * A folder that already is (or becomes) the program's user data folder instead of a fresh one: for a test that ends the program
   * on purpose and starts it again on the same data (crash recovery). The caller removes it; close() leaves it alone.
   */
  userDataFolder?: string;
}

export interface LaunchedElectron {
  app: ElectronApplication;
  page: Page;
  /** Process id of Electron's main process (the parent of the engine process). */
  pid: number;
  userData: string;
  /** Console errors and uncaught page errors since the launch. */
  errors: string[];
  /** Ends the program from outside the way a crash does (the whole process tree, no chance to clean up). */
  kill(): Promise<void>;
  /** Closes the program, removes its folder (unless it was handed in), and throws when an engine process of it survived. */
  close(): Promise<void>;
}

/**
 * The scale factor the windows of the suite draw at (device pixels per CSS pixel), or null for the one of the monitor they open on. 1 unless
 * HALFCUBE_E2E_FORCE_DPR says otherwise: a number, or "monitor". At a fractional factor of the monitor (175 %) the layout is rounded to device pixels, so
 * lengths read back with noise (30.0000019 instead of 30) and windows are a pixel larger than asked: a result would depend on the monitor.
 */
export function forcedScale(): number | null {
  const raw = process.env.HALFCUBE_E2E_FORCE_DPR;
  if (raw === undefined || raw === "") return 1;
  if (raw === "monitor") return null;
  const factor = Number(raw);
  if (!Number.isFinite(factor) || factor <= 0) throw new Error(`HALFCUBE_E2E_FORCE_DPR must be a scale factor such as 1 or 1.75, or "monitor"; got "${raw}".`);
  return factor;
}

/** The frame and the title bar of a window at 100 %: what a window of a given size has less for its page. */
const FRAME = { width: 16, height: 39 } as const;

/** The page a window of this size gets at a forced scale; null at the scale of the monitor, where the outer size is set (see resizeWindow). */
const pageSizeOf = (width: number, height: number): { width: number; height: number } | null => (forcedScale() === null ? null : { width: width - FRAME.width, height: height - FRAME.height });

/**
 * Gives the program's window the size (CSS pixels). At a forced scale the page gets what a window of this size has at 100 % (1440 x 900: 1424 x 861), on
 * every monitor: the operating system draws the frame at the scale of the monitor, so a window of one outer size would have a page of another size on each.
 */
export async function resizeWindow(app: ElectronApplication, width: number, height: number): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      // The main window: panel windows have it as their parent.
      const win = BrowserWindow.getAllWindows().find((w) => w.getParentWindow() === null);
      if (!win) throw new Error("The program has no window.");
      if (size.content) win.setContentSize(size.content.width, size.content.height);
      else win.setSize(size.width, size.height);
    },
    { width, height, content: pageSizeOf(width, height) },
  );
}

/**
 * resizeWindow, and waits until the page has the width; answers the width of the page. At the scale of the monitor the operating system rounds the window
 * outwards when that scale is fractional, so it is up to two CSS pixels wider than asked (960 -> 962) and never narrower (the program's minimum width is
 * honoured exactly).
 */
export async function sizeWindow(app: ElectronApplication, page: Page, width: number, height: number): Promise<number> {
  await resizeWindow(app, width, height);
  const content = pageSizeOf(width, height);
  const excess = (): Promise<number> => page.evaluate((asked) => (asked.content ? window.innerWidth - asked.content.width : window.outerWidth - asked.width), { width, content });
  await expect.poll(excess).toBeGreaterThanOrEqual(0);
  await expect.poll(excess).toBeLessThanOrEqual(content ? 0 : 2);
  return page.evaluate(() => window.innerWidth);
}

let engineLogged = false;

/**
 * The engine program the Electron host starts: HALFCUBE_E2E_ENGINE_EXE if set, else the release build if there is one,
 * otherwise the testing build.
 */
export function engineExecutable(): string {
  const chosen = pickEngineExecutable();
  if (!engineLogged) {
    engineLogged = true;
    console.log(`[e2e] engine: ${chosen}`);
  }
  return chosen;
}

function pickEngineExecutable(): string {
  // An explicit engine (e.g. a copied snapshot) lets a run use a fresh build while the release folder is held by a running program.
  const override = process.env.HALFCUBE_E2E_ENGINE_EXE;
  if (override !== undefined && override !== "") {
    if (!existsSync(override)) throw new Error(`HALFCUBE_E2E_ENGINE_EXE points at ${override}, which does not exist.`);
    return override;
  }
  const build = join(repoRoot, "engine", "_build");
  const candidates = [join(build, "windows-release", "bin", "halfcube-engine.exe"), join(build, "windows-release-testing", "bin", "halfcube-engine.exe")];
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error(`No native engine found. Build it with engine/scripts/build-windows.ps1. Looked for: ${candidates.join("; ")}`);
  return found;
}

/** Engine and sandbox launcher processes that belong to the program `parentPid` (Windows). */
function engineProcesses(parentPid: number): { engines: number[]; launchers: number[] } {
  if (process.platform !== "win32") return { engines: [], launchers: [] };
  // The program starts the engine through the sandbox launcher (desktop/src/engine-path.ts), so the engine is a grandchild:
  // program -> halfcube-engine-sandbox.exe -> halfcube-engine.exe. Without the launcher (an older build, or
  // HALFCUBE_ENGINE_SANDBOX=0) it is a direct child.
  const script =
    `$all = @(Get-CimInstance Win32_Process -Filter "Name='halfcube-engine.exe' OR Name='halfcube-engine-sandbox.exe'"); ` +
    `$l = @($all | Where-Object { $_.Name -eq 'halfcube-engine-sandbox.exe' -and $_.ParentProcessId -eq ${parentPid} } | ForEach-Object { $_.ProcessId }); ` +
    `$l | ForEach-Object { "L $_" }; ` +
    `$all | Where-Object { $_.Name -eq 'halfcube-engine.exe' -and ($_.ParentProcessId -eq ${parentPid} -or $l -contains $_.ParentProcessId) } | ForEach-Object { "E $($_.ProcessId)" }`;
  const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`Could not list engine processes: ${r.stderr}`);
  const engines: number[] = [];
  const launchers: number[] = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = /^([EL]) (\d+)$/.exec(line.trim());
    if (m) (m[1] === "E" ? engines : launchers).push(Number(m[2]));
  }
  return { engines, launchers };
}

/** PIDs of the halfcube-engine.exe processes of the program `parentPid` (its children, or its sandbox launcher's) (Windows). */
export function engineChildren(parentPid: number): number[] {
  return engineProcesses(parentPid).engines;
}

/** PIDs of the halfcube-engine-sandbox.exe processes the program `parentPid` started (Windows). */
export function sandboxLaunchers(parentPid: number): number[] {
  return engineProcesses(parentPid).launchers;
}

export function processAlive(pid: number): boolean {
  if (process.platform !== "win32") return false;
  const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH", "/FO", "CSV"], { encoding: "utf8" });
  return r.stdout.includes(`"${pid}"`);
}

/** The folder "3D drucken" looks for slicers in during a test (as if it were Program Files); empty unless a test puts fake programs there. */
export const printProgramsFolder = (userData: string): string => join(userData, "print-programs");
/** The file a test's "3D drucken" writes its program starts to, one JSON line each, instead of starting anything. */
export const printSpawnLog = (userData: string): string => join(userData, "print-spawn.log");

export async function launchElectron(options: ElectronOptions = {}): Promise<LaunchedElectron> {
  const mainFile = join(desktopDir, "main.cjs");
  if (!existsSync(mainFile)) throw new Error(`${mainFile} does not exist; the desktop bundle was not built (tests/e2e/support/prepare.ts).`);
  const electronExe = createRequire(import.meta.url)("electron") as string;

  const ownsFolder = options.userDataFolder === undefined;
  const userData = options.userDataFolder ?? mkdtempSync(join(tmpdir(), "halfcube-e2e-"));
  mkdirSync(userData, { recursive: true });
  const choices = join(userData, "setup-choices.json");
  writeFileSync(choices, JSON.stringify({ version: 1, language: options.language ?? "en", colorMode: options.colorMode ?? "light" }));

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.HALFCUBE_DEV_URL;
  Object.assign(env, {
    HALFCUBE_WINDOW: "inactive",
    // The window is visible (shown inactive, so the page renders); it opens on the secondary monitor, not the primary one.
    HALFCUBE_WINDOW_DISPLAY: "secondary",
    HALFCUBE_USER_DATA: join(userData, "data"),
    HALFCUBE_ENGINE_EXE: engineExecutable(),
    HALFCUBE_SETUP_CHOICES_FILE: choices,
    // "3D drucken" never finds or starts a real slicer in a test: it looks only in this folder (absent unless a test puts stand-in programs there),
    // and a start is only written to the log.
    HALFCUBE_PRINT_PROGRAMS_DIR: printProgramsFolder(userData),
    HALFCUBE_PRINT_SPAWN_LOG: printSpawnLog(userData),
    ...options.env,
  });

  const scale = forcedScale();
  const switches = scale === null ? [] : [`--force-device-scale-factor=${scale}`];
  const app = await _electron.launch({ executablePath: electronExe, args: [...switches, mainFile], env, timeout: 60_000 });
  // app.process() is the process Playwright started; the main process (parent of the engine) is what the program reports.
  const launcherPid = app.process().pid;
  const pid = await app.evaluate(() => process.pid);
  const page = await app.firstWindow({ timeout: 60_000 });
  // A test window that could be activated could take the foreground from whatever the owner is doing (a fullscreen
  // game loses its frame): refuse to run with it.
  const focusable = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isFocusable()));
  if (focusable.some(Boolean)) {
    await app.close().catch(() => undefined);
    if (ownsFolder) rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    throw new Error(`The program's window can be activated (isFocusable: ${focusable.join(", ")}); HALFCUBE_WINDOW=inactive must create it with focusable: false (desktop/src/main.ts).`);
  }
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  await page.waitForLoadState("domcontentloaded");

  return {
    app,
    page,
    pid,
    userData,
    errors,
    async kill() {
      // /T takes the engine process with it; the program gets no chance to remove its locks or its markers.
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]);
      const deadline = Date.now() + 10_000;
      while (processAlive(pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      if (processAlive(pid)) throw new Error(`The program (pid ${pid}) did not end after taskkill.`);
    },
    async close() {
      const found = engineProcesses(pid);
      // The launchers end with their engines; a launcher left behind would hold its engine's job open.
      const engines = [...found.engines, ...found.launchers];
      await app.close().catch(() => undefined);
      const survivors: number[] = [];
      for (const enginePid of engines) {
        // The engine ends with its host; give the operating system a moment to finish the process.
        const deadline = Date.now() + 5000;
        while (processAlive(enginePid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
        if (processAlive(enginePid)) {
          survivors.push(enginePid);
          spawnSync("taskkill", ["/PID", String(enginePid), "/T", "/F"]);
        }
      }
      for (const p of [pid, launcherPid]) {
        if (p !== undefined && processAlive(p)) spawnSync("taskkill", ["/PID", String(p), "/T", "/F"]);
      }
      if (ownsFolder) rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      if (survivors.length > 0) throw new Error(`Engine process(es) ${survivors.join(", ")} survived the end of the program (parent ${pid}); killed by the test.`);
    },
  };
}
