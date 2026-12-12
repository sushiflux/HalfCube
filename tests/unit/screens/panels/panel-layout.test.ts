// The arrangement of the movable panels (app/src/screens/main/panels/): the strict check of a stored arrangement, the operations of the
// work area (drop at a zone, float, the double-click between floating and the last dock place, widths, tabs), the panels in their own
// windows (stage 2), what the window shows while the palette has nothing to show, and the store that keeps it in the preferences.
import { describe, expect, it } from "vitest";
import { createPreferences } from "../../../../app/src/prefs/preferences.ts";
import {
  columnWidth,
  defaultColumnWidth,
  defaultPanelLayout,
  dockZoneOf,
  fitRect,
  formatPanelLayout,
  isDefaultArrangement,
  locatePanel,
  MAX_PANEL_LAYOUT_LENGTH,
  parsePanelLayout,
  placePanel,
  setActiveTab,
  setColumnWidth,
  setFloatRect,
  togglePanel,
  visibleArrangement,
  closePanelWindow,
  floatRectOf,
  setWindowRect,
  windowRectOf,
  windowsAsFloating,
  type PanelLayout,
} from "../../../../app/src/screens/main/panels/panel-layout.ts";
import { createPanelLayoutStore, panelLayoutPreferenceKey } from "../../../../app/src/screens/main/panels/panel-store.ts";

const area = { w: 1440, h: 706 };
const start = defaultPanelLayout();
const rect = { x: 400, y: 120, w: 260, h: 380 };
/** A panel window on a monitor left of the primary one (negative screen coordinates). */
const win = { x: -1800, y: 140, w: 300, h: 420, display: "2528732444" };

/** Stores and reads back: every operation's result is an arrangement the check accepts as it is. */
const roundTrip = (layout: PanelLayout) => parsePanelLayout(formatPanelLayout(layout));

describe("panel arrangement: the stored form", () => {
  it("starts with the browser docked on the left at its default width and the palette at its home place", () => {
    expect(start).toEqual({ left: [{ tabs: ["browser"], active: "browser" }], right: [], widths: { left: null, right: null }, floating: {}, lastDock: {}, lastFloat: {}, windows: {}, lastWindow: {} });
    expect(locatePanel(start, "palette")).toEqual({ where: "home" });
    expect(isDefaultArrangement(start)).toBe(true);
    expect(roundTrip(start)).toEqual(start);
  });

  it("reads back every arrangement the operations make", () => {
    const docked = placePanel(start, "palette", { kind: "after", anchor: "browser" });
    const tabbed = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    const floating = placePanel(placePanel(start, "palette", { kind: "newcol", side: "right" }), "browser", { kind: "float", rect });
    const wide = setColumnWidth(docked, "left", 333);
    for (const layout of [docked, tabbed, floating, wide]) expect(roundTrip(layout)).toEqual(layout);
  });

  it("refuses anything that is not exactly a valid arrangement of this version", () => {
    const valid = JSON.parse(formatPanelLayout(placePanel(start, "palette", { kind: "newcol", side: "right" }))) as Record<string, unknown>;
    const variant = (change: (v: Record<string, unknown>) => void) => {
      const copy = structuredClone(valid);
      change(copy);
      return JSON.stringify(copy);
    };
    const bad: unknown[] = [
      undefined,
      null,
      42,
      "",
      "not json",
      "[]",
      "null",
      "x".repeat(MAX_PANEL_LAYOUT_LENGTH + 1),
      variant((v) => (v.v = 3)),
      variant((v) => (v.v = 1)), // version 1 has no window maps
      variant((v) => delete v.v),
      variant((v) => delete v.windows),
      variant((v) => (v.extra = 1)),
      variant((v) => (v.left = [])), // no place for the browser
      variant((v) => (v.left = [{ tabs: ["browser", "browser"], active: "browser" }])),
      variant((v) => (v.right = [{ tabs: ["browser"], active: "browser" }])), // the browser twice
      variant((v) => (v.right = [{ tabs: ["timeline"], active: "timeline" }])),
      variant((v) => (v.right = [{ tabs: [], active: "palette" }])),
      variant((v) => (v.right = [{ tabs: ["palette"], active: "browser" }])),
      variant((v) => (v.right = [{ tabs: ["palette"], active: "palette", open: true }])),
      variant((v) => (v.widths = { left: 100, right: null })),
      variant((v) => (v.widths = { left: 500, right: null })),
      variant((v) => (v.widths = { left: 250.5, right: null })),
      variant((v) => (v.widths = { left: null })),
      variant((v) => (v.floating = { palette: rect })), // docked and floating at once
      variant(() => undefined).replace('"floating":{}', `"floating":{"__proto__":${JSON.stringify(rect)}}`),
      variant((v) => (v.lastFloat = { browser: { ...rect, w: 10 } })),
      variant((v) => (v.lastFloat = { browser: { ...rect, x: -5 } })),
      variant((v) => (v.lastFloat = { browser: { ...rect, z: 1 } })),
      variant((v) => (v.lastDock = { browser: { side: "top", index: 0, asTab: false } })),
      variant((v) => (v.lastDock = { browser: { side: "left", index: 9, asTab: false } })),
      variant((v) => (v.lastDock = { browser: { side: "left", index: 0, asTab: "no" } })),
      variant((v) => (v.windows = { palette: win })), // docked and in a window at once
      variant((v) => (v.lastWindow = { browser: { ...win, w: 100 } })),
      variant((v) => (v.lastWindow = { browser: { ...win, x: 40000 } })),
      variant((v) => (v.lastWindow = { browser: { ...win, x: 1.5 } })),
      variant((v) => (v.lastWindow = { browser: { ...win, display: "" } })),
      variant((v) => (v.lastWindow = { browser: { ...win, display: "a b" } })),
      variant((v) => (v.lastWindow = { browser: { ...win, display: "x".repeat(33) } })),
      variant((v) => (v.lastWindow = { browser: { ...win, display: 5 } })),
      variant((v) => (v.lastWindow = { browser: { ...win, screen: 1 } })),
      variant((v) => (v.lastWindow = { timeline: win })),
    ];
    for (const text of bad) expect({ text, parsed: parsePanelLayout(text) }).toEqual({ text, parsed: null });
  });
});

