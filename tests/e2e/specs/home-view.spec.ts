// "Zoom auf Auswahl" in the navigation bar and the start view of the Home button, in the real window and the real engine: the button is
// switched off without a selection (with its reason in our own tip) and frames the selection with one; Home turns the view to the
// start view and fits everything; its menu offers "Isometrisch", "Aktuelle Ansicht als Startansicht festlegen" and "Startansicht
// zurücksetzen"; the start view belongs to the document (one undo step, saved in the file, back after opening it again), and nothing
// outside the view area moves when the menu or the states change.
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, test } from "../support/files.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";

type Vec3 = [number, number, number];
interface View {
  target: Vec3;
  azimuth: number;
  elevation: number;
  distance: number;
  roll?: number;
  projection?: string;
}
interface Hooks {
  __halfcube: {
    viewport: {
      getView(): View;
      setView(view: View, animate?: boolean): void;
      zoomBy(factor: number): void;
      whenIdle(): Promise<void>;
      contentBounds(): { min: Vec3; max: Vec3 };
      worldToClient(p: Vec3): { x: number; y: number } | null;
      getSelection(): { kind: string }[];
    };
    model: { document: { getSnapshot(): { startView?: { direction: { x: number; y: number; z: number }; up: { x: number; y: number; z: number } } }; isDirty: boolean } };
  };
}

const HOME_ELEVATION = Math.atan(1 / Math.SQRT2);
const view = (page: Page): Promise<View> => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getView());
const idle = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
const startViewOfDocument = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().startView ?? null);

function targetsOf(page: Page): Targets {
  return {
    titlebar: page.getByTestId("titlebar"),
    toolbar: page.getByTestId("toolbar"),
    tree: page.getByTestId("browser-tree"),
    contextBar: page.getByTestId("context-bar"),
    viewport: page.getByTestId("viewport"),
    navbar: page.getByTestId("navbar"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
    statusView: page.getByTestId("status-view"),
  };
}

/** A part (a 60 x 40 rectangle extruded 20 mm) and the view at its standard start. */
async function makePart(page: Page): Promise<void> {
  await makeSketchWithRectangle(page, 60, 40);
  await extrudeWithDialog(page, "20");
  await page.getByTestId("nav-home").click();
  await idle(page);
}

/** Orbits the view to another direction (the camera as a user leaves it) without any fit. */
async function turnTo(page: Page, azimuth: number, elevation: number): Promise<void> {
  await page.evaluate(
    ([a, e]) => {
      const vp = (window as unknown as Hooks).__halfcube.viewport;
      vp.setView({ ...vp.getView(), azimuth: a ?? 0, elevation: e ?? 0 }, false);
    },
    [azimuth, elevation] as const,
  );
  await idle(page);
}

const near = (a: number[], b: number[], eps = 1e-6) => a.every((x, i) => Math.abs(x - b[i]!) < eps);

test("Zoom auf Auswahl: off without a selection with its reason in our own tip; with one it frames the selection in the active view", async ({ app }) => {
  test.setTimeout(120_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  const button = page.getByTestId("nav-fit-selection");
  const tip = button.locator("xpath=..");
  // The extrusion leaves its body selected in the tree (that selection counts too, see the test below); the origin has no extent, so
  // with it picked nothing is left to frame.
  await page.getByTestId("tree-row-origin").click();

  // Next to "Fit all", in the same form (a bar button), and switched off: nothing is selected. The tip says why (never a browser title).
  await expect(button).toBeVisible();
  await expect(button).toHaveAccessibleName("Zoom to selection");
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).not.toHaveAttribute("title", /.*/);
  await expect(tip).toHaveAttribute("data-tip", "Zoom to selection · the selected item has no extent in the view");
  const fit = (await page.getByTestId("nav-fit").boundingBox())!;
  const zoom = (await button.boundingBox())!;
  expect(zoom.width).toBeCloseTo(fit.width, 0);
  expect(zoom.height).toBeCloseTo(fit.height, 0);
  expect(Math.abs(zoom.y - fit.y)).toBeLessThan(0.5);
  expect(zoom.x).toBeGreaterThan(fit.x + fit.width - 0.5);
  expect(zoom.x - (fit.x + fit.width)).toBeLessThan(4);
  const targets = targetsOf(page);
  const start = await snapshot(page, targets);
  const before = await view(page);
  await button.click({ force: true });
  await idle(page);
  expect(await view(page)).toEqual(before);

  // Select the part with a click on it; the button wakes up (the same place, the same size) and has its own tip.
  const click = await page.evaluate(() => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    const b = vp.contentBounds();
    return vp.worldToClient([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]);
  });
  expect(click).not.toBeNull();
  await page.mouse.click(click!.x, click!.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().length)).toBeGreaterThan(0);
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await expect(tip).toHaveAttribute("data-tip", "Zoom to selection");
  // Only what the selection changes moves: the status line about the selection (it is the same width, the reserve of the view line).
  expect(await button.boundingBox()).toEqual(zoom);

  // Zoomed far out, the button brings the selection into the view; the active view only, the camera direction stays.
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.zoomBy(10));
  await idle(page);
  const far = await view(page);
  await button.click();
  await idle(page);
  const framed = await view(page);
  expect(framed.distance).toBeLessThan(far.distance / 3);
  expect(framed.azimuth).toBeCloseTo(far.azimuth, 9);
  expect(framed.elevation).toBeCloseTo(far.elevation, 9);
  // The selection lies in the view: a point of the selected face is inside the canvas.
  const host = (await page.getByTestId("viewport-host").boundingBox())!;
  const inside = await page.evaluate(() => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    const b = vp.contentBounds();
    return vp.worldToClient([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]);
  });
  expect(inside!.x).toBeGreaterThan(host.x);
  expect(inside!.x).toBeLessThan(host.x + host.width);
  expect(inside!.y).toBeGreaterThan(host.y);
  expect(inside!.y).toBeLessThan(host.y + host.height);
  expectNothingMoved(start, await snapshot(page, targets), "Zoom auf Auswahl", { all: [] });

  // A selection of nothing (Esc/clicking an empty place) switches it off again.
  await page.mouse.click(host.x + 8, host.y + host.height - 8);
  await expect(button).toHaveAttribute("aria-disabled", "true");
  expect(app.errors).toEqual([]);
});

