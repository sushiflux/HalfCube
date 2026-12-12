// Where a panel window opens (roadmap 1.3, stage 2): on its stored monitor, fitted into its work area; on the fallback monitor when the stored
// one is gone; without a stored monitor on the one it overlaps most; in the background modes only on the allowed monitor.
import { describe, expect, it } from "vitest";
import type { DisplayInfo } from "../../../desktop/src/display-choice.ts";
import { centreIn, fitInto, placePanelWindow } from "../../../desktop/src/panel-window-place.ts";

function display(id: number, x: number, y: number, width: number, height: number): DisplayInfo {
  return { id, bounds: { x, y, width, height }, workArea: { x, y, width, height: height - 40 }, scaleFactor: 1 };
}

// The primary monitor and a second one to its left (negative screen coordinates).
const primary = display(1, 0, 0, 1920, 1080);
const left = display(2, -2560, -200, 2560, 1440);
const displays = [primary, left];

describe("panel window placement", () => {
  it("keeps a window on its stored monitor where it was", () => {
    const placed = placePanelWindow({ x: -1800, y: 100, w: 300, h: 420, display: "2" }, displays, 1);
    expect(placed).toEqual({ rect: { x: -1800, y: 100, width: 300, height: 420 }, display: left, fellBack: false });
  });

  it("fits a window into the work area of its stored monitor when it no longer fits there (another resolution)", () => {
    const placed = placePanelWindow({ x: 1800, y: 900, w: 300, h: 2000, display: "1" }, displays, 1)!;
    expect(placed.rect).toEqual({ x: 1620, y: 0, width: 300, height: 1040 });
    expect(placed.fellBack).toBe(false);
  });

  it("opens a window whose monitor is gone on the fallback monitor, centred inside its work area", () => {
    const placed = placePanelWindow({ x: 5000, y: 100, w: 300, h: 420, display: "99" }, displays, 1)!;
    expect(placed.display).toBe(primary);
    expect(placed.fellBack).toBe(true);
    expect(placed.rect).toEqual({ x: 810, y: 310, width: 300, height: 420 });
    // Also when the stored place itself would still lie on an existing monitor: the monitor counts.
    expect(placePanelWindow({ x: -1800, y: 100, w: 300, h: 420, display: "99" }, displays, 1)!.display).toBe(primary);
  });

  it("puts a window without a stored monitor on the monitor it overlaps most, fitted into its work area", () => {
    // Dropped across the edge between the two monitors, mostly on the left one.
    const placed = placePanelWindow({ x: -250, y: 50, w: 300, h: 420 }, displays, 1)!;
    expect(placed.display).toBe(left);
    expect(placed.rect).toEqual({ x: -300, y: 50, width: 300, height: 420 });
    // Nowhere on a monitor: the fallback.
    expect(placePanelWindow({ x: 9000, y: 9000, w: 300, h: 420 }, displays, 1)!.fellBack).toBe(true);
  });

  it("keeps every window on the allowed monitor in the background modes: another stored monitor counts as gone", () => {
    const onLeft = placePanelWindow({ x: 100, y: 100, w: 300, h: 420, display: "1" }, displays, 2, 2)!;
    expect(onLeft.display).toBe(left);
    expect(onLeft.fellBack).toBe(true);
    const dropped = placePanelWindow({ x: 100, y: 100, w: 300, h: 420 }, displays, 2, 2)!;
    expect(dropped.display).toBe(left);
    expect(placePanelWindow({ x: -1800, y: 100, w: 300, h: 420, display: "2" }, displays, 2, 2)!.rect).toEqual({ x: -1800, y: 100, width: 300, height: 420 });
  });

  it("has nothing to offer without monitors", () => {
    expect(placePanelWindow({ x: 0, y: 0, w: 300, h: 420 }, [], 1)).toBeUndefined();
  });

  it("fits and centres within an area, shrinking only what is larger", () => {
    const area = { x: 10, y: 20, width: 500, height: 400 };
    expect(fitInto({ x: -50, y: 900, w: 300, h: 200 }, area)).toEqual({ x: 10, y: 220, width: 300, height: 200 });
    expect(fitInto({ x: 0, y: 0, w: 900, h: 900 }, area)).toEqual({ x: 10, y: 20, width: 500, height: 400 });
    expect(centreIn({ w: 300, h: 200 }, area)).toEqual({ x: 110, y: 120, width: 300, height: 200 });
  });
});
