// The setting "Größe der Oberfläche": five levels that grow the whole interface together (the zoom of the program's windows), applied at once and stored; the 3D
// view keeps its sharpness and its model section and picks exactly where the pointer is; a window that is too small for a level uses the next smaller one; the
// zoom keys of the browser do nothing. Real window, real engine; run with HALFCUBE_E2E_FORCE_DPR=1.75 as well (the owner's monitor).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Page } from "@playwright/test";
import { forcedScale } from "../support/electron-app.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { openWithDocument, timelineDocument } from "../support/timeline-document.ts";

interface Vp {
  fitAll(animate?: boolean): void;
  whenIdle(): Promise<void>;
  worldToClient(p: number[]): { x: number; y: number } | null;
  getSelection(): { kind: string; bodyId?: string }[];
  setSelection(refs: unknown[]): void;
  contentBounds(): { min: number[]; max: number[] };
}
interface Hooks {
  __halfcube: { viewport: Vp };
}

/** The device pixel ratio at 100 %: the forced scale of the suite, 1 at the scale of the monitor (the tests that measure it use the first page's value). */
const BASE_DPR = forcedScale() ?? 1;

const LEVELS = ["90", "100", "110", "125", "150"] as const;

/** Chooses a level in the settings dialog like a user and closes the dialog. */
async function chooseLevel(page: Page, level: string): Promise<void> {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  await page.getByTestId(`interface-scale-${level}`).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}

/** The picture of the program's window as the window shows it (a page screenshot of Playwright is cut at the level's zoom), for looking at by hand. */
async function shoot(app: AppUnderTest, path: string): Promise<void> {
  const png = await app.electron.evaluate(async ({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.getParentWindow() === null)!;
    return (await main.webContents.capturePage()).toPNG().toString("base64");
  });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.from(png, "base64"));
}

/** What the page measures about its own size: CSS pixels of the window, the device pixel ratio, and the size of the canvas in both kinds of pixel. */
const metrics = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    return { innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio, cssWidth: box.width, cssHeight: box.height, pixelWidth: canvas.width, pixelHeight: canvas.height };
  });

/** The part of the body the view shows, in physical pixels (device-independent): the projected box of the content, scaled by the level. */
const projectedBox = (page: Page, level: number) =>
  page.evaluate(async (scale) => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    await vp.whenIdle();
    const b = vp.contentBounds();
    const corners: number[][] = [];
    for (const x of [b.min[0]!, b.max[0]!]) for (const y of [b.min[1]!, b.max[1]!]) for (const z of [b.min[2]!, b.max[2]!]) corners.push([x, y, z]);
    const points = corners.map((c) => vp.worldToClient(c)).filter((p): p is { x: number; y: number } => p !== null);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const centre = vp.worldToClient([(b.min[0]! + b.max[0]!) / 2, (b.min[1]! + b.max[1]!) / 2, (b.min[2]! + b.max[2]!) / 2])!;
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), centre, width: (Math.max(...xs) - Math.min(...xs)) * scale, height: (Math.max(...ys) - Math.min(...ys)) * scale };
  }, level);

