// "Letzte Aktion wiederholen": the Space bar starts the command the user started last, again and fresh, through the real window. One last
// command per context (the part, an open sketch); nothing at the start; nothing while a command runs; Space keeps its own meaning in a text field
// and on a focused button; the status line says what was repeated, in German and English, and nothing moves. Runs in the Electron program
// (native engine).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";

interface Hooks {
  __halfcube?: {
    model: unknown;
    editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> } | null;
  };
}

async function openMain(app: AppUnderTest, search = "?screen=main&lang=en"): Promise<Page> {
  const { page } = app;
  await app.open(search);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  return page;
}

const types = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    type Model = { document: { getSnapshot(): { timeline: { type: string }[] } } };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    return model.document.getSnapshot().timeline.map((f) => f.type);
  });

const stepIds = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    type Model = { document: { getSnapshot(): { timeline: { id: string }[] } } };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    return model.document.getSnapshot().timeline.map((f) => f.id);
  });

/** A new sketch on the top plane, chosen with the mouse in the tree. The sketch is open afterwards. */
async function openSketch(page: Page): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
}

/** A sketch with a closed 40 x 25 rectangle, finished with the mouse: the window is in the part again, the sketch step is selected. */
async function finishedRectangleSketch(page: Page): Promise<void> {
  await openSketch(page);
  const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
  expect(drawn.ok).toBe(true);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
}

/** Extrude with the mouse: the toolbar button, the dialog with its preview, OK. The extrusion and its body exist afterwards. */
async function extrudeWithMouse(page: Page): Promise<void> {
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(() => types(page)).toEqual(["sketch", "extrude"]);
}

const message = (page: Page) => page.getByTestId("status-message");
const focusIsOnPage = (page: Page): Promise<boolean> => page.evaluate(() => document.activeElement === document.body);

test("at the start there is nothing to repeat: Space does nothing, and says nothing", async ({ app }) => {
  const page = await openMain(app);
  expect(await focusIsOnPage(page)).toBe(true);
  await page.keyboard.press("Space");
  // Nothing opens: no choice of a plane, no dialog, no line in the status bar.
  await page.waitForTimeout(400);
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect(page.getByTestId("tool-sketch")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(message(page)).toHaveText("");
  expect(await types(page)).toEqual([]);
  expect(app.errors).toEqual([]);
});

test("Extrude, then OK, then Space opens Extrude again, as if its button was pressed once more; the focus never stays on the button", async ({ app }) => {
  const page = await openMain(app);
  await finishedRectangleSketch(page);
  await extrudeWithMouse(page);
  // The mouse press left the focus on the page, not on the toolbar button: Space is then the repeat key, not a second press of the button.
  expect(await focusIsOnPage(page)).toBe(true);
  await expect(message(page)).not.toContainText("Repeated");

  await page.keyboard.press("Space");
  // Started like the toolbar button does, with what is selected (the extrusion step: no area is chosen, so it asks for one).
  await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  await expect(message(page)).toHaveText("Repeated: Extrude");
  // Nothing was carried over and nothing was made: no second step yet.
  expect(await types(page)).toEqual(["sketch", "extrude"]);

  // While the command asks for its input Space does nothing (it must not end it the way a second press of the button does).
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "false");
  expect(await types(page)).toEqual(["sketch", "extrude"]);
  expect(app.errors).toEqual([]);
});

test("the key E counts as starting Extrude too: Space repeats it, also when the last thing was a sketch", async ({ app }) => {
  const page = await openMain(app);
  await finishedRectangleSketch(page);
  // The new sketch was the last thing started with the toolbar; then the key E starts Extrude (the sketch step is selected, so it opens at once,
  // as soon as the engine has told which areas the sketch has).
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 20_000 });
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(() => types(page)).toEqual(["sketch", "extrude"]);
  await page.keyboard.press("Space");
  await expect(message(page)).toHaveText("Repeated: Extrude");
  await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  expect(app.errors).toEqual([]);
});

test("a new sketch is repeatable too: Space opens the choice of a plane again; editing a step is not a start", async ({ app }) => {
  const page = await openMain(app);
  await finishedRectangleSketch(page);
  await extrudeWithMouse(page);
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect(await focusIsOnPage(page)).toBe(true);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await expect(message(page)).toHaveText("Repeated: Sketch");
  // While the choice is open Space does nothing (a second start would end the choice).
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await page.keyboard.press("Escape");

  // Opening the extrusion for editing (a double-click on its step) is timeline editing: the last command stays the sketch.
  const ids = await stepIds(page);
  await page.getByTestId(`timeline-step-${ids[1]}`).dblclick();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  // A click into the 3D view puts the focus back on the page (the double-click left it on the step's button, which keeps Space for itself).
  await page.getByTestId("viewport-host").click({ position: { x: 300, y: 250 } });
  expect(await focusIsOnPage(page)).toBe(true);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await expect(message(page)).toHaveText("Repeated: Sketch");
  expect(app.errors).toEqual([]);
});

