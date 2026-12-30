// A sketch on a sheet in the program: on the paper and on a view, with the mouse and with the keyboard alone, its small bar, its way through a reload, and that another
// workspace waits for its end. In light and dark, in a wide and a narrow window.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/files.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const fixture = (name: string): HalfCubeDocument => (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", `${name}.json`), "utf8")) as { document: HalfCubeDocument }).document;
const shots = join(repoRoot, "_build", "drawing-sheet-sketch");

type Hooks = { __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument }; commands: { workspace: { mode: string; sheetSketch: unknown }; run(id: string, params: unknown): Promise<{ ok: boolean; error?: { message: string } }> } }; editor: { getView(): { projected?: { points: { id: string; x: number; y: number }[]; lines: { id: string; p1: string; p2: string }[] }; lines: { id: string }[] } } } };
const run = async (page: Page, id: string, params: object): Promise<void> => {
  const answer = await page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values), [id, params] as const);
  expect(answer.ok, `${id}: ${answer.error?.message}`).toBe(true);
};
const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const sketches = async (page: Page) => (await sheetOf(page)).sketches ?? [];
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 120_000 });
};
const open = async (app: AppUnderTest, mode: "light" | "dark", width: number, lang: "de" | "en" = "de", theme = "praezision"): Promise<Page> => {
  mkdirSync(shots, { recursive: true });
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), fixture("bracket"), 1, { lang, mode, theme, scale: 1, size: { width, height: width === 1440 ? 900 : 700 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  return page;
};
/** In a narrow window the tool has no button of its own and stands in the menu of its group. */
const drawMenu = async (page: Page): Promise<void> => {
  const button = page.getByTestId("tool-drawingByHand");
  if (await button.isVisible()) return button.click();
  await page.getByTestId("toolgroup-marks-menu").click();
  await page.getByTestId("toolmenu-drawingByHand").click();
};
/** The sheet as it is written into an SVG file. */
const written = async (page: Page, files: { path(name: string): string; answerSave(path: string): Promise<void> }, name: string): Promise<string> => {
  await page.getByTestId("output-button").click();
  await page.getByTestId("output-format-svg").click();
  await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-format", "svg");
  await files.answerSave(files.path(name));
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-saved")).toContainText(name, { timeout: 90_000 });
  await page.getByTestId("output-done").click();
  return readFileSync(files.path(name), "utf8");
};
const pick = async (page: Page): Promise<void> => {
  await drawMenu(page);
  await page.getByTestId("drawing-hand-sketch").click();
  await expect(page.getByTestId("sheet-sketch-pick")).toBeVisible();
};
const opened = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("sheet-sketch-badge")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("sketch-column")).toBeVisible({ timeout: 30_000 });
};
/** A free place of the paper, as a share of the sheet. */
const onSheet = async (page: Page, x: number, y: number) => {
  const box = (await page.getByTestId("sheet-svg").first().boundingBox())!;
  return { x: box.x + box.width * x, y: box.y + box.height * y };
};
const click = async (page: Page, at: { x: number; y: number }): Promise<void> => {
  await page.mouse.move(at.x - 3, at.y - 3);
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await page.mouse.click(at.x, at.y);
};

