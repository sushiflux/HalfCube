// what the tools say AFTER a step and in between, in the real program (native engine, protocol 9): the note in the hint line
// that names what a trim or a rounding took away (a dimension of the removed stretch) - complete, in its own line, until the next click or key and
// without moving anything; the preview of the trim that goes away with an undo while the pointer rests; the offset dimension that makes the sketch
// impossible (the refusal offers no "reference dimension"); the status line of a sketch with a very long name at the narrowest window width.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNothingMoved, snapshot } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { addShape, command, openMain, openSketch, settled } from "../support/sketch-drive.ts";
import {
  chooseModify,
  clickUV,
  dimensionsOfKind,
  expectRefusal,
  expectUnchanged,
  fieldAlert,
  fingerprint,
  hintId,
  hintText,
  hoverAt,
  lineBetween,
  neighbours,
  readSketch,
  refusalDialog,
  undoRestores,
  type Lang,
} from "../support/sketch-modify.ts";

const dropped = (lang: Lang): RegExp => (lang === "de" ? /^Entfallen: d\d+ \(Länge\)/ : /^Removed: d\d+ \(Length\)/);

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`trim: a dimension of the removed stretch is named in the hint line, complete, until the next key; the tool stays; nothing moves (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 }, length: "60 mm" });
    await command(page, "sketch.line.add", { start: { x: -60, y: 10 }, end: { x: -60, y: 70 } });
    const first = await readSketch(page);
    expect(first.dimensions).toHaveLength(1);
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);
    await chooseModify(page, "trim");
    await clickUV(page, -40, 40);
    await expect.poll(() => hintId(page)).toBe("lines");
    await expect(hintText(page)).toHaveText(dropped(lang));
    // Nothing of the window moved: the hint line grows in its own column.
    const calmWithoutHint = Object.fromEntries(Object.entries(calm.boxes).filter(([name]) => name !== "prompt"));
    const during = await snapshot(page, neighbours(page));
    expectNothingMoved({ ...calm, boxes: calmWithoutHint }, { ...during, boxes: Object.fromEntries(Object.entries(during.boxes).filter(([name]) => name !== "prompt")) }, `trim ${lang}: the note after the step`);
    await expectNoHorizontalOverflow(page, `trim ${lang}: the note after the step`);
    // The note stays while the pointer moves, and goes with the next click.
    await hoverAt(page, -70, 55);
    await expect(hintText(page)).toHaveText(dropped(lang));
    await clickUV(page, -20, 10);
    await expect.poll(() => hintId(page)).not.toBe("lines");
    // The line is cut, its dimension is gone, the tool is still the trim tool.
    const after = await readSketch(page);
    expect(after.dimensions).toHaveLength(0);
    expect(app.errors).toEqual([]);
  });

  test(`trim: the note after the step stays for a pure modifier key and goes with any other key, also one nothing uses (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 }, length: "60 mm" });
    await command(page, "sketch.line.add", { start: { x: -60, y: 10 }, end: { x: -60, y: 70 } });
    await settled(page);
    await chooseModify(page, "trim");
    await clickUV(page, -40, 40);
    await expect.poll(() => hintId(page)).toBe("lines");
    // Shift, Alt and Ctrl are held while the pointer works: the note stays.
    for (const modifier of ["Shift", "Alt", "Control"]) {
      await page.keyboard.press(modifier);
      await expect(hintText(page)).toHaveText(dropped(lang));
    }
    // A key that nothing uses takes the note away at once, without a click or a pointer move.
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => hintId(page)).not.toBe("lines");
    expect(app.errors).toEqual([]);
  });

  test(`fillet: the lengths of the two lines that the rounding shortens are named in the hint line after the step (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 20 }, corner2: { x: -20, y: 60 } });
    const s = await readSketch(page);
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [-80, 20], [-20, 20])], value: "60 mm" });
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [-20, 20], [-20, 60])], value: "40 mm" });
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "fillet");
    await clickUV(page, -20, 20);
    await page.keyboard.type("5");
    await expect(fieldAlert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);
    await expect.poll(() => hintId(page)).toBe("lines");
    const text = await hintText(page).innerText();
    expect(text).toMatch(dropped(lang));
    // Both lengths, complete (the note is not cut and not shortened to the first one).
    expect(text.match(/\bd\d+\b/g)).toHaveLength(2);
    await expectNoHorizontalOverflow(page, `fillet ${lang}: the note after the step`);
    await undoRestores(page, before);
    expect(app.errors).toEqual([]);
  });
}

/**
 * Watches what the sketch layer is told to draw as the preview of the tool (the piece a trim would take away): the dev channel hands out the layer of
 * the window, its setPreview is wrapped to remember the last value. Call once after the sketch is open.
 */
async function watchPreview(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __halfcube: { layer: { setPreview(p: unknown): void } }; __qaPreview?: unknown };
    const layer = w.__halfcube.layer;
    const original = layer.setPreview.bind(layer);
    w.__qaPreview = null;
    layer.setPreview = (p: unknown) => {
      w.__qaPreview = p;
      original(p);
    };
  });
}
const previewShown = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as { __qaPreview?: unknown }).__qaPreview !== null && (window as unknown as { __qaPreview?: unknown }).__qaPreview !== undefined);

test("trim: the preview of the piece under the resting pointer goes away with Ctrl+Z (nothing cuts the line any more); the second line comes back with Ctrl+Y", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 } });
  await command(page, "sketch.line.add", { start: { x: -60, y: 10 }, end: { x: -60, y: 70 } });
  await watchPreview(page);
  await chooseModify(page, "trim");
  await hoverAt(page, -40, 40);
  await expect.poll(() => previewShown(page)).toBe(true);
  // The pointer does not move: the second line goes (undo), so nothing cuts the first one any more and the piece is not shown.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(1);
  await expect.poll(() => previewShown(page)).toBe(false);
  // The hint line says it as well, without a pointer move: nothing cuts the line any more, so there is nothing to trim there.
  await expect.poll(() => hintId(page)).toBe("trimNothing");
  await page.keyboard.press("Control+y");
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(2);
  // The first small move over the piece shows it again.
  await hoverAt(page, -41, 40);
  await expect.poll(() => previewShown(page)).toBe(true);
  await expect.poll(() => hintId(page)).toBe("trimPick");
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`offset: a new value of the offset dimension that turns a copy inside out is refused without the choice "reference dimension" (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await addShape(page, "slot", { kind: "straight", c1: { x: -80, y: 40 }, c2: { x: -30, y: 40 }, width: { value: 10, unit: "mm" } });
    await chooseModify(page, "offset");
    await clickUV(page, -55, 45);
    await hoverAt(page, -55, 40);
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await expect.poll(async () => dimensionsOfKind(await readSketch(page), "offset").length, { timeout: 20_000 }).toBe(1);
    const made = await readSketch(page);
    const offset = dimensionsOfKind(made, "offset")[0]!;
    const before = fingerprint(made);
    // Edited by its number: 6 mm to the inside is more than the 5 mm of the round ends.
    await page.getByTestId(`dim-${offset.id}`).dblclick();
    await expect(page.getByTestId("dim-input")).toBeVisible();
    await page.getByTestId("dim-input").fill("6");
    await page.keyboard.press("Enter");
    const dialog = refusalDialog(page);
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: lang === "de" ? "Als Referenzmaß anlegen" : "Create as reference dimension" })).toHaveCount(0);
    await expect(dialog).not.toContainText(lang === "de" ? "Referenzmaß" : "reference dimension");
    await expectRefusal(page, lang, /.+/);
    await expectUnchanged(page, before, "a value of the offset dimension that turns a copy inside out");
    expect(app.errors).toEqual([]);
  });

  test(`the status line of a sketch with a very long name at the narrowest width: no scrollbar, unit and version stay, the name is cut with an ellipsis and complete in the tooltip (${lang})`, async ({ app }) => {
    const { page } = app;
    const name = "Halterung der vorderen Linearführung mit sehr langem Namen V7b";
    expect(name.length).toBeGreaterThan(60);
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    const stepId = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline[0]!.id);
    await command(page, "timeline.rename", { step: stepId, name });
    await expect(page.getByTestId("status-editing")).toHaveAttribute("title", new RegExp(name));
    await expectNoHorizontalOverflow(page, `status line ${lang}`);
    await expect(page.getByTestId("status-unit")).toBeVisible();
    await expect(page.getByTestId("version")).toBeVisible();
    const shown = await page.getByTestId("status-editing").evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth, overflow: getComputedStyle(el).textOverflow }));
    expect(shown.overflow).toBe("ellipsis");
    expect(shown.cut, "the name is cut, the tooltip holds it all").toBe(true);
    expect(app.errors).toEqual([]);
  });

  test(`the status line at the narrowest width with a very long sketch name AND a message at the same time: the message stays readable, the names give way (${lang})`, async ({ app }) => {
    const { page } = app;
    const name = "Halterung der vorderen Linearführung mit sehr langem Namen V7b";
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    const stepId = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline[0]!.id);
    await command(page, "timeline.rename", { step: stepId, name });
    await expect(page.getByTestId("status-editing")).toHaveAttribute("title", new RegExp(name));
    const places = () =>
      page.evaluate(() =>
        ["status-left", "status-editing", "status-view", "status-selection"].map((id) => {
          const { left, right, top, bottom } = document.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect();
          return { left, right, top, bottom };
        }),
      );
    const before = await places();
    // A key without a saved view says so in the message column, while the long name is in its place.
    await page.keyboard.press("7");
    const message = page.getByTestId("status-message");
    await expect(message).not.toHaveText("");
    await expect(message).toBeVisible();
    const box = await message.boundingBox();
    expect(box?.width ?? 0, "the message keeps its minimum width and is not squeezed to nothing").toBeGreaterThanOrEqual(150);
    expect(await places(), "the message moves nothing").toEqual(before);
    // The name takes only room that is free: whatever stands on its line comes after it, and everything stays inside the left side.
    const [side, editing, ...others] = before;
    for (const other of others) {
      const sameLine = other.top < editing!.bottom && other.bottom > editing!.top;
      if (sameLine) expect(other.left, "the name covers nothing beside it").toBeGreaterThanOrEqual(editing!.right);
      expect(other.right, "nothing is pushed out of the left side").toBeLessThanOrEqual(side!.right + 0.5);
    }
    await expectNoHorizontalOverflow(page, `status line with message ${lang}`);
    await expect(page.getByTestId("status-unit")).toBeVisible();
    await expect(page.getByTestId("version")).toBeVisible();
    expect(app.errors).toEqual([]);
  });
}
