// Panels in their own windows (roadmap 1.3, stage 2; Konzept E66): the browser dragged out of the program window gets a window of its own
// where it was dropped, with the hint at the edge while dragging; it is docked back by dragging its header over the main window (the usual
// preview), through "Andocken an …" opened in that window, or by closing the window (last dock place; the palette from its home place goes
// home). The window follows the theme and the language live, takes no focus and has the main window as its owner. Its place and monitor
// survive a restart; a stored monitor that is gone puts the window on the fallback monitor inside its work area. "Anordnung zurücksetzen"
// closes the windows.
//
// Every window of these tests opens without focus on the monitor of the main window (the secondary one in the suite).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElectronApplication, Locator, Page } from "@playwright/test";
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

interface WindowFacts {
  bounds: { x: number; y: number; width: number; height: number };
  display: number;
  focusable: boolean;
  visible: boolean;
  ownedByMain: boolean;
  title: string;
}

/** The panel windows (the windows whose parent is the main window) and the main window's monitor, content and work area. */
function windowsOf(electron: ElectronApplication) {
  return electron.evaluate(({ BrowserWindow, screen }) => {
    const all = BrowserWindow.getAllWindows();
    const main = all.find((w) => w.getParentWindow() === null)!;
    const display = screen.getDisplayMatching(main.getBounds());
    const panels: WindowFacts[] = all
      .filter((w) => w.getParentWindow() !== null)
      .map((w) => ({ bounds: w.getBounds(), display: screen.getDisplayMatching(w.getBounds()).id, focusable: w.isFocusable(), visible: w.isVisible(), ownedByMain: w.getParentWindow() === main, title: w.getTitle() }));
    return { panels, main: { display: display.id, workArea: display.workArea, content: main.getContentBounds(), focusable: main.isFocusable() } };
  });
}

/** Waits for the panel window the page opens next and answers its page. */
async function nextPanelWindow(electron: ElectronApplication, open: () => Promise<void>): Promise<Page> {
  const coming = electron.waitForEvent("window", { timeout: 30_000 });
  await open();
  const popup = await coming;
  await popup.waitForLoadState("domcontentloaded");
  return popup;
}

const layoutOf = (read: () => string | null) => JSON.parse(read() ?? "null") as { left: { tabs: string[] }[]; right: { tabs: string[] }[]; windows?: Record<string, { x: number; y: number; w: number; h: number; display?: string }> } | null;

/** The inside of `inner` lies within `outer` (screen pixels). */
const inside = (inner: { x: number; y: number; width: number; height: number }, outer: { x: number; y: number; width: number; height: number }) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/**
 * A drag of a panel's header inside a panel window, made of pointer events with explicit screen coordinates (a pointer that leaves a window
 * cannot be driven through the DevTools protocol, which sends input to one page only). The press waits a moment, so the page has asked where
 * the main window is.
 */
async function dragInWindow(popup: Page, handleTestId: string, points: { x: number; y: number }[], release: boolean): Promise<void> {
  const send = (type: string, p: { x: number; y: number }, buttons: number) =>
    popup.evaluate(
      ({ id, type, p, buttons }) => {
        const el = document.querySelector(`[data-testid='${id}']`);
        if (!el) throw new Error(`missing ${id}`);
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: "mouse", isPrimary: true, button: 0, buttons, clientX: p.x - window.screenX, clientY: p.y - window.screenY, screenX: p.x, screenY: p.y }));
      },
      { id: handleTestId, type, p, buttons },
    );
  const [first, ...rest] = points;
  await send("pointerdown", first!, 1);
  await popup.waitForTimeout(150);
  for (const p of rest) await send("pointermove", p, 1);
  if (release) await send("pointerup", rest[rest.length - 1] ?? first!, 0);
}

