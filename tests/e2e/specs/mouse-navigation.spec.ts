// The mouse in the 3D view, with real mouse buttons and keys: an orbit that ends straight by itself, the point it turns around, steps of 15 degrees, the
// previous view, and the own combinations: recorded on the settings page, chosen there without a mouse, used at once, with a question where something
// is in use already, and kept over a restart.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNothingMoved, expectNoHorizontalOverflow, snapshot } from "../support/layout.ts";
import { extrudeWithDialog, makeSketchWithRectangle, openMain } from "../support/files.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { readSetting, settingsFileOf } from "../support/settings.ts";

interface ViewState { target: number[]; azimuth: number; elevation: number; distance: number; roll?: number }
interface Vp {
  getView(): ViewState;
  setView(view: ViewState, animate?: boolean): void;
  whenIdle(): Promise<void>;
}
type Button = "left" | "middle" | "right";

const DEG = Math.PI / 180;
/** Pixels of a drag that turn the view by this angle. */
const px = (deg: number): number => (deg * DEG) / 0.0065;

const viewOf = (page: Page): Promise<ViewState> =>
  page.evaluate(async () => {
    const vp = (window as unknown as { __halfcube: { viewport: Vp } }).__halfcube.viewport;
    await vp.whenIdle();
    return vp.getView();
  });
const setView = (page: Page, azimuth: number, elevation: number): Promise<void> =>
  page.evaluate(async ([a, e]) => {
    const vp = (window as unknown as { __halfcube: { viewport: Vp } }).__halfcube.viewport;
    vp.setView({ target: [0, 0, 0], azimuth: a!, elevation: e!, distance: 200 }, false);
    await vp.whenIdle();
  }, [azimuth, elevation]);

async function middleOfView(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId("viewport-host").boundingBox();
  if (!box) throw new Error("no 3D view");
  return { x: box.x + box.width * 0.45, y: box.y + box.height * 0.5 };
}

/** Holds the keys, presses the button in the view, moves through the points (relative, CSS px) in small moves, and releases everything. */
async function drag(page: Page, button: Button, keys: string[], ...path: [number, number][]): Promise<void> {
  const from = await middleOfView(page);
  await page.mouse.move(from.x, from.y);
  for (const k of keys) await page.keyboard.down(k);
  await page.mouse.down({ button });
  for (const [dx, dy] of path) await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 });
  await page.mouse.up({ button });
  for (const k of [...keys].reverse()) await page.keyboard.up(k);
}

const row = (page: Page, action: "orbit" | "pan" | "ring") => page.getByTestId(`setting-mouse-${action}`);
const binding = (page: Page, action: "orbit" | "pan" | "ring") => page.getByTestId(`mouse-${action}`);

async function openSettings(page: Page): Promise<void> {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-tab-navigation").click();
  await expect(row(page, "orbit")).toBeVisible();
}
async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}
/** Records a combination in a row: the keys are held and the button is pressed in the recording field. */
async function record(page: Page, action: "orbit" | "pan" | "ring", button: Button, keys: string[] = []): Promise<void> {
  await row(page, action).getByTestId("mouse-change").click();
  const zone = row(page, action).getByTestId("mouse-zone");
  await expect(zone).toBeVisible();
  for (const k of keys) await page.keyboard.down(k);
  await zone.click({ button });
  for (const k of [...keys].reverse()) await page.keyboard.up(k);
}

async function start(app: AppUnderTest): Promise<Page> {
  const { page } = app;
  await openMain(app, "en");
  await page.waitForFunction(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport), undefined, { timeout: 60_000 });
  return page;
}

