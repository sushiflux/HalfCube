// Where a panel window opens (roadmap 1.3, stage 2): on the monitor it was on when that monitor still exists, fitted into its work area;
// on the fallback monitor (the primary one) when the stored monitor is gone; for a window without a stored monitor (a panel just dragged
// out of the main window) on the monitor it overlaps most. Pure functions without any Electron import, unit-tested directly
// (tests/unit/engine/panel-window-place.test.ts).
import type { DisplayInfo, Rect } from "./display-choice.ts";

export interface PanelWindowWanted {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The monitor's id as the page stored it (String(display.id)); absent for a window that has not been placed yet. */
  display?: string;
}

export interface PanelWindowPlacement {
  rect: Rect;
  display: DisplayInfo;
  /** True when the wanted monitor was gone (or not allowed) and the window went to the fallback monitor. */
  fellBack: boolean;
}

/** The rectangle moved (and shrunk where it is larger) into the area, keeping its size where it fits. */
export function fitInto(rect: { x: number; y: number; w: number; h: number }, area: Rect): Rect {
  const width = Math.max(1, Math.min(Math.round(rect.w), area.width));
  const height = Math.max(1, Math.min(Math.round(rect.h), area.height));
  return {
    x: Math.round(Math.min(Math.max(rect.x, area.x), area.x + area.width - width)),
    y: Math.round(Math.min(Math.max(rect.y, area.y), area.y + area.height - height)),
    width,
    height,
  };
}

/** The rectangle's size (shrunk where it is larger) centred in the area. */
export function centreIn(rect: { w: number; h: number }, area: Rect): Rect {
  const width = Math.max(1, Math.min(Math.round(rect.w), area.width));
  const height = Math.max(1, Math.min(Math.round(rect.h), area.height));
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height };
}

function overlap(rect: { x: number; y: number; w: number; h: number }, area: Rect): number {
  const w = Math.min(rect.x + rect.w, area.x + area.width) - Math.max(rect.x, area.x);
  const h = Math.min(rect.y + rect.h, area.y + area.height) - Math.max(rect.y, area.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Places a panel window.
 * - `fallbackId`: the monitor a window goes to when its own is gone (the primary one; in the background modes of tests the run's monitor).
 * - `onlyOn`: when set, every panel window stays on that monitor (background modes: a test window never appears on the user's primary
 *   monitor); a window stored for another monitor counts as one whose monitor is gone.
 * Returns undefined only when there is no monitor at all.
 */
export function placePanelWindow(wanted: PanelWindowWanted, displays: readonly DisplayInfo[], fallbackId: number, onlyOn?: number): PanelWindowPlacement | undefined {
  const allowed = onlyOn === undefined ? displays : displays.filter((d) => d.id === onlyOn);
  const fallback = allowed.find((d) => d.id === fallbackId) ?? allowed[0] ?? displays.find((d) => d.id === fallbackId) ?? displays[0];
  if (!fallback) return undefined;
  const toFallback = (): PanelWindowPlacement => ({ rect: centreIn(wanted, fallback.workArea), display: fallback, fellBack: true });
  if (wanted.display !== undefined) {
    const own = allowed.find((d) => String(d.id) === wanted.display);
    return own ? { rect: fitInto(wanted, own.workArea), display: own, fellBack: false } : toFallback();
  }
  // No stored monitor: the one the window overlaps most (a panel dropped beside the main window lands where it was dropped).
  let best: DisplayInfo | undefined;
  let bestArea = 0;
  for (const d of allowed) {
    const a = overlap(wanted, d.workArea);
    if (a > bestArea) {
      best = d;
      bestArea = a;
    }
  }
  return best ? { rect: fitInto(wanted, best.workArea), display: best, fellBack: false } : toFallback();
}
