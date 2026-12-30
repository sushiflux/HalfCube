// Two things of the views of a sheet in the program: the pictorial view filled with the colours of its bodies, and a section whose line turns off once. The line is
// drawn point by point, its bend is changed by its handles, dimensions hold in either part and none reaches over the bend, and the bend is taken out again. The new
// rows of the menu "Draw" are found by the command search too. In light and in dark.
import type { Page } from "@playwright/test";
import type { DrawingSheet, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { cylinderOn, documentWith, openScene } from "../support/inspect.ts";

/** A disc of 160 x 20 with a hole in the middle and six round it on a circle of 120. */
const flange = (): HalfCubeDocument =>
  documentWith(
    [
      cylinderOn("f1", "Scheibe", [0, 0], 160, 20, { body: "b1" }),
      cylinderOn("f2", "Nabe", [0, 0], 40, 20, { body: "b1", operation: "cut" }),
      ...[90, 30, -30, -90, -150, 150].map((angle, i) =>
        cylinderOn(`f${i + 3}`, `Loch ${i + 1}`, [60 * Math.cos((angle * Math.PI) / 180), 60 * Math.sin((angle * Math.PI) / 180)], 18, 20, { body: "b1", operation: "cut" }),
      ),
    ],
    [{ id: "b1", name: "Flansch", createdBy: "f1" }],
  );

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument }; commands: { run(id: string, params: unknown, options: unknown): Promise<{ ok: boolean }> } } };
}

const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const viewOf = async (page: Page, kind: DrawingView["kind"]): Promise<DrawingView | undefined> => (await sheetOf(page)).views.find((v) => v.kind === kind);

const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

const onPaper = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.getByTestId("drawing-paper").locator("svg").first().evaluate((svg: SVGSVGElement, at) => {
    const box = svg.getBoundingClientRect(), k = box.width / svg.viewBox.baseVal.width;
    return { x: box.x + at.x * k, y: box.y + at.y * k };
  }, { x, y });

