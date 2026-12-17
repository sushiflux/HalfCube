// The contract between the page and the desktop program for panels in their own windows: the window name and the
// features text the page hands to window.open, their strict check in the main process, the events the main process sends back (where a
// window really is, which monitor, the user closed it), and the one call the page makes (where the main window's page is on the screen).
// Shared by the page, the preload script and the main process, so the main process accepts exactly what the page sends.
//
// The page opens a panel window itself with window.open("about:blank", "halfcube-panel-<id>-<page>", features) and draws the panel into it (a React
// portal; same renderer process, no own preload). The main process allows only these windows (setWindowOpenHandler), places them on a
// monitor that exists and reports their place; it never loads anything into them.
import { branding } from "../../../branding.ts";
import { isDisplayId, isPanelId, MAX_SCREEN_COORD, FLOAT_MIN, type PanelId, type WindowRect } from "./panel-layout-schema.ts";

/** main -> page: a panel window's place changed or the user closed it. */
export const IPC_PANEL_WINDOW_EVENT = `${branding.slug}:panel-window-event`;
/** page -> main: where the main window's page (its content area) is on the screen. */
export const IPC_PANEL_MAIN_BOUNDS = `${branding.slug}:panel-main-bounds`;

/**
 * The window name of a panel's window (window.open's target); nothing else may be opened. `page` tells the pages apart: a page that follows
 * another one (a reload) must never reach a window of the page before by its name while that one is still closing.
 */
export const panelWindowName = (id: PanelId, page: string): string => `${branding.slug}-panel-${id}-${page}`;
/** A page's part of the window names: a short random text of letters and digits. */
export const PAGE_TAG = /^[a-z0-9]{1,16}$/;

/**
 * A rectangle on the screen in device-independent pixels (Electron's bounds). `zoom` is the size of the interface the page is drawn at: one CSS pixel of the
 * page is `zoom` device-independent pixels of the screen (1 at 100 %), so a place in the page and a place on the screen convert by it.
 */
export interface ScreenBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom?: number;
}

export type PanelWindowEvent =
  /** Where the window is now (outer rectangle) and the monitor it is on: after it opened, and after it was moved or resized. */
  | { kind: "bounds"; id: PanelId; rect: WindowRect }
  /** The user closed the window (its close button, Alt+F4): the panel goes back to its last dock place. Not sent when the program quits. */
  | { kind: "closed"; id: PanelId };

/** What the preload exposes for panel windows (desktopBridge.panels). */
export interface PanelWindowsBridge {
  onEvent(listener: (event: PanelWindowEvent) => void): () => void;
  /** The main window's page on the screen, or null when it cannot be told. */
  mainBounds(): Promise<ScreenBounds | null>;
}

/** What a request to open a panel window carries. */
export interface PanelWindowRequest {
  id: PanelId;
  rect: WindowRect;
  /** The window's background before the page has drawn into it (the theme's surface colour), "#rrggbb". */
  background: string | null;
}

const HEX = /^[0-9a-f]{6}$/;
const INT = /^-?\d{1,6}$/;
const MAX_SIZE = 16384;

/** The features text of window.open for a panel window. */
export function panelWindowFeatures(rect: WindowRect, background: string | null): string {
  const parts = ["popup", `left=${Math.round(rect.x)}`, `top=${Math.round(rect.y)}`, `width=${Math.round(rect.w)}`, `height=${Math.round(rect.h)}`];
  if (rect.display !== undefined && isDisplayId(rect.display)) parts.push(`display=${rect.display}`);
  if (background !== null && HEX.test(background.replace(/^#/, "").toLowerCase())) parts.push(`bg=${background.replace(/^#/, "").toLowerCase()}`);
  return parts.join(",");
}

/**
 * Checks a window.open request in the main process: only about:blank, only the name of a panel, only the features panelWindowFeatures writes
 * (each once, whole numbers within the limits). Anything else gives null and the window is refused.
 */
export function parsePanelWindowRequest(url: string, frameName: string, features: string): PanelWindowRequest | null {
  if (url !== "about:blank") return null;
  const prefix = `${branding.slug}-panel-`;
  if (!frameName.startsWith(prefix)) return null;
  const [id, page, ...more] = frameName.slice(prefix.length).split("-");
  if (!isPanelId(id) || page === undefined || !PAGE_TAG.test(page) || more.length > 0) return null;
  if (features.length > 200) return null;
  const values = new Map<string, string>();
  for (const part of features.split(",")) {
    const [key, value, ...rest] = part.split("=");
    if (key === undefined || rest.length > 0 || values.has(key)) return null;
    if (key === "popup") {
      if (value !== undefined) return null;
      values.set(key, "");
      continue;
    }
    if (value === undefined) return null;
    values.set(key, value);
  }
  for (const key of values.keys()) if (!["popup", "left", "top", "width", "height", "display", "bg"].includes(key)) return null;
  if (!values.has("popup")) return null;
  const int = (key: string, min: number, max: number): number | null => {
    const raw = values.get(key);
    if (raw === undefined || !INT.test(raw)) return null;
    const n = Number(raw);
    return n >= min && n <= max ? n : null;
  };
  const x = int("left", -MAX_SCREEN_COORD, MAX_SCREEN_COORD);
  const y = int("top", -MAX_SCREEN_COORD, MAX_SCREEN_COORD);
  const w = int("width", FLOAT_MIN.w, MAX_SIZE);
  const h = int("height", FLOAT_MIN.h, MAX_SIZE);
  if (x === null || y === null || w === null || h === null) return null;
  const display = values.get("display");
  if (display !== undefined && !isDisplayId(display)) return null;
  const bg = values.get("bg");
  if (bg !== undefined && !HEX.test(bg)) return null;
  return { id, rect: display === undefined ? { x, y, w, h } : { x, y, w, h, display }, background: bg === undefined ? null : `#${bg}` };
}