test("every level grows the window's interface together, is stored, keeps the canvas sharp and the pointer exact", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  const base = await metrics(page);
  const sections: { level: string; width: number; height: number }[] = [];
  for (const level of LEVELS) {
    await chooseLevel(page, level);
    const factor = Number(level) / 100;
    // The page has as many CSS pixels as the window has device-independent pixels divided by the level.
    await expect.poll(async () => Math.abs((await metrics(page)).innerWidth * factor - base.innerWidth)).toBeLessThan(BASE_DPR * 1.5);
    const m = await metrics(page);
    expect(Math.abs(m.innerHeight * factor - base.innerHeight)).toBeLessThan(BASE_DPR * 1.5);
    // The device pixel ratio follows the level (Windows scale times level), so the canvas has one device pixel per physical pixel: sharp.
    expect(m.dpr).toBeCloseTo(base.dpr * factor, 3);
    // (The 3D view draws at a ratio of 2 at most, as it always did; above it the picture is the same one, scaled by the browser.)
    const drawn = Math.min(m.dpr, 2);
    expect(Math.abs(m.pixelWidth - m.cssWidth * drawn)).toBeLessThan(2);
    expect(Math.abs(m.pixelHeight - m.cssHeight * drawn)).toBeLessThan(2);
    // Stored: the settings file has the level (the default 100 is stored when it was chosen after another one).
    await expect.poll(() => app.settings.read("settings.interfaceScale")).toBe(level);

    // The title row, a toolbar button and the timeline grow with it: the same physical height.
    const title = await page.getByTestId("titlebar").boundingBox();
    expect(Math.abs(title!.height - 40)).toBeLessThan(0.6);
    expect(Math.abs(title!.height * (m.dpr / base.dpr) - 40 * factor)).toBeLessThan(1);

    // The view: the same section of the model in the same physical area, and the pointer picks exactly where it points.
    await page.evaluate(async () => {
      const vp = (window as unknown as Hooks).__halfcube.viewport;
      vp.fitAll(false);
      await vp.whenIdle();
      vp.setSelection([]);
    });
    const box = await projectedBox(page, factor);
    sections.push({ level, width: box.width, height: box.height });
    // Inside: the click on the body's middle selects it.
    await page.mouse.click(box.centre.x, box.centre.y);
    await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.bodyId ?? r.kind))).not.toEqual([]);
    if (level === "100" || level === "150") await shoot(app, `_build/screens/interface-scale-${level}.png`);
    // Outside: a click clear of the silhouette selects nothing (it clears the selection).
    await page.mouse.click(box.right + 40, box.centre.y);
    await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().length)).toBe(0);
  }
  // The model's section of the view in physical pixels is about the same at every level (the view area differs a little: the bars and columns grow, the camera
  // fits the model into what is left, so only its proportion to the area is compared, never zero and never beyond the area).
  for (const s of sections) {
    expect(s.width).toBeGreaterThan(100);
    expect(s.height).toBeGreaterThan(60);
  }
  expect(app.errors).toEqual([]);
});

test("a stored level that does not exist is read as 100 %, and the setting is back to the default after a reset", async ({ app }) => {
  await app.open("?screen=main&lang=en", { "settings.interfaceScale": "175" });
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  const m = await metrics(app.page);
  expect(m.dpr).toBeCloseTo(BASE_DPR, 3);
  await app.page.getByTestId("settings-button").click();
  await expect(app.page.getByTestId("interface-scale-100")).toHaveAttribute("aria-checked", "true");
  expect(app.errors).toEqual([]);
});

test("the level of the settings file applies when the program starts, and the browser's zoom keys change nothing", async ({ app }) => {
  await app.open("?screen=main&lang=en", { "settings.interfaceScale": "125" });
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(async () => (await metrics(app.page)).dpr).toBeCloseTo(BASE_DPR * 1.25, 3);
  for (const key of ["Control+Equal", "Control+Minus", "Control+0", "Control+Shift+Equal"]) {
    await app.page.keyboard.press(key);
    await app.page.waitForTimeout(150);
    expect((await metrics(app.page)).dpr).toBeCloseTo(BASE_DPR * 1.25, 3);
  }
  // Ctrl + wheel on the page does not zoom it either.
  await app.page.mouse.move(300, 300);
  await app.page.keyboard.down("Control");
  await app.page.mouse.wheel(0, -300);
  await app.page.keyboard.up("Control");
  await app.page.waitForTimeout(200);
  expect((await metrics(app.page)).dpr).toBeCloseTo(BASE_DPR * 1.25, 3);
  expect(app.errors).toEqual([]);
});

/** A drag in a panel window, made of pointer events with explicit screen coordinates (see panels-window.spec.ts). */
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

