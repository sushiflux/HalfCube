// The sheets of an assembly in the program: one click makes the whole set, the tabs under the table add, rename, move and delete, the parts list marks and renames
// rows, a number is dragged alone, a note takes a line, and the output window says what they write. In light and dark at two widths.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const cabinet = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "cabinet-corner.json"), "utf8")) as { document: HalfCubeDocument }).document;
const worktop = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;
const shots = join(repoRoot, "_build", "drawing-sheets");

type Hooks = { __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } } };
const drawing = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings?.[0]);
const sheetNames = async (page: Page): Promise<string[]> => (await page.getByTestId("sheet-tab").allTextContents()).map((text) => text.replace(/^\d+/, ""));

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId("sheet-svg").first()).toBeAttached();
};

async function start(app: AppUnderTest, mode: "light" | "dark", width: number): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), cabinet, 3, { lang: "de", mode, scale: 1, size: { width, height: width === 1280 ? 800 : 1080 } });
  await page.getByTestId("drawing-button").click();
  await finished(page);
  return page;
}

const picture = async (page: Page, name: string): Promise<void> => {
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`), animations: "disabled" });
};

for (const [mode, width] of [["light", 1280], ["dark", 1280], ["light", 1920], ["dark", 1920]] as const) {
  test(`one click makes the whole set of an assembly (${mode}, ${width})`, async ({ app }) => {
    test.setTimeout(400_000);
    const page = await start(app, mode, width);
    // The first sheet, the parts list and one sheet per different part.
    await expect(page.getByTestId("sheet-tab")).toHaveCount(5);
    expect((await sheetNames(page))[1]).toBe("Zuschnittliste");
    await expect(page.getByTestId("sheet-balloon").first()).toBeAttached();
    await picture(page, `assembly-${mode}-${width}`);
    await page.getByTestId("sheet-add").click();
    await expect(page.getByTestId("sheet-add-part").first()).toBeVisible();
    await picture(page, `plus-${mode}-${width}`);
    await page.keyboard.press("Escape");
    await page.getByTestId("sheet-tab").nth(1).click();
    await finished(page);
    await expect(page.getByTestId("sheet-row")).toHaveCount(3);
    await page.getByTestId("sheet-row-hit").first().click();
    await expect(page.getByTestId("sheet-row-bar")).toBeVisible();
    await picture(page, `list-${mode}-${width}`);
    await page.keyboard.press("Escape");
    await page.getByTestId("output-button").click();
    await expect(page.getByTestId("output-save")).toBeEnabled({ timeout: 120_000 });
    await expect(page.getByTestId("output-dialog")).toContainText("5 Seiten");
    await picture(page, `pdf-${mode}-${width}`);
    await page.getByTestId("output-cancel").click();
    expect(app.errors).toEqual([]);
  });
}

test("tabs, rows, numbers, a note with a line and the DXF window", async ({ app }) => {
  test.setTimeout(400_000);
  const page = await start(app, "light", 1280);
  const tabs = page.getByTestId("sheet-tab");

  // A number is dragged: only it moves, in one undo step.
  const before = (await drawing(page))!.sheets[0]!.balloons!;
  const balloon = page.getByTestId("sheet-balloon").first();
  const box = (await balloon.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 25, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await drawing(page))!.sheets[0]!.balloons!.filter((b, i) => JSON.stringify(b.place) !== JSON.stringify(before[i]!.place)).length).toBe(1);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => JSON.stringify((await drawing(page))!.sheets[0]!.balloons)).toBe(JSON.stringify(before));

  // An empty sheet after the last one, renamed, moved to the front and deleted again, each one undo step.
  await page.getByTestId("sheet-add").click();
  await page.getByTestId("sheet-add-blank").click();
  await expect(tabs).toHaveCount(6);
  await finished(page);
  await tabs.nth(5).focus();
  await page.keyboard.press("F2");
  await page.getByTestId("sheet-rename").fill("Übersicht");
  await page.keyboard.press("Enter");
  await expect(tabs.nth(5)).toContainText("Übersicht");
  // The focus comes back to the tab one frame later; a key before that would go past it.
  await expect(tabs.nth(5)).toBeFocused();
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await expect(tabs.nth(4)).toContainText("Übersicht");
  await expect(tabs.nth(4)).toBeFocused();
  await page.keyboard.press("Delete");
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(tabs).toHaveCount(5);
  await page.keyboard.press("Control+z");
  await expect(tabs).toHaveCount(6);

  // A row is renamed and left out, and taken back.
  await tabs.nth(1).click();
  await finished(page);
  await page.getByTestId("sheet-row-hit").first().click();
  await page.getByTestId("sheet-row-name").fill("Wange");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await drawing(page))!.parts!.some((p) => p.name === "Wange")).toBe(true);
  await page.getByTestId("sheet-row-off").click();
  await expect(page.getByTestId("sheet-row")).toHaveCount(2);
  await page.getByTestId("drawing-take-back").click();
  await expect(page.getByTestId("sheet-row")).toHaveCount(3);

  // A note that points at a line of a view of the first sheet.
  await tabs.nth(0).click();
  await finished(page);
  await page.getByTestId("tool-drawingNote").click();
  await page.getByTestId("sheet-text").fill("Kante brechen");
  await page.getByTestId("sheet-text-attach").click();
  const line = page.getByTestId("sheet-attach-edge").first();
  await line.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-callout")).toHaveCount(1);
  await picture(page, "note-light-1280");
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("sheet-callout")).toHaveCount(0);

  // The DXF window says the size of the chosen view; nothing is saved here.
  await page.getByTestId("output-button").click();
  await page.getByTestId("output-format-outline").click();
  await expect(page.getByTestId("output-dialog")).toContainText("Größe:");
  await picture(page, "dxf-light-1280");
  await page.getByTestId("output-cancel").click();
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`a changed model marks the rows of the list, and "Passt so" takes them (${mode})`, async ({ app }) => {
    test.setTimeout(400_000);
    const page = await start(app, mode, 1280);
    const run = (id: string, params: Record<string, unknown>) =>
      page.evaluate(([name, values]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, params: unknown, options: unknown): Promise<unknown> } } } }).__halfcube.model.commands.run(name, values, { source: "ui" }), [id, params] as const);
    // One dowel less and no side any more. The model is changed where it is modelled.
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
    await run("occurrence.delete", { occurrence: "i4" });
    await run("component.delete", { component: "h1" });
    await page.getByTestId("drawing-button").click();
    await finished(page);
    await page.getByTestId("sheet-tab").nth(1).click();
    await finished(page);
    await expect(page.locator('[data-testid="sheet-row"][data-state="changed"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="sheet-row"][data-state="lost"]')).toHaveCount(1);
    await picture(page, `changed-${mode}-1280`);
    await page.getByTestId("drawing-confirm-rows").click();
    await expect(page.locator('[data-testid="sheet-row"][data-state="changed"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="sheet-row"][data-state="lost"]')).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

type Run = (id: string, params?: Record<string, unknown>) => Promise<{ ok: boolean; result?: Record<string, unknown>; error?: unknown }>;
const runner = (page: Page): Run => async (id, params = {}) => {
  const answer = (await page.evaluate(([name, values]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, params: unknown, options: unknown): Promise<unknown> } } } }).__halfcube.model.commands.run(name, values, { source: "ui" }), [id, params] as const)) as Awaited<ReturnType<Run>>;
  expect(answer, `${id} ${JSON.stringify(params)}`).toMatchObject({ ok: true });
  return answer;
};

for (const [mode, width] of [["light", 1280], ["dark", 1920]] as const) {
  test(`many parts: a list on several pages and tabs up to the most sheets there can be (${mode}, ${width})`, async ({ app }) => {
    test.setTimeout(600_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode, scale: 1, size: { width, height: width === 1280 ? 800 : 1080 } });
    const run = runner(page);
    // Boards of different lengths and thicknesses beside the worktop.
    for (let i = 0; i < 44; i++) {
      const x = 2000 + (i % 8) * 500, y = Math.floor(i / 8) * 200;
      const sketch = (await run("sketch.create", { plane: "xy" })).result!["sketch"] as string;
      await run("sketch.rectangle.add", { corner1: { x, y }, corner2: { x: x + 100 + i * 7, y: y + 80 } });
      await run("sketch.finish");
      await run("extrude.create", { sketch, distance: String(8 + (i % 5) * 3) });
    }
    await page.getByTestId("drawing-button").click();
    await expect(page.getByTestId("drawing-progress")).toBeVisible();
    await picture(page, `making-${mode}-${width}`);
    await finished(page);
    const tabs = page.getByTestId("sheet-tab");
    await expect(tabs).toHaveCount(47);
    await tabs.nth(1).click();
    await finished(page);
    await expect(page.getByTestId("drawing-page")).not.toHaveCount(0);
    await picture(page, `pages-${mode}-${width}`);
    await tabs.nth(0).click();
    await finished(page);
    const id = (await drawing(page))!.id;
    for (let i = 47; i < 200; i++) await run("drawing.sheet.add", { id });
    await expect(tabs).toHaveCount(200);
    await tabs.first().focus();
    await page.keyboard.press("End");
    await expect(tabs.last()).toBeFocused();
    await expect(tabs.last()).toBeInViewport();
    await expect(page.getByTestId("sheet-add")).toBeInViewport();
    // The tabs scroll inside their bar; the window is not wider than before.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.keyboard.press("Enter");
    await finished(page);
    await picture(page, `many-${mode}-${width}`);
    // There is no room for one more, and the plus says so instead of doing nothing.
    await page.getByTestId("sheet-add").click();
    await page.getByTestId("sheet-add-blank").click();
    await expect(tabs).toHaveCount(200);
    await picture(page, `full-${mode}-${width}`);
    expect(app.errors).toEqual([]);
  });
}

test("one click on a face writes its thickness, two edges that are not parallel their angle", async ({ app }) => {
  test.setTimeout(400_000);
  const page = await start(app, "light", 1280);
  const dimensions = async () => (await drawing(page))!.sheets[0]!.dimensions.length;
  const before = await dimensions();
  await page.getByTestId("tool-drawingDimension").click();
  // The keyboard reaches more than one face.
  expect(await page.getByTestId("sheet-face").count()).toBeGreaterThan(2);
  const face = page.getByTestId("sheet-face").first();
  await face.focus();
  await picture(page, "faces-light-1280");
  await page.keyboard.press("Enter");
  await expect.poll(dimensions).toBe(before + 1);
  await finished(page);
  await picture(page, "thickness-light-1280");
  await page.keyboard.press("Control+z");
  await expect.poll(dimensions).toBe(before);
  await finished(page);
  // The board of the bottom seen from above: its thickness is 19, clicked with the mouse.
  if ((await page.getByTestId("tool-drawingDimension").getAttribute("aria-pressed")) !== "true") await page.getByTestId("tool-drawingDimension").click();
  const view = (await drawing(page))!.sheets[0]!.views.find((v) => v.kind === "top")!.id;
  const area = (await page.getByTestId(`sheet-face-area-${view}`).boundingBox())!;
  await page.mouse.click(area.x + area.width * 0.75, area.y + area.height * 0.25);
  await expect.poll(dimensions).toBe(before + 1);
  await finished(page);
  await expect(page.getByTestId("sheet-svg")).toContainText("t = 19");
  expect(app.errors).toEqual([]);
});

test("the angle of a slanted side", async ({ app }) => {
  test.setTimeout(400_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1280, height: 800 } });
  const run = runner(page);
  const sketch = (await run("sketch.create", { plane: "xy" })).result!["sketch"] as string;
  const corners = [{ x: 2000, y: 0 }, { x: 2600, y: 0 }, { x: 2600, y: 300 }];
  for (let i = 0; i < 3; i++) await run("sketch.line.add", { start: corners[i]!, end: corners[(i + 1) % 3]! });
  await run("sketch.finish");
  const body = (await run("extrude.create", { sketch, distance: "20" })).result!["body"] as string;
  await page.getByTestId("drawing-button").click();
  await finished(page);
  const id = (await drawing(page))!.id;
  const sheet = (await run("drawing.sheet.add", { id, body })).result!["sheet"] as string;
  await page.locator(`[data-testid="sheet-tab"][data-sheet="${sheet}"]`).click();
  await finished(page);
  const made = async () => (await drawing(page))!.sheets.find((s) => s.id === sheet)!.dimensions.filter((d) => d.kind === "angle").length;
  await page.getByTestId("tool-drawingDimension").click();
  // The edges of the view from above, the one with the slanted line: a flat one and the slanted one.
  const edges = await page.getByTestId("sheet-edit").evaluate((svg) => [...svg.querySelectorAll('[data-testid="sheet-edge"]')].map((g) => {
    const box = g.getBoundingClientRect();
    return { view: g.getAttribute("data-view")!, x: box.x, y: box.y, width: box.width, height: box.height };
  }));
  const slanted = edges.find((e) => e.width > 20 && e.height > 20)!;
  const flat = edges.find((e) => e.view === slanted.view && e.height < 2 && e.width > 20)!;
  await page.mouse.click(slanted.x + slanted.width / 2, slanted.y + slanted.height / 2);
  await page.mouse.click(flat.x + flat.width / 3, flat.y + flat.height / 2);
  // Inside the corner, clear of both lines.
  const inside = { x: slanted.x + slanted.width * 0.45, y: flat.y - 14 };
  await page.mouse.move(inside.x, inside.y);
  await picture(page, "angle-placing-light-1280");
  await page.mouse.click(inside.x, inside.y);
  await expect.poll(made).toBeGreaterThan(0);
  await finished(page);
  await picture(page, "angle-light-1280");
  expect(app.errors).toEqual([]);
});

test("the PDF window never keeps pages of a state the drawing has left", async ({ app }) => {
  test.setTimeout(400_000);
  const page = await start(app, "light", 1280);
  const run = runner(page);
  const id = (await drawing(page))!.id;
  await run("drawing.sheet.add", { id });
  await finished(page);
  const window = page.getByTestId("output-dialog"), saving = page.getByTestId("output-save");
  await page.getByTestId("output-button").click();
  await expect(saving).toBeEnabled({ timeout: 120_000 });
  await expect(window).toContainText("6 Seiten");

  // Nothing in the window has the keyboard: undo does not reach the document behind it.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(300);
  expect((await drawing(page))!.sheets).toHaveLength(6);
  await expect(window).toContainText("6 Seiten");

  // A command that comes from somewhere else, such as one that was still on its way when the window opened.
  await run("drawing.sheet.remove", { id, sheet: (await drawing(page))!.sheets.at(-1)!.id });
  await expect(window).toContainText("5 Seiten");
  await expect(saving).toBeEnabled({ timeout: 120_000 });

  // The number of pages stays the same, what is on them does not.
  const names = window.getByTestId("sheet-svg").getByText("Vorderansicht", { exact: true });
  await expect(names).toHaveCount(1);
  await run("drawing.view.set", { id, view: (await drawing(page))!.sheets[0]!.views.find((v) => v.kind === "front")!.id, off: true });
  await expect(names).toHaveCount(0);
  await expect(saving).toBeEnabled({ timeout: 120_000 });
  await picture(page, "pdf-again-light-1280");
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`a part whose sheet was deleted gets one again from the notice on the list (${mode})`, async ({ app }) => {
    test.setTimeout(400_000);
    const page = await start(app, mode, 1280);
    const run = runner(page);
    const made = (await drawing(page))!;
    // The two last sheets show a part each.
    for (const sheet of made.sheets.slice(-2)) await run("drawing.sheet.remove", { id: made.id, sheet: sheet.id });
    await page.getByTestId("sheet-tab").nth(1).click();
    await finished(page);
    const buttons = page.getByTestId("drawing-add-part-sheet"), list = page.getByTestId("drawing-notices");
    if ((await list.count()) === 0) await page.getByTestId("drawing-notices-toggle").click();
    await expect(list).toContainText("Kein eigenes Blatt haben die Teile");
    await expect(buttons).toHaveCount(2);
    await expect(buttons.first()).toHaveText(/^Blatt für Teil \d anlegen$/);
    await picture(page, `without-sheet-${mode}-1280`);
    await buttons.first().click();
    await expect(page.getByTestId("sheet-tab")).toHaveCount(4);
    // The list stays shown, and only the other part is left.
    await expect(page.getByTestId("sheet-tab").nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(list).toContainText(/Teil \d hat kein eigenes Blatt/);
    await expect(buttons).toHaveText(["Blatt anlegen"]);
    await buttons.click();
    await expect(page.getByTestId("sheet-tab")).toHaveCount(5);
    await expect(buttons).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("sheet-tab")).toHaveCount(4);
    expect(app.errors).toEqual([]);
  });
}
