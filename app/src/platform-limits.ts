// What this build of the interface cannot do, although its menus and toolbars show it. The desktop program sets nothing, so nothing is locked there. A
// build for another place (the browser demo) says once, before the window is drawn, which entries are locked and why; they stay in their places, greyed
// out, with the reason as their tooltip. Nothing else in the program knows where it runs.
import type { LoadingStep } from "./ui/loading/types.ts";

/**
 * What can be locked:
 *   bodyTool    a tool of the body tab, by its id (screens/main/toolbar-registry.ts)
 *   sketchTool  a tool of the sketch tab, by its id (screens/sketch/draw-registry.ts)
 *   file        an entry of the file menu, by its key (files/menu-model.ts), "drop" for a file dropped onto the window, "table" for a parameter table
 *   settings    an area of the settings dialog, by its id (screens/main/SettingsDialog.tsx), and "interfaceScale", the size of the interface
 *   help        "manual": the manual beside the view
 *   report      reporting a bug ("error" from an error notice, "about" from "About HalfCube", "crash" from the crash page): the page cannot send
 *   notices     a group of the bundled components in "About HalfCube", by its id (about/types.ts): not part of this build, left out of the list
 *   workspace   a workspace of the menu in the toolbar, by its id (screens/main/workspace-lock.ts)
 */
export type LimitArea = "bodyTool" | "sketchTool" | "file" | "settings" | "help" | "report" | "notices" | "workspace";

/** Something that has to be there before the engine can start (its download), shown as the first step of the loading screen. */
export interface StartStep {
  get: () => LoadingStep | null;
  subscribe: (listener: () => void) => () => void;
}

export interface PlatformLimits {
  /** Why the entry is locked, in the language of the interface; undefined: it is not. */
  lockedReason: (area: LimitArea, id: string) => string | undefined;
  /** The words of the start choice "open" on the welcome screen, when opening means something else here. */
  openEntry?: () => { title: string; hint: string };
  startStep?: StartStep;
}

let limits: PlatformLimits | undefined;

/** Set once, before the window is drawn. */
export function setPlatformLimits(value: PlatformLimits | undefined): void {
  limits = value;
}

export const lockedReason = (area: LimitArea, id: string): string | undefined => limits?.lockedReason(area, id);

export const openEntry = (): { title: string; hint: string } | undefined => limits?.openEntry?.();

const none = () => () => undefined;
export const startStep: StartStep = { get: () => limits?.startStep?.get() ?? null, subscribe: (listener) => (limits?.startStep?.subscribe ?? none)(listener) };