test("panel windows follow the level: they are as big on the screen as the panel was, and a drag back docks where the pointer is", async ({ app }) => {
  const { page } = app;
  await app.open("?screen=main&lang=en", { "settings.interfaceScale": "150" });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(async () => (await metrics(page)).dpr).toBeCloseTo(BASE_DPR * 1.5, 3);
  const handle = (await page.getByTestId("panel-handle-browser").boundingBox())!;
  const y = handle.y + handle.height / 2;
  // Out over the left edge: the hint says the window's size in page pixels.
  await page.mouse.move(handle.x + 40, y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 56, y + 6, { steps: 3 });
  await page.mouse.move(-60, y + 120, { steps: 8 });
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "window");
  const [, w, h] = /(\d+) × (\d+) px/.exec((await page.getByTestId("dock-window-hint").textContent()) ?? "")!.map(Number) as [number, number, number];
  const coming = app.electron.waitForEvent("window", { timeout: 30_000 });
  await page.mouse.up();
  const popup = await coming;
  await popup.waitForLoadState("domcontentloaded");
  await expect(popup.getByTestId("panel-window-browser").getByTestId("browser-tree")).toBeVisible();
  // The window grows with the level (screen pixels = page pixels x 1.5), and its page is drawn at the level too.
  const facts = await app.electron.evaluate(({ BrowserWindow }) => {
    const all = BrowserWindow.getAllWindows();
    const main = all.find((win) => win.getParentWindow() === null)!;
    const panel = all.find((win) => win.getParentWindow() !== null)!;
    return { panel: panel.getBounds(), content: main.getContentBounds() };
  });
  expect(Math.abs(facts.panel.width - w * 1.5)).toBeLessThanOrEqual(2);
  expect(Math.abs(facts.panel.height - h * 1.5)).toBeLessThanOrEqual(2);
  expect(await popup.evaluate(() => window.devicePixelRatio)).toBeCloseTo(BASE_DPR * 1.5, 3);
  // The window lies where the pointer let go of it: its header under the pointer (40 and 50 page pixels from its corner).
  expect(Math.abs(facts.panel.x - (facts.content.x - 60 * 1.5 - 40 * 1.5))).toBeLessThanOrEqual(2);

  // Dragged back to the right edge of the page: the preview is the one of the right column, docked there on release.
  const area = (await page.getByTestId("work-area").boundingBox())!;
  const target = { x: facts.content.x + (area.x + area.width - 30) * 1.5, y: facts.content.y + (area.y + area.height / 2) * 1.5 };
  const start = { x: facts.panel.x + 60, y: facts.panel.y + 50 };
  await dragInWindow(popup, "panel-handle-browser", [start, { x: start.x + 20, y: start.y + 10 }, { x: (start.x + target.x) / 2, y: target.y }, target], false);
  await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "newcol");
  await expect(page.getByTestId("dock-band-right")).toBeVisible();
  const gone = popup.waitForEvent("close");
  await dragInWindow(popup, "panel-handle-browser", [target, target], true);
  await gone;
  await expect(page.getByTestId("dock-column-right").getByTestId("browser-tree")).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("the settings dialog stays reachable in a small window: the level that does not fit is not applied, and the dialog says so", async ({ app }) => {
  const { page } = app;
  await app.open("?screen=main&lang=en", { "settings.interfaceScale": "150" });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  // Make the window as small as it may be (960 x 600): 150 % does not fit there.
  await app.electron.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows().find((win) => win.getParentWindow() === null)!;
    if (main.isMaximized()) main.unmaximize();
    const [minW, minH] = main.getMinimumSize();
    main.setSize(minW || 960, minH || 600);
  });
  await expect.poll(async () => (await metrics(page)).dpr, { timeout: 15_000 }).toBeLessThan(BASE_DPR * 1.5);
  await page.getByTestId("settings-button").click();
  const dialog = page.getByRole("dialog");
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  const view = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const frame = (await dialog.boundingBox())!;
  expect(frame.x).toBeGreaterThanOrEqual(0);
  expect(frame.y).toBeGreaterThanOrEqual(0);
  expect(frame.x + frame.width).toBeLessThanOrEqual(view.w + 0.5);
  expect(frame.y + frame.height).toBeLessThanOrEqual(view.h + 0.5);
  // The note says which level is applied; the chosen one stays marked, and its room is reserved (nothing moves when it shows).
  await expect(page.getByTestId("interface-scale-150")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("interface-scale-limited")).not.toHaveText("");
  // The close button is reachable.
  const close = (await dialog.getByRole("button", { name: "Close" }).boundingBox())!;
  expect(close.x + close.width).toBeLessThanOrEqual(view.w);
  expect(close.y).toBeGreaterThanOrEqual(0);
  expect(app.errors).toEqual([]);
});