for (const [mode, width] of [["light", 1440], ["dark", 1024]] as const) {
  const shot = (page: Page, name: string) => page.screenshot({ path: join(shots, `${name}-${mode}-${width}.png`), animations: "disabled" });

  test(`a sketch on the paper with the mouse (${mode}, ${width})`, async ({ app }) => {
    test.setTimeout(240_000);
    const page = await open(app, mode, width);
    await drawMenu(page);
    await shot(page, "menu");
    await page.getByTestId("drawing-hand-sketch").click();
    const view = (await sheetOf(page)).views.find((v) => v.kind === "front")!;
    const paper = (await page.getByTestId("sheet-svg").first().boundingBox())!;
    // Across the paper until the frame of the front view shows.
    const area = page.getByTestId("sheet-sketch-pick");
    for (let x = 0.3; x < 0.7 && (await area.getAttribute("data-carrier")) !== view.id; x += 0.03) await page.mouse.move(paper.x + paper.width * x, paper.y + paper.height * 0.33);
    await expect(area).toHaveAttribute("data-carrier", view.id);
    await shot(page, "carrier-view");
    const free = await onSheet(page, 0.03, 0.5);
    await page.mouse.move(free.x, free.y, { steps: 3 });
    await expect(page.getByTestId("sheet-sketch-pick")).toHaveAttribute("data-carrier", "paper");
    await shot(page, "carrier-paper");
    await page.mouse.click(free.x, free.y);
    await opened(page);
    // What a sheet does not have is not there.
    await expect(page.getByTestId("tool-row")).not.toContainText("Parameter");

    await page.keyboard.press("r");
    const a = await onSheet(page, 0.06, 0.2), b = await onSheet(page, 0.2, 0.32);
    await click(page, a);
    await click(page, b);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sheet-sketch").locator("path, line").first()).toBeAttached();
    await shot(page, "sketching");
    // The key of a body tool does nothing, and zoom keeps the sketch open.
    await page.keyboard.press("Escape");
    await page.keyboard.press("e");
    await expect(page.getByTestId("sheet-sketch-badge")).toBeVisible();
    await page.mouse.move(a.x, a.y);
    await page.mouse.wheel(0, -200);
    await shot(page, "zoomed");
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("sheet-sketch-badge")).toHaveCount(0);
    await ready(page);
    const [made] = await sketches(page);
    expect(made!.sketch.lines).toHaveLength(4);
    expect(made!.view).toBeUndefined();

    const thing = page.getByTestId("sheet-sketch-thing");
    await thing.focus();
    await page.keyboard.press("Enter");
    const bar = page.getByTestId("sheet-sketch-bar");
    await expect(bar).toBeVisible();
    await shot(page, "chosen");
    for (const [id, key] of [["wide", "wide"], ["dashed", "dashed"], ["dimensions", "showDimensions"]] as const) {
      await page.getByTestId(`sheet-sketch-${id}`).click();
      await expect.poll(async () => (await sketches(page))[0]![key]).toBe(true);
    }
    await ready(page);
    await shot(page, "bar-all");

    // Opened again it is in the address, and another workspace waits for its end.
    await page.getByTestId("sheet-sketch-edit").click();
    await opened(page);
    expect(page.url()).toContain(`sketch=${made!.id}`);
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.workspace.mode)).toBe("design");
    expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.workspace.sheetSketch)).toBeNull();
    expect(await sketches(page)).toHaveLength(1);
    expect(app.errors).toEqual([]);
  });
}

test("a sketch on a view with the mouse: a double click opens it, and it is open again after a reload", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await open(app, "dark", 1440, "en");
  await pick(page);
  const area = page.getByTestId("sheet-sketch-pick"), paper = (await page.getByTestId("sheet-svg").first().boundingBox())!;
  const front = (await sheetOf(page)).views.find((v) => v.kind === "front")!;
  let at = { x: 0, y: paper.y + paper.height * 0.33 };
  for (let x = 0.3; x < 0.7 && (await area.getAttribute("data-carrier")) !== front.id; x += 0.03) {
    at = { ...at, x: paper.x + paper.width * x };
    await page.mouse.move(at.x, at.y);
  }
  await page.mouse.click(at.x, at.y);
  await opened(page);
  await page.keyboard.press("c");
  await click(page, at);
  await page.screenshot({ path: join(shots, "view-centre-dark-en.png") });
  await click(page, { x: at.x + 30, y: at.y });
  await page.keyboard.press("Escape");
  await page.screenshot({ path: join(shots, "view-sketching-dark-en.png"), animations: "disabled" });
  await page.getByTestId("finish-sketch-palette").click();
  await ready(page);
  const [made] = await sketches(page);
  expect(made!.view).toBe(front.id);
  expect(made!.sketch.circles).toHaveLength(1);
  // The centre was set on a corner of the view and holds on to it.
  expect(made!.refs).toHaveLength(1);
  // On the ring itself.
  await page.mouse.dblclick(at.x, at.y - 30);
  await opened(page);
  await page.screenshot({ path: join(shots, "view-again-dark-en.png"), animations: "disabled" });
  await page.reload();
  await opened(page);
  await expect.poll(() => page.url()).toContain(`sketch=${made!.id}`);
  await page.getByTestId("finish-sketch-palette").click();
  await ready(page);
  expect(await sketches(page)).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

test("a sketch on a view with the keyboard alone", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await open(app, "light", 1440);
  await page.getByTestId("tool-drawingByHand").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("drawing-hand-sketch")).toBeVisible();
  await page.getByTestId("drawing-hand-sketch").focus();
  await page.keyboard.press("Enter");
  const area = page.getByTestId("sheet-sketch-pick");
  await expect(area).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(area).toHaveAttribute("data-carrier", "paper");
  await page.keyboard.press("ArrowRight");
  await expect(area).not.toHaveAttribute("data-carrier", "paper");
  const view = (await area.getAttribute("data-carrier"))!;
  await page.screenshot({ path: join(shots, "keyboard-carrier.png") });
  await page.keyboard.press("Enter");
  await opened(page);
  await page.keyboard.press("l");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.screenshot({ path: join(shots, "keyboard-sketching.png") });
  await expect(page.getByTestId("sheet-sketch-badge")).toBeVisible();
  const finish = page.getByTestId("finish-sketch-palette");
  await finish.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-sketch-badge")).toHaveCount(0);
  await ready(page);
  const [made] = await sketches(page);
  expect(made!.view).toBe(view);
  expect(made!.sketch.lines.length).toBeGreaterThan(0);
  const thing = page.getByTestId("sheet-sketch-thing");
  await thing.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await opened(page);
  await page.getByTestId("finish-sketch-palette").focus();
  await page.keyboard.press("Enter");
  await ready(page);
  await thing.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await sketches(page)).length).toBe(0);
  expect(app.errors).toEqual([]);
});