describe("panel arrangement: version 1 and the windows of stage 2", () => {
  it("still reads a stored arrangement of version 1 (no windows) and writes version 2", () => {
    const v1 = '{"v":1,"left":[{"tabs":["browser"],"active":"browser"}],"right":[{"tabs":["palette"],"active":"palette"}],"widths":{"left":300,"right":null},"floating":{},"lastDock":{},"lastFloat":{}}';
    const read = parsePanelLayout(v1);
    expect(read).toEqual({ ...start, right: [{ tabs: ["palette"], active: "palette" }], widths: { left: 300, right: null } });
    expect(JSON.parse(formatPanelLayout(read!))).toMatchObject({ v: 2, windows: {}, lastWindow: {} });
  });

  it("puts a panel into its own window and back: the window is a place of its own, remembered with its monitor", () => {
    const out = placePanel(start, "browser", { kind: "window", rect: win });
    expect(out.left).toEqual([]);
    expect(out.windows).toEqual({ browser: win });
    expect(out.lastWindow).toEqual({ browser: win });
    expect(out.lastDock.browser).toEqual({ side: "left", index: 0, asTab: false });
    expect(locatePanel(out, "browser")).toEqual({ where: "window", rect: win });
    expect(isDefaultArrangement(out)).toBe(false);
    expect(roundTrip(out)).toEqual(out);
    // The double-click (and the pin) docks it at its last place; the window stays remembered for the menu.
    const back = togglePanel(out, "browser", area);
    expect(back.left).toEqual([{ tabs: ["browser"], active: "browser" }]);
    expect(back.windows).toEqual({});
    expect(back.lastWindow).toEqual({ browser: win });
    expect(isDefaultArrangement(back)).toBe(true);
    // Floating from a window remembers the window too.
    const floated = placePanel(out, "browser", { kind: "float", rect });
    expect(floated.windows).toEqual({});
    expect(floated.floating).toEqual({ browser: rect });
  });

  it("stores whole screen pixels within the limits, never smaller than the smallest panel; the monitor only when it is a valid id", () => {
    const out = placePanel(start, "palette", { kind: "window", rect: { x: -40000.4, y: 99.6, w: 100, h: 20000, display: "bad id" } });
    expect(out.windows.palette).toEqual({ x: -32768, y: 100, w: 220, h: 16384 });
    expect(roundTrip(out)).toEqual(out);
  });

  it("follows the window the user moved to another monitor; the same place changes nothing", () => {
    const out = placePanel(start, "palette", { kind: "window", rect: { x: 10, y: 20, w: 300, h: 400 } });
    const moved = setWindowRect(out, "palette", win);
    expect(moved.windows.palette).toEqual(win);
    expect(moved.lastWindow.palette).toEqual(win);
    expect(setWindowRect(moved, "palette", { ...win })).toBe(moved);
    // A panel that is not in a window is not given one by a late report.
    expect(setWindowRect(start, "palette", win)).toBe(start);
  });

  it("docks a panel at its last place when the user closes its window; a closed palette window waits for the next sketch", () => {
    const docked = placePanel(start, "palette", { kind: "after", anchor: "browser" });
    const out = placePanel(docked, "palette", { kind: "window", rect: win });
    expect(closePanelWindow(out, "palette").left).toEqual([
      { tabs: ["browser"], active: "browser" },
      { tabs: ["palette"], active: "palette" },
    ]);
    expect(closePanelWindow(start, "palette")).toBe(start);
    // The palette that came from its home place (never docked) goes home again.
    const fromHome = placePanel(start, "palette", { kind: "window", rect: win });
    expect(locatePanel(closePanelWindow(fromHome, "palette"), "palette")).toEqual({ where: "home" });
    // Without an open sketch the palette's window is not shown, but stays in the arrangement.
    expect(visibleArrangement(out, new Set(["browser"])).windows).toEqual({});
    expect(visibleArrangement(out, new Set(["browser", "palette"])).windows).toEqual({ palette: win });
  });

  it("opens a window from the menu at its last place, else where the panel stands, else beside the main window", () => {
    const out = placePanel(start, "browser", { kind: "window", rect: win });
    expect(windowRectOf(togglePanel(out, "browser", area), "browser", null, { x: 0, y: 0 })).toEqual(win);
    expect(windowRectOf(start, "browser", { x: 100.4, y: 50, w: 280, h: 700 }, { x: 0, y: 0 })).toEqual({ x: 100, y: 50, w: 280, h: 700 });
    expect(windowRectOf(start, "palette", null, { x: 500, y: 300 })).toEqual({ x: 540, y: 340, w: 252, h: 480 });
  });

  it("shows the windows as floating panels where the program cannot open windows", () => {
    const out = placePanel(start, "browser", { kind: "window", rect: win });
    const shown = windowsAsFloating(out, area);
    expect(shown.windows).toEqual({});
    expect(shown.floating.browser).toEqual(floatRectOf(out, "browser", area));
    expect(windowsAsFloating(start, area)).toBe(start);
  });
});

