// The bridge between the UI and the desktop program: the preload script of the Electron window exposes it as window.desktopBridge.
import type { EngineBridge, StartStepName, StartStepState } from "./engine/bridge.ts";
import type { SavedStepsBridge } from "./engine/saved-steps-types.ts";
import type { ExportBridge } from "./files/export-types.ts";
import type { TableFileBridge } from "./files/table-file-types.ts";
import type { FilesBridge } from "./files/types.ts";
import type { VideoBridge } from "./files/video-types.ts";
import type { PrintBridge } from "./print/print-types.ts";
import type { SettingsBridge } from "./prefs/settings-bridge.ts";
import type { RenderBridge } from "./render/bridge.ts";
import type { ReportBridge } from "./report/report-types.ts";
import type { PanelWindowsBridge } from "./screens/main/panels/panel-window-bridge.ts";
import type { SetupChoices } from "./setup-choices.ts";
import type { UpdatesBridge } from "./updates/types.ts";

/** Result of asking the main process to open something outside the window; `message` is the complete cause. */
export type OpenResult = { ok: true } | { ok: false; message: string };

/** The smallest possible bridge the preload script exposes to the page. */
export interface DesktopBridge extends EngineBridge {
  /** "browser": a page that brings its own small bridge (the browser demo); it lacks what platform-limits.ts locks. */
  kind: "electron" | "browser";
  /** Operating system of the desktop program (process.platform). */
  os: string;
  versions: { electron: string; chrome: string; node: string };
  /**
   * What the installer chose for the first start (language, light or dark), already validated by the main process;
   * null when there is no such file or it is not exactly in the expected shape. Read only.
   */
  setupChoices: SetupChoices | null;
  /** Tells the main process how far the start is; it writes the times, and what takes long, to its log. Absent in a page without a main process. */
  startStep?(step: StartStepName, state: StartStepState): void;
  /** Opens an https address in the system browser (never inside the app window); the main process checks the address again. */
  openExternal(url: string): Promise<OpenResult>;
  /** Opens LICENSES.chromium.html, the licence file that ships with Electron, in the program set up for HTML files. */
  openChromiumLicences(): Promise<OpenResult>;
  /** Opens the HTML manual of the language, at a section when `anchor` is a section id, in the system browser; the main process checks the request and builds the address from its own manual file. */
  openManual(request: { language: "de" | "en"; anchor?: string; theme?: "light" | "dark" }): Promise<OpenResult>;
  /** The updater (Velopack in the main process); see app/src/updates/types.ts. */
  updates: UpdatesBridge;
  /** Opening and saving project files and the close question; see app/src/files/types.ts. The page never names a path. */
  files: FilesBridge;
  /** Writing an export file (the bill of materials as CSV, later the geometry formats); see app/src/files/export-types.ts. The page never names a path. */
  exporter: ExportBridge;
  /** "3D drucken": the found slicers, the chosen one, writing the 3MF into the cache folder and starting the slicer; see app/src/print/print-types.ts. The page never names a program or a path. */
  print: PrintBridge;
  /** What the program keeps of computed steps, and deleting it; see app/src/engine/saved-steps-types.ts. */
  savedSteps: SavedStepsBridge;
  /** Saving and reading a table file (the parameter table as CSV); see app/src/files/table-file-types.ts. The page never names a path. */
  tables: TableFileBridge;
  /** Writing a video file piece by piece; see app/src/files/video-types.ts. The page never names or sees a path. Absent in a page without a main process (the browser demo). */
  video?: VideoBridge;
  /** Starting the picture program; see app/src/render/bridge.ts. Absent in a page without a main process (the browser demo). */
  render?: RenderBridge;
  /** The program settings in the settings file the main process owns; see app/src/prefs/settings-bridge.ts. The page never names a path. */
  settings: SettingsBridge;
  /** Reporting a bug: sending, saving and what only the main process knows; see app/src/report/report-types.ts. Absent in a page that cannot send. */
  report?: ReportBridge;
  /** Panels in their own windows: where the main process placed them and when the user closed one; see screens/main/panels/panel-window-bridge.ts. */
  panels: PanelWindowsBridge;
}

declare global {
  interface Window {
    desktopBridge?: DesktopBridge;
  }
}

export function getDesktopBridge(): DesktopBridge | undefined {
  if (typeof window === "undefined") return undefined;
  const bridge = window.desktopBridge;
  return bridge?.kind === "electron" || bridge?.kind === "browser" ? bridge : undefined;
}
