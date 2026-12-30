// Electron main process: one window with the shared UI.
//
// Security baseline: context isolation on, Node integration off, sandboxed renderer, a preload script that exposes
// static facts only, strict CSP, no remote content (built bundles come from the app:// scheme inside the build folder;
// the optional dev server is only accepted on 127.0.0.1), navigation blocked, new windows blocked except the panel
// windows the main page opens itself (about:blank, checked in panel-windows.ts), every permission
// request denied except writing to the clipboard (copy buttons), one instance per user data folder. Links to outside
// addresses are the one thing that leaves the window: the page asks over IPC and the main process opens plain https
// addresses in the system browser (external-ipc.ts).
//
// Environment (all optional):
//   HALFCUBE_DEV_URL    load the UI from the Vite dev server instead, e.g. http://127.0.0.1:5313/ (unpackaged only)
//   HALFCUBE_WINDOW     "inactive": show the window without taking the focus; it can never be activated (tests).
//                        "minimized": show it minimized, without taking the focus and with a taskbar button; it cannot be
//                        activated until the user restores it, then it is a normal window. Unset: a normal window that is
//                        shown and focused.
//   HALFCUBE_WINDOW_DISPLAY  "secondary": open the window on the secondary display (landscape first, then the largest;
//                        the primary one when there is only one display); "primary": on the primary display. Applied
//                        before the window is shown, so it never appears elsewhere first. Unset: the system decides.
//   HALFCUBE_USER_DATA  folder for the settings and caches of this run (default: Electron's per-user folder, %APPDATA%\HalfCube on
//                        Windows; the settings file settings.sqlite and the autosave folder recovery live there)
//   HALFCUBE_ENGINE_EXE path of another engine program (unpackaged only; default: see engine-path.ts)
//   HALFCUBE_RENDER_EXE path of another picture program, HALFCUBE_RENDER_MEMORY_MB its memory limit (unpackaged only; default: see render-path.ts)
//   HALFCUBE_ENGINE_SLOW_START_MS  the engine seems to need this long until it answers (unpackaged only; tests)
//   HALFCUBE_SETUP_CHOICES_FILE  another first-start file than the one in the roaming HalfCube folder (unpackaged only)
//   HALFCUBE_RENDERER   "webgl2": the 3D view runs on the WebGL 2 fallback instead of WebGPU (tests and diagnosis on a given graphics
//                        card, also in an installed build; renderer-choice.ts). Unset or "auto": WebGPU when available. No user setting.
//   HALFCUBE_UPDATE_FEED  where the installed program looks for updates instead of the fixed feeds on GitHub: an absolute path of
//                        an existing local folder (Velopack release files) or http://127.0.0.1:<port>/; anything else is
//                        logged and ignored. For local update tests across skipped versions.
//   HALFCUBE_PRINT_PROGRAMS_DIR  "3D drucken" looks for the slicers only in this folder, never in the registry (unpackaged only; tests)
//   HALFCUBE_PRINT_SPAWN_LOG  "3D drucken" starts no program and appends the command line to this file instead (unpackaged only; tests)
//   HALFCUBE_SHEET_PRINT_FILE  printing a drawing opens no dialog and writes what would be printed as a PDF into this file (unpackaged only; tests)
//   HALFCUBE_REPORT_URL  bug reports go to this local relay, http://127.0.0.1:<port>/..., instead of the address of the build (unpackaged only; tests)
//   HALFCUBE_TEST_FILM_SAMPLES  every picture of a film is made with so many samples, whatever its quality (unpackaged only; tests)
//   HALFCUBE_NET_SURFACES_URL  surfaces from the net come from this local stand-in, http://127.0.0.1:<port>/, instead of the service (unpackaged only; tests)
import { app, BrowserWindow, ipcMain, powerSaveBlocker, protocol, screen, session } from "electron";
import { existsSync, statSync } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { totalmem } from "node:os";
import { dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { manualResponseHeaders, responseHeaders } from "../../config/security.ts";
import { branding } from "../../app/src/branding.ts";
import { currentVersion } from "../../app/src/version.ts";
import { addressWithRenderer, parseRendererChoice, type RendererChoice } from "./renderer-choice.ts";
import { chooseDisplay, parseDisplayTarget, sameRect, windowRectOn, type DisplayInfo, type DisplayTarget, type Rect } from "./display-choice.ts";
import { IPC_START_STEP } from "../../app/src/engine/bridge.ts";
import { installEngineIpc } from "./engine-ipc.ts";
import { installFilms } from "./films/films-main.ts";
import { installRenderIpc } from "./render-ipc.ts";
import { StayAwake } from "./stay-awake.ts";
import { resolveRenderProgram } from "./render-path.ts";
import { StartLog } from "./start-log.ts";
import { installExport } from "./files/export-main.ts";
import { installSavedSteps } from "./steps/steps-main.ts";
import { installPrint } from "./print/print-main.ts";
import { installLight } from "./files/light-main.ts";
import { installPdf } from "./files/pdf-main.ts";
import { installSheetPrint } from "./files/sheet-print.ts";
import { installDrawingLogo } from "./files/drawing-logo.ts";
import { installTables } from "./files/table-main.ts";
import { installVideo } from "./files/video-main.ts";
import { installNetSurfaces } from "./net-surfaces/net-surfaces-main.ts";
import { installReports } from "./report/report-main.ts";
import { installFiles } from "./files/files-main.ts";
import { installRecovery } from "./recovery/recovery-main.ts";
import { installPanelWindows } from "./panel-windows.ts";
import { installSettings } from "./settings/settings-main.ts";
import { createInterfaceScale, storedInterfaceScale } from "./interface-scale.ts";
import { INTERFACE_SCALE_KEY } from "../../app/src/prefs/interface-scale.ts";
import { installExternalIpc } from "./external-ipc.ts";
import { resolveManualFolder, type ManualLanguage, type ManualPathResult } from "./manual-path.ts";
import { CLIPS_INDEX, clipsIndexOf, isInsideFolder, MANUAL_PREFIX, manualContentType, manualFilePath, parseByteRange, parseManualRequest, type ManualRequest } from "./manual-serve.ts";
import { localDataDir, resolveEngineExecutable, sessionDataDir, setupChoicesPath } from "./engine-path.ts";
import { showMinimizedNoActivate } from "./native-window.ts";
import { readSetupChoices } from "./setup-choices-file.ts";
import { channelFileOf, fileChannelStore, followedChannel } from "./updates/channel-choice.ts";
import { chooseFeed, describeFeed } from "./updates/feed.ts";
import { UpdateService } from "./updates/service.ts";
import { installUpdatesIpc } from "./updates/updates-ipc.ts";
import { loadVelopackAdapter } from "./updates/velopack-adapter.ts";

const log = (line: string) => process.stderr.write(`[main] ${line}\n`);

const buildDir = __dirname; // _build/desktop
const webDir = resolve(buildDir, "../web");
const iconFile = join(buildDir, "icon.png");
const appHost = branding.slug;
const appOrigin = `app://${appHost}`;
const windowTitle = `${branding.name} ${currentVersion().display}`;

type WindowMode = "normal" | "inactive" | "minimized";

function readWindowMode(raw: string | undefined): WindowMode {
  if (raw === undefined || raw === "") return "normal";
  if (raw === "inactive" || raw === "minimized") return raw;
  log(`HALFCUBE_WINDOW must be "inactive" or "minimized", got "${raw}".`);
  app.exit(1);
  return "normal";
}

function readDevUrl(raw: string | undefined): string | undefined {
  if (!raw || app.isPackaged) return undefined;
  if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(raw)) {
    log(`HALFCUBE_DEV_URL must look like http://127.0.0.1:<port>/, got "${raw}".`);
    app.exit(1);
    return undefined;
  }
  return raw;
}

