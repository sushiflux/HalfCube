// The movable panels (roadmap 1.3, Konzept E66, mockup "Bereiche" variant 4 "Mischung"): the browser tree and the sketch palette are pulled
// out by their header and float; dragged near an edge or over a group, the compass and the ghost rectangle with its size show where they land
// (at each edge, above, below and as a tab); the keyboard way through "Andocken an …"; the divider of a side column; the arrangement survives
// a restart of the program; "Anordnung zurücksetzen" in the settings dialog; and the contrast of the preview in light and dark, in two themes.
// The default arrangement looks as before (the browser on the left at 252/280 px, the palette under the axis navigator).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { launchElectron } from "../support/electron-app.ts";
import { readSetting, settingsFileOf } from "../support/settings.ts";

async function openMain(app: AppUnderTest, search = "lang=en", settings: Record<string, string> = {}): Promise<Page> {
  const { page } = app;
  await app.open(`?screen=main&${search}`, settings);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  return page;
}

async function openSketch(page: Page): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("sketch-palette")).toBeVisible();
}

const box = async (locator: Locator) => (await locator.boundingBox())!;

/** Presses on a panel's header and moves the pointer to (x, y) in steps, holding it there (the preview is shown). */
async function dragTo(page: Page, handle: Locator, x: number, y: number): Promise<void> {
  const b = await box(handle);
  await page.mouse.move(b.x + 40, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 52, b.y + b.height / 2 + 6, { steps: 3 });
  await page.mouse.move(x, y, { steps: 12 });
  await expect(page.getByTestId("dock-overlay")).toBeVisible();
}

const layoutOf = (app: AppUnderTest) => JSON.parse(app.settings.read("panels.layout") ?? "null") as { left: { tabs: string[] }[]; right: { tabs: string[] }[]; widths: { left: number | null; right: number | null }; floating: Record<string, unknown> } | null;