test("Zoom auf Auswahl acts on the active view of several views only", async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-twoH").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "twoH");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneCount(): number } } }).__halfcube.viewport.paneCount())).toBe(2);
  await idle(page);
  // Select the part (a click on it in the perspective view) and zoom out in that view; the front view stays.
  const point = await page.evaluate(() => {
    const g = (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { worldToClient(p: Vec3): { x: number; y: number } | null; contentBounds(): { min: Vec3; max: Vec3 } } } } }).__halfcube.viewport;
    const p0 = g.paneViewport(0);
    const b = p0.contentBounds();
    return p0.worldToClient([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]);
  });
  await page.mouse.click(point!.x, point!.y);
  await expect(page.getByTestId("nav-fit-selection")).not.toHaveAttribute("aria-disabled", "true");
  const paneView = (slot: number) => page.evaluate((s) => (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { getView(): View } } } }).__halfcube.viewport.paneViewport(s).getView(), slot);
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { zoomBy(f: number): void } } }).__halfcube.viewport.zoomBy(8));
  await idle(page);
  const front = await paneView(1);
  const far = await paneView(0);
  await page.getByTestId("nav-fit-selection").click();
  await idle(page);
  expect((await paneView(0)).distance).toBeLessThan(far.distance / 2);
  expect(await paneView(1)).toEqual(front);
  expect(app.errors).toEqual([]);
});

