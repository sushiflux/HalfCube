// The size of the interface (app/src/prefs/interface-scale.ts): the zoom factor of the program's windows, set through Electron's
// webContents.setZoomFactor. The page keeps drawing in CSS pixels, so text, symbols, buttons, spacing, dialogs and menus grow together, the canvas of the 3D view
// stays sharp (its device pixels follow the page's device pixel ratio, which the zoom scales) and shows the same part of the model in the same physical area.
//
// The chosen level comes from the settings file: when the page loads its settings (settings-ipc.ts) and whenever the page writes the setting. The main window
// uses the level while its content area keeps the room the interface needs (effectiveInterfaceScale), else the next smaller one, so nothing becomes unreachable in
// a small window; panel windows (panel-windows.ts) always follow the factor of the main window, so a panel looks the same wherever it is.
//
// Nothing else changes the zoom: the program has no menu, so Ctrl + plus, Ctrl + minus and Ctrl + 0 do nothing, and the zoom is applied again after every
// load of a window, since a page that is replaced starts at 100 %.
import type { BrowserWindow } from "electron";
import { effectiveInterfaceScale, INTERFACE_SCALE_KEY, interfaceScaleFactor } from "../../app/src/prefs/interface-scale.ts";

export interface InterfaceScaleController {
  /** The chosen level from the settings file (a text such as "125", or undefined for the default); the windows follow at once. */
  setStored(stored: string | undefined): void;
  /** Takes the main window: its size decides which level applies. */
  attachMain(win: BrowserWindow): void;
  /** Takes a panel window: it follows the main window's factor. */
  attachPanel(win: BrowserWindow): void;
  /** The factor the main window uses now. */
  current(): number;
}

export function createInterfaceScale(log: (line: string) => void): InterfaceScaleController {
  let requested = 1;
  let effective = 1;
  let main: BrowserWindow | null = null;
  const panels = new Set<BrowserWindow>();

  const apply = (win: BrowserWindow): void => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    if (Math.abs(win.webContents.getZoomFactor() - effective) > 1e-6) win.webContents.setZoomFactor(effective);
  };

  const update = (): void => {
    const before = effective;
    if (main && !main.isDestroyed()) {
      const [width, height] = main.getContentSize();
      effective = effectiveInterfaceScale(requested, { width: width ?? 0, height: height ?? 0 });
    } else effective = requested;
    if (effective !== before) log(`Größe der Oberfläche: ${Math.round(effective * 100)} % (gewählt ${Math.round(requested * 100)} %)`);
    if (main) apply(main);
    for (const win of panels) apply(win);
  };

  /** Applies the factor again after every load: a page that is replaced starts at 100 % again in a window that was created without it. */
  const follow = (win: BrowserWindow): void => {
    win.webContents.on("dom-ready", () => apply(win));
    win.webContents.on("did-finish-load", () => apply(win));
  };

  return {
    setStored(stored) {
      requested = interfaceScaleFactor(stored);
      update();
    },
    attachMain(win) {
      main = win;
      follow(win);
      win.on("resize", update);
      win.on("maximize", update);
      win.on("unmaximize", update);
      win.on("enter-full-screen", update);
      win.on("leave-full-screen", update);
      win.on("closed", () => {
        if (main === win) main = null;
      });
      update();
    },
    attachPanel(win) {
      panels.add(win);
      follow(win);
      win.on("closed", () => panels.delete(win));
      apply(win);
    },
    current: () => effective,
  };
}

/** The stored level in the values of the settings file, or undefined. */
export const storedInterfaceScale = (values: Readonly<Record<string, string>>): string | undefined => values[INTERFACE_SCALE_KEY];