describe("panel arrangement: dropping at a zone", () => {
  it("docks the palette in a new right column, above, below and as a tab of the browser", () => {
    const right = placePanel(start, "palette", { kind: "newcol", side: "right" });
    expect(right.right).toEqual([{ tabs: ["palette"], active: "palette" }]);
    expect(right.lastDock.palette).toEqual({ side: "right", index: 0, asTab: false });

    const above = placePanel(start, "palette", { kind: "before", anchor: "browser" });
    expect(above.left.map((g) => g.tabs)).toEqual([["palette"], ["browser"]]);
    const below = placePanel(start, "palette", { kind: "after", anchor: "browser" });
    expect(below.left.map((g) => g.tabs)).toEqual([["browser"], ["palette"]]);
    expect(below.lastDock.palette).toEqual({ side: "left", index: 1, asTab: false });

    const tab = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    expect(tab.left).toEqual([{ tabs: ["browser", "palette"], active: "palette" }]);
    expect(tab.lastDock.palette).toEqual({ side: "left", index: 0, asTab: true });
    // The input is never changed.
    expect(start).toEqual(defaultPanelLayout());
  });

  it("moves the browser to the right: the empty left column goes and forgets its width", () => {
    const wide = setColumnWidth(start, "left", 360);
    const moved = placePanel(wide, "browser", { kind: "newcol", side: "right" });
    expect(moved.left).toEqual([]);
    expect(moved.right).toEqual([{ tabs: ["browser"], active: "browser" }]);
    expect(moved.widths).toEqual({ left: null, right: null });
    expect(moved.lastDock.browser).toEqual({ side: "right", index: 0, asTab: false });
  });

  it("lets a panel float, remembers where it was docked, and takes a tab out of its group", () => {
    const tab = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    const floated = placePanel(tab, "palette", { kind: "float", rect: { x: 400.4, y: 120.6, w: 260, h: 380 } });
    expect(floated.left).toEqual([{ tabs: ["browser"], active: "browser" }]);
    expect(floated.floating.palette).toEqual({ x: 400, y: 121, w: 260, h: 380 });
    expect(floated.lastDock.palette).toEqual({ side: "left", index: 0, asTab: true });
    expect(floated.lastFloat.palette).toEqual({ x: 400, y: 121, w: 260, h: 380 });
    // Floating rectangles are stored in whole pixels and never below the smallest panel.
    expect(placePanel(start, "palette", { kind: "float", rect: { x: -4, y: 3, w: 10, h: 10 } }).floating.palette).toEqual({ x: 0, y: 3, w: 220, h: 150 });
  });

  it("changes nothing for a zone that names the panel itself, or the home place of the browser", () => {
    expect(placePanel(start, "browser", { kind: "tab", anchor: "browser" })).toBe(start);
    expect(placePanel(start, "browser", { kind: "home" })).toBe(start);
    // A group of a panel that is not docked cannot take another one.
    const floating = placePanel(start, "browser", { kind: "float", rect });
    expect(placePanel(floating, "palette", { kind: "tab", anchor: "browser" })).toBe(floating);
  });

  it("brings the palette back to its home place", () => {
    const docked = placePanel(start, "palette", { kind: "after", anchor: "browser" });
    const home = placePanel(docked, "palette", { kind: "home" });
    expect(locatePanel(home, "palette")).toEqual({ where: "home" });
    expect(home.left).toEqual(start.left);
    expect(isDefaultArrangement(home)).toBe(true);
    // The remembered dock spot stays for the next double-click.
    expect(home.lastDock.palette).toEqual({ side: "left", index: 1, asTab: false });
  });
});