test("Home: a click turns the view to the isometric start view and fits everything; its menu lists the three choices and says which start view the document has", async ({ app }) => {
  test.setTimeout(120_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  const targets = targetsOf(page);
  const start = await snapshot(page, targets);

  const home = page.getByTestId("nav-home");
  await expect(home).toHaveAccessibleName("Start view");
  await expect(home).not.toHaveAttribute("title", /.*/);
  // Beside the axis navigator, left of it, in the form of its neighbour (an icon button with an arrow for the menu).
  const nav = (await page.getByTestId("axis-navigator").boundingBox())!;
  const homeBox = (await home.boundingBox())!;
  expect(homeBox.x + homeBox.width).toBeLessThanOrEqual(nav.x + 1);
  expect(homeBox.width).toBeGreaterThanOrEqual(26);
  expect(homeBox.height).toBeGreaterThanOrEqual(26);
  await expect(page.getByTestId("nav-home-more")).toHaveAccessibleName("Start view: more choices");

  await turnTo(page, -2.1, 0.6);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.zoomBy(6));
  await idle(page);
  await home.click();
  await idle(page);
  const after = await view(page);
  expect(after.azimuth).toBeCloseTo(Math.PI / 4, 6);
  expect(after.elevation).toBeCloseTo(HOME_ELEVATION, 6);
  expect(after.roll ?? 0).toBeCloseTo(0, 9);
  const bounds = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.contentBounds());
  expect(near(after.target, [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2], 20)).toBe(true);

  // The menu: by the arrow and by a right click; three entries, the reset is off with its reason, the note says "isometric".
  await page.getByTestId("nav-home-more").click();
  const menu = page.getByTestId("home-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toHaveAttribute("role", "menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(3);
  await expect(page.getByTestId("home-iso")).toHaveAccessibleName(/Isometric/);
  await expect(page.getByTestId("home-set")).toContainText("Set current view as start view");
  await expect(page.getByTestId("home-reset")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("home-reset")).toContainText("No start view of your own is set");
  await expect(page.getByTestId("home-note")).toHaveText("The start view is isometric");
  await expect(page.getByTestId("home-iso")).toBeFocused();
  expectNothingMoved(start, await snapshot(page, targets), "Home menu open");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId("nav-home-more")).toBeFocused();
  await home.click({ button: "right" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(home).toBeFocused();
  expectNothingMoved(start, await snapshot(page, targets), "Home menu closed");

  // "Isometrisch" from another direction: the standard direction, fitted (also without an own start view, the same as Home).
  await turnTo(page, 0.3, -0.4);
  await home.click({ button: "right" });
  await page.getByTestId("home-iso").click();
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(Math.PI / 4, 6);
  expect((await view(page)).elevation).toBeCloseTo(HOME_ELEVATION, 6);
  expect(app.errors).toEqual([]);
});

test("the start view belongs to the document: set from the menu (one undo step), Home goes there, Isometrisch stays standard, reset and undo work, and a saved file brings it back", async ({ app, files }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  const home = page.getByTestId("nav-home");
  const dirtyBefore = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.isDirty);
  expect(await startViewOfDocument(page)).toBeNull();

  // The view stands in a direction of its own; "Aktuelle Ansicht als Startansicht festlegen" stores that direction.
  const mine = { azimuth: 0.9, elevation: 0.35 };
  await turnTo(page, mine.azimuth, mine.elevation);
  await home.click({ button: "right" });
  await expect(page.getByTestId("home-set")).not.toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("home-set").click();
  await expect.poll(() => startViewOfDocument(page)).not.toBeNull();
  const stored = (await startViewOfDocument(page))!;
  expect(Math.hypot(stored.direction.x, stored.direction.y, stored.direction.z)).toBeCloseTo(1, 8);
  // x = sin(a) cos(e), y = -cos(a) cos(e), z = sin(e): the direction the eye lies in.
  expect(stored.direction.x).toBeCloseTo(Math.sin(mine.azimuth) * Math.cos(mine.elevation), 6);
  expect(stored.direction.y).toBeCloseTo(-Math.cos(mine.azimuth) * Math.cos(mine.elevation), 6);
  expect(stored.direction.z).toBeCloseTo(Math.sin(mine.elevation), 6);
  await expect(page.getByTestId("status-message")).toHaveText("Start view set · Home goes there now");
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.isDirty)).toBe(true);
  expect(dirtyBefore).toBe(true);

  // The menu now knows: the entry is off (same direction), the reset is on, the note says "your own view".
  await home.click({ button: "right" });
  await expect(page.getByTestId("home-set")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("home-set")).toContainText("This direction is the start view already");
  await expect(page.getByTestId("home-reset")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("home-note")).toHaveText("The start view is your own view");
  await page.keyboard.press("Escape");

  // Home from another direction: the stored one, upright as it was, fitted to everything.
  await turnTo(page, -1.7, 0.1);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.zoomBy(5));
  await home.click();
  await idle(page);
  const back = await view(page);
  expect(back.azimuth).toBeCloseTo(mine.azimuth, 6);
  expect(back.elevation).toBeCloseTo(mine.elevation, 6);
  const bounds = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.contentBounds());
  expect(near(back.target, [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2], 20)).toBe(true);

  // "Isometrisch" is the standard direction whatever the start view is.
  await home.click({ button: "right" });
  await page.getByTestId("home-iso").click();
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(Math.PI / 4, 6);
  expect(await startViewOfDocument(page)).toEqual(stored);

  // Undo takes the start view away (the same step as the camera slots: one undo step), Home is isometric again; redo brings it back.
  await page.getByTestId("undo").click();
  await expect.poll(() => startViewOfDocument(page)).toBeNull();
  await turnTo(page, 2.5, 0.2);
  await home.click();
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(Math.PI / 4, 6);
  await page.getByTestId("redo").click();
  await expect.poll(() => startViewOfDocument(page)).toEqual(stored);
  await home.click();
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(mine.azimuth, 6);

  // Save, start with a new document (no start view), open the file: Home goes to the stored direction; the engine took the document.
  const target = files.path("start.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-name")).toHaveText("start.hcube");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  expect(await startViewOfDocument(page)).toBeNull();
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("start.hcube");
  await expect.poll(() => startViewOfDocument(page)).toEqual(stored);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).length)).toBe(1);
  await turnTo(page, -0.8, 0.5);
  await home.click();
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(mine.azimuth, 6);
  expect((await view(page)).elevation).toBeCloseTo(mine.elevation, 6);
  // Opening a file is no change: the document is clean.
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.isDirty)).toBe(false);

  // "Startansicht zurücksetzen": one undo step, the field is gone, Home is isometric.
  await home.click({ button: "right" });
  await page.getByTestId("home-reset").click();
  await expect.poll(() => startViewOfDocument(page)).toBeNull();
  await expect(page.getByTestId("status-message")).toHaveText("Start view reset · Home goes back to the isometric view");
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.isDirty)).toBe(true);
  await home.click();
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(Math.PI / 4, 6);
  expect(app.errors).toEqual([]);
});