test("the default arrangement is the old one; the browser floats when it is pulled out and docks again by a double-click", async ({ app }) => {
  const page = await openMain(app);
  const column = page.getByTestId("dock-column-left");
  const tree = page.getByTestId("browser-tree");
  await expect(column).toBeVisible();
  expect((await box(column)).width).toBeCloseTo(280, 0);
  expect((await box(page.getByTestId("panel-head-browser"))).height).toBeCloseTo(38, 0);
  await expect(page.getByTestId("dock-column-right")).toHaveCount(0);
  const view = await box(page.getByTestId("viewport"));
  expect(view.x).toBeCloseTo(280, 0);

  // Pulled into the middle of the view: the outline shows where it floats, the source stays where it is, dimmed, and nothing else moves.
  await dragTo(page, page.getByTestId("panel-handle-browser"), 760, 360);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "float");
  await expect(page.getByTestId("dock-float-outline")).toBeVisible();
  await expect(page.getByTestId("dock-drag-copy")).toContainText("Browser");
  // Only a symbol at the free right edge: the left edge has the browser's own column, its own single group has no cross.
  await expect(page.getByTestId("dock-arm-right")).toBeVisible();
  await expect(page.locator("[data-testid^='dock-arm-']")).toHaveCount(1);
  expect((await box(page.getByTestId("viewport"))).x).toBeCloseTo(view.x, 0);
  await page.mouse.up();

  const float = page.getByTestId("panel-float-browser");
  await expect(float).toBeVisible();
  await expect(float.getByTestId("browser-tree")).toBeVisible();
  await expect(column).toHaveCount(0);
  await expect(page.getByTestId("panel-pin-browser")).toBeVisible();
  // The view takes the freed width; the floating browser lies over it, inside the work area.
  expect((await box(page.getByTestId("viewport"))).x).toBeCloseTo(0, 0);
  const f = await box(float);
  const area = await box(page.getByTestId("work-area"));
  expect(f.x).toBeGreaterThanOrEqual(area.x);
  expect(f.x + f.width).toBeLessThanOrEqual(area.x + area.width + 0.5);
  await expect.poll(() => layoutOf(app)?.floating).toHaveProperty("browser");

  // The tree still works while it floats: a click selects a row.
  await tree.getByTestId("tree-row-origin").click();
  await expect(float.getByTestId("tree-row-origin")).toHaveAttribute("aria-selected", "true");

  // Resize at the corner, then the double-click on the header docks it on the left again.
  const corner = await box(page.getByTestId("panel-resize-se-browser"));
  await page.mouse.move(corner.x + 8, corner.y + 8);
  await page.mouse.down();
  await page.mouse.move(corner.x + 48, corner.y + 38, { steps: 5 });
  await page.mouse.up();
  const resized = await box(float);
  expect(resized.width).toBeCloseTo(f.width + 40, 0);
  expect(resized.height).toBeCloseTo(f.height + 30, 0);

  await page.getByTestId("panel-handle-browser").dblclick();
  await expect(column).toBeVisible();
  await expect(float).toHaveCount(0);
  expect((await box(page.getByTestId("viewport"))).x).toBeCloseTo(280, 0);
  // Floating again comes back at the size it had.
  await page.getByTestId("panel-handle-browser").dblclick();
  await expect(float).toBeVisible();
  expect((await box(float)).width).toBeCloseTo(resized.width, 0);
  await page.getByTestId("panel-pin-browser").click();
  await expect(column).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("docking through the preview: the right and the left edge, above, below and as a tab of the browser; Esc cancels", async ({ app }) => {
  const page = await openMain(app);
  const area = await box(page.getByTestId("work-area"));
  const midY = area.y + area.height / 2;

  // The browser to the right edge: the band, the lit symbol and the ghost rectangle with its size.
  await dragTo(page, page.getByTestId("panel-handle-browser"), area.x + area.width - 30, midY);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "newcol");
  await expect(page.getByTestId("dock-band-right")).toBeVisible();
  await expect(page.getByTestId("dock-arm-right")).toHaveAttribute("data-hot", "");
  await expect(page.getByTestId("dock-preview-label")).toHaveText(`Dock right · 280 × ${Math.round(area.height)} px`);
  const ghost = await box(page.getByTestId("dock-preview"));
  expect(ghost.x + ghost.width).toBeCloseTo(area.x + area.width, 0);
  expect(ghost.width).toBeCloseTo(280, 0);
  await page.mouse.up();
  await expect(page.getByTestId("dock-column-right").getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("dock-column-left")).toHaveCount(0);
  const docked = await box(page.getByTestId("dock-column-right"));
  expect(docked.width).toBeCloseTo(280, 0);
  expect(docked.x + docked.width).toBeCloseTo(area.x + area.width, 0);

  // ... and back to the left edge.
  await dragTo(page, page.getByTestId("panel-handle-browser"), area.x + 20, midY);
  await expect(page.getByTestId("dock-band-left")).toBeVisible();
  await expect(page.getByTestId("dock-preview-label")).toHaveText(/^Dock left · 280 × \d+ px$/);
  await page.mouse.up();
  await expect(page.getByTestId("dock-column-left").getByTestId("browser-tree")).toBeVisible();

  // The palette (a sketch is open) from its home place under the axis navigator: below the browser (lower quarter of its group).
  await openSketch(page);
  await expect(page.getByTestId("sketch-column")).toHaveAttribute("data-placement", "home");
  const tree = await box(page.getByTestId("dock-column-left"));
  await dragTo(page, page.getByTestId("panel-handle-palette"), tree.x + tree.width / 2, tree.y + tree.height * 0.9);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "after");
  await expect(page.getByTestId("dock-arm-bottom-browser")).toHaveAttribute("data-hot", "");
  await expect(page.getByTestId("dock-preview-label")).toHaveText(/^Dock below “Browser” · 280 × \d+ px$/);
  // Nothing moves before the release; the palette stays where it is, dimmed.
  await expect(page.getByTestId("sketch-column")).toHaveAttribute("data-placement", "home");
  await page.mouse.up();
  await expect(page.getByTestId("dock-group-left-1").getByTestId("sketch-palette")).toBeVisible();
  await expect(page.getByTestId("dock-group-left-0").getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("sketch-column")).toHaveAttribute("data-placement", "panel");
  await expect(page.getByTestId("sketch-palette-name")).toHaveText("Sketch1");
  await expect.poll(() => layoutOf(app)?.left.map((g) => g.tabs)).toEqual([["browser"], ["palette"]]);

  // Above the browser (upper quarter of the browser's group, now the upper half of the column).
  const top = await box(page.getByTestId("dock-group-left-0"));
  await dragTo(page, page.getByTestId("panel-handle-palette"), top.x + top.width / 2, top.y + 60);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "before");
  await expect(page.getByTestId("dock-arm-top-browser")).toHaveAttribute("data-hot", "");
  await page.mouse.up();
  await expect(page.getByTestId("dock-group-left-0").getByTestId("sketch-palette")).toBeVisible();

  // As a tab of the browser (the middle of its group): one group with a tab row, the palette's tab shown.
  const lower = await box(page.getByTestId("dock-group-left-1"));
  await dragTo(page, page.getByTestId("panel-handle-palette"), lower.x + lower.width / 2, lower.y + lower.height / 2);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "tab");
  await expect(page.getByTestId("dock-preview-label")).toHaveText(/^Dock as a tab of “Browser” · 280 × \d+ px$/);
  await page.mouse.up();
  await expect(page.getByTestId("dock-group-left-1")).toHaveCount(0);
  await expect(page.getByTestId("panel-tab-palette")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("sketch-palette")).toBeVisible();
  await page.getByTestId("panel-tab-browser").click();
  await expect(page.getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);

  // The palette's tab is pulled out to the right edge: a column of its own.
  await dragTo(page, page.getByTestId("panel-tab-palette"), area.x + area.width - 20, midY);
  await expect(page.getByTestId("dock-arm-right")).toHaveAttribute("data-hot", "");
  await page.mouse.up();
  await expect(page.getByTestId("dock-column-right").getByTestId("sketch-palette")).toBeVisible();
  await expect(page.getByTestId("panel-tab-browser")).toHaveCount(0);

  // Esc during a drag: nothing changes.
  const before = app.settings.read("panels.layout");
  await dragTo(page, page.getByTestId("panel-handle-palette"), 700, 400);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dock-overlay")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByTestId("dock-column-right").getByTestId("sketch-palette")).toBeVisible();
  expect(app.settings.read("panels.layout")).toBe(before);

  // Finishing the sketch takes the palette's column away; the next sketch brings it back at the same place.
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("dock-column-right")).toHaveCount(0);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xz").click();
  await expect(page.getByTestId("dock-column-right").getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  // Its finish button works where it is docked.
  await page.getByTestId("finish-sketch-palette").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("the keyboard way: the header opens \"Dock at …\", the arrows choose a place, the focus stays on the moved panel's header", async ({ app }) => {
  const page = await openMain(app);
  const handle = page.getByTestId("panel-handle-browser");
  await handle.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByTestId("panel-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAccessibleName("Dock Browser at …");
  // The place it has now is ticked and has the focus; the browser has no home place.
  await expect(page.getByTestId("panel-menu-left")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("panel-menu-left")).toBeFocused();
  await expect(page.getByTestId("panel-menu-home")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("panel-menu-right")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId("dock-column-right").getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("panel-handle-browser")).toBeFocused();

  // Shift+F10 on the palette's header: below the browser, then back to its home place through the menu key.
  await openSketch(page);
  await page.getByTestId("panel-handle-palette").focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByTestId("panel-menu-home")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("panel-menu-below-browser").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("dock-group-right-1").getByTestId("sketch-palette")).toBeVisible();
  await expect(page.getByTestId("panel-handle-palette")).toBeFocused();
  await page.keyboard.press("ContextMenu");
  await expect(page.getByTestId("panel-menu-below-browser")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("panel-menu-home").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sketch-column")).toHaveAttribute("data-placement", "home");
  await expect(page.getByTestId("panel-handle-palette")).toBeFocused();
  // Esc closes the menu without a change and gives the focus back.
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("panel-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("panel-menu")).toHaveCount(0);
  await expect(page.getByTestId("panel-handle-palette")).toBeFocused();
  // The right button opens the same menu at the pointer.
  await page.getByTestId("panel-handle-browser").click({ button: "right" });
  await expect(page.getByTestId("panel-menu-float")).toBeVisible();
  await page.keyboard.press("Escape");
  expect(app.errors).toEqual([]);
});

test("the divider sets the width of a side column with the pointer and the keys, within its limits, and is stored", async ({ app }) => {
  const page = await openMain(app);
  const column = page.getByTestId("dock-column-left");
  const divider = page.getByTestId("dock-divider-left");
  await expect(divider).toHaveAttribute("aria-valuenow", "280");
  const d = await box(divider);
  await page.mouse.move(d.x + d.width / 2, d.y + 300);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2 + 60, d.y + 300, { steps: 6 });
  // Live while dragging, stored on release.
  expect((await box(column)).width).toBeCloseTo(340, 0);
  expect(layoutOf(app)?.widths.left ?? null).toBeNull();
  await page.mouse.up();
  await expect.poll(() => layoutOf(app)?.widths.left).toBe(340);
  expect((await box(page.getByTestId("viewport"))).x).toBeCloseTo(340, 0);

  await divider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(divider).toHaveAttribute("aria-valuenow", "348");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(divider).toHaveAttribute("aria-valuenow", "316");
  await page.keyboard.press("End");
  await expect(divider).toHaveAttribute("aria-valuenow", "480");
  await page.keyboard.press("Home");
  await expect(divider).toHaveAttribute("aria-valuenow", "220");
  expect((await box(column)).width).toBeCloseTo(220, 0);
  await page.keyboard.press("ArrowLeft");
  await expect(divider).toHaveAttribute("aria-valuenow", "220");
  // A double-click gives back the default width.
  await divider.dblclick();
  await expect(divider).toHaveAttribute("aria-valuenow", "280");
  await expect.poll(() => layoutOf(app)?.widths.left ?? null).toBeNull();
  expect(app.errors).toEqual([]);
});

test("\"Reset arrangement\" in the settings dialog brings every panel to its default place and is off while they are there", async ({ app }) => {
  const page = await openMain(app);
  await page.getByTestId("settings-button").click();
  const reset = page.getByTestId("panel-layout-reset");
  await expect(reset).toBeVisible();
  await expect(reset).toBeDisabled();
  await expect(page.getByTestId("panel-layout-state")).toHaveAttribute("data-default", "");
  const row = await box(page.getByTestId("setting-panel-layout"));
  await page.keyboard.press("Escape");

  await page.getByTestId("panel-handle-browser").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("panel-menu-right").click();
  await expect(page.getByTestId("dock-column-right")).toBeVisible();
  await expect.poll(() => layoutOf(app)?.right.length).toBe(1);

  await page.getByTestId("settings-button").click();
  await expect(reset).toBeEnabled();
  await expect(page.getByTestId("panel-layout-state")).not.toHaveAttribute("data-default", "");
  // The row keeps its height whichever line it shows.
  expect((await box(page.getByTestId("setting-panel-layout"))).height).toBeCloseTo(row.height, 0);
  await reset.click();
  await expect(reset).toBeDisabled();
  await expect(page.getByTestId("dock-column-left").getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("dock-column-right")).toHaveCount(0);
  // The stored value is gone (the defaults count again); the dialog stays open.
  await expect.poll(() => app.settings.read("panels.layout")).toBeNull();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  // In German.
  await page.keyboard.press("Escape");
  await openMain(app, "lang=de");
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("setting-panel-layout")).toContainText("Anordnung der Bereiche");
  await expect(reset).toHaveText("Anordnung zurücksetzen");
  expect(app.errors).toEqual([]);
});

test.describe("the arrangement over a restart", () => {
  test.describe.configure({ timeout: 180_000 });
  let folder: string;
  test.beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "halfcube-e2e-panels-"));
  });
  test.afterEach(() => {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("the browser on the right at its width and the palette floating come back after a restart of the program", async () => {
    const first = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    const file = settingsFileOf(first.userData);
    try {
      const page = first.page;
      await page.goto("app://halfcube/index.html?screen=main&lang=en");
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.getByTestId("panel-handle-browser").focus();
      await page.keyboard.press("Enter");
      await page.getByTestId("panel-menu-right").click();
      // The header takes the focus back after the menu (next frame); only then the divider.
      await expect(page.getByTestId("panel-handle-browser")).toBeFocused();
      await page.getByTestId("dock-divider-right").focus();
      await page.keyboard.press("Shift+ArrowLeft");
      await expect(page.getByTestId("dock-divider-right")).toHaveAttribute("aria-valuenow", "312");
      await openSketch(page);
      await page.getByTestId("panel-handle-palette").focus();
      await page.keyboard.press("Enter");
      await page.getByTestId("panel-menu-float").click();
      await expect(page.getByTestId("panel-float-palette")).toBeVisible();
      await expect.poll(() => JSON.parse(readSetting(file, "panels.layout") ?? "{}") as Record<string, unknown>).toMatchObject({ right: [{ tabs: ["browser"] }], widths: { right: 312 }, floating: { palette: {} } });
      expect(first.errors).toEqual([]);
    } finally {
      await first.close();
    }

    const second = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    try {
      const page = second.page;
      await page.goto("app://halfcube/index.html?screen=main&lang=en");
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await expect(page.getByTestId("dock-column-right").getByTestId("browser-tree")).toBeVisible();
      expect((await box(page.getByTestId("dock-column-right"))).width).toBeCloseTo(312, 0);
      await expect(page.getByTestId("dock-column-left")).toHaveCount(0);
      await openSketch(page);
      await expect(page.getByTestId("panel-float-palette").getByTestId("sketch-palette")).toBeVisible();
      expect(second.errors).toEqual([]);
    } finally {
      await second.close();
    }
  });
});

