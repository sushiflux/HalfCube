// Sections, details and shortened views on the sheet of the program: a cutting line is drawn and its section put down, the line is moved, gets a step and is turned,
// a body is left whole and cut again, a detail is drawn and its scale changed, a view is shortened. Every action is one undo step. In light and in dark.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DrawingSheet, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const corner = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "cabinet-corner.json"), "utf8")) as { document: HalfCubeDocument }).document;

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } };
}

const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const viewOf = async (page: Page, kind: DrawingView["kind"]): Promise<DrawingView | undefined> => (await sheetOf(page)).views.find((v) => v.kind === kind);
const undo = (page: Page) => page.keyboard.press("Control+z");

const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

/** Where a place of the paper, in mm, lies on the screen. */
const onPaper = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.getByTestId("drawing-paper").locator("svg").first().evaluate((svg: SVGSVGElement, at) => {
    const box = svg.getBoundingClientRect(), k = box.width / svg.viewBox.baseVal.width;
    return { x: box.x + at.x * k, y: box.y + at.y * k };
  }, { x, y });

/** A point on the drawn piece of a cutting line, this far along it. */
const onPiece = (page: Page, testId: string, part: number): Promise<{ x: number; y: number }> =>
  page.getByTestId(testId).locator("path").last().evaluate((path: SVGPathElement, at) => {
    const point = path.getPointAtLength(path.getTotalLength() * at).matrixTransform(path.getScreenCTM()!);
    return { x: point.x, y: point.y };
  }, part);