for (const mode of ["light", "dark"] as const) {
  test(`shaded pictorial view and a section with a bend (${mode})`, async ({ app }, info) => {
    test.setTimeout(400_000);
    const { page } = app;
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${mode}.png`) });

    await openScene(app, await page.context().newCDPSession(page), flange(), 1, { lang: "de", mode, scale: 1, size: { width: 1440, height: 900 } });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    const hint = page.getByTestId("drawing-hint"), status = page.getByTestId("status-bar");

    // ---------------------------------------------------------------- shaded
    if (!(await viewOf(page, "pictorial"))) {
      const answer = await page.evaluate(() => {
        const { model } = (window as unknown as Model).__halfcube, drawing = model.document.getSnapshot().drawings![0]!;
        return model.commands.run("drawing.view.add", { id: drawing.id, sheet: drawing.sheets[0]!.id, kind: "pictorial" }, { source: "ui" });
      });
      expect(answer).toMatchObject({ ok: true });
      await ready(page);
    }
    const pictorial = (await viewOf(page, "pictorial"))!;
    await page.getByTestId(`sheet-view-${pictorial.id}`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("sheet-bar-shaded").click();
    await expect.poll(async () => (await viewOf(page, "pictorial"))!.shaded).toBe(true);
    await ready(page);
    await expect(page.getByTestId("drawing-paper").locator("svg image").first()).toBeAttached({ timeout: 60_000 });
    await shot("shaded");
    const top = (await viewOf(page, "top"))!;
    await page.getByTestId(`sheet-view-${top.id}`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-bar-hidden")).toBeVisible();
    await expect(page.getByTestId("sheet-bar-shaded")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // ---------------------------------------------------------------- the line with a bend
    const box = (await page.getByTestId(`sheet-view-${top.id}`).boundingBox())!;
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }, pcd = (box.width / 2) * (60 / 80);
    const hole = (angle: number) => ({ x: middle.x + pcd * Math.cos((angle * Math.PI) / 180), y: middle.y - pcd * Math.sin((angle * Math.PI) / 180) });
    await page.getByTestId("tool-drawingSection").click();
    await page.getByTestId("drawing-bend").click();
    await page.mouse.click(middle.x, box.y - 6);
    await expect(hint).toContainText("an der die Linie abknickt");
    await page.mouse.click(middle.x, middle.y);
    await expect(hint).toContainText("Ende der Linie hinter dem Knick");
    // Straight on is no bend: the point is not taken and the hint stays.
    await page.mouse.click(middle.x, box.y + box.height + 14);
    await expect(status).toContainText("knickt die Linie nicht ab");
    await page.mouse.move(hole(-30).x, hole(-30).y, { steps: 4 });
    await shot("bend-drawing");
    await page.mouse.click(hole(-30).x, hole(-30).y);
    await expect(hint).toContainText("wo der Schnitt liegen soll");
    const free = await onPaper(page, 322, 205);
    await page.mouse.move(free.x, free.y, { steps: 4 });
    await shot("bend-place");
    await page.mouse.click(free.x, free.y);
    await expect.poll(async () => (await viewOf(page, "section"))?.cut?.bend !== undefined).toBe(true);
    await ready(page);
    const section = (await viewOf(page, "section"))!;
    expect(section.cut!.legs).toHaveLength(1);
    expect(section.cut!.bend!.toHold).toBeDefined();
    expect(section.cut!.bend!.hold).toBeDefined();
    await shot("bend-section");

    // ---------------------------------------------------------------- its handles, by pointer and by keys, and the bar
    await page.getByTestId(`sheet-cut-${section.id}-bend`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId(`sheet-cut-${section.id}-far`)).toBeAttached();
    await shot("bend-chosen");
    await expect(page.getByTestId("sheet-bar-half")).toHaveAttribute("aria-disabled", "true");
    await page.getByTestId("sheet-bar-half").hover({ force: true });
    await page.waitForTimeout(800);
    await shot("bend-locked");
    const far = (await page.getByTestId(`sheet-cut-${section.id}-far`).boundingBox())!;
    await page.mouse.move(far.x + far.width / 2, far.y + far.height / 2);
    await page.mouse.down();
    await page.mouse.move(hole(-90 + 40).x, hole(-90 + 40).y, { steps: 6 });
    await shot("bend-dragging");
    await page.mouse.up();
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.bend!.to).not.toEqual(section.cut!.bend!.to);
    await ready(page);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await viewOf(page, "section"))!.cut).toEqual(section.cut);
    await ready(page);
    await page.getByTestId(`sheet-cut-${section.id}-corner`).focus();
    await page.keyboard.press("Shift+ArrowUp");
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.bend!.at).not.toBe(section.cut!.bend!.at);
    await ready(page);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await viewOf(page, "section"))!.cut).toEqual(section.cut);
    await ready(page);
    await page.getByTestId(`sheet-cut-${section.id}-bend`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("sheet-bar-more").click();
    await shot("bend-more");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // ---------------------------------------------------------------- dimensions in both parts, none over the bend
    await page.getByTestId("tool-drawingDimension").click();
    const lines = page.locator(`[data-testid="sheet-edge"][data-view="${section.id}"][data-cut="true"]`);
    await expect(lines.first()).toBeAttached();
    const upright: { x: number; y: number }[] = (await lines.evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).filter((b) => b.width < b.height).map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })))).sort((a, b) => a.x - b.x);
    const left = upright[0]!, right = upright.at(-1)!;
    const before = (await sheetOf(page)).dimensions.length;
    for (const [at, away] of [[left, -30], [right, 30]] as const) {
      await page.mouse.click(at.x, at.y);
      await expect(hint).toContainText("wo das Maß stehen soll");
      await page.mouse.move(at.x + away, at.y, { steps: 3 });
      await shot(away < 0 ? "dimension-left" : "dimension-right");
      await page.mouse.click(at.x + away, at.y);
      await ready(page);
    }
    await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(before + 2);
    const made = (await sheetOf(page)).dimensions.slice(-2);
    expect(made.filter((d) => d.arm === "second")).toHaveLength(1);
    await page.keyboard.press("Escape");
    await page.getByTestId("tool-drawingDimension").click();
    await page.mouse.click(left.x, left.y);
    await page.mouse.click(right.x, right.y);
    await expect(status).toContainText("über den Knick");
    await shot("over-bend");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // ---------------------------------------------------------------- the bend is taken out, with its dimension
    await page.getByTestId(`sheet-cut-${section.id}-bend`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("sheet-bar-more").click();
    await page.getByTestId("sheet-bar-unbend").click();
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.bend).toBeUndefined();
    await expect(status).toContainText("1 Maß dahinter ist mit weggefallen");
    // The row is gone with the bend: its panel closes and the button of the panel has the focus.
    await expect(page.getByTestId("sheet-bar-more-panel")).toHaveCount(0);
    await expect(page.getByTestId("sheet-bar-more")).toBeFocused();
    await ready(page);
    await shot("unbent");
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await viewOf(page, "section"))!.cut).toEqual(section.cut);
    await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(before + 2);
    await ready(page);

    // ---------------------------------------------------------------- the menu "Draw" and the search
    await page.getByTestId("tool-drawingByHand").click();
    await expect(page.getByTestId("drawing-hand-menu")).toBeVisible();
    await shot("menu");
    await page.keyboard.press("Escape");
    await page.keyboard.press("s");
    await page.keyboard.type("Lochkreis");
    await shot("search");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("drawing-hand-hint")).toContainText("Bohrungen");
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });
}