// ---- contrast of the drop preview ----------------------------------------------------------------------------------------------

interface Pair {
  name: string;
  ratio: number;
  need: number;
}

/**
 * The colours of the preview as they are painted: each foreground (a border or text colour) over the background it really lies on, composited
 * in the page. The ghost rectangle lies over the browser (its surface): its fill is composited over that surface first.
 */
function readPreviewPairs(page: Page, high: boolean): Promise<Pair[]> {
  return page.evaluate((high): Pair[] => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    const lum = (c: Rgba) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: Rgba, b: Rgba) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const el = (id: string) => {
      const found = document.querySelector(`[data-testid='${id}']`);
      if (!found) throw new Error(`contrast target missing: ${id}`);
      return getComputedStyle(found);
    };
    const tree = parse(el("browser-tree").backgroundColor);
    const view = parse(getComputedStyle(document.documentElement).getPropertyValue("--c-viewport"));
    const ghost = el("dock-preview");
    const ghostOnTree = over(parse(ghost.backgroundColor), tree);
    const ghostOnView = over(parse(ghost.backgroundColor), view);
    const label = el("dock-preview-label");
    const hot = el("dock-arm-bottom-browser");
    const pale = el("dock-arm-top-browser");
    const ui = high ? 4.5 : 3;
    const text = high ? 7 : 4.5;
    return [
      { name: "ghost frame on its tint over the browser", ratio: ratio(parse(ghost.borderTopColor), ghostOnTree), need: ui },
      { name: "ghost frame on its tint over the view", ratio: ratio(parse(ghost.borderTopColor), ghostOnView), need: ui },
      { name: "size label text", ratio: ratio(parse(label.color), parse(label.backgroundColor)), need: text },
      { name: "size label frame", ratio: ratio(parse(label.borderTopColor), parse(label.backgroundColor)), need: ui },
      { name: "lit compass symbol frame", ratio: ratio(parse(hot.borderTopColor), parse(hot.backgroundColor)), need: ui },
      { name: "pale compass symbol (its own fade included)", ratio: ratio(over([...parse(pale.color).slice(0, 3), Number(pale.opacity)] as Rgba, parse(pale.backgroundColor)), parse(pale.backgroundColor)), need: 1 },
      { name: "compass symbol over the view", ratio: ratio(parse(pale.backgroundColor), view), need: 1 },
    ].map((p) => ({ ...p, ratio: Math.round(p.ratio * 100) / 100 }));
  }, high);
}

for (const theme of ["praezision", "kontrast"] as const) {
  for (const mode of ["light", "dark"] as const) {
    test(`the drop preview reads in ${theme} ${mode}`, async ({ app }) => {
      const page = await openMain(app, "lang=en", { "theme.key": theme, "theme.mode": mode });
      await openSketch(page);
      const tree = await box(page.getByTestId("dock-column-left"));
      await dragTo(page, page.getByTestId("panel-handle-palette"), tree.x + tree.width / 2, tree.y + tree.height * 0.9);
      await expect(page.getByTestId("dock-arm-bottom-browser")).toHaveAttribute("data-hot", "");
      const pairs = await readPreviewPairs(page, theme === "kontrast");
      test.info().annotations.push({ type: "contrast", description: pairs.map((p) => `${p.name} ${p.ratio}`).join("; ") });
      await page.screenshot({ path: test.info().outputPath(`preview-${theme}-${mode}.png`) });
      await page.mouse.up();
      expect(pairs.filter((p) => p.ratio < p.need)).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
