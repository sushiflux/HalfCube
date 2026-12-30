// A sheet that holds all of the fourth stage of drawings, built the way a user builds it: coordinate dimensions with their table of holes, a pitch circle, a table
// of changes with its sign, a filled pictorial view and a section whose line turns off once. Shared by the specs of this stage.
import type { Page } from "@playwright/test";
import type { DrawingSheet, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { boxOn, cylinderOn, documentWith, openScene, type OpenInspect } from "./inspect.ts";

/** A plate of 160 x 100 x 10 with four holes on a circle (f2 to f5) and one beside it (f6). */
export const plate = (): HalfCubeDocument => {
  const holes: readonly (readonly [number, number])[] = [[30, 0], [0, 30], [-30, 0], [0, -30], [55, 28]];
  return documentWith(
    [boxOn("f1", "Platte", [0, 0], [160, 100, 10], { body: "b1" }), ...holes.map(([x, y], i) => cylinderOn(`f${i + 2}`, `Loch ${i + 1}`, [x, y], 8, 30, { body: "b1", operation: "cut" }))],
    [{ id: "b1", name: "Platte", createdBy: "f1" }],
  );
};

export interface Hooks {
  __halfcube: {
    model: {
      document: { getSnapshot(): HalfCubeDocument };
      commands: { run(id: string, params?: object, options?: object): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: { message: string } }> };
    };
  };
}

export const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
export const drawingOf = async (page: Page) => (await documentOf(page)).drawings![0]!;
export const sheetOf = async (page: Page, index = 0): Promise<DrawingSheet> => (await drawingOf(page)).sheets[index]!;
export const viewOf = async (page: Page, kind: DrawingView["kind"]): Promise<DrawingView | undefined> => (await sheetOf(page)).views.find((v) => v.kind === kind);

export const run = async (page: Page, id: string, params: object = {}): Promise<Record<string, unknown>> => {
  const answer = await page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values, { source: "ui" }), [id, params] as const);
  expect(answer.ok, `${id}: ${answer.error?.message}`).toBe(true);
  return answer.result ?? {};
};

export const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
};

export const openDrawing = async (app: AppUnderTest, o: OpenInspect = {}, doc: HalfCubeDocument = plate()): Promise<void> => {
  await openScene(app, await app.page.context().newCDPSession(app.page), doc, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 }, ...o });
  await app.page.getByTestId("drawing-button").click();
  await ready(app.page);
  // A new sheet of a single part has no pictorial view yet.
  if (!(await viewOf(app.page, "pictorial"))) {
    const drawing = await drawingOf(app.page);
    await run(app.page, "drawing.view.add", { id: drawing.id, sheet: drawing.sheets[0]!.id, kind: "pictorial" });
    await ready(app.page);
  }
};

/** The middles of all things with this test id, left to right, then top to bottom. */
export const places = async (page: Page, testId: string): Promise<{ x: number; y: number }[]> => {
  await expect(page.getByTestId(testId).first()).toBeAttached();
  const found = await page.getByTestId(testId).evaluateAll((all) => all.map((el) => {
    const box = el.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }));
  return found.sort((a, b) => a.x - b.x || a.y - b.y);
};
export const click = (page: Page, p: { x: number; y: number }): Promise<void> => page.mouse.click(p.x, p.y);

/** Starts a tool of the menu "Draw" at a width where it has its own button. */
export const handTool = async (page: Page, name: string): Promise<void> => {
  await page.getByTestId("tool-drawingByHand").click();
  await page.getByTestId(`drawing-hand-${name}`).click();
  await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
};

/** The corners of the view from above on the screen: the lower of the two views at the left. Needs the ordinate tool. */
export const topCorners = async (page: Page): Promise<{ left: number; top: number; right: number; bottom: number }> => {
  const corners = await places(page, "sheet-coordinate-corner");
  const left = corners[0]!.x;
  const [, , upper, lower] = corners.filter((c) => c.x < left + 2).sort((a, b) => a.y - b.y);
  const right = Math.max(...corners.filter((c) => Math.abs(c.y - lower!.y) < 2).map((c) => c.x));
  return { left, top: upper!.y, right, bottom: lower!.y };
};

export const onPaper = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.getByTestId("drawing-paper").locator("svg").first().evaluate((svg: SVGSVGElement, at) => {
    const box = svg.getBoundingClientRect(), k = box.width / svg.viewBox.baseVal.width;
    return { x: box.x + at.x * k, y: box.y + at.y * k };
  }, { x, y });

// ---- the steps, each of them one step of undo --------------------------------------------------------------------------