test.describe("orbiting", () => {
  test("turned by 45 degrees and back by hand it is exactly the front again; the name of the view stands there before the release", async ({ app }) => {
    const page = await start(app);
    await setView(page, 0, 0);
    const from = await middleOfView(page);
    await page.mouse.move(from.x, from.y);
    await page.keyboard.down("Shift");
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(from.x - px(45), from.y + px(12), { steps: 20 });
    await expect(page.getByTestId("orbit-pivot")).toBeVisible();
    await page.mouse.move(from.x - px(20), from.y + px(15), { steps: 10 });
    await expect(page.getByTestId("orbit-goal")).toHaveCount(0);
    await page.mouse.move(from.x - px(3.5), from.y + px(2.5), { steps: 10 });
    await expect(page.getByTestId("orbit-goal")).toContainText("Front");
    const before = await viewOf(page);
    expect(Math.abs(before.azimuth), "free until the release").toBeGreaterThan(1 * DEG);
    await page.mouse.up({ button: "middle" });
    await page.keyboard.up("Shift");
    await expect(page.getByTestId("orbit-pivot")).toHaveCount(0);
    const after = await viewOf(page);
    expect(after.azimuth).toBeCloseTo(0, 9);
    expect(after.elevation).toBeCloseTo(0, 9);
    expect(after.roll ?? 0).toBe(0);
    expect(app.errors).toEqual([]);
  });

  test("released away from a straight view it stays where it is; with Ctrl it stands on whole steps of 15 degrees", async ({ app }) => {
    const page = await start(app);
    await setView(page, 0, 0);
    await drag(page, "middle", ["Shift"], [-px(20), px(25)]);
    const free = await viewOf(page);
    expect(free.azimuth / DEG).toBeCloseTo(20, 0);
    expect(free.elevation / DEG).toBeCloseTo(25, 0);
    await setView(page, 4 * DEG, 3 * DEG);
    await drag(page, "middle", ["Shift", "Control"], [-px(28), px(29)]);
    const stepped = await viewOf(page);
    expect(stepped.azimuth / DEG).toBeCloseTo(30, 6);
    expect(stepped.elevation / DEG).toBeCloseTo(30, 6);
    expect(app.errors).toEqual([]);
  });

  test("Alt + left arrow and the back button go to the view before, Alt + right arrow goes on; without one the status line says so", async ({ app }) => {
    const page = await start(app);
    await setView(page, 20 * DEG, 20 * DEG);
    const first = await viewOf(page);
    await drag(page, "middle", ["Shift"], [-px(30), px(15)]);
    const second = await viewOf(page);
    await drag(page, "middle", [], [60, 30]);
    const third = await viewOf(page);
    await page.keyboard.press("Alt+ArrowLeft");
    expect((await viewOf(page)).target).toEqual(second.target);
    await page.keyboard.press("Alt+ArrowLeft");
    expect((await viewOf(page)).azimuth).toBeCloseTo(first.azimuth, 9);
    await page.keyboard.press("Alt+ArrowRight");
    await page.keyboard.press("Alt+ArrowRight");
    const end = await viewOf(page);
    for (let i = 0; i < 3; i++) expect(end.target[i]).toBeCloseTo(third.target[i]!, 6);
    await page.keyboard.press("Alt+ArrowRight");
    await expect(page.getByTestId("status-bar")).toContainText("There is no next view.");

    // The back button of the mouse (Playwright has no name for it, so the press goes through the browser's own input).
    const at = await middleOfView(page);
    const cdp = await page.context().newCDPSession(page);
    const url = page.url();
    for (const type of ["mousePressed", "mouseReleased"] as const) await cdp.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "back", buttons: type === "mousePressed" ? 8 : 0, clickCount: 1 });
    await cdp.detach();
    const back = await viewOf(page);
    for (let i = 0; i < 3; i++) expect(back.target[i]).toBeCloseTo(second.target[i]!, 6);
    expect(page.url()).toBe(url);
    expect(app.errors).toEqual([]);
  });
});

