// The size of the interface (settings dialog, tab "Darstellung"): everything the page draws grows or shrinks together (text, symbols, buttons, spacing, dialogs,
// menus, the timeline, the title row of the window), on top of the scale of Windows. The 3D view keeps its model section: the camera shows the same part of the
// model in the same physical area, only the labels and fields in it follow the size.
//
// It is the zoom factor of the program's windows (Electron's webContents.setZoomFactor, desktop/src/interface-scale.ts), so the page, the preload script and
// the main process share this file: it holds the levels, the reading of a stored value, and the rule for a window that is too small for a level. Kept free of
// imports.

/** The levels in percent as the settings store them (a text, like every setting). */
export const INTERFACE_SCALES = ["90", "100", "110", "125", "150"] as const;
export type InterfaceScale = (typeof INTERFACE_SCALES)[number];

export const DEFAULT_INTERFACE_SCALE: InterfaceScale = "100";

/** The key in the settings file (the dialog's keys are stored as `settings.<name>`, prefs/setting-keys.ts). */
export const INTERFACE_SCALE_KEY = "settings.interfaceScale";

/** The zoom factor of a stored value: 1 for anything that is not one of the levels (a stored value that no longer exists falls back to 100 %). */
export function interfaceScaleFactor(stored: string | undefined | null): number {
  return (INTERFACE_SCALES as readonly (string | undefined | null)[]).includes(stored) ? Number(stored) / 100 : 1;
}

/**
 * The page of the smallest window the program allows (960 x 600 outer size, frame and title bar taken off) in CSS pixels at 100 %. The interface is built for at
 * least this much room, so a level is only used while its page still has this much room: the window's content area, in device-independent pixels, must be at least
 * this big times the level. The values are a little under the exact ones so the Windows frame of another scale does not make a level flicker.
 */
export const MIN_PAGE = { width: 940, height: 550 } as const;

/**
 * The factor that applies in a window with this content area (device-independent pixels): the chosen level when the page keeps the room the interface needs, else
 * the largest level below it that does. Nothing becomes unreachable in a small window (the settings dialog above all), and making the window bigger brings the
 * chosen level back. The levels below 100 % always fit where 100 % does.
 */
export function effectiveInterfaceScale(requested: number, content: { width: number; height: number }): number {
  const levels = INTERFACE_SCALES.map((s) => Number(s) / 100).sort((a, b) => b - a);
  for (const level of levels) {
    if (level > requested) continue;
    if (level <= 1 || (content.width >= MIN_PAGE.width * level && content.height >= MIN_PAGE.height * level)) return level;
  }
  return 1;
}
