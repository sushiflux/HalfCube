// Dragging a dimension in the real program with the real mouse: a press on the number and a move carries the number and its dimension line along;
// the value and the geometry stay (nothing is solved) and the whole drag is ONE undo step; Esc and the right mouse button put the number back;
// a length dimension snaps to the row of a parallel neighbour within a fixed pixel tolerance and shows a thin dashed guide in its
// own colour; Ctrl switches the snapping off; the guide has at least 3:1 contrast against the view in the light and the dark theme.
// Runs in the Electron program (native engine); the window stays inactive.
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { expect, test } from "../support/fixtures.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";
import { at, command, openSketch, pxPerMm, readView, sessionState, undo } from "../support/sketch-drive.ts";

type Dim = { id: string; kind: string; refs: string[]; value: { value: number }; label: { x: number; y: number } };
const dimensions = async (page: Page): Promise<Dim[]> => (await readView(page)).dimensions as unknown as Dim[];
const dimOf = async (page: Page, id: string): Promise<Dim> => (await dimensions(page)).find((d) => d.id === id)!;

/** The row (v) the two neighbours' numbers sit on, and the place of the dragged number before the drag. */
const ROW = -14;
const START: [number, number] = [-90, 52];

/**
 * Three horizontal lines with a length dimension each: a line at the left and one at the right whose numbers sit on the row v = ROW (the neighbours),
 * and one above, whose number is dragged. Returns the dragged dimension's id.
 */
async function sketchWithNeighbours(page: Page): Promise<{ drag: string; left: string; right: string }> {
  await command(page, "sketch.line.add", { start: { x: -120, y: 0 }, end: { x: -60, y: 0 } });
  await command(page, "sketch.line.add", { start: { x: 60, y: 0 }, end: { x: 120, y: 0 } });
  await command(page, "sketch.line.add", { start: { x: -120, y: 40 }, end: { x: -60, y: 40 } });
  const lines = (await readView(page)).lines;
  const ids: string[] = [];
  for (const [i, label] of [[0, [-90, ROW]], [1, [90, ROW]], [2, START]] as const) {
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [lines[i]!.id], value: null, label: { x: label[0], y: label[1] } });
    ids.push((await dimensions(page)).find((d) => d.refs[0] === lines[i]!.id)!.id);
  }
  return { left: ids[0]!, right: ids[1]!, drag: ids[2]! };
}

/** The centre of the number of a dimension on the page. */
async function numberCentre(page: Page, id: string): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId(`dim-${id}`).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Presses on the number of a dimension and moves the pointer by (dx, dy) pixels in steps; the button stays down. */
async function dragBy(page: Page, id: string, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const from = await numberCentre(page, id);
  await page.mouse.move(from.x, from.y, { steps: 3 });
  await page.mouse.down();
  const to = { x: from.x + dx, y: from.y + dy };
  await page.mouse.move(from.x + Math.sign(dx) * 6, from.y + Math.sign(dy) * 6, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  return to;
}

test("dragging the number moves it and the dimension line, keeps the value, and is one undo step", async ({ app }) => {
  const page = await openSketch(app);
  const { drag } = await sketchWithNeighbours(page);
  const before = await dimOf(page, drag);
  const points = JSON.stringify((await readView(page)).points);
  const count = (await dimensions(page)).length;
  const scale = await pxPerMm(page);

  // Far from every row and number of the others: the number follows the pointer.
  await dragBy(page, drag, 200, 90);
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(true);
  const moving = await dimOf(page, drag);
  expect(moving.label.x - before.label.x).toBeCloseTo(200 / scale, 0);
  expect(moving.label.y - before.label.y).toBeCloseTo(-90 / scale, 0);
  await page.mouse.up();
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(false);
  const after = await dimOf(page, drag);
  expect(after.label).toEqual(moving.label);
  expect(after.value).toEqual(before.value);
  expect(JSON.stringify((await readView(page)).points)).toBe(points);
  expect((await sessionState(page)).selection).toEqual([drag]);

  // The whole drag is one undo step: one undo brings the number back and no dimension goes.
  await undo(page);
  await expect.poll(async () => (await dimOf(page, drag)).label.x).toBeCloseTo(before.label.x, 6);
  expect((await dimOf(page, drag)).label.y).toBeCloseTo(before.label.y, 6);
  expect(await dimensions(page)).toHaveLength(count);
  expect(app.errors).toEqual([]);
});

test("Esc and the right mouse button put the number back and leave no undo step behind", async ({ app }) => {
  const page = await openSketch(app);
  const { drag, right } = await sketchWithNeighbours(page);
  const before = await dimOf(page, drag);
  const count = (await dimensions(page)).length;

  // Esc during the drag.
  await dragBy(page, drag, 160, 60);
  await expect.poll(async () => (await dimOf(page, drag)).label.x).not.toBeCloseTo(before.label.x, 0);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await dimOf(page, drag)).label.x).toBeCloseTo(before.label.x, 6);
  await page.mouse.up();
  expect((await dimOf(page, drag)).label).toEqual(before.label);

  // The right mouse button during the drag: it cancels, the tool and the selection stay.
  const to = await dragBy(page, drag, -80, 70);
  await expect.poll(async () => (await dimOf(page, drag)).label.x).not.toBeCloseTo(before.label.x, 0);
  await page.mouse.click(to.x + 120, to.y + 40, { button: "right" });
  await expect.poll(async () => (await dimOf(page, drag)).label.x).toBeCloseTo(before.label.x, 6);
  await page.mouse.up();
  expect((await sessionState(page)).tool).toBe("select");
  expect((await dimOf(page, drag)).label).toEqual(before.label);

  // No step was left behind: the one undo takes the last thing made (the dimension of the third line), not a move.
  await undo(page);
  await expect.poll(async () => (await dimensions(page)).length).toBe(count - 1);
  expect((await dimensions(page)).map((d) => d.id)).toContain(right);
  expect(app.errors).toEqual([]);
});

