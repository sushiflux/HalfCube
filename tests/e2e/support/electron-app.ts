// Launches the real Electron program (the build in _build/e2e/desktop) for a test: visible on the secondary monitor, but a
// window that can never be activated, so it never becomes the foreground window and has no taskbar button
// (HALFCUBE_WINDOW=inactive, HALFCUBE_WINDOW_DISPLAY=secondary), with its own empty user data folder, a first-start
// file, and a check that no engine process is left behind when it is closed. Keyboard, focus and clicks of the tests go
// through the DevTools protocol and Playwright's focus emulation, never through the operating system's focus.
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { SettingsDb, settingsFileIn } from "../../../desktop/src/settings/settings-db.ts";
import { letOwnerMoveWindows, mainProcessHalf } from "./owner-window.ts";
import { desktopDir, repoRoot } from "./paths.ts";

export interface ElectronOptions {
  /** Language the first-start file hands to the program (what the installer would write). */
  language?: "de" | "en" | "es" | "fr" | "it" | "ru";
  /** False: the installer left no first-start file (a program that was not installed by the setup): the language then follows the system. */
  setupChoices?: boolean;
  /** Extra command line switches of Electron (before the program), e.g. "--lang=ru" for the language of the system. */
  args?: string[];
  colorMode?: "light" | "dark";
  /** Extra environment for this launch. */
  env?: Record<string, string>;
  /**
   * A folder that already is (or becomes) the program's user data folder instead of a fresh one: for a test that ends the program
   * on purpose and starts it again on the same data (crash recovery). The caller removes it; close() leaves it alone.
   */
  userDataFolder?: string;
}

/** The value of the "help.seen" setting that marks the introduction and the hints of every view as seen (app/src/help/live-helper-model.ts). */
export const HELP_ALL_SEEN = "intro,main,sketch,render,drawing";

/**
 * Stores "help.seen" in the settings file before the program starts, unless the file has a value for it already: the introduction and the
 * hints of the live helper open over the main window on a first start and would stand in the way of every other spec. A spec that is about
 * the helper writes its own value (app.open(search, { "help.seen": "..." }) or the file of a started program). A file that cannot be read is
 * left exactly as it is: opening it here would repair it, and the program under test is the one that has to find the damage and report it.
 */
function markHelpSeen(dataFolder: string): void {
  if (existsSync(settingsFileIn(dataFolder)) && !readable(settingsFileIn(dataFolder))) return;
  const { db } = SettingsDb.open({ file: settingsFileIn(dataFolder) });
  try {
    if (db.load().values["help.seen"] === undefined) db.write({ "help.seen": HELP_ALL_SEEN }, []);
  } finally {
    db.close();
  }
}

function readable(file: string): boolean {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.prepare("SELECT count(*) FROM settings").get();
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

export interface LaunchedElectron {
  app: ElectronApplication;
  page: Page;
  /** Process id of Electron's main process (the parent of the engine process). */
  pid: number;
  userData: string;
  /** Console errors and uncaught page errors since the launch. */
  errors: string[];
  /** The end of what the program wrote to its log (the times of its start among them). */
  output(): string;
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
  try {
    await expect.poll(excess).toBeGreaterThanOrEqual(0);
    await expect.poll(excess).toBeLessThanOrEqual(content ? 0 : 2);
  } catch (error) {
    // Seen now and then under load, never on request: say what the windows are, as the test is told and as they really are.
    const windows = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((w) => ({ visible: w.isVisible(), told: w.getContentSize(), real: BrowserWindow.prototype.getContentSize.call(w) })),
    );
    throw new Error(`The page did not take the size ${width} x ${height}. Windows: ${JSON.stringify(windows)}\n${(error as Error).message}`, { cause: error });
  }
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

/** One process: its id alone does not name it, Windows gives the id of an ended process to a new one at any time. */
interface ProcessIdentity {
  pid: number;
  name: string;
  /** When it started (ticks); together with the id this is one process and no other. */
  started: string;
}

/** Asks Windows about its processes. On a machine short of memory PowerShell itself fails to start now and then: that says nothing about the program, so it is asked again. */
function ask(script: string): SpawnSyncReturns<string> {
  for (let attempt = 1; ; attempt++) {
    const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true });
    if (r.status === 0 || attempt === 3) return r;
  }
}