function readWindowDisplay(raw: string | undefined): DisplayTarget | undefined {
  const target = parseDisplayTarget(raw);
  if (target !== null) return target;
  log(`HALFCUBE_WINDOW_DISPLAY must be "primary" or "secondary", got "${raw}".`);
  app.exit(1);
  return undefined;
}

const windowMode = readWindowMode(process.env.HALFCUBE_WINDOW);
// True while the main window runs in a background mode and the user has not restored it: panel windows are then created unfocusable
// and stay on the main window's monitor (panel-windows.ts).
let backgroundWindow = windowMode !== "normal";
const windowDisplay = readWindowDisplay(process.env.HALFCUBE_WINDOW_DISPLAY);
const devUrl = readDevUrl(process.env.HALFCUBE_DEV_URL);

function readRendererChoice(raw: string | undefined): RendererChoice {
  const choice = parseRendererChoice(raw);
  if (choice !== null) return choice;
  log(`HALFCUBE_RENDERER must be "webgl2" or "auto", got "${raw}"; it is ignored.`);
  return "auto";
}

const rendererChoice = readRendererChoice(process.env.HALFCUBE_RENDERER);

// The lock belongs to the user data folder, so set the folder first.
app.setName(branding.name);
if (process.env.HALFCUBE_USER_DATA) app.setPath("userData", resolve(process.env.HALFCUBE_USER_DATA));
// Chromium caches go to the local HalfCube folder (see sessionDataDir), not to the roaming profile.
const sessionDir = sessionDataDir({ packaged: app.isPackaged, platform: process.platform, env: process.env, productName: branding.name });
if (sessionDir) app.setPath("sessionData", sessionDir);
// The films lie beside the program folder, which an installation over the top replaces (see localDataDir).
const dataDir = localDataDir({ packaged: app.isPackaged, platform: process.platform, env: process.env, productName: branding.name });