test("in a sketch: Line, then Esc, then Space gives Line again; the last tool wins; the part's last command is not started there", async ({ app }) => {
  const page = await openMain(app);
  await openSketch(page);
  const line = page.getByTestId("tool-line");
  const rectangle = page.getByTestId("tool-rectangle");
  // Nothing started in the sketch yet: Space does nothing there, and it never starts the part's "new sketch".
  expect(await focusIsOnPage(page)).toBe(true);
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await expect(line).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect(message(page)).toHaveText("");

  await line.click();
  await expect(line).toHaveAttribute("aria-pressed", "true");
  // The mouse press did not leave the focus on the button.
  expect(await focusIsOnPage(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(line).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space");
  await expect(line).toHaveAttribute("aria-pressed", "true");
  await expect(message(page)).toHaveText("Repeated: Line");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lineStart");

  // The last tool the user started wins, whatever started it: the key R, then Esc, then Space.
  await page.keyboard.press("r");
  await expect(rectangle).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(rectangle).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space");
  await expect(rectangle).toHaveAttribute("aria-pressed", "true");
  await expect(line).toHaveAttribute("aria-pressed", "false");
  await expect(message(page)).toHaveText("Repeated: Rectangle");

  // A constraint is a command of the sketch as well.
  await page.getByTestId("tool-horizontal").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("tool-horizontal")).toHaveAttribute("aria-pressed", "true");
  await expect(message(page)).toHaveText("Repeated: Horizontal");

  // The sketch is open all the time: the part never started.
  expect(await types(page)).toEqual(["sketch"]);
  expect(app.errors).toEqual([]);
});

test("in a sketch a tool that has begun something is not restarted by Space", async ({ app }) => {
  const page = await openMain(app);
  await openSketch(page);
  await page.getByTestId("tool-line").click();
  await page.keyboard.press("Escape");
  // The view's own area: a click sets the first point of the line.
  await page.keyboard.press("Space");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "true");
  const host = page.getByTestId("viewport-host");
  const box = (await host.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lineEnd");
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  // Still on the second point: Space did not start the tool anew (that would have gone back to the first point).
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lineEnd");
  expect(app.errors).toEqual([]);
});

test("Space in a text field types a space and starts nothing", async ({ app }) => {
  const page = await openMain(app);
  await finishedRectangleSketch(page);
  await extrudeWithMouse(page);
  const ids = await stepIds(page);
  // F2 on a step of the timeline opens its name field.
  await page.getByTestId(`timeline-step-${ids[1]}`).focus();
  await page.keyboard.press("F2");
  const field = page.getByTestId("timeline-rename");
  await expect(field).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Das Teil");
  await expect(field).toHaveValue("Das Teil");
  await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "false");
  await expect(message(page)).not.toContainText("Repeated");
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("Space on a focused toolbar button presses that button, not the last command; Tab still reaches the buttons with the keyboard", async ({ app }) => {
  const page = await openMain(app);
  await finishedRectangleSketch(page);
  await extrudeWithMouse(page);
  // The last command is Extrude. The keyboard puts the focus on the button of the new sketch (Tab reaches the toolbar's buttons in order).
  let reached = "";
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 60 && reached !== "tool-sketch"; i += 1) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset["testid"] ?? "");
  }
  expect(reached).toBe("tool-sketch");
  // The focus ring shows on a button reached by the keyboard.
  expect(await page.evaluate(() => document.activeElement?.matches(":focus-visible"))).toBe(true);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "false");
  await expect(message(page)).not.toContainText("Repeated");
  await page.keyboard.press("Escape");
  expect(app.errors).toEqual([]);
});

test("the status line says what was repeated in German and in English, and nothing on the page moves", async ({ app }) => {
  const targets = (page: Page): Targets => ({
    toolbar: page.getByTestId("toolbar"),
    toolRow: page.getByTestId("tool-row"),
    workArea: page.getByTestId("work-area"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
    statusSelection: page.getByTestId("status-selection"),
    statusUnit: page.getByTestId("status-unit"),
    version: page.getByTestId("version"),
    finish: page.getByTestId("finish-sketch"),
    palette: page.getByTestId("sketch-palette"),
    line: page.getByTestId("tool-line"),
  });
  for (const [search, said] of [
    ["?screen=main&lang=en", "Repeated: Line"],
    ["?screen=main&lang=de", "Wiederholt: Linie"],
  ] as const) {
    const page = await openMain(app, search);
    await openSketch(page);
    await page.getByTestId("tool-line").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "false");
    await expect(message(page)).toHaveText("");
    const before = await snapshot(page, targets(page));
    await page.keyboard.press("Space");
    await expect(message(page)).toHaveText(said);
    await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "true");
    const during = await snapshot(page, targets(page));
    expectNothingMoved(before, during, `${search}: the line in the status bar`);
    // The line goes away by itself, again without moving anything.
    await expect(message(page)).toHaveText("", { timeout: 10_000 });
    expectNothingMoved(before, await snapshot(page, targets(page)), `${search}: the line is gone`);
  }
  expect(app.errors).toEqual([]);
});