/** The processes with these ids as they are now (Windows). */
function identify(pids: readonly number[]): ProcessIdentity[] {
  if (process.platform !== "win32" || pids.length === 0) return [];
  const script = `Get-CimInstance Win32_Process -Filter "${pids.map((id) => `ProcessId=${id}`).join(" OR ")}" | ForEach-Object { "$($_.ProcessId) $($_.CreationDate.Ticks) $($_.Name)" }`;
  const r = ask(script);
  if (r.status !== 0) throw new Error(`Could not look for the processes ${pids.join(", ")}: ${r.stderr}`);
  return r.stdout.split(/\r?\n/).flatMap((line) => {
    const m = /^(\d+) (\d+) (.+)$/.exec(line.trim());
    return m ? [{ pid: Number(m[1]), started: m[2]!, name: m[3]! }] : [];
  });
}

/** Those of the processes that are still running, as the very same processes (Windows). */
function stillRunning(processes: readonly ProcessIdentity[]): ProcessIdentity[] {
  const now = identify(processes.map((p) => p.pid));
  return processes.filter((p) => now.some((q) => q.pid === p.pid && q.started === p.started));
}

/** Engine and sandbox launcher processes that belong to the program `parentPid` (Windows). */
function engineProcesses(parentPid: number): { engines: ProcessIdentity[]; launchers: ProcessIdentity[] } {
  if (process.platform !== "win32") return { engines: [], launchers: [] };
  // The program starts the engine through the sandbox launcher (desktop/src/engine-path.ts), so the engine is a grandchild:
  // program -> halfcube-engine-sandbox.exe -> halfcube-engine.exe. Without the launcher (an older build, or
  // HALFCUBE_ENGINE_SANDBOX=0) it is a direct child.
  const script =
    `$all = @(Get-CimInstance Win32_Process -Filter "Name='halfcube-engine.exe' OR Name='halfcube-engine-sandbox.exe'"); ` +
    `$l = @($all | Where-Object { $_.Name -eq 'halfcube-engine-sandbox.exe' -and $_.ParentProcessId -eq ${parentPid} }); ` +
    `$l | ForEach-Object { "L $($_.ProcessId) $($_.CreationDate.Ticks)" }; ` +
    `$ids = @($l | ForEach-Object { $_.ProcessId }); ` +
    `$all | Where-Object { $_.Name -eq 'halfcube-engine.exe' -and ($_.ParentProcessId -eq ${parentPid} -or $ids -contains $_.ParentProcessId) } | ForEach-Object { "E $($_.ProcessId) $($_.CreationDate.Ticks)" }`;
  const r = ask(script);
  if (r.status !== 0) throw new Error(`Could not list engine processes: ${r.stderr}`);
  const engines: ProcessIdentity[] = [];
  const launchers: ProcessIdentity[] = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = /^([EL]) (\d+) (\d+)$/.exec(line.trim());
    if (!m) continue;
    const engine = m[1] === "E";
    (engine ? engines : launchers).push({ pid: Number(m[2]), name: engine ? "halfcube-engine.exe" : "halfcube-engine-sandbox.exe", started: m[3]! });
  }
  return { engines, launchers };
}

/** PIDs of the halfcube-engine.exe processes of the program `parentPid` (its children, or its sandbox launcher's) (Windows). */
export function engineChildren(parentPid: number): number[] {
  return engineProcesses(parentPid).engines.map((p) => p.pid);
}

/** PIDs of the halfcube-engine-sandbox.exe processes the program `parentPid` started (Windows). */
export function sandboxLaunchers(parentPid: number): number[] {
  return engineProcesses(parentPid).launchers.map((p) => p.pid);
}