protocol.registerSchemesAsPrivileged([
  // "stream": without it a video element can only play files of up to 64 KiB from this scheme (a larger one ends in a format error).
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

app.enableSandbox();
// Chromium would send reports about its connections to any address a server names in its headers (Report-To, NEL), past the filters for requests of every session.
app.commandLine.appendSwitch("disable-features", "NetworkErrorLogging,Reporting");

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".webm": "video/webm",
};

/** The folder of the HTML manual of a language: in the installed program resources/handbuch/<language>, in development the build folder (manual-path.ts). */
function manualFolderOf(language: ManualLanguage): ManualPathResult {
  return resolveManualFolder({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, repoRoot: resolve(buildDir, "..", ".."), env: process.env, exists: existsSync, language });
}

/**
 * Serves a file of the HTML manual (resources/handbuch/<language> of the installation, or the build folder in development) under /handbuch/<language>/.
 * The window shows the manual in a frame and plays its clips from here; only the kinds of file the manual consists of, only inside its folder.
 */
async function serveManual(manual: ManualRequest, method: string, rangeHeader: string | null): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404 });
  const folder = manualFolderOf(manual.language);
  // The list of the clips is made from the folder and is always there (empty without clips or without a manual), so the program's question never ends in an error.
  if (manual.file === CLIPS_INDEX) {
    const names = folder.ok ? await readdir(join(folder.dir, "clips")).catch(() => [] as string[]) : [];
    return new Response(method === "HEAD" ? null : clipsIndexOf(names), { status: 200, headers: new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...manualResponseHeaders }) });
  }
  if (!folder.ok) return notFound();
  const file = manualFilePath(folder.dir, manual);
  const type = manualContentType(manual.file);
  if (file === null || type === null) return notFound();
  // The real paths (links resolved) must lie inside the real manual folder as well.
  const [realDir, realFile] = await Promise.all([realpath(folder.dir).catch(() => null), realpath(file).catch(() => null)]);
  if (realDir === null || realFile === null || !isInsideFolder(realDir, realFile)) return notFound();
  const info = await stat(realFile).catch(() => undefined);
  if (!info?.isFile()) return notFound();
  const headers = new Headers({ "Content-Type": type, "Cache-Control": "no-store", "Accept-Ranges": "bytes", ...manualResponseHeaders });
  // A video asks for parts of its file (to play it, to loop it): answered like a file server does.
  const range = parseByteRange(rangeHeader, info.size);
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${info.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (method === "HEAD") {
    headers.set("Content-Length", String(info.size));
    return new Response(null, { status: 200, headers });
  }
  const whole = await readFile(realFile);
  if (range === null) return new Response(whole, { status: 200, headers });
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${info.size}`);
  return new Response(whole.subarray(range.start, range.end + 1), { status: 206, headers });
}

/** Serves files of the web build over app://; nothing outside that folder. The manual is served from its own folder (serveManual). */
async function serveApp(request: Request): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404 });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const url = new URL(request.url);
  if (url.host !== appHost) return notFound();
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  } catch {
    return notFound();
  }
  const manual = parseManualRequest(rel);
  if (manual) return serveManual(manual, request.method, request.headers.get("range"));
  // Anything else under /handbuch/ is no manual file (another language, a path that is not allowed): never looked up in the web build.
  if (rel.startsWith(MANUAL_PREFIX)) return notFound();
  const file = normalize(join(webDir, rel));
  const inside = relative(webDir, file);
  if (inside === "" || inside.startsWith("..") || inside.includes(`..${sep}`)) return notFound();
  const info = await stat(file).catch(() => undefined);
  if (!info?.isFile()) return notFound();
  const headers = new Headers({
    "Content-Type": mimeTypes[extname(file).toLowerCase()] ?? "application/octet-stream",
    "Cache-Control": "no-store",
    ...responseHeaders,
  });
  return new Response(request.method === "HEAD" ? null : await readFile(file), { status: 200, headers });
}

function isOwnUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (devUrl) return u.origin === new URL(devUrl).origin;
    // URL.origin is "null" for non-special schemes such as app:, so compare scheme and host.
    return u.protocol === "app:" && u.host === appHost;
  } catch {
    return false;
  }
}

const defaultSize = { width: 1440, height: 900 };

/** The display and the rectangle for the window when HALFCUBE_WINDOW_DISPLAY is set (needs the app to be ready). */
function planPlacement(): { display: DisplayInfo; rect: Rect } | undefined {
  if (!windowDisplay) return undefined;
  const display = chooseDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay().id, windowDisplay);
  return display ? { display, rect: windowRectOn(display, defaultSize) } : undefined;
}

// Mixed scale factors make Windows convert size and position of a window created on another display with the wrong
// factor, so the rectangle is applied again to the hidden window until the real bounds match, and the result is logged.
function placeOnDisplay(win: BrowserWindow, plan: { display: DisplayInfo; rect: Rect }): void {
  let bounds = win.getBounds();
  for (let attempt = 0; attempt < 3 && !sameRect(bounds, plan.rect); attempt++) {
    win.setBounds(plan.rect);
    bounds = win.getBounds();
  }
  const actual = screen.getDisplayMatching(bounds);
  log(`Fenster auf Monitor ${actual.id} platziert: ${bounds.x},${bounds.y} ${bounds.width}x${bounds.height} (Ziel: Monitor ${plan.display.id}, ${plan.rect.x},${plan.rect.y} ${plan.rect.width}x${plan.rect.height}, Skalierung ${plan.display.scaleFactor})`);
  if (actual.id !== plan.display.id || !sameRect(bounds, plan.rect)) log(`WARNUNG: Das Fenster liegt nicht wie geplant auf Monitor ${plan.display.id}.`);
}

function createWindow(): BrowserWindow {
  const background = windowMode !== "normal";
  const plan = planPlacement();
  const win = new BrowserWindow({
    ...defaultSize,
    ...plan?.rect,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#ffffff",
    title: windowTitle,
    show: false,
    // A background window (tests, dev restart) must never become the foreground window, whatever asks for it. On Windows
    // `focusable: false` creates it with WS_EX_NOACTIVATE (clicks and the system's own "activate the next window" skip it)
    // and makes Chromium refuse every activation of its own (show(), focus(), restore paths, a page asking for focus).
    // The extended style alone would not do: SetForegroundWindow still activates a WS_EX_NOACTIVATE window.
    // Set it here, never later with setFocusable(false): that also blurs the window, and Chromium's blur hands the
    // foreground to the next visible window.
    focusable: !background,
    icon: existsSync(iconFile) ? iconFile : undefined,
    webPreferences: {
      // A window in the background (tests, dev restart) must keep rendering.
      backgroundThrottling: !background,
      preload: join(buildDir, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  if (plan) placeOnDisplay(win, plan);
  win.removeMenu();
  // The window title is the page title (the page writes "<document> ● – <product>", the dot while the document is unsaved) with the
  // version behind it, so the version stays visible; the default page title "<product>" gives "<product> <version>".
  win.on("page-title-updated", (event, title) => {
    event.preventDefault();
    win.setTitle(`${title} ${currentVersion().display}`);
  });
  if (background) {
    // Diagnostics for background starts: any activation or restore of the window shows up in the log. With focusable
    // false a "focus" line before the user restored the window means Chromium activated it after all (a regression);
    // the foreground itself is measured with scripts/foreground-watch.ps1.
    const note = (name: string) => () => log(`window event ${name} at ${new Date().toISOString()}`);
    win.on("focus", note("focus"));
    win.on("restore", note("restore"));
    win.on("show", note("show"));
  }
  win.once("ready-to-show", () => {
    if (windowMode === "inactive") win.showInactive();
    else if (windowMode === "minimized") {
      // Never minimize(): it activates the next window in the Z order (see native-window.ts). If the helper
      // fails, the window stays hidden rather than taking the focus.
      void showMinimizedNoActivate(win, log).then((ok) => {
        log(ok ? `window shown minimized without activation at ${new Date().toISOString()}` : "Could not show the window minimized without activating it; it stays hidden.");
        if (!ok || win.isDestroyed()) return;
        // A window that cannot be activated gets no taskbar button by itself; the user needs one to bring it up.
        win.setSkipTaskbar(false);
        if (plan) {
          const normal = win.getNormalBounds();
          log(`Wiederherstellungsposition: Monitor ${screen.getDisplayMatching(normal).id}, ${normal.x},${normal.y} ${normal.width}x${normal.height}`);
        }
      });
      // Only the user restores a minimized background window (taskbar, Alt+Tab, a normal second start): from then on it
      // is a normal window that can be activated, and it takes the activation the user asked for.
      win.once("restore", () => {
        backgroundWindow = false;
        win.setFocusable(true);
        // The native minimized show above bypasses Chromium's own show path, so Chromium still treats the window as hidden and its
        // compositor presents no frames: the restored window would stay white. show() goes through Chromium and starts painting.
        win.show();
        win.focus();
        log("Fenster vom Benutzer wiederhergestellt: ab jetzt ein normales Fenster.");
      });
    } else win.show();
  });
  void win.loadURL(addressWithRenderer(devUrl ?? `${appOrigin}/index.html`, rendererChoice));
  return win;
}

// Every web contents, also ones created later: no navigation away, no new windows, no webviews. The main window's own
// open handler (panel-windows.ts) replaces "deny" for its contents only and still denies everything but a panel window.
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    if (!isOwnUrl(url)) event.preventDefault();
  });
  contents.on("will-redirect", (event, url) => {
    if (!isOwnUrl(url)) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

let mainWindow: BrowserWindow | undefined;

if (!app.requestSingleInstanceLock({ background: windowMode !== "normal" })) {
  log("Another instance is already running; this one exits.");
  app.quit();
} else {
  app.on("second-instance", (_event, _argv, _cwd, additionalData) => {
    // A second start brings the running window forward, unless it was started in the background.
    const background = (additionalData as { background?: boolean } | undefined)?.background === true;
    if (background || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  void app.whenReady().then(() => {
    protocol.handle("app", serveApp);

    // The only permission the page may use is writing to the clipboard (copy buttons); everything else is denied.
    const allowed = (permission: string) => permission === "clipboard-sanitized-write";
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(allowed(permission)));
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowed(permission));

    // No network access from the page except the own origin (and the dev server in dev).
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      const ok =
        details.url.startsWith(`${appOrigin}/`) ||
        details.url.startsWith("blob:") ||
        details.url.startsWith("data:") ||
        (!app.isPackaged && details.url.startsWith("devtools://")) ||
        (!!devUrl && (details.url.startsWith(devUrl) || details.url.startsWith(devUrl.replace(/^http/, "ws"))));
      callback({ cancel: !ok });
    });

    log(`electron ${process.versions.electron}, chrome ${process.versions.chrome}, node ${process.versions.node}`);
    log(`window mode: ${windowMode}${windowDisplay ? `; display: ${windowDisplay}` : ""}; source: ${devUrl ?? appOrigin}`);

    // The size of the interface: the zoom factor of the windows (interface-scale.ts).
    const interfaceScale = createInterfaceScale(log);

    // Program settings: an SQLite file in the data folder (outside the program folder, so uninstalling keeps it). Opened before the
    // window, because the page reads it synchronously while it loads (first frame in the user's theme and language).
    const settings = installSettings({
      dataFolder: app.getPath("userData"),
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      log,
      // The size of the interface is the zoom of the windows: it follows the stored value when the page loads and when the page changes it.
      onLoaded: (values) => interfaceScale.setStored(storedInterfaceScale(values)),
      onWritten: (request) => {
        if (Object.hasOwn(request.set, INTERFACE_SCALE_KEY)) interfaceScale.setStored(request.set[INTERFACE_SCALE_KEY]);
        else if (request.remove.includes(INTERFACE_SCALE_KEY)) interfaceScale.setStored(undefined);
      },
    });
    app.on("will-quit", () => settings.close());

    // What the engine computed for documents, kept for their next opening. With the Chromium caches, not in the roaming profile.
    const steps = installSavedSteps({
      sessionFolder: app.getPath("sessionData"),
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      log,
    });

    // The native engine: the page asks for it through the preload bridge, the host starts it and hands over a port.
    const engines = installEngineIpc({
      locate: () =>
        resolveEngineExecutable({
          packaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          repoRoot: resolve(buildDir, "../.."),
          platform: process.platform,
          env: process.env,
          exists: existsSync,
        }),
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      setupChoices: readSetupChoices(
        setupChoicesPath({ appData: app.getPath("appData"), productName: branding.name, packaged: app.isPackaged, env: process.env }),
        log,
      ),
      steps,
      ...(app.isPackaged ? {} : { slowStartMs: Number(process.env.HALFCUBE_ENGINE_SLOW_START_MS) || 0 }),
      log: (line) => log(line),
    });
    app.on("before-quit", () => engines.killAll());

    // The picture program: a process of its own, started only while the page has pictures to make.
    const locatePictureProgram = () =>
      resolveRenderProgram({
        packaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        repoRoot: resolve(buildDir, "../.."),
        platform: process.platform,
        env: process.env,
        exists: existsSync,
        totalMemory: totalmem(),
      });
    const awake = new StayAwake(powerSaveBlocker);
    const pictures = installRenderIpc({
      locate: locatePictureProgram,
      packaged: app.isPackaged,
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      awake,
      // A film and a picture are never calculated at the same time.
      occupied: () => films.running,
      log,
    });
    // The films out of such pictures: calculated and kept by this process, so they go on whatever the page does.
    const films = installFilms({
      locate: locatePictureProgram,
      packaged: app.isPackaged,
      dataFolder: dataDir ?? app.getPath("sessionData"),
      env: process.env,
      rendering: () => pictures.rendering(),
      awake,
      send: (channel, payload) => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send(channel, payload);
      },
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      log,
    });
    app.on("before-quit", () => {
      pictures.killAll();
      films.kill();
    });

    // Links to outside addresses open in the system browser, never inside the window; the Chromium licence file sits next
    // to the Electron executable.
    installExternalIpc({
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      chromiumLicencesFile: join(dirname(process.execPath), "LICENSES.chromium.html"),
      manualFolder: manualFolderOf,
      log,
    });

    // Updates: Velopack in this process (installed builds only), driven by the page's requests. A dev build and a build
    // that is not installed through the installer get a state that says so and never load Velopack.
    const buildChannel = currentVersion().channel;
    const feedChoice = chooseFeed(process.env.HALFCUBE_UPDATE_FEED, (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true);
    if (feedChoice.ignored) log(`HALFCUBE_UPDATE_FEED ignoriert (${feedChoice.ignored}); es bleibt bei GitHub.`);
    else if (feedChoice.local) log(`HALFCUBE_UPDATE_FEED gilt: ${describeFeed(feedChoice.local)}`);
    // The followed channel is kept in the installation folder; a copy that is not installed has none.
    const channelFile = app.isPackaged ? channelFileOf(process.execPath) : null;
    const channelStore = channelFile === null ? null : fileChannelStore(channelFile, log);
    const updates = new UpdateService({
      channel: buildChannel === "dev" ? "dev" : followedChannel(buildChannel, channelStore, log),
      feed: feedChoice.sourceFor,
      loadAdapter: (channel) =>
        app.isPackaged
          ? loadVelopackAdapter({ feed: feedChoice.sourceFor(channel), channel })
          : { ok: false, reason: "not-installed", detail: "The program runs from the build folder, not from the installer's package." },
      storeChannel: (channel) => channelStore?.write(channel),
      quit: () => app.quit(),
      log,
    });
    installUpdatesIpc({ service: updates, isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // A scheduled update is handed to the updater when the program ends (the engine is killed in the handler above).
    app.on("before-quit", () => updates.onBeforeQuit());

    // Project files: open and save through native dialogs, the lock file, and the "may I close?" question to the page.
    // The guard stops vetoing once the program quits (before-quit, e.g. the updater's restart); locks still ours go at the end.
    const files = installFiles({ isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    app.on("before-quit", () => files.onBeforeQuit());
    app.on("will-quit", () => files.onWillQuit());

    // Export files (the bill of materials as CSV): the page hands over the bytes, the system's save dialog picks the target.
    installExport({ isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // "3D drucken": the page hands over the 3MF; the file goes into the cache folder of the data folder and the slicer that was found or picked
    // in the native dialog is started with it (never a program named by the page). Files older than 30 days are removed now.
    installPrint({ dataFolder: app.getPath("userData"), packaged: app.isPackaged, isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // Table files (the parameter table as CSV): saved and read through the system's own dialogs, never a path from the page.
    installTables({ isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // The PDF of a drawing: the page hands over the bytes, the system's save dialog picks the target.
    installPdf({ isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // Printing the sheets of a drawing: the page hands over checked SVG pages, the system's print dialog does the rest; never while the program runs in the background.
    installSheetPrint({
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      background: () => backgroundWindow,
      standInFile: app.isPackaged ? undefined : process.env.HALFCUBE_SHEET_PRINT_FILE || undefined,
      log,
    });
    // The own logo of the drawings, kept in the data folder.
    installDrawingLogo({ dataFolder: app.getPath("userData"), isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // Pictures that give the light of a rendered picture: read through the system's own dialog, never a path from the page.
    installLight({ isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // Video files: written piece by piece while the page makes the video. An unfinished one is removed when its page goes or the program ends.
    const video = installVideo({ isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    app.on("will-quit", () => video.onWillQuit());
    // Bug reports: sent to the one address of the build, never to one the page names.
    installReports({ packaged: app.isPackaged, isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url), log });
    // Surfaces from the net: from the one service there is, and only when the user searches or clicks a find.
    const netSurfaces = installNetSurfaces({
      packaged: app.isPackaged,
      version: currentVersion().id.replace(/^v/, ""),
      send: (channel, payload) => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send(channel, payload);
      },
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      log,
    });
    app.on("will-quit", () => netSurfaces.dispose());

    // Autosave entries and the offer after a crash. A clean end removes this instance's entries.
    const recovery = installRecovery({
      files: files.service,
      folder: join(app.getPath("userData"), "recovery"),
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      log,
    });
    app.on("will-quit", () => recovery.onWillQuit());
    // A window that closes without the page's decision (crashed page, no answer) keeps its autosave entries.
    files.onKeepBackups((webContentsId) => recovery.keepBackups(webContentsId));

    // How long each step of the start took, and what it still waits for (start-log.ts).
    const startLog = new StartLog(log);
    ipcMain.on(IPC_START_STEP, (event, step: unknown, state: unknown) => {
      if (event.senderFrame !== null && event.senderFrame.parent === null && isOwnUrl(event.senderFrame.url)) startLog.fromPage(step, state);
    });
    log(`start: ${Math.round(performance.now())} ms until the window is created`);

    mainWindow = createWindow();
    startLog.report("page", "running");
    // A reload starts the page anew; any other document of the program (a licence text) is not waited for.
    mainWindow.webContents.on("did-start-navigation", (details) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      if (/^\/(index\.html)?$/.test(new URL(details.url).pathname)) startLog.report("page", "running");
      else startLog.stop();
    });
    interfaceScale.attachMain(mainWindow);
    files.attachWindow(mainWindow);
    recovery.attachWindow(mainWindow);
    video.attachWindow(mainWindow);
    // Panels in their own windows (browser tree, sketch palette): the only windows the page may open.
    installPanelWindows({
      main: mainWindow,
      isTrustedFrame: (frame) => frame !== null && frame.parent === null && isOwnUrl(frame.url),
      background: () => backgroundWindow,
      icon: existsSync(iconFile) ? iconFile : undefined,
      devTools: !app.isPackaged,
      log,
      interfaceScale,
    });
  });

  app.on("window-all-closed", () => app.quit());
}