test("a sketch on a view follows the part, and one that lost its edge is red and not printed", async ({ app, files }) => {
  test.setTimeout(240_000);
  const page = await open(app, "light", 1440);
  await pick(page);
  const area = page.getByTestId("sheet-sketch-pick"), paper = (await page.getByTestId("sheet-svg").first().boundingBox())!;
  const front = (await sheetOf(page)).views.find((v) => v.kind === "front")!;
  let x = 0.3;
  for (; x < 0.7 && (await area.getAttribute("data-carrier")) !== front.id; x += 0.02) await page.mouse.move(paper.x + paper.width * x, paper.y + paper.height * 0.33);
  await page.mouse.click(paper.x + paper.width * (x - 0.02), paper.y + paper.height * 0.33);
  await opened(page);
  // A line above the foot of the bracket, then "collinear" with the upper edge of the foot, and one along its chamfer.
  await run(page, "sketch.line.add", { start: { x: 20, y: 25 }, end: { x: 50, y: 25 } });
  const ids = await page.evaluate(() => {
    const view = (window as unknown as Hooks).__halfcube.editor.getView(), at = (id: string) => view.projected!.points.find((p) => p.id === id)!;
    const top = view.projected!.lines.find((l) => Math.abs(at(l.p1).y - 6) < 1e-6 && Math.abs(at(l.p2).y - 6) < 1e-6)!;
    // The chamfer at the lower end of the foot.
    const chamfer = view.projected!.lines.find((l) => [l.p1, l.p2].every((id) => at(id).x > 58 && at(id).y < 2) && Math.abs(at(l.p1).x - at(l.p2).x) > 1)!;
    return { line: view.lines[0]!.id, edge: top.id, chamfer: chamfer.id };
  });
  await run(page, "sketch.constraint.add", { kind: "collinear", refs: [ids.line, ids.edge] });
  await run(page, "sketch.line.add", { start: { x: 20, y: 30 }, end: { x: 40, y: 45 } });
  const second = await page.evaluate(() => (window as unknown as Hooks).__halfcube.editor.getView().lines.at(-1)!.id);
  await run(page, "sketch.constraint.add", { kind: "parallel", refs: [second, ids.chamfer] });
  await page.screenshot({ path: join(shots, "follow-open.png"), animations: "disabled" });
  await page.getByTestId("finish-sketch-palette").click();
  await ready(page);
  const [made] = await sketches(page);
  expect(made!.refs?.length).toBeGreaterThan(0);
  const drawn = page.getByTestId("drawing-stage").locator(`[data-testid="sheet-svg"] [data-owner="sheetSketch"], [data-testid="sheet-svg"] [data-id="${made!.id}"]`).first();
  const thing = page.getByTestId("sheet-sketch-thing");
  // The lower end of what is drawn is the line on the foot.
  const lower = (box: { y: number; height: number }) => box.y + box.height;
  const before = (await drawn.boundingBox())!;

  // The foot gets thicker: the line goes up with its edge, and what is clicked goes with the line.
  const profile = "f26";
  const workspace = async (id: string): Promise<void> => {
    await page.getByTestId("workspace-button").click();
    await page.getByTestId(`workspace-${id}`).click();
  };
  await workspace("design");
  await run(page, "sketch.edit", { sketch: profile });
  await run(page, "sketch.dimension.set", { dimension: "d24", value: "9 mm" });
  await run(page, "sketch.finish", {});
  await workspace("drawing");
  await ready(page);
  await expect.poll(async () => Math.abs(lower((await drawn.boundingBox())!) - lower(before)), { timeout: 60_000 }).toBeGreaterThan(3);
  await ready(page);
  await page.screenshot({ path: join(shots, "follow-after.png"), animations: "disabled" });
  const line = (await drawn.boundingBox())!, hit = (await thing.boundingBox())!;
  expect(Math.abs(line.y + line.height / 2 - hit.y - hit.height / 2)).toBeLessThan(1);

  // Without the chamfers the second line has lost its edge: red on the sheet, told in words, and not in what is written.
  await page.evaluate(() => {
    const store = (window as unknown as { __halfcube: { model: { document: { commit(change: (doc: HalfCubeDocument) => HalfCubeDocument): void } } } }).__halfcube.model.document;
    store.commit((doc) => ({ ...doc, timeline: doc.timeline.filter((f) => f.type !== "chamfer") }));
  });
  await expect(drawn).toHaveAttribute("data-state", "lost", { timeout: 60_000 });
  await ready(page);
  await page.screenshot({ path: join(shots, "lost.png"), animations: "disabled" });
  const lost = await written(page, files, "lost.svg");
  await thing.focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("sheet-sketch-delete").click();
  await expect.poll(async () => (await sketches(page)).length).toBe(0);
  await ready(page);
  expect(await written(page, files, "bare.svg")).toBe(lost);
  expect(app.errors).toEqual([]);
});