export async function addOrdinates(page: Page): Promise<void> {
  await handTool(page, "ordinate");
  const view = await topCorners(page);
  await click(page, { x: view.left, y: view.bottom });
  for (const dot of await places(page, "sheet-coordinate-hole")) await click(page, dot);
  await page.getByTestId("drawing-hand-table").click();
  await page.getByTestId("drawing-hand-done").click();
  await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
  await ready(page);
}

export async function addPitchCircle(page: Page): Promise<void> {
  const before = (await sheetOf(page)).centres?.length ?? 0;
  await handTool(page, "pitch");
  const dots = await places(page, "sheet-coordinate-hole");
  for (const dot of dots.slice(0, -1)) await click(page, dot);
  await page.getByTestId("drawing-hand-done").click();
  await expect.poll(async () => (await sheetOf(page)).centres?.length ?? 0).toBe(before + 1);
  await ready(page);
}

export async function addRevisionRow(page: Page): Promise<void> {
  await run(page, "drawing.revision.add", { id: (await drawingOf(page)).id, mark: "A", text: "Bohrung versetzt" });
  await ready(page);
}

export async function addRevisionMark(page: Page): Promise<void> {
  await handTool(page, "mark");
  const at = await onPaper(page, 250, 60);
  await page.mouse.move(at.x, at.y);
  await expect(page.getByTestId("sheet-mark-preview")).toBeVisible();
  await click(page, at);
  await expect.poll(async () => (await sheetOf(page)).revisionMarks?.length).toBe(1);
  await ready(page);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

export async function shadePictorial(page: Page): Promise<void> {
  const id = (await viewOf(page, "pictorial"))!.id;
  await page.getByTestId(`sheet-view-${id}`).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("sheet-bar-shaded").click();
  await expect.poll(async () => (await viewOf(page, "pictorial"))!.shaded).toBe(true);
  await ready(page);
  await expect(page.getByTestId("drawing-paper").locator("svg image").first()).toBeAttached({ timeout: 60_000 });
  await page.keyboard.press("Escape");
}

/** A section through the view from above whose line comes from the top, goes to the middle and turns off down to the right. */
export async function addBentSection(page: Page): Promise<void> {
  const top = (await viewOf(page, "top"))!;
  const box = (await page.getByTestId(`sheet-view-${top.id}`).boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }, k = box.width / 160;
  await page.getByTestId("tool-drawingSection").click();
  await page.getByTestId("drawing-bend").click();
  await page.mouse.click(middle.x, box.y - 6);
  await page.mouse.click(middle.x, middle.y);
  await page.mouse.click(middle.x + 40 * k, middle.y + 30 * k);
  await expect(page.getByTestId("drawing-hint")).toContainText("wo der Schnitt liegen soll");
  const free = await onPaper(page, 322, 205);
  await page.mouse.move(free.x, free.y, { steps: 4 });
  await page.mouse.click(free.x, free.y);
  await expect.poll(async () => (await viewOf(page, "section"))?.cut?.bend !== undefined).toBe(true);
  await ready(page);
  await page.keyboard.press("Escape");
}

export const FOURTH_STEPS = [addOrdinates, addPitchCircle, addRevisionRow, addRevisionMark, shadePictorial, addBentSection] as const;

/** Everything on the sheet, step by step. Returns the drawings before the first step and after each of them. */
export async function buildFourth(page: Page): Promise<string[]> {
  const snapshot = async (): Promise<string> => JSON.stringify((await documentOf(page)).drawings);
  const states = [await snapshot()];
  for (const step of FOURTH_STEPS) {
    await step(page);
    states.push(await snapshot());
  }
  return states;
}

/** A section along the middle of the plate, through two of its holes, with a distance from its left end to the wall of the hole at x = -30. */
export async function sectionWithHoleDistance(page: Page): Promise<{ view: string; dimension: string }> {
  const id = (await drawingOf(page)).id;
  const top = (await viewOf(page, "top"))!;
  const view = (await run(page, "drawing.view.section", { id, view: top.id, points: [{ u: -90, v: 0 }, { u: 90, v: 0 }] })).view as string;
  await ready(page);
  const made = await run(page, "drawing.dimension.add", {
    id,
    view,
    kind: "distance",
    axis: "horizontal",
    a: { kind: "extent", axis: "x", end: "low" },
    b: { kind: "face", at: { body: "b1" }, face: "f4:side", side: "low" },
    place: { kind: "row", side: "below", row: 1 },
  });
  await ready(page);
  return { view, dimension: (made.dimension as { id: string }).id };
}