for (const mode of ["light", "dark"] as const) {
  test(`sections, details and shortened views (${mode})`, async ({ app }, info) => {
    test.setTimeout(300_000);
    const { page } = app;
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${mode}.png`) });
    await openScene(app, await page.context().newCDPSession(page), corner, 3, { lang: "de", mode, scale: 1, size: { width: 1440, height: 900 } });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    const made = await sheetOf(page);
    const top = (await viewOf(page, "top"))!, front = (await viewOf(page, "front"))!;
    const box = (await page.getByTestId(`sheet-view-${top.id}`).boundingBox())!;
    const frontBox = (await page.getByTestId(`sheet-view-${front.id}`).boundingBox())!;
    const hint = page.getByTestId("drawing-hint"), status = page.getByTestId("status-selection"), bar = page.getByTestId("sheet-bar");
    const level = box.y + box.height * 0.8;

    // ---------------------------------------------------------------- the line, step by step, and Esc back
    await page.getByTestId("tool-drawingSection").click();
    await expect(hint).toContainText("Klick den Anfang der Schnittlinie");
    await page.mouse.click(box.x - 12, level);
    await expect(hint).toContainText("Klick das Ende der Linie");
    await page.mouse.move(box.x + box.width * 0.6, level);
    await expect(page.getByTestId("sheet-section-draft").locator("text")).toHaveText(["A"]);
    await shot("line");
    await page.mouse.click(box.x + box.width + 12, level);
    await expect(page.getByTestId("drawing-finish-line")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hint).toContainText("Klick das Ende der Linie");
    await page.mouse.click(box.x + box.width + 12, level);
    await page.getByTestId("drawing-finish-line").click();
    await expect(hint).toContainText("wo der Schnitt liegen soll");
    expect(await sheetOf(page)).toEqual(made);
    const free = await onPaper(page, 330, 170);
    await page.mouse.move(free.x, free.y, { steps: 4 });
    await shot("place");
    await page.mouse.click(free.x, free.y);
    await expect.poll(async () => (await viewOf(page, "section"))?.letter).toBe("A");
    await expect(hint).toHaveCount(0);
    await ready(page);
    const section = (await viewOf(page, "section"))!;
    // Nothing else moved.
    expect((await sheetOf(page)).views.filter((v) => v.id !== section.id)).toEqual(made.views);
    await undo(page);
    await expect.poll(async () => await sheetOf(page)).toEqual(made);
    await page.keyboard.press("Control+y");
    await expect.poll(async () => (await viewOf(page, "section"))?.id).toBe(section.id);
    await ready(page);

    // ---------------------------------------------------------------- the line is moved, gets a step and is turned
    const grab = await onPiece(page, `sheet-cut-${section.id}-0`, 0.7);
    await page.mouse.click(grab.x, grab.y);
    await expect(status).toContainText("Auswahl: Schnitt A–A");
    await expect(bar).toContainText("Blickrichtung umdrehen");
    await shot("chosen");
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x, grab.y - 40, { steps: 5 });
    expect((await viewOf(page, "section"))!.cut).toEqual(section.cut);
    await expect(bar).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.legs[0]!.at).toBeGreaterThan(section.cut!.legs[0]!.at + 10);
    await undo(page);
    await expect.poll(async () => (await viewOf(page, "section"))!.cut).toEqual(section.cut);

    await page.getByTestId("sheet-bar-flip").click();
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.flip).toBe(true);
    await undo(page);
    await page.getByTestId("sheet-bar-more").click();
    await page.getByTestId("sheet-bar-letter").fill("k");
    await page.getByTestId("sheet-bar-letter").press("Enter");
    await expect(page.getByTestId("sheet-bar-name")).toHaveText("Schnitt K–K");
    await page.getByTestId("sheet-bar-letter").fill("7");
    await page.getByTestId("sheet-bar-letter").press("Enter");
    await expect(page.getByTestId("status-bar")).toContainText("Nimm einen oder zwei Buchstaben von A bis Z.");
    await page.getByTestId("sheet-bar-step").click();
    // The refusal belongs to the letter: with the next thing that is started it is gone.
    await expect(page.getByTestId("status-bar")).not.toContainText("Nimm einen oder zwei Buchstaben");
    await expect(hint).toContainText("wo die Stufe sein soll");
    await page.mouse.click(grab.x - 60, grab.y);
    await page.mouse.move(grab.x, grab.y - 60, { steps: 4 });
    await shot("step");
    await page.mouse.click(grab.x, grab.y - 60);
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.legs.length).toBe(2);
    await undo(page);
    await expect.poll(async () => (await viewOf(page, "section"))!.cut).toEqual(section.cut);
    await ready(page);

    // ---------------------------------------------------------------- a body is left whole, and cut again
    const face = page.locator(`[data-testid^="sheet-hatch-${section.id}-"]`).first();
    await face.focus();
    await page.keyboard.press("Enter");
    await shot("face");
    await page.getByTestId("sheet-bar-keep").click();
    await expect(page.getByTestId("status-bar")).toContainText("wird nicht mehr geschnitten");
    await ready(page);
    await page.getByTestId(`sheet-view-${section.id}`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("sheet-bar-kept").click();
    await shot("kept");
    await page.getByTestId("sheet-bar-kept-panel").getByRole("checkbox").first().click();
    await expect(page.getByTestId("sheet-bar-kept")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // ---------------------------------------------------------------- a detail and its scale
    await page.getByTestId("tool-drawingDetail").click();
    await page.mouse.move(frontBox.x + 34, frontBox.y + frontBox.height - 16);
    await page.mouse.down();
    await page.mouse.move(frontBox.x + 60, frontBox.y + frontBox.height - 16, { steps: 4 });
    await shot("circle");
    await page.mouse.up();
    await expect(hint).toContainText("wo die Einzelheit liegen soll");
    const place = await onPaper(page, 60, 210);
    await page.mouse.move(place.x, place.y, { steps: 3 });
    await page.mouse.click(place.x, place.y);
    await expect.poll(async () => (await viewOf(page, "detail"))?.letter).toBe("Z");
    const detail = (await viewOf(page, "detail"))!;
    await page.getByTestId(`sheet-circle-${detail.id}`).focus();
    await page.keyboard.press("Enter");
    await expect(status).toContainText("Auswahl: Einzelheit Z");
    // Its rim changes the size and leaves the centre.
    const rim = (await page.getByTestId("sheet-circle-rim").boundingBox())!;
    await page.mouse.move(rim.x + rim.width / 2, rim.y + rim.height / 2);
    await page.mouse.down();
    await page.mouse.move(rim.x + rim.width / 2 + 24, rim.y + rim.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await viewOf(page, "detail"))!.circle!.radius).toBeGreaterThan(detail.circle!.radius);
    const wider = (await viewOf(page, "detail"))!.circle!;
    expect([wider.u, wider.v]).toEqual([detail.circle!.u, detail.circle!.v]);
    await undo(page);
    await expect.poll(async () => (await viewOf(page, "detail"))!.circle).toEqual(detail.circle);
    await page.getByTestId("sheet-bar-scale").click();
    await shot("scale");
    await page.getByTestId("sheet-bar-scale-5-1").click();
    await expect.poll(async () => (await viewOf(page, "detail"))!.scale).toEqual({ paper: 5, model: 1 });
    await page.getByTestId("sheet-bar-delete").click();
    await expect.poll(async () => await viewOf(page, "detail")).toBeUndefined();

    // ---------------------------------------------------------------- shortened and whole again
    await page.getByTestId(`sheet-view-${front.id}`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("sheet-bar-shorten").click();
    await expect.poll(async () => (await viewOf(page, "front"))!.shorten !== undefined).toBe(true);
    await shot("shortened");
    await page.getByTestId("sheet-bar-shorten").click();
    await expect.poll(async () => (await viewOf(page, "front"))!.shorten).toBeUndefined();
  });
}

test("a section is drawn with the keyboard alone, and a line beside every view is refused", async ({ app }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), corner, 3, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  const top = (await viewOf(page, "top"))!;
  await page.getByTestId("tool-drawingSection").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-section-area")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  for (let i = 0; i < 13; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("drawing-hint")).toContainText("wo der Schnitt liegen soll");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await viewOf(page, "section"))?.from).toBe(top.id);

  await page.getByTestId("tool-drawingSection").click();
  const far = await onPaper(page, 395, 25);
  await page.mouse.click(far.x, far.y);
  await expect(page.getByTestId("status-bar")).toContainText("Fang die Linie neben oder auf einer Ansicht an");
  // A right click takes the last step back and never leaves the tool.
  await page.mouse.click(far.x, far.y, { button: "right" });
  await expect(page.getByTestId("tool-drawingSection")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("drawing-hint")).toHaveCount(0);
});

interface Program {
  __halfcube: {
    model: {
      commands: { run(id: string, params: unknown, options: unknown): Promise<{ ok: boolean }> };
      drawings: { getState(): { scene: { dimensions: Map<string, { state: string; value: number }>; warnings: { kind: string }[]; marks: { kind: string; text?: string; screenOnly?: boolean }[] } | null } };
    };
  };
}

test("a dimension and a note hold on the lines of a cut", async ({ app }, info) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), corner, 3, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  const run = async (id: string, params: Record<string, unknown>): Promise<void> => {
    const answer = await page.evaluate(([name, values]) => {
      const { model } = (window as unknown as Program).__halfcube;
      const drawing = (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.id;
      return model.commands.run(name, { id: drawing, ...values }, { source: "ui" });
    }, [id, params] as const);
    expect(answer).toMatchObject({ ok: true });
  };
  const top = (await viewOf(page, "top"))!;
  await run("drawing.view.section", { view: top.id, points: [{ u: -20, v: 60 }, { u: 260, v: 60 }] });
  await ready(page);
  const section = (await viewOf(page, "section"))!, before = (await sheetOf(page)).dimensions.length;

  // The thickness of the cut board with one click on its end.
  await page.getByTestId("tool-drawingDimension").click();
  const lines = page.locator(`[data-testid="sheet-edge"][data-view="${section.id}"][data-cut="true"]`);
  await expect(lines.first()).toBeAttached();
  const upright: { x: number; y: number; height: number }[] = await lines.evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).filter((b) => b.width < b.height).map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2, height: b.height })));
  const end = upright.sort((a, b) => b.x - a.x)[0]!;
  await page.mouse.click(end.x, end.y);
  await expect(page.getByTestId("drawing-hint")).toContainText("Klick dorthin, wo das Maß stehen soll");
  await page.mouse.move(end.x + 30, end.y, { steps: 3 });
  await page.screenshot({ path: info.outputPath("cut-placing.png") });
  await page.mouse.click(end.x + 30, end.y);
  await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(before + 1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const made = (await sheetOf(page)).dimensions.at(-1)!;
  expect([made.view, made.a.kind, made.b?.kind, made.was]).toEqual([section.id, "face", "face", 19]);

  // A note on a line of the cut.
  await page.getByTestId("tool-drawingNote").click();
  await page.getByTestId("sheet-text").fill("Kante brechen");
  await page.getByTestId("sheet-text-attach").click();
  await page.locator('[data-testid="sheet-attach-edge"][data-cut="true"]').first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-callout")).toHaveCount(1);
  expect((await sheetOf(page)).callouts![0]!.spot.kind).toBe("cut");

  // Both are still there, on paper too, when the cutting line lies elsewhere.
  const held = () =>
    page.evaluate((id) => {
      const { scene } = (window as unknown as Program).__halfcube.model.drawings.getState();
      const d = scene?.dimensions.get(id);
      return { state: d?.state, value: d && Math.round(d.value * 100) / 100, lost: scene?.warnings.some((w) => w.kind === "calloutLost"), written: scene?.marks.some((m) => m.kind === "text" && m.text === "Kante brechen" && !m.screenOnly) };
    }, made.id);
  await ready(page);
  expect(await held()).toEqual({ state: "ok", value: 19, lost: false, written: true });
  await run("drawing.view.editSection", { view: section.id, move: { leg: 0, at: section.cut!.legs[0]!.at + 25 } });
  await ready(page);
  await expect.poll(held).toEqual({ state: "ok", value: 19, lost: false, written: true });
  await page.screenshot({ path: info.outputPath("cut-dimension-note.png") });
  expect(app.errors).toEqual([]);
});