test("a view that is turned with a roll keeps its roll as the start view; Home in the multi-view acts on that view only", async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-twoH").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "twoH");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneCount(): number } } }).__halfcube.viewport.paneCount())).toBe(2);
  await idle(page);
  type Group = { paneViewport(slot: number): { getView(): View; setView(v: View, animate?: boolean): void } };
  const paneView = (slot: number) => page.evaluate((s) => ((window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport).paneViewport(s).getView(), slot);
  // Slot 0 is the perspective view: turn it (with a roll) and set its direction as the start view through its own Home menu.
  await page.evaluate(() => {
    const p = ((window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport).paneViewport(0);
    p.setView({ ...p.getView(), azimuth: 1.2, elevation: 0.5, roll: 0.4 }, false);
  });
  await idle(page);
  await page.getByTestId("view-pane-0").getByTestId("nav-home").click({ button: "right" });
  await page.getByTestId("home-set").click();
  await expect.poll(() => startViewOfDocument(page)).not.toBeNull();
  await page.evaluate(() => {
    const p = ((window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport).paneViewport(0);
    p.setView({ ...p.getView(), azimuth: -0.4, elevation: 0.1, roll: 0 }, false);
  });
  const front = await paneView(1);
  await page.getByTestId("view-pane-0").getByTestId("nav-home").click();
  await idle(page);
  const home = await paneView(0);
  expect(home.azimuth).toBeCloseTo(1.2, 6);
  expect(home.elevation).toBeCloseTo(0.5, 6);
  expect(home.roll ?? 0).toBeCloseTo(0.4, 6);
  // The front view (coupled, held) did not turn and has no Home button of its own.
  expect((await paneView(1)).azimuth).toBeCloseTo(front.azimuth, 9);
  await expect(page.getByTestId("view-pane-1").getByTestId("nav-home")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("Zoom auf Auswahl also works for the item selected in the browser tree: a body or a sketch is framed, an item without extent keeps the button off with its reason", async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await openMain(app, "en");
  const button = page.getByTestId("nav-fit-selection");
  const tip = button.locator("xpath=..");
  const viewSelection = () => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().length);

  // A new document: nothing is selected anywhere, the tip asks for a selection.
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(tip).toHaveAttribute("data-tip", "Zoom to selection · select something first");
  await makePart(page);

  // Nothing is selected in the view; the part is picked in the tree only.
  expect(await viewSelection()).toBe(0);
  await page.locator("[data-testid^='tree-row-body:']").first().click();
  expect(await viewSelection()).toBe(0);
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await expect(tip).toHaveAttribute("data-tip", "Zoom to selection");

  // Far out, the button brings the body back: closer, the same direction, the body inside the view.
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.zoomBy(10));
  await idle(page);
  const far = await view(page);
  await button.click();
  await idle(page);
  const framed = await view(page);
  expect(framed.distance).toBeLessThan(far.distance / 3);
  expect(framed.azimuth).toBeCloseTo(far.azimuth, 9);
  expect(framed.elevation).toBeCloseTo(far.elevation, 9);
  const host = (await page.getByTestId("viewport-host").boundingBox())!;
  const inside = await page.evaluate(() => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    const b = vp.contentBounds();
    return vp.worldToClient([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]]);
  });
  expect(inside!.x).toBeGreaterThan(host.x);
  expect(inside!.x).toBeLessThan(host.x + host.width);
  expect(inside!.y).toBeGreaterThan(host.y);
  expect(inside!.y).toBeLessThan(host.y + host.height);
  expect(app.errors).toEqual([]);

  // The sketch row is framed the same way.
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.zoomBy(10));
  await idle(page);
  const farAgain = await view(page);
  // The extrusion hid the sketch and a hidden sketch has no extent in the view, so its eye is switched on first.
  await page.locator("[data-testid^='tree-eye-sketch:']").first().click();
  await page.locator("[data-testid^='tree-row-sketch:']").first().click();
  await expect(button).not.toHaveAttribute("aria-disabled", "true");
  await button.click();
  await idle(page);
  expect((await view(page)).distance).toBeLessThan(farAgain.distance / 3);

  // The origin has no extent in the view: the button is off and says why in our own tip.
  await page.getByTestId("tree-row-origin").click();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(tip).toHaveAttribute("data-tip", "Zoom to selection · the selected item has no extent in the view");
  const before = await view(page);
  await button.click({ force: true });
  await idle(page);
  expect(await view(page)).toEqual(before);
  expect(app.errors).toEqual([]);
});