const workspaceOf = (page: Page) => page.evaluate(() => {
  const { mode, sheetSketch } = (window as unknown as Hooks).__halfcube.model.commands.workspace;
  return { mode, open: sheetSketch !== null };
});
const drawingId = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.id);
/** Where a place of the open sketch is in the window. */
const placeOf = async (page: Page, u: number, v: number): Promise<{ x: number; y: number }> => {
  const table = (await page.getByTestId("drawing-table").boundingBox())!;
  const at = await page.evaluate(([a, b]) => (window as unknown as { __halfcube: { layer: { toScreen(u: number, v: number): { x: number; y: number } } } }).__halfcube.layer.toScreen(a, b), [u, v] as const);
  return { x: table.x + at.x, y: table.y + at.y };
};

test("a view that cannot carry a sketch says why, and the click goes on the paper", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await open(app, "light", 1440);
  await run(page, "drawing.view.add", { id: await drawingId(page), kind: "pictorial" });
  await ready(page);
  const view = (await sheetOf(page)).views.find((v) => v.kind === "pictorial")!;
  const box = (await page.getByTestId(`sheet-view-${view.id}`).boundingBox())!, middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await pick(page);
  await page.mouse.move(middle.x, middle.y, { steps: 4 });
  const hint = page.getByTestId("drawing-hand-hint");
  await expect(hint).toHaveAttribute("data-refused", "pictorial");
  await expect(hint).toContainText("Schrägbild");
  await expect(page.getByTestId("sheet-sketch-pick")).toHaveAttribute("data-carrier", "paper");
  await page.screenshot({ path: join(shots, "refused.png"), animations: "disabled" });
  await page.mouse.click(middle.x, middle.y);
  await opened(page);
  await expect(page.getByTestId("sheet-sketch-badge")).toContainText("auf dem Papier");
  expect(app.errors).toEqual([]);
});

test("another sheet, another drawing and another workspace finish the open sketch and keep it", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await open(app, "light", 1440);
  const first = await drawingId(page);
  await run(page, "drawing.sheet.add", { id: first });
  await run(page, "drawing.create", { component: "root" });
  const other = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![1]!.id);
  const row = (id: string) => page.locator(`[data-testid="browser-tree"] [data-testid^="tree-row-"][data-testid$="${id}"]`).first();
  await row(first).click();
  await ready(page);
  const begin = async (y: number): Promise<void> => {
    await run(page, "drawing.sketch.create", { id: first, sheet: (await sheetOf(page)).id });
    await opened(page);
    await run(page, "sketch.line.add", { start: { x: 40, y }, end: { x: 90, y } });
  };
  const ended = async (count: number): Promise<void> => {
    await expect(page.getByTestId("sheet-sketch-badge")).toHaveCount(0);
    expect((await workspaceOf(page)).open).toBe(false);
    expect(await sketches(page)).toHaveLength(count);
  };
  const tabs = page.getByTestId("sheet-tab");
  await tabs.first().click();
  await ready(page);
  await begin(60);
  await tabs.nth(1).click();
  await ended(1);
  expect(new URL(page.url()).searchParams.get("sheet")).not.toBe((await sheetOf(page)).id);

  await tabs.first().click();
  await ready(page);
  await begin(80);
  await row(other).click();
  await ended(2);
  await expect.poll(() => new URL(page.url()).searchParams.get("drawing")).toBe(other);

  await row(first).click();
  await ready(page);
  await tabs.first().click();
  await begin(100);
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-design").click();
  await ended(3);
  await expect.poll(async () => (await workspaceOf(page)).mode).toBe("design");
  expect(app.errors).toEqual([]);
});