test("the browser dragged out of the program window gets its own window; its menu there and a drag back dock it again", async ({ app }) => {
  const page = await openMain(app);
  const handle = await box(page.getByTestId("panel-handle-browser"));
  const y = handle.y + handle.height / 2;

  // Out over the left edge of the program window: the hint at that edge says what happens, nothing is docked or floats.
  await page.mouse.move(handle.x + 40, y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 56, y + 6, { steps: 3 });
  await page.mouse.move(-60, y + 120, { steps: 8 });
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "window");
  const hint = page.getByTestId("dock-window-hint");
  await expect(hint).toHaveAttribute("data-edge", "left");
  await expect(hint).toHaveText("Own window · 300 × 420 px");
  await expect(page.getByTestId("dock-drag-copy")).toHaveCount(0);
  await expect(page.getByTestId("dock-column-left")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("drag-out-hint.png") });

  const popup = await nextPanelWindow(app.electron, () => page.mouse.up());
  await expect(popup.getByTestId("panel-window-browser").getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("dock-column-left")).toHaveCount(0);
  await expect(page.getByTestId("browser-tree")).toHaveCount(0);
  expect((await box(page.getByTestId("viewport"))).x).toBeCloseTo(0, 0);
  // Owned by the main window, shown, never focusable in the background mode, on the main window's monitor, inside its work area.
  const facts = await windowsOf(app.electron);
  expect(facts.panels).toHaveLength(1);
  const [w] = facts.panels;
  expect(w).toMatchObject({ focusable: false, visible: true, ownedByMain: true, title: "Browser – HalfCube" });
  expect(w!.display).toBe(facts.main.display);
  expect(inside(w!.bounds, facts.main.workArea)).toBe(true);
  // Stored with its monitor once the program reported where it opened.
  await expect.poll(() => layoutOf(() => app.settings.read("panels.layout"))?.windows?.browser?.display).toBe(String(facts.main.display));
  await popup.screenshot({ path: test.info().outputPath("browser-window.png") });

  // The tree works in its window: a click selects a row.
  await popup.getByTestId("tree-row-origin").click();
  await expect(popup.getByTestId("tree-row-origin")).toHaveAttribute("aria-selected", "true");

  // The keyboard way in the window: "Dock at …" opens there (not in the main window), "Own window" is ticked; "Left" docks it again.
  await popup.getByTestId("panel-handle-browser").focus();
  await popup.keyboard.press("Enter");
  await expect(popup.getByTestId("panel-menu")).toBeVisible();
  await expect(page.getByTestId("panel-menu")).toHaveCount(0);
  await expect(popup.getByTestId("panel-menu-window")).toHaveAttribute("aria-checked", "true");
  const closed = popup.waitForEvent("close");
  await popup.getByTestId("panel-menu-left").click();
  await closed;
  await expect(page.getByTestId("dock-column-left").getByTestId("browser-tree")).toBeVisible();
  // The header takes the focus back in the main window.
  await expect(page.getByTestId("panel-handle-browser")).toBeFocused();
  expect((await windowsOf(app.electron)).panels).toHaveLength(0);

  // Into a window again through the menu in the main window: it opens where it was last time.
  await page.getByTestId("panel-handle-browser").focus();
  await page.keyboard.press("Enter");
  const again = await nextPanelWindow(app.electron, () => page.getByTestId("panel-menu-window").click());
  await expect(again.getByTestId("panel-window-browser")).toBeVisible();
  const last = (await windowsOf(app.electron)).panels[0]!;
  expect(Math.abs(last.bounds.x - w!.bounds.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(last.bounds.y - w!.bounds.y)).toBeLessThanOrEqual(2);

  // Dragged back by its header over the right edge of the main window: the usual preview in the main window, then docked there.
  const content = (await windowsOf(app.electron)).main.content;
  const area = await box(page.getByTestId("work-area"));
  const target = { x: content.x + area.x + area.width - 30, y: content.y + area.y + area.height / 2 };
  const start = { x: last.bounds.x + 60, y: last.bounds.y + 50 };
  await dragInWindow(again, "panel-handle-browser", [start, { x: start.x + 20, y: start.y + 10 }, { x: (start.x + target.x) / 2, y: target.y }, target], false);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "newcol");
  await expect(page.getByTestId("dock-band-right")).toBeVisible();
  await expect(page.getByTestId("dock-preview-label")).toHaveText(/^Dock right · 280 × \d+ px$/);
  await page.screenshot({ path: test.info().outputPath("drag-back-preview.png") });
  const gone = again.waitForEvent("close");
  await dragInWindow(again, "panel-handle-browser", [target, target], true);
  await gone;
  await expect(page.getByTestId("dock-column-right").getByTestId("browser-tree")).toBeVisible();
  await expect(page.getByTestId("dock-overlay")).toHaveCount(0);
  await expect.poll(() => layoutOf(() => app.settings.read("panels.layout"))?.windows).toEqual({});
  expect(app.errors).toEqual([]);
});