test("a document opens in its start view: a saved own direction comes back at once, a new document is isometric", async ({ app, files }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  const mine = { azimuth: 0.9, elevation: 0.35 };
  await turnTo(page, mine.azimuth, mine.elevation);
  await page.getByTestId("nav-home").click({ button: "right" });
  await page.getByTestId("home-set").click();
  await expect.poll(() => startViewOfDocument(page)).not.toBeNull();
  const stored = (await startViewOfDocument(page))!;

  const target = files.path("open-start.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-name")).toHaveText("open-start.hcube");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");

  // New: no start view of its own, so the isometric one, with no click on Home.
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  await idle(page);
  expect((await view(page)).azimuth).toBeCloseTo(Math.PI / 4, 6);
  expect((await view(page)).elevation).toBeCloseTo(HOME_ELEVATION, 6);

  // Open: the view turns to the saved direction by itself, and the part that arrives is fitted in it.
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("open-start.hcube");
  await expect.poll(() => startViewOfDocument(page)).toEqual(stored);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).length)).toBe(1);
  await idle(page);
  const opened = await view(page);
  expect(opened.azimuth).toBeCloseTo(mine.azimuth, 6);
  expect(opened.elevation).toBeCloseTo(mine.elevation, 6);
  const bounds = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.contentBounds());
  expect(near(opened.target, [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2], 20)).toBe(true);
  expect(app.errors).toEqual([]);
});

test("undoing or redoing 'Aktuelle Ansicht als Startansicht festlegen' does not move the camera", async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await openMain(app, "en");
  await makePart(page);
  await turnTo(page, 0.9, 0.35);
  await page.getByTestId("nav-home").click({ button: "right" });
  await page.getByTestId("home-set").click();
  await expect.poll(() => startViewOfDocument(page)).not.toBeNull();

  // The user looks elsewhere; undo takes the start view away, redo brings it back, the camera stays where the user left it.
  await turnTo(page, -1.7, 0.1);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.zoomBy(3));
  await idle(page);
  const left = await view(page);
  await page.getByTestId("undo").click();
  await expect.poll(() => startViewOfDocument(page)).toBeNull();
  await idle(page);
  expect(await view(page)).toEqual(left);
  await page.getByTestId("redo").click();
  await expect.poll(() => startViewOfDocument(page)).not.toBeNull();
  await idle(page);
  expect(await view(page)).toEqual(left);
  expect(app.errors).toEqual([]);
});