describe("panel arrangement: double-click, widths, tabs", () => {
  it("toggles a docked panel to its last floating place and back to its last dock spot", () => {
    const docked = placePanel(start, "palette", { kind: "after", anchor: "browser" });
    const floated = togglePanel(docked, "palette", area);
    expect(locatePanel(floated, "palette").where).toBe("float");
    const back = togglePanel(floated, "palette", area);
    expect(back.left.map((g) => g.tabs)).toEqual([["browser"], ["palette"]]);
    // Floating again lands where it floated before.
    expect(togglePanel(back, "palette", area).floating.palette).toEqual(floated.floating.palette);
  });

  it("docks a panel that was never docked at its default spot: the palette on the right, the browser on the left", () => {
    expect(togglePanel(start, "palette", area).right).toEqual([{ tabs: ["palette"], active: "palette" }]);
    const floating = placePanel(start, "browser", { kind: "float", rect });
    const noMemory = { ...floating, lastDock: {} };
    expect(togglePanel(noMemory, "browser", area).left).toEqual([{ tabs: ["browser"], active: "browser" }]);
  });

  it("finds the last dock spot again when the column changed in between", () => {
    const tabbed = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    const floated = togglePanel(tabbed, "palette", area);
    expect(dockZoneOf(floated, "palette")).toEqual({ kind: "tab", anchor: "browser" });
    const moved = placePanel(floated, "browser", { kind: "newcol", side: "right" });
    // The palette's left column is gone: it opens a new one there.
    expect(dockZoneOf(moved, "palette")).toEqual({ kind: "newcol", side: "left" });
  });

  it("keeps a first floating place inside the work area", () => {
    const floated = togglePanel(start, "browser", { w: 500, h: 300 });
    const r = floated.floating.browser!;
    expect(r.x + r.w).toBeLessThanOrEqual(500);
    expect(r.y + r.h).toBeLessThanOrEqual(300);
    expect(fitRect({ x: 1300, y: 600, w: 300, h: 400 }, { w: 1000, h: 500 })).toEqual({ x: 700, y: 100, w: 300, h: 400 });
  });

  it("limits a column's width, returns to the default with null, and never draws a column wider than 45 % of the work area", () => {
    expect(setColumnWidth(start, "left", 100).widths.left).toBe(220);
    expect(setColumnWidth(start, "left", 900).widths.left).toBe(480);
    expect(setColumnWidth(start, "left", 300.4).widths.left).toBe(300);
    expect(setColumnWidth(setColumnWidth(start, "left", 300), "left", null).widths.left).toBeNull();
    expect(setColumnWidth(start, "left", null)).toBe(start);
    // The browser's default width is the old fixed column's: 252 px, 280 px from a 1100 px window.
    expect(defaultColumnWidth(start.left, 1099)).toBe(252);
    expect(defaultColumnWidth(start.left, 1100)).toBe(280);
    expect(columnWidth(start, "left", 1440, 1440)).toBe(280);
    expect(columnWidth(setColumnWidth(start, "left", 480), "left", 800, 800)).toBe(360);
  });

  it("shows a tab and changes nothing for a panel that is not a tab", () => {
    const tabbed = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    expect(setActiveTab(tabbed, "browser").left[0]!.active).toBe("browser");
    expect(setActiveTab(start, "palette")).toBe(start);
    expect(setActiveTab(tabbed, "palette")).toBe(tabbed);
  });

  it("moves and resizes only a floating panel", () => {
    const floating = placePanel(start, "browser", { kind: "float", rect });
    expect(setFloatRect(floating, "browser", { ...rect, w: 333.3 }).floating.browser).toEqual({ ...rect, w: 333 });
    expect(setFloatRect(start, "browser", rect)).toBe(start);
  });
});