test("the palette in its own window follows theme, light or dark and language live; closing the window brings it home", async ({ app }) => {
  const page = await openMain(app, "lang=de");
  await openSketch(page);
  await page.getByTestId("panel-handle-palette").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("panel-menu-window")).toHaveText(/Eigenes Fenster/);
  const popup = await nextPanelWindow(app.electron, () => page.getByTestId("panel-menu-window").click());
  const palette = popup.getByTestId("panel-window-palette");
  await expect(palette.getByTestId("sketch-palette")).toBeVisible();
  await expect(page.getByTestId("sketch-column")).toHaveCount(0);
  await expect.poll(() => popup.title()).toBe("Skizzen-Palette – HalfCube");
  await expect(palette.getByTestId("finish-sketch-palette")).toContainText("Skizze beenden");

  // Same theme attributes, same surface colour, also after a switch in the settings dialog of the main window.
  const look = (p: Page) => p.evaluate(() => ({ theme: document.documentElement.dataset["theme"], mode: document.documentElement.dataset["mode"], lang: document.documentElement.lang, font: getComputedStyle(document.body).fontFamily }));
  const surface = (p: Page, id: string) => p.evaluate((testId) => getComputedStyle(document.querySelector(`[data-testid='${testId}']`)!).backgroundColor, id);
  expect(await look(popup)).toEqual(await look(page));
  expect((await look(popup)).font).toContain("Geist");
  await page.getByTestId("settings-button").click();
  await page.getByTestId("theme-blaupause").click();
  await page.getByTestId("mode-dark").click();
  await expect.poll(() => look(popup)).toEqual({ ...(await look(page)), theme: "blaupause", mode: "dark" });
  await page.keyboard.press("Escape");
  await expect.poll(() => surface(popup, "panel-window-palette")).toBe(await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--c-surface)";
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }));
  await popup.screenshot({ path: test.info().outputPath("palette-window-blaupause-dark.png") });

  // Closed by its close button (the window's own close): the palette was never docked, so it goes back under the axis navigator.
  const closed = popup.waitForEvent("close");
  await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getParentWindow() !== null)?.close());
  await closed;
  await expect(page.getByTestId("sketch-column")).toHaveAttribute("data-placement", "home");
  await expect.poll(() => layoutOf(() => app.settings.read("panels.layout"))?.windows ?? {}).toEqual({});
  expect(app.errors).toEqual([]);
});

