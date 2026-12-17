// Panel windows: the browser tree or the sketch palette in a window of its own outside the main window, also on
// another monitor. The page opens the window itself (window.open("about:blank", "halfcube-panel-<id>-<page>", features)) and draws the panel into
// it from its own renderer process (a React portal); this module only decides whether such a window may open, where it goes, and tells the
// page where it is and when the user closed it.
//
// Security: the main window's own open handler allows exactly these windows (about:blank, a panel's name, the features the page writes,
// checked by parsePanelWindowRequest), every other web contents keeps "deny" (main.ts). The window gets the same web preferences as the main
// window minus the preload: context isolation, sandbox, no Node integration, web security on. Electron does not hand the opener's preload to
// a window opened with window.open (checked with Electron 45.5.0: the child's getLastWebPreferences().preload is undefined and the page's
// bridge is undefined in it), and nothing is ever loaded into it; navigation away is refused by main.ts like for every web contents.
//
// The window is owned by the main window (`parent`): it stays above it, has no taskbar button of its own and closes with it (Electron closes
// child windows with CloseImmediately, which emits no "close", so the page keeps the window in its arrangement and opens it again at the
// next start). It is shown without taking the focus; in the background modes of tests it can never be activated (focusable: false) and stays
// on the main window's monitor.
import { app, ipcMain, screen, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { branding } from "../../app/src/branding.ts";
import { FLOAT_MIN, type PanelId } from "../../app/src/screens/main/panels/panel-layout-schema.ts";
import { IPC_PANEL_MAIN_BOUNDS, IPC_PANEL_WINDOW_EVENT, parsePanelWindowRequest, type PanelWindowEvent, type ScreenBounds } from "../../app/src/screens/main/panels/panel-window-bridge.ts";
import { sameRect, type DisplayInfo, type Rect } from "./display-choice.ts";
import { placePanelWindow, type PanelWindowPlacement } from "./panel-window-place.ts";
import type { InterfaceScaleController } from "./interface-scale.ts";

type Frame = { url: string; parent: unknown } | null;

export interface PanelWindowsOptions {
  main: BrowserWindow;
  /** True when the frame that sent a request is the main frame of our own page. */
  isTrustedFrame: (frame: Frame) => boolean;
  /** True while the main window runs in a background mode (tests, a dev start in the background) and was not restored by the user. */
  background: () => boolean;
  icon: string | undefined;
  devTools: boolean;
  log: (line: string) => void;
  /** The size of the interface: a panel window uses the factor of the main window. */
  interfaceScale: InterfaceScaleController;
}

/** How long after the last move or resize the page is told the new place (a move sends many events). */
const SETTLE_MS = 250;

const toInfo = (d: Electron.Display): DisplayInfo => ({ id: d.id, bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor });

export function installPanelWindows(opts: PanelWindowsOptions): void {
  const { main, log } = opts;
  const open = new Map<PanelId, BrowserWindow>();
  const placements = new Map<PanelId, PanelWindowPlacement>();
  let quitting = false;
  let navigating = false;

  const send = (event: PanelWindowEvent) => {
    if (!main.isDestroyed() && !main.webContents.isDestroyed()) main.webContents.send(IPC_PANEL_WINDOW_EVENT, event);
  };

  const report = (id: PanelId, win: BrowserWindow) => {
    if (win.isDestroyed()) return;
    const b = win.getBounds();
    send({ kind: "bounds", id, rect: { x: b.x, y: b.y, w: b.width, h: b.height, display: String(screen.getDisplayMatching(b).id) } });
  };

  ipcMain.handle(IPC_PANEL_MAIN_BOUNDS, (event: IpcMainInvokeEvent): ScreenBounds | null => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      log(`panel-main-bounds refused: request from an untrusted frame (${event.senderFrame?.url ?? "unknown"})`);
      return null;
    }
    return main.isDestroyed() ? null : { ...main.getContentBounds(), zoom: opts.interfaceScale.current() };
  });

  main.webContents.setWindowOpenHandler((details) => {
    const request = parsePanelWindowRequest(details.url, details.frameName, details.features);
    if (!request || details.disposition !== "new-window") {
      log(`window.open refused: ${details.url.slice(0, 80)} "${details.frameName.slice(0, 40)}" (${details.disposition})`);
      return { action: "deny" };
    }
    // Between the start of a navigation of the main page and its commit the old page may still ask for a window; creating one then crashed
    // the page's renderer (Electron 45.5.0, exit code -36861). The new page asks again once it is there.
    if (navigating) {
      log(`window.open refused: the page is being replaced ("${request.id}")`);
      return { action: "deny" };
    }
    if (open.has(request.id)) {
      log(`window.open refused: the window of "${request.id}" is already open`);
      return { action: "deny" };
    }
    const background = opts.background();
    const displays = screen.getAllDisplays().map(toInfo);
    // In the background modes the panel windows stay on the main window's monitor (a test never puts a window on the user's primary monitor).
    const mainDisplay = screen.getDisplayMatching(main.getBounds()).id;
    const fallbackId = background ? mainDisplay : screen.getPrimaryDisplay().id;
    const placement = placePanelWindow(request.rect, displays, fallbackId, background ? mainDisplay : undefined);
    if (!placement) {
      log(`window.open refused: no monitor for the window of "${request.id}"`);
      return { action: "deny" };
    }
    if (placement.fellBack) log(`Bereichsfenster „${request.id}“: Monitor ${request.rect.display ?? "?"} nicht verfügbar, es öffnet auf Monitor ${placement.display.id}.`);
    placements.set(request.id, placement);
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        parent: main,
        ...placement.rect,
        minWidth: FLOAT_MIN.w,
        minHeight: FLOAT_MIN.h,
        show: false,
        // Never set later with setFocusable(false) (see main.ts): only here, in the constructor.
        focusable: !background,
        skipTaskbar: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        title: branding.name,
        icon: opts.icon,
        backgroundColor: request.background ?? "#ffffff",
        webPreferences: {
          backgroundThrottling: !background,
          contextIsolation: true,
          nodeIntegration: false,
          nodeIntegrationInWorker: false,
          sandbox: true,
          webSecurity: true,
          allowRunningInsecureContent: false,
          webviewTag: false,
          spellcheck: false,
          navigateOnDragDrop: false,
          devTools: opts.devTools,
        },
      },
    };
  });

  main.webContents.on("did-create-window", (win, details) => {
    const request = parsePanelWindowRequest(details.url, details.frameName, "popup,left=0,top=0,width=220,height=150");
    const placement = request ? placements.get(request.id) : undefined;
    if (!request || !placement) {
      // Not one of ours (cannot happen: the handler denies everything else); never leave a stray window.
      win.destroy();
      return;
    }
    const id = request.id;
    placements.delete(id);
    open.set(id, win);
    win.removeMenu();
    opts.interfaceScale.attachPanel(win);
    // Mixed scale factors: Windows may convert the rectangle of a window created on another monitor with the wrong factor (see main.ts).
    applyRect(win, placement.rect);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => report(id, win), SETTLE_MS);
    };
    win.on("move", settle);
    win.on("resize", settle);
    win.on("close", () => {
      // The program quitting closes every window: the panel keeps its window in the arrangement and it opens again at the next start.
      if (quitting) return;
      send({ kind: "closed", id });
    });
    win.on("closed", () => {
      if (timer) clearTimeout(timer);
      if (open.get(id) === win) open.delete(id);
    });
    win.showInactive();
    report(id, win);
    log(`Bereichsfenster „${id}“ geöffnet auf Monitor ${placement.display.id}: ${placement.rect.x},${placement.rect.y} ${placement.rect.width}x${placement.rect.height}`);
  });

  // A reload of the main page drops its panels: the page closes their windows when it goes (PanelWindow.tsx, "pagehide"), and the new page
  // opens them again. While the navigation runs, the handler above refuses new windows. A window the old page could not close (it hung or
  // crashed) is forgotten at once, so the new page may open its own, and destroyed a moment later, without "close", so nothing is re-docked.
  main.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) navigating = true;
  });
  const settled = () => {
    navigating = false;
  };
  main.webContents.on("did-fail-load", settled);
  main.webContents.on("did-stop-loading", settled);
  main.webContents.on("did-navigate", () => {
    navigating = false;
    const stale = [...open.values()];
    open.clear();
    setTimeout(() => {
      for (const win of stale) if (!win.isDestroyed()) win.destroy();
    }, 0);
  });

  // From "before-quit" on, a closing window is the program ending, not the user putting a panel back.
  app.on("before-quit", () => {
    quitting = true;
  });
}

function applyRect(win: BrowserWindow, rect: Rect): void {
  let bounds = win.getBounds();
  for (let attempt = 0; attempt < 3 && !sameRect(bounds, rect); attempt++) {
    win.setBounds(rect);
    bounds = win.getBounds();
  }
}