export function processAlive(pid: number): boolean {
  if (process.platform !== "win32") return false;
  const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH", "/FO", "CSV"], { encoding: "utf8" });
  return r.stdout.includes(`"${pid}"`);
}

/** The folder "3D drucken" looks for slicers in during a test (as if it were Program Files); empty unless a test puts fake programs there. */
export const printProgramsFolder = (userData: string): string => join(userData, "print-programs");
/**
 * What printing a drawing writes instead of opening the system's print dialog (which never happens in a test): the PDF of the pages. The program reads the
 * path once at its start, so a test asks the program for it (`printedSheetsPath`); a folder put in that place makes printing fail.
 */
export const printedSheets = (userData: string): string => join(userData, "printed-sheets.pdf");
export const printedSheetsPath = (app: ElectronApplication): Promise<string> => app.evaluate(() => process.env.HALFCUBE_SHEET_PRINT_FILE ?? "");
/** The file a test's "3D drucken" writes its program starts to, one JSON line each, instead of starting anything. */
export const printSpawnLog = (userData: string): string => join(userData, "print-spawn.log");

/**
 * Keeps where the owner left the last window he moved or resized by hand (place.json), across runs; without it the windows open centred on the secondary
 * monitor. Beside _build/e2e, which may be deleted.
 */
export const windowPlaceFolder = join(repoRoot, "_build", "e2e-window");

/** Holds the program's "ready" until Playwright is attached: without it a start hangs now and then (the file says why). */
const attachFirst = fileURLToPath(new URL("./attach-first-main.cjs", import.meta.url));

/** How long the start of the program may take until its page is there. */
const START_MS = 55_000;