test.describe("own combinations", () => {
  test("middle button alone: the question names what is there, swapping exchanges the two, and both work at once", async ({ app }) => {
    const page = await start(app);
    await openSettings(page);
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "Shift + middle mouse button");
    await record(page, "orbit", "middle");
    const dialog = page.getByRole("dialog", { name: /already in use/ });
    await expect(dialog).toContainText("It does “Pan” so far.");
    await page.keyboard.press("Escape");
    await expect(binding(page, "orbit"), "cancelled: nothing changed").toHaveAttribute("data-binding", "Shift + middle mouse button");
    await record(page, "orbit", "middle");
    await page.getByRole("button", { name: "Swap", exact: true }).click();
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "middle mouse button");
    await expect(binding(page, "pan")).toHaveAttribute("data-binding", "Shift + middle mouse button");
    await closeSettings(page);

    await setView(page, 20 * DEG, 20 * DEG);
    await drag(page, "middle", [], [-px(40), 0]);
    expect((await viewOf(page)).azimuth / DEG).toBeCloseTo(60, 0);
    const v = await viewOf(page);
    await drag(page, "middle", ["Shift"], [80, 0]);
    const panned = await viewOf(page);
    expect(panned.azimuth).toBeCloseTo(v.azimuth, 9);
    expect(panned.target).not.toEqual(v.target);
    expect(app.errors).toEqual([]);
  });

  test("Ctrl + left: a drag orbits, a click still takes out of the selection, the steps move to Shift", async ({ app }) => {
    const page = await start(app);
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "10");
    await openSettings(page);
    await record(page, "orbit", "left", ["Control"]);
    await expect(page.getByText("Use Ctrl + left mouse button?")).toBeVisible();
    await expect(page.getByText(/The 15° steps then move to Shift\./)).toBeVisible();
    await page.getByRole("button", { name: "Use it", exact: true }).click();
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "Ctrl + left mouse button");
    await expect(row(page, "orbit")).toContainText("With Shift the view turns in steps of 15°.");
    await closeSettings(page);

    await setView(page, 20 * DEG, 50 * DEG);
    await drag(page, "left", ["Control"], [-px(40), 0]);
    expect((await viewOf(page)).azimuth / DEG).toBeCloseTo(60, 0);
    await setView(page, 20 * DEG, 50 * DEG);
    await drag(page, "left", ["Control", "Shift"], [-px(26), 0]);
    expect((await viewOf(page)).azimuth / DEG).toBeCloseTo(45, 6);

    const selected = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getSelection(): unknown[] } } }).__halfcube.viewport.getSelection().length);
    const at = await page.evaluate(() => {
      const vp = (window as unknown as { __halfcube: { viewport: { worldToClient(p: number[]): { x: number; y: number } | null } } }).__halfcube.viewport;
      return vp.worldToClient([20, 12, 10]);
    });
    if (!at) throw new Error("no place on the body");
    const before = await viewOf(page);
    await page.mouse.click(at.x, at.y);
    await expect.poll(selected).toBe(1);
    await page.keyboard.down("Control");
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.up("Control");
    await expect.poll(selected).toBe(0);
    expect(await viewOf(page)).toEqual(before);
    expect(app.errors).toEqual([]);
  });

  test("a letter + right: its command is named and rests meanwhile, the right button alone still opens the ring menu", async ({ app }) => {
    const page = await start(app);
    await openSettings(page);
    await record(page, "orbit", "right", ["e"]);
    await expect(page.getByText(/The key E starts “Extrude” so far\./)).toBeVisible();
    await page.getByRole("button", { name: "Use it", exact: true }).click();
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "E + right mouse button");
    await closeSettings(page);

    await setView(page, 20 * DEG, 20 * DEG);
    await drag(page, "right", ["e"], [-px(40), 0]);
    expect((await viewOf(page)).azimuth / DEG).toBeCloseTo(60, 0);
    await expect(page.getByTestId("ring-menu")).toHaveCount(0);
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);

    const from = await middleOfView(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: "right" });
    await expect(page.getByTestId("ring-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.mouse.up({ button: "right" });
    expect(app.errors).toEqual([]);
  });

  test("the right button alone orbits after a swap: a drag over a body opens no menu, a short click still does, and the ring opens with its new combination", async ({ app }) => {
    const page = await start(app);
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "10");
    await openSettings(page);
    await record(page, "orbit", "right");
    await page.getByRole("button", { name: "Swap", exact: true }).click();
    await expect(binding(page, "ring")).toHaveAttribute("data-binding", "Shift + middle mouse button");
    await closeSettings(page);

    const place = async () => {
      await setView(page, 20 * DEG, 50 * DEG);
      const at = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { worldToClient(p: number[]): { x: number; y: number } | null } } }).__halfcube.viewport.worldToClient([20, 12, 10]));
      if (!at) throw new Error("no place on the body");
      await page.mouse.move(at.x, at.y);
      return at;
    };
    const at = await place();
    await page.mouse.down({ button: "right" });
    await page.mouse.move(at.x - px(40), at.y, { steps: 12 });
    await page.mouse.up({ button: "right" });
    expect((await viewOf(page)).azimuth / DEG).toBeCloseTo(60, 0);
    await expect(page.locator("[role='menu']")).toHaveCount(0);
    const before = await place().then(() => viewOf(page));
    await page.mouse.click(at.x, at.y, { button: "right" });
    await expect(page.getByTestId("transparency-menu")).toBeVisible();
    expect(await viewOf(page)).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);

    await page.keyboard.down("Shift");
    await page.mouse.down({ button: "middle" });
    await expect(page.getByTestId("ring-menu")).toBeVisible();
    await page.keyboard.up("Shift");
    await page.mouse.up({ button: "middle" });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ring-menu")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("what cannot be given is refused with its reason, the recording goes on, Esc ends it, and nothing moves", async ({ app }) => {
    const page = await start(app);
    await openSettings(page);
    const targets = { orbit: row(page, "orbit"), pan: row(page, "pan"), ring: row(page, "ring"), pivot: page.getByTestId("setting-orbit-pivot") };
    const before = await snapshot(page, targets);
    await row(page, "orbit").getByTestId("mouse-change").click();
    const zone = row(page, "orbit").getByTestId("mouse-zone");
    expectNothingMoved(before, await snapshot(page, targets), "recording");
    await zone.click();
    const refused = row(page, "orbit").getByTestId("mouse-refused");
    await expect(refused).toContainText("The left mouse button alone selects and drags.");
    expectNothingMoved(before, await snapshot(page, targets), "refused");
    await page.keyboard.press("Space");
    await expect(refused).toContainText("Space does not work");
    await page.keyboard.press("Escape");
    await expect(zone).toHaveCount(0);
    await expect(refused).toHaveText("");
    await expect(page.getByTestId("settings-dialog"), "Esc ended the recording only").toBeVisible();
    await expect(row(page, "orbit").getByTestId("mouse-change")).toBeFocused();
    expect(app.settings.read("settings.mouseOrbit")).toBeNull();
    expect(app.errors).toEqual([]);
  });

  test("the keyboard alone chooses a combination in the two select fields, and resets it", async ({ app }) => {
    const page = await start(app);
    await openSettings(page);
    const hold = row(page, "orbit").getByTestId("mouse-hold");
    await hold.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("mouse-hold-Shift")).toHaveAttribute("data-active", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "Ctrl + middle mouse button");
    await expect(hold).toBeFocused();
    await hold.press("ArrowDown");
    await expect(page.getByTestId("mouse-hold-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("mouse-hold-menu")).toHaveCount(0);
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await row(page, "orbit").getByTestId("mouse-reset").focus();
    await page.keyboard.press("Enter");
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "Shift + middle mouse button");
    expect(app.errors).toEqual([]);
  });

  for (const lang of ["en", "de"] as const) {
    test(`the rows fit at the narrowest width (${lang})`, async ({ app }) => {
      await openMain(app, lang);
      await openSettings(app.page);
      await expect(row(app.page, "orbit")).toBeVisible();
      await app.setWidth(NARROWEST_WIDTH);
      await expectNoHorizontalOverflow(app.page, "settings dialog");
      const dialog = app.page.getByTestId("settings-dialog");
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test("a restart keeps the combinations and the orbit point", async () => {
  test.setTimeout(240_000);
  const folder = mkdtempSync(join(tmpdir(), "halfcube-mouse-"));
  let running: LaunchedElectron | undefined;
  const open = async (): Promise<{ page: Page; program: LaunchedElectron }> => {
    const program = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    running = program;
    const { page } = program;
    await page.waitForLoadState("domcontentloaded");
    await page.goto(page.url().replace(/\?.*$/, "") + "?screen=main&lang=en&settings=navigation");
    await expect(row(page, "orbit")).toBeVisible({ timeout: 60_000 });
    return { page, program };
  };
  try {
    const first = await open();
    await row(first.page, "orbit").getByTestId("mouse-hold").click();
    await first.page.getByTestId("mouse-hold-Alt").click();
    await expect(binding(first.page, "orbit")).toHaveAttribute("data-binding", "Alt + middle mouse button");
    await first.page.getByTestId("orbit-pivot-target").click();
    const file = settingsFileOf(first.program.userData);
    await expect.poll(() => [readSetting(file, "settings.mouseOrbit"), readSetting(file, "settings.orbitPivot")]).toEqual(["Alt+Middle", "target"]);
    await first.program.close();
    running = undefined;

    const { page } = await open();
    await expect(binding(page, "orbit")).toHaveAttribute("data-binding", "Alt + middle mouse button");
    await expect(page.getByTestId("orbit-pivot-target")).toHaveAttribute("aria-checked", "true");
    await closeSettings(page);
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    // The loading screen lies over the view until the window is ready; a press on it turns nothing.
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await setView(page, 20 * DEG, 20 * DEG);
    await drag(page, "middle", ["Alt"], [-px(40), 0]);
    expect((await viewOf(page)).azimuth / DEG).toBeCloseTo(60, 0);
  } finally {
    await running?.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