test("a sketch of construction lines only stays pale on the sheet, can be chosen and is not written", async ({ app, files }) => {
  test.setTimeout(240_000);
  const page = await open(app, "light", 1440);
  const bare = await written(page, files, "bare.svg");
  await run(page, "drawing.sketch.create", { id: await drawingId(page), sheet: (await sheetOf(page)).id });
  await opened(page);
  await run(page, "sketch.line.add", { start: { x: 40, y: 220 }, end: { x: 100, y: 240 }, construction: true });
  await page.getByTestId("finish-sketch").click();
  await ready(page);
  const pale = page.getByTestId("sheet-sketch-pale"), thing = page.getByTestId("sheet-sketch-thing");
  await expect(pale).toBeVisible();
  await expect(thing).toHaveAttribute("data-shown", "pale");
  const box = (await pale.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("sheet-sketch-bar")).toBeVisible();
  await expect(page.getByTestId("sheet-sketch-helpers")).toBeVisible();
  await page.screenshot({ path: join(shots, "pale.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  expect(await written(page, files, "pale.svg")).toBe(bare);
  expect(app.errors).toEqual([]);
});

test("a line is made parallel to an edge of the view with the mouse, with the palette docked", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await open(app, "light", 1440);
  const front = (await sheetOf(page)).views.find((v) => v.kind === "front")!;
  await run(page, "drawing.sketch.create", { id: await drawingId(page), view: front.id });
  await opened(page);
  await run(page, "sketch.line.add", { start: { x: 25, y: 20 }, end: { x: 45, y: 35 } });

  // The palette goes to the right edge of the window and keeps its status and its button.
  const handle = (await page.getByTestId("panel-handle-palette").boundingBox())!, area = (await page.getByTestId("work-area").boundingBox())!;
  await page.mouse.move(handle.x + 40, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 52, handle.y + handle.height / 2 + 6, { steps: 3 });
  await page.mouse.move(area.x + area.width - 8, area.y + area.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByTestId("sketch-column")).toHaveAttribute("data-placement", "panel");
  await expect(page.getByTestId("dock-column-right").getByTestId("finish-sketch-palette")).toBeVisible();

  await page.getByTestId("tool-parallel").click();
  await click(page, await placeOf(page, 30, 23.75));
  // The upper edge of the foot, away from its corners.
  await click(page, await placeOf(page, 22, 6));
  const parallel = () => page.evaluate(() => (window as unknown as { __halfcube: { editor: { getView(): { constraints: { kind: string; refs: string[] }[] } } } }).__halfcube.editor.getView().constraints.find((c) => c.kind === "parallel")?.refs ?? []);
  await expect.poll(async () => (await parallel()).some((r) => r.startsWith("@edge:"))).toBe(true);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: join(shots, "docked.png"), animations: "disabled" });
  await page.getByTestId("dock-column-right").getByTestId("finish-sketch-palette").click();
  await ready(page);
  expect((await sketches(page))[0]!.refs).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

for (const [theme, mode] of [["kontrast", "light"], ["kontrast", "dark"], ["farbsicher", "light"], ["farbsicher", "dark"]] as const) {
  test(`an open sketch on a view in another theme (${theme}, ${mode})`, async ({ app }) => {
    test.setTimeout(240_000);
    const page = await open(app, mode, 1440, "de", theme);
    const front = (await sheetOf(page)).views.find((v) => v.kind === "front")!;
    await run(page, "drawing.sketch.create", { id: await drawingId(page), view: front.id });
    await opened(page);
    await run(page, "sketch.line.add", { start: { x: 20, y: 20 }, end: { x: 45, y: 35 } });
    await run(page, "sketch.circle.add", { center: { x: 30, y: 42 }, diameter: "10 mm" });
    await page.keyboard.press("r");
    await click(page, await placeOf(page, 80, 30));
    const at = await placeOf(page, 110, 10);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await expect(page.getByTestId("sketch-prompt")).toBeVisible();
    await page.screenshot({ path: join(shots, `theme-${theme}-${mode}.png`), animations: "disabled" });
    expect(app.errors).toEqual([]);
  });
}