export async function launchElectron(options: ElectronOptions = {}): Promise<LaunchedElectron> {
  const mainFile = join(desktopDir, "main.cjs");
  if (!existsSync(mainFile)) throw new Error(`${mainFile} does not exist; the desktop bundle was not built (tests/e2e/support/prepare.ts).`);
  const electronExe = createRequire(import.meta.url)("electron") as string;

  const ownsFolder = options.userDataFolder === undefined;
  const userData = options.userDataFolder ?? mkdtempSync(join(tmpdir(), "halfcube-e2e-"));
  mkdirSync(userData, { recursive: true });
  const choices = join(userData, "setup-choices.json");
  if (options.setupChoices !== false) writeFileSync(choices, JSON.stringify({ version: 1, language: options.language ?? "en", colorMode: options.colorMode ?? "light" }));

  markHelpSeen(join(userData, "data"));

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
    // Always the stand-in for tests, also where a build has the real picture program: it is quick and the same on every computer.
    HALFCUBE_RENDER_EXE: join(dirname(dirname(engineExecutable())), "render-standin-tests", "halfcube-render.exe"),
    // Whole films in a test: quick pictures, not good ones.
    HALFCUBE_TEST_FILM_SAMPLES: "1",
    HALFCUBE_SETUP_CHOICES_FILE: choices,
    // "3D drucken" never finds or starts a real slicer in a test: it looks only in this folder (absent unless a test puts stand-in programs there),
    // and a start is only written to the log.
    HALFCUBE_PRINT_PROGRAMS_DIR: printProgramsFolder(userData),
    HALFCUBE_PRINT_SPAWN_LOG: printSpawnLog(userData),
    // Printing a drawing writes the pages into a file of this program's own folder.
    HALFCUBE_SHEET_PRINT_FILE: printedSheets(userData),
    // The owner may move and resize the windows by hand; the next one opens where he left the last (owner-window-main.cjs).
    HALFCUBE_E2E_WINDOW_FOLDER: process.env.HALFCUBE_E2E_WINDOW_FOLDER ?? windowPlaceFolder,
    ...options.env,
  });

  const scale = forcedScale();
  const switches = scale === null ? [] : [`--force-device-scale-factor=${scale}`];
  // Every step of the start has the same deadline, a little before the one of the tests (60 s): a start that hangs names the step and shows what the program wrote.
  const deadline = Date.now() + START_MS;
  const left = (): number => Math.max(1, deadline - Date.now());
  const app = await _electron.launch({ executablePath: electronExe, args: [...switches, ...(options.args ?? []), "-r", attachFirst, "-r", mainProcessHalf, mainFile], env, timeout: START_MS });
  let written = "";
  for (const stream of [app.process().stdout, app.process().stderr]) stream?.on("data", (chunk: Buffer) => (written = (written + chunk.toString("utf8")).slice(-8000)));
  const step = async <T>(name: string, work: Promise<T>): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        spawnSync("taskkill", ["/PID", String(app.process().pid), "/T", "/F"], { windowsHide: true });
        reject(new Error(`The program hangs while it starts: "${name}" was not done ${START_MS / 1000} s after the start. What it wrote:\n${written}`));
      }, left());
    });
    try {
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  };
  // app.process() is the process Playwright started; the main process (parent of the engine) is what the program reports.
  const launcherPid = app.process().pid;
  const pid = await step("the main process answers", app.evaluate(() => process.pid));
  // An end the test did not ask for is named with its exit code, also in the middle of a test: the program itself writes a line before every
  // exit(1) of its own, so a 1 without one comes from outside (a forced "taskkill /F" gives 1).
  // The handle is kept: app.process() throws once the program has been closed.
  const child = app.process();
  let ending = false;
  child.once("exit", (code) => {
    if (!ending && code !== 0) console.log(`[e2e] the program (pid ${pid}) ended with exit code ${code} without close() or kill(). The end of what it wrote:\n${written.slice(-600)}`);
  });
  const page = await step("the first window", app.firstWindow({ timeout: START_MS + 5000 }));
  await step("the windows can be moved by hand", letOwnerMoveWindows(app));
  // A test window that could be activated could take the foreground from whatever the owner is doing (a fullscreen
  // game loses its frame): refuse to run with it.
  const focusable = await step("the state of the window", app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isFocusable())));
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
  await step("the page is loaded", page.waitForLoadState("domcontentloaded"));

  return {
    app,
    page,
    pid,
    userData,
    errors,
    output: () => written,
    async kill() {
      // /T takes the engine process with it; the program gets no chance to remove its locks or its markers.
      ending = true;
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]);
      const deadline = Date.now() + 10_000;
      while (processAlive(pid) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      if (processAlive(pid)) throw new Error(`The program (pid ${pid}) did not end after taskkill.`);
    },
    async close() {
      // A program that is already gone ended without this call, and a test notices that before the operating system has reported the exit
      // code: wait for the report, so the line above is written.
      if (child.exitCode === null && !processAlive(pid)) await Promise.race([new Promise((r) => child.once("exit", r)), new Promise((r) => setTimeout(r, 2000))]);
      ending = true;
      let found: ReturnType<typeof engineProcesses>;
      let own: ProcessIdentity[];
      try {
        found = engineProcesses(pid);
        own = identify([...new Set([pid, ...(launcherPid === undefined ? [] : [launcherPid])])]);
      } catch (error) {
        // Nothing can be checked, but the program is closed all the same.
        await app.close().catch(() => undefined);
        throw error;
      }
      // The launchers end with their engines; a launcher left behind would hold its engine's job open.
      const engines = [...found.engines, ...found.launchers];
      await app.close().catch(() => undefined);
      // The engine ends with its host; give the operating system a moment to finish the process.
      const deadline = Date.now() + 5000;
      let survivors = stillRunning(engines);
      while (survivors.length > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
        survivors = stillRunning(survivors);
      }
      const programs = stillRunning(own);
      for (const p of [...survivors, ...programs]) spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true });
      if (ownsFolder) rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      if (survivors.length > 0) throw new Error(`Engine process(es) ${survivors.map((p) => `${p.name} ${p.pid}`).join(", ")} survived the end of the program (parent ${pid}, ${programs.length > 0 ? "still running" : "ended"}) by 5 s; killed by the test.`);
    },
  };
}