describe("panel arrangement: what the window shows", () => {
  it("leaves out the palette while no sketch is open, without changing the arrangement", () => {
    const present = new Set(["browser"] as const);
    const right = placePanel(start, "palette", { kind: "newcol", side: "right" });
    expect(visibleArrangement(right, present).right).toEqual([]);
    const tabbed = placePanel(start, "palette", { kind: "tab", anchor: "browser" });
    expect(visibleArrangement(tabbed, present).left).toEqual([{ tabs: ["browser"], active: "browser" }]);
    const floating = placePanel(start, "palette", { kind: "float", rect });
    expect(visibleArrangement(floating, present).floating).toEqual({});
    expect(tabbed.left[0]!.tabs).toEqual(["browser", "palette"]);
  });
});

describe("panel arrangement: the store", () => {
  function memory(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial).map(([k, v]) => [`halfcube.${k}`, v]));
    const writes: string[] = [];
    const prefs = createPreferences(() => ({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => {
        writes.push(k);
        data.set(k, v);
      },
      removeItem: (k) => void data.delete(k),
    }));
    return { data, writes, prefs };
  }

  it("reads a stored arrangement, and starts with the default for one it cannot read", () => {
    const stored = placePanel(start, "palette", { kind: "after", anchor: "browser" });
    expect(createPanelLayoutStore(memory({ [panelLayoutPreferenceKey]: formatPanelLayout(stored) }).prefs).getState()).toEqual(stored);
    expect(createPanelLayoutStore(memory({ [panelLayoutPreferenceKey]: '{"v":1,"left":"x"}' }).prefs).getState()).toEqual(start);
  });

  it("stores a change at once, a gesture only when it is committed, and nothing that did not change", () => {
    const m = memory();
    const store = createPanelLayoutStore(m.prefs);
    let calls = 0;
    store.subscribe(() => calls++);
    store.update((l) => setColumnWidth(l, "left", 300), { persist: false });
    expect(calls).toBe(1);
    expect(m.writes).toEqual([]);
    store.update((l) => setColumnWidth(l, "left", 320), { persist: false });
    store.commit();
    expect(m.writes).toEqual([`halfcube.${panelLayoutPreferenceKey}`]);
    expect(parsePanelLayout(m.data.get(`halfcube.${panelLayoutPreferenceKey}`))?.widths.left).toBe(320);
    store.commit();
    store.update((l) => setActiveTab(l, "palette"));
    expect(m.writes.length).toBe(1);
  });

  it("resets to the default and removes the stored value", () => {
    const m = memory();
    const store = createPanelLayoutStore(m.prefs);
    store.update((l) => placePanel(l, "browser", { kind: "newcol", side: "right" }));
    expect(m.data.has(`halfcube.${panelLayoutPreferenceKey}`)).toBe(true);
    store.reset();
    expect(store.getState()).toEqual(start);
    expect(m.data.has(`halfcube.${panelLayoutPreferenceKey}`)).toBe(false);
  });
});
