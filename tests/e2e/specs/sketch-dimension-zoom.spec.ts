// The numbers of dimensions keep a distance from their geometry that is measured in screen pixels: a rectangle with two dimensions at their default
// places (a few millimetres from the edges, stored in model units) is zoomed far out with the mouse wheel; no number lies on the rectangle or on the
// other number then, the stored places in the model do not change, and zoomed in again the numbers stand exactly at their stored places.
// Runs in the Electron program (native engine) with real wheel events; the window stays inactive.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { at, command, openSketch, pxPerMm, readView } from "../support/sketch-drive.ts";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The dimensions of the open sketch with their stored labels (the drive view types leave the label out). */
type Stored = { id: string; label: { x: number; y: number } };
const storedLabels = async (page: Page): Promise<Stored[]> => ((await readView(page)).dimensions as unknown as Stored[]).map((d) => ({ id: d.id, label: { x: d.label.x, y: d.label.y } }));

/** The box of the number of a dimension on the page. */
async function boxOf(page: Page, id: string): Promise<Box> {
  const box = await page.getByTestId(`dim-${id}`).boundingBox();
  if (!box) throw new Error(`the number of ${id} is not on the page`);
  return box;
}

/** Wheel notches (negative: zoom in) around the middle of the rectangle until `done` says the scale is reached, then until the view stands still. */
async function zoomTo(page: Page, centre: { x: number; y: number }, done: (scale: number) => boolean, notch: number): Promise<number> {
  await page.mouse.move(centre.x, centre.y, { steps: 2 });
  for (let i = 0; i < 60 && !done(await pxPerMm(page)); i += 1) {
    await page.mouse.wheel(0, notch);
    await page.waitForTimeout(300); // a notch animates the view; a wheel event during that is lost
  }
  let last = -1;
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = await pxPerMm(page);
        still = Math.abs(now - last) < 1e-9 ? still + 1 : 0;
        last = now;
        return still;
      },
      { message: "the sketch view kept zooming", intervals: [120], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
  return pxPerMm(page);
}

test("the numbers keep their distance from the geometry in pixels: far out they clear the rectangle and each other, zoomed in they stand where they are stored", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 26 } });
  const lines = (await readView(page)).lines;
  const points = new Map((await readView(page)).points.map((p) => [p.id, p]));
  const horizontal = lines.find((l) => points.get(l.p1)!.y === 0 && points.get(l.p2)!.y === 0)!;
  const vertical = lines.find((l) => points.get(l.p1)!.x === 40 && points.get(l.p2)!.x === 40)!;
  // The numbers 5 mm outside the edges, as the shape tools and the commands store them (model units, whatever the zoom).
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [horizontal.id], value: null, label: { x: 20, y: -5 } });
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [vertical.id], value: null, label: { x: 45, y: 13 } });
  const before = await storedLabels(page);
  expect(before).toHaveLength(2);

  /** The page places of the corners of the rectangle: its box on the screen. */
  const rectangle = async (): Promise<Box> => {
    const a = await at(page, 0, 0), b = await at(page, 40, 26);
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
  };
  /** A place just outside the upper left corner: nothing of the overlay (numbers, symbols) lies there at any zoom, and the rectangle grows away from it. */
  const middle = async (): Promise<{ x: number; y: number }> => at(page, 0, 26, -14, -14);
  /** Each number stands at the screen place of its stored label (the centre of its box, a pixel of rounding). */
  const standAtStored = async (): Promise<void> => {
    for (const d of before) {
      const box = await boxOf(page, d.id);
      const place = await at(page, d.label.x, d.label.y);
      expect(Math.abs(box.x + box.width / 2 - place.x), `${d.id} horizontally`).toBeLessThanOrEqual(1.5);
      expect(Math.abs(box.y + box.height / 2 - place.y), `${d.id} vertically`).toBeLessThanOrEqual(1.5);
    }
  };

  // Zoomed in (at least 8 px per mm, so that 5 mm are more than the pixel minimum): the numbers are where they are stored.
  const near = await zoomTo(page, await middle(), (s) => s >= 8, -120);
  expect(near).toBeGreaterThanOrEqual(8);
  await standAtStored();

  // Far out: the rectangle is about 55 x 36 pixels. No number overlaps it or the other one.
  const far = await zoomTo(page, await middle(), (s) => s <= 1.5, 120);
  expect(far).toBeLessThanOrEqual(1.5);
  const rect = await rectangle();
  expect(rect.width).toBeLessThanOrEqual(61); // about 40 x 26 mm at 1.5 px per mm or less
  const boxes = await Promise.all(before.map((d) => boxOf(page, d.id)));
  for (const [i, box] of boxes.entries()) {
    expect(overlaps(box, rect), `the number of ${before[i]!.id} lies on the rectangle: ${JSON.stringify(box)} against ${JSON.stringify(rect)}`).toBe(false);
  }
  expect(overlaps(boxes[0]!, boxes[1]!), `the two numbers overlap: ${JSON.stringify(boxes)}`).toBe(false);
  // They were carried out, not left where they are stored (5 mm are a few pixels here), and the model still holds the stored places.
  const place = await at(page, before[0]!.label.x, before[0]!.label.y);
  expect(Math.hypot(boxes[0]!.x + boxes[0]!.width / 2 - place.x, boxes[0]!.y + boxes[0]!.height / 2 - place.y)).toBeGreaterThan(8);
  expect(await storedLabels(page)).toEqual(before);

  // Zoomed in again: back at the stored places, as before.
  await zoomTo(page, await middle(), (s) => s >= 8, -120);
  await standAtStored();
  expect(app.errors).toEqual([]);
});