test("a length dimension snaps to the row of a neighbour within the fixed pixel tolerance, and Ctrl switches that off", async ({ app }) => {
  const page = await openSketch(app);
  const { drag } = await sketchWithNeighbours(page);
  const scale = await pxPerMm(page);
  // Brings the number to 5 px (inside the tolerance of 8) above the row of the neighbours, far to the right of the left neighbour.
  const toRow = async (above: number): Promise<void> => {
    const target = await at(page, 0, ROW, 0, -above);
    const from = await numberCentre(page, drag);
    await page.mouse.move(from.x, from.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
    await page.mouse.move(target.x, target.y, { steps: 8 });
  };

  await toRow(5);
  await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeCloseTo(ROW, 9);
  expect((await sessionState(page)).prompt).toBe("dragLabel");
  await page.mouse.up();
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(false);
  expect((await dimOf(page, drag)).label.y).toBeCloseTo(ROW, 9);

  // Ctrl held: the same place, but the number is where the pointer is (5 px above the row), no snap.
  await undo(page);
  await page.keyboard.down("Control");
  await toRow(5);
  await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeCloseTo(ROW + 5 / scale, 1);
  // Released while the pointer rests: the number snaps at once, without a movement.
  await page.keyboard.up("Control");
  await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeCloseTo(ROW, 9);
  await page.mouse.up();

  // Outside the tolerance (12 px) nothing snaps.
  await undo(page);
  await toRow(12);
  await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeGreaterThan(ROW + 9 / scale);
  await page.mouse.up();
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`the guide of a snapped number is drawn, only while it snaps, and has at least 3:1 contrast against the view (${mode})`, async ({ app }) => {
    const tokens = getTheme("praezision").tokens[mode];
    // The pixels are looked at in the program's own start view, the orthographic one, where the guide's row is fixed on the screen and may lie between two rows of pixels.
    const page = await openSketch(app, `lang=en&theme=praezision&mode=${mode}`);
    const { drag } = await sketchWithNeighbours(page);
    const host = page.getByTestId("viewport-host");
    const ink = hexToRgb(tokens.dimText);
    const hex = (c: Rgb): string => `#${c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;

    async function shoot() {
      await page.waitForTimeout(300);
      const img = decodePng(await host.screenshot());
      const box = (await host.boundingBox())!;
      const k = img.width / box.width;
      return (p: { x: number; y: number }): Rgb => pixelAt(img, Math.round((p.x - box.x) * k), Math.round((p.y - box.y) * k));
    }
    /** Along the row between the dragged number (at u = -40) and the right neighbour's dimension line: the pixel nearest to the ink of the guide, and how many are near it. */
    async function guideOnRow(): Promise<{ best: Rgb; hits: number; background: Rgb }> {
      const pixel = await shoot();
      const from = (await at(page, -40, ROW)).x + 45, to = (await at(page, 60, ROW)).x - 14;
      expect(to - from, "room on the row to look at").toBeGreaterThan(40);
      const row = (await at(page, -40, ROW)).y;
      let best = pixel({ x: from, y: row });
      let hits = 0;
      for (let x = Math.ceil(from); x < to; x++) {
        let nearest = pixel({ x, y: row });
        for (const dy of [-2, -1, 0, 1, 2]) {
          const c = pixel({ x, y: row + dy });
          if (colourDistance(c, ink) < colourDistance(nearest, ink)) nearest = c;
        }
        if (colourDistance(nearest, ink) < 70) hits += 1;
        if (colourDistance(nearest, ink) < colourDistance(best, ink)) best = nearest;
      }
      return { best, hits, background: pixel({ x: from, y: row - 40 }) };
    }

    // The number is brought to 4 px above the row: it snaps and the guide runs along the row (the neighbours' numbers lie on it).
    const target = await at(page, -40, ROW, 0, -4);
    const from = await numberCentre(page, drag);
    await page.mouse.move(from.x, from.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeCloseTo(ROW, 9);
    const snapped = await guideOnRow();
    mkdirSync("_build/screens/reste", { recursive: true });
    await host.screenshot({ path: `_build/screens/reste/guide-orthographic-${mode}.png` });
    expect(snapped.hits, "dashes of the guide in the colour of dimension texts").toBeGreaterThan(5);
    expect(colourDistance(snapped.best, ink), "the guide is drawn in the colour of dimension texts").toBeLessThan(40);
    expect(contrastRatio(hex(snapped.best), hex(snapped.background)), "the guide against the view").toBeGreaterThanOrEqual(3);

    // Beyond the tolerance there is no snap and no guide.
    await page.mouse.move(target.x, target.y - 20, { steps: 4 });
    await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeGreaterThan(ROW + 1);
    expect((await guideOnRow()).hits, "no guide while nothing is snapped").toBe(0);

    // Back in reach with Ctrl held: no snap, no guide.
    await page.keyboard.down("Control");
    await page.mouse.move(target.x, target.y, { steps: 4 });
    await expect.poll(async () => (await dimOf(page, drag)).label.y).toBeGreaterThan(ROW + 2 / (await pxPerMm(page)));
    expect((await guideOnRow()).hits, "no guide with Ctrl held").toBe(0);
    await page.keyboard.up("Control");
    await page.mouse.up();
    expect(app.errors).toEqual([]);
  });
}