test("a stored monitor that is gone puts the window on the fallback monitor inside its work area; reset closes it", async ({ app }) => {
  const stored = { v: 2, left: [], right: [], widths: { left: null, right: null }, floating: {}, lastDock: {}, lastFloat: {}, windows: { browser: { x: 30000, y: 30000, w: 320, h: 460, display: "999999" } }, lastWindow: {} };
  const coming = app.electron.waitForEvent("window", { timeout: 60_000 });
  const page = await openMain(app, "lang=en", { "panels.layout": JSON.stringify(stored) });
  const popup = await coming;
  await expect(popup.getByTestId("panel-window-browser").getByTestId("browser-tree")).toBeVisible();
  const facts = await windowsOf(app.electron);
  expect(facts.panels).toHaveLength(1);
  const [w] = facts.panels;
  expect(w!.display).toBe(facts.main.display);
  expect(inside(w!.bounds, facts.main.workArea)).toBe(true);
  expect(Math.abs(w!.bounds.width - 320)).toBeLessThanOrEqual(2);
  expect(Math.abs(w!.bounds.height - 460)).toBeLessThanOrEqual(2);
  // The arrangement follows where it really opened.
  await expect.poll(() => layoutOf(() => app.settings.read("panels.layout"))?.windows?.browser).toMatchObject({ x: w!.bounds.x, y: w!.bounds.y, display: String(facts.main.display) });
  await expect(page.getByTestId("dock-column-left")).toHaveCount(0);

  // "Anordnung zurücksetzen" in the settings dialog brings it back into the main window.
  await page.getByTestId("settings-button").click();
  const closed = popup.waitForEvent("close");
  await page.getByTestId("panel-layout-reset").click();
  await closed;
  await expect(page.getByTestId("dock-column-left").getByTestId("browser-tree")).toBeVisible();
  expect((await windowsOf(app.electron)).panels).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("the pin and the double-click on the header in the panel window dock the panel at its last place", async ({ app }) => {
  const page = await openMain(app);
  const toWindow = async () => {
    await page.getByTestId("panel-handle-browser").focus();
    await page.keyboard.press("Enter");
    return nextPanelWindow(app.electron, () => page.getByTestId("panel-menu-window").click());
  };
  let popup = await toWindow();
  let closed = popup.waitForEvent("close");
  await popup.getByTestId("panel-pin-browser").click();
  await closed;
  await expect(page.getByTestId("dock-column-left").getByTestId("browser-tree")).toBeVisible();

  popup = await toWindow();
  closed = popup.waitForEvent("close");
  await popup.getByTestId("panel-handle-browser").dblclick();
  await closed;
  await expect(page.getByTestId("dock-column-left").getByTestId("browser-tree")).toBeVisible();
  expect((await windowsOf(app.electron)).panels).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test.describe("a panel window over a restart", () => {
  test.describe.configure({ timeout: 180_000 });
  let folder: string;
  test.beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "halfcube-e2e-panel-window-"));
  });
  test.afterEach(() => {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("the browser's window opens again at its place and on its monitor after the program was closed", async () => {
    let placed: { x: number; y: number; width: number; height: number } | undefined;
    let display = 0;
    const first = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    const file = settingsFileOf(first.userData);
    try {
      const page = first.page;
      await page.goto("app://halfcube/index.html?screen=main&lang=en");
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.getByTestId("panel-handle-browser").focus();
      await page.keyboard.press("Enter");
      await nextPanelWindow(first.app, () => page.getByTestId("panel-menu-window").click());
      // Moved and resized by the user (here: by the program's own window call) to a place inside the work area of the main window's monitor.
      const facts = await windowsOf(first.app);
      const wa = facts.main.workArea;
      placed = { x: wa.x + 40, y: wa.y + 60, width: 340, height: 500 };
      display = facts.main.display;
      await first.app.evaluate(({ BrowserWindow }, rect) => BrowserWindow.getAllWindows().find((w) => w.getParentWindow() !== null)!.setBounds(rect), placed);
      await expect.poll(() => layoutOf(() => readSetting(file, "panels.layout"))?.windows?.browser).toEqual({ x: placed.x, y: placed.y, w: placed.width, h: placed.height, display: String(display) });
      expect(first.errors).toEqual([]);
    } finally {
      // Closing the program closes the window without docking the panel.
      await first.close();
    }
    expect(layoutOf(() => readSetting(settingsFileOf(folder), "panels.layout"))?.windows?.browser).toMatchObject({ x: placed.x, y: placed.y });

    const second = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    try {
      const page = second.page;
      const popup = await nextPanelWindow(second.app, () => page.goto("app://halfcube/index.html?screen=main&lang=en").then(() => undefined));
      await expect(popup.getByTestId("panel-window-browser").getByTestId("browser-tree")).toBeVisible({ timeout: 60_000 });
      const [w] = (await windowsOf(second.app)).panels;
      expect(w!.display).toBe(display);
      expect(Math.abs(w!.bounds.x - placed.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(w!.bounds.y - placed.y)).toBeLessThanOrEqual(2);
      expect(Math.abs(w!.bounds.width - placed.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(w!.bounds.height - placed.height)).toBeLessThanOrEqual(2);
      expect(w!.focusable).toBe(false);
      await expect(page.getByTestId("dock-column-left")).toHaveCount(0);
      expect(second.errors).toEqual([]);
    } finally {
      await second.close();
    }
  });
});
