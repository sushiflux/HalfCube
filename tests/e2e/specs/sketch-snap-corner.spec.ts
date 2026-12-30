// The imagined sharp corner of a rounded corner as an automatic snap point, in the real window with the real mouse. A rectangle with its four
// corners rounded: while a drawing tool is active the pointer near a rounded corner shows a small point at the corner the rounding took away;
// within the pixel tolerance of it the click takes it, and two thin dashed hints run from the ends of the rounding to it. A line started there
// makes ONE new point bound to both neighbours ("point on curve"), in one undo step; a dimension from that point to the origin survives a change
// of the radius (the point stays where the two extended sides cross). The select tool shows nothing; hidden helper geometry is not considered; the
// dot and the hints have at least 3:1 contrast in the light and the dark theme. Runs in the Electron program.
import type { Page } from "@playwright/test";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, type Mode } from "../../../app/src/theme/themes.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";
import { at, chooseTool, click, command, pxPerMm, sessionState } from "../support/sketch-drive.ts";
import { openSketch } from "../support/sketch-drive.ts";
import { chooseModify, clickUV, dimensionsOfKind, fingerprint, place, readSketch, valueField, type Sk } from "../support/sketch-modify.ts";

/** The rectangle (-80, 10) to (60, 80), 140 x 70; each corner is rounded with a radius of 20. */
const CORNERS: [number, number][] = [[-80, 10], [60, 10], [60, 80], [-80, 80]];
const TOP_RIGHT: [number, number] = [60, 80];
const EPS = 1e-6;
const tokensOf = (mode: Mode) => getTheme("praezision").tokens[mode];

/** Opens a sketch with the rectangle and rounds its four corners with the fillet tool (one radius for all). */
async function roundedRectangle(app: AppUnderTest, search = "lang=en"): Promise<Page> {
  const page = await openSketch(app, search);
  await command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 10 }, corner2: { x: 60, y: 80 } });
  await chooseModify(page, "fillet");
  for (const [u, v] of CORNERS) await clickUV(page, u, v);
  await page.keyboard.type("20");
  await expect(valueField(page, "filletRadius")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(4);
  expect((await readSketch(page)).status).toBe("solved");
  await page.keyboard.press("Escape");
  return page;
}

/** The pointer a few pixels beside a sketch point, moved there in steps from further away (like a hand). */
async function moveNear(page: Page, u: number, v: number, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const p = await at(page, u, v);
  const target = { x: p.x + dx, y: p.y + dy };
  await page.mouse.move(target.x + 60, target.y - 50);
  await page.mouse.move(target.x, target.y, { steps: 5 });
  return target;
}

/** Ends a chain in progress with the right mouse button (the line tool stays), then waits until nothing is open. */
async function endChain(page: Page): Promise<void> {
  const empty = await at(page, 0, 0);
  await page.mouse.move(empty.x + 200, empty.y - 150, { steps: 3 });
  await page.mouse.click(empty.x + 200, empty.y - 150, { button: "right" });
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(false);
}

/** The lines of the rounded rectangle: the one along the top and the one down the right side. */
function sides(s: Sk): { top: string; right: string } {
  const normal = s.lines.filter((l) => !l.construction);
  const onV = (l: Sk["lines"][number], v: number) => Math.abs(place(s, l.p1)[1] - v) < 1e-6 && Math.abs(place(s, l.p2)[1] - v) < 1e-6;
  const onU = (l: Sk["lines"][number], u: number) => Math.abs(place(s, l.p1)[0] - u) < 1e-6 && Math.abs(place(s, l.p2)[0] - u) < 1e-6;
  return { top: normal.find((l) => onV(l, 80))!.id, right: normal.find((l) => onU(l, 60))!.id };
}

test("a line starts at the imagined corner of a rounded corner: one new point bound to both sides, one undo step, and a dimension to the origin survives a new radius", async ({ app }) => {
  const page = await roundedRectangle(app);
  const before = await readSketch(page);
  const { top, right } = sides(before);
  expect(before.points.some((p) => Math.hypot(p.x - 60, p.y - 80) < 1e-4), "the corner fell with the rounding: no point there").toBe(false);
  await chooseTool(page, "line");

  // 14 px from the corner, outside the rounding: shown quietly, not taken (the pointer is free there).
  await moveNear(page, ...TOP_RIGHT, 10, -10);
  await expect.poll(async () => (await sessionState(page)).cursor?.snapped ?? false).toBe(false);
  // 5 px from the corner: the click would take it, the pointer snaps exactly onto the corner.
  const near = await moveNear(page, ...TOP_RIGHT, 3, -4);
  await expect
    .poll(async () => {
      const c = (await sessionState(page)).cursor;
      return c && c.snapped ? Math.hypot(c.at[0] - TOP_RIGHT[0], c.at[1] - TOP_RIGHT[1]) : 999;
    }, { message: "the pointer snapped onto the imagined corner" })
    .toBeLessThan(EPS);

  const start = fingerprint(before);
  await click(page, near);
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(true);
  await click(page, await at(page, 20, 100));
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(before.lines.length + 1);
  await endChain(page);

  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const made = after.lines.at(-1)!;
  expect(place(after, made.p1)[0]).toBeCloseTo(60, 6);
  expect(place(after, made.p1)[1]).toBeCloseTo(80, 6);
  const bound = after.constraints.filter((c) => c.kind === "pointOnCurve" && c.refs[0] === made.p1).map((c) => c.refs[1]).sort((a, b) => a!.localeCompare(b!));
  expect(bound, "the corner point lies on both sides").toEqual([top, right].sort((a, b) => a.localeCompare(b)));
  expect(after.points.length, "one new point at the corner and one at the far end").toBe(before.points.length + 2);

  // One undo step takes the line, the corner point and both bindings back.
  await page.getByTestId("undo").click();
  await expect.poll(async () => fingerprint(await readSketch(page)), { message: "one undo step did not bring the sketch back" }).toBe(start);
  await page.getByTestId("redo").click();
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(before.lines.length + 1);

  // A second click at the corner takes the point that is there now; no second point is made.
  const corner = made.p1;
  const pointsNow = (await readSketch(page)).points.length;
  await chooseTool(page, "line");
  await click(page, await moveNear(page, ...TOP_RIGHT, -3, 4));
  await click(page, await at(page, 30, 50));
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(before.lines.length + 2);
  const twice = await readSketch(page);
  expect(twice.lines.at(-1)!.p1).toBe(corner);
  expect(twice.points.length, "only the far end is new").toBe(pointsNow + 1);
  await endChain(page);
  await page.keyboard.press("Escape");

  // A dimension from the corner to the origin: it stays with its value when the radius changes, and the corner stays on both sides (where the
  // extended sides cross, whatever the rounding does).
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [corner, "@origin"], value: null });
  const held = await readSketch(page);
  const dimension = held.dimensions.find((d) => d.refs.includes(corner))!;
  expect(dimension.value.value).toBeCloseTo(100, 4);
  const radius = dimensionsOfKind(held, "radius")[0]!;
  expect(radius.value.value).toBeCloseTo(20, 6);
  await command(page, "sketch.dimension.set", { dimension: radius.id, value: "8 mm" });
  await expect.poll(async () => dimensionsOfKind(await readSketch(page), "radius")[0]!.value.value).toBeCloseTo(8, 6);
  const changed = await readSketch(page);
  expect(changed.status).toBe("solved");
  const still = changed.dimensions.find((d) => d.id === dimension.id);
  expect(still, "the dimension to the origin stays").toBeDefined();
  expect(still!.value.value).toBeCloseTo(100, 4);
  expect(still!.refs).toEqual(dimension.refs);
  const lineOf = (id: string) => changed.lines.find((l) => l.id === id)!;
  expect(place(changed, corner)[1], "on the top side").toBeCloseTo(place(changed, lineOf(top).p1)[1], 5);
  expect(place(changed, corner)[0], "on the right side").toBeCloseTo(place(changed, lineOf(right).p1)[0], 5);
  for (const a of changed.arcs) {
    const c = place(changed, a.center);
    const e = place(changed, a.start);
    expect(Math.hypot(e[0] - c[0], e[1] - c[1])).toBeCloseTo(8, 5);
  }
  expect(app.errors).toEqual([]);
});

test("with a horizontal and a vertical dimension to the origin the corner stays exactly where the sides crossed when the radius changes", async ({ app }) => {
  const page = await roundedRectangle(app);
  await chooseTool(page, "line");
  const lines = (await readSketch(page)).lines.length;
  await click(page, await moveNear(page, ...TOP_RIGHT, 3, -4));
  await click(page, await at(page, 20, 100));
  // The line is made first, then the chain is ended: a right click while the engine still computes it does not end the chain.
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(lines + 1);
  await endChain(page);
  const made = await readSketch(page);
  const corner = made.lines.at(-1)!.p1;
  await command(page, "sketch.dimension.add", { kind: "distanceX", refs: ["@origin", corner], value: null });
  await command(page, "sketch.dimension.add", { kind: "distanceY", refs: ["@origin", corner], value: null });
  const radius = dimensionsOfKind(await readSketch(page), "radius")[0]!;
  await command(page, "sketch.dimension.set", { dimension: radius.id, value: "5 mm" });
  await expect.poll(async () => dimensionsOfKind(await readSketch(page), "radius")[0]!.value.value).toBeCloseTo(5, 6);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(place(after, corner)[0]).toBeCloseTo(60, 5);
  expect(place(after, corner)[1]).toBeCloseTo(80, 5);
  expect(after.dimensions.filter((d) => d.refs.includes(corner))).toHaveLength(2);
  expect(app.errors).toEqual([]);
});

test("the select tool offers nothing, and far from the corner nothing is offered either", async ({ app }) => {
  const page = await roundedRectangle(app);
  await chooseTool(page, "line");
  await moveNear(page, ...TOP_RIGHT, 40, -40);
  await expect.poll(async () => (await sessionState(page)).cursor?.snapped ?? false).toBe(false);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await moveNear(page, ...TOP_RIGHT, 3, -4);
  await page.waitForTimeout(200);
  expect((await sessionState(page)).cursor?.snapped ?? false).toBe(false);
  expect(app.errors).toEqual([]);
});

test("rounded corners made of hidden helper geometry offer no corner; shown again they do", async ({ app }) => {
  const page = await roundedRectangle(app);
  const s = await readSketch(page);
  await command(page, "sketch.element.linetype", { ids: s.arcs.map((a) => a.id), type: "construction" });
  await expect.poll(async () => (await readSketch(page)).arcs.every((a) => a.construction)).toBe(true);
  await chooseTool(page, "line");
  const snapped = async (): Promise<boolean> => {
    await moveNear(page, ...TOP_RIGHT, 3, -4);
    await page.waitForTimeout(150);
    return (await sessionState(page)).cursor?.snapped ?? false;
  };
  expect(await snapped(), "helper geometry shown: the corner is offered").toBe(true);
  await page.getByTestId("show-helpers").click();
  await expect.poll(snapped, { message: "helper geometry hidden: no corner" }).toBe(false);
  await page.getByTestId("show-helpers").click();
  await expect.poll(snapped, { message: "helper geometry shown again" }).toBe(true);
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`the corner point and the two dashed hints are visible with at least 3:1 contrast, and the hints show only within the snap distance (${mode})`, async ({ app }) => {
    const tokens = tokensOf(mode);
    const page = await roundedRectangle(app, `lang=en&theme=praezision&mode=${mode}`);
    // The constraint symbols and the dimension texts are overlays of their own and may sit on the corner; the pixels are read without them.
    await page.getByTestId("show-constraints").click();
    await page.getByTestId("show-dimensions").click();
    await chooseTool(page, "line");
    const host = page.getByTestId("viewport-host");
    const scale = await pxPerMm(page);
    expect(scale * 20, "the rounding is big enough on screen to tell the hints from the corner").toBeGreaterThan(30);

    async function shoot() {
      await page.waitForTimeout(300);
      const img = decodePng(await host.screenshot());
      const box = (await host.boundingBox())!;
      const k = img.width / box.width;
      return (p: { x: number; y: number }): Rgb => pixelAt(img, Math.round((p.x - box.x) * k), Math.round((p.y - box.y) * k));
    }
    const hex = (c: Rgb): string => `#${c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
    const primary = hexToRgb(tokens.primary);
    const corner = await at(page, ...TOP_RIGHT);
    const ends = [await at(page, 40, 80), await at(page, 60, 60)];
    /** The pixel nearest to the accent colour in a 3 x 3 neighbourhood: the antialiased stroke rarely sits on the pixel centre. */
    const best = (pixel: (p: { x: number; y: number }) => Rgb, p: { x: number; y: number }): Rgb => {
      let found = pixel(p);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const c = pixel({ x: p.x + dx, y: p.y + dy });
        if (colourDistance(c, primary) < colourDistance(found, primary)) found = c;
      }
      return found;
    };
    /** Along the hint from an end of the rounding to the corner (without the ends): the best pixel of the whole run, the dashes included. */
    const hintPixel = (pixel: (p: { x: number; y: number }) => Rgb, end: { x: number; y: number }): { dark: Rgb; hits: number } => {
      let dark = pixel(end);
      let hits = 0;
      for (let i = 4; i <= 36; i++) {
        const t = 0.1 + (0.65 * i) / 36;
        const c = best(pixel, { x: end.x + (corner.x - end.x) * t, y: end.y + (corner.y - end.y) * t });
        if (colourDistance(c, primary) < 40) hits++;
        if (colourDistance(c, primary) < colourDistance(dark, primary)) dark = c;
      }
      return { dark, hits };
    };

    // 15 px from the corner: the dot shows quietly, the hints do not (the square pointer sits on the corner only while it is taken).
    await moveNear(page, ...TOP_RIGHT, 11, -10);
    await expect.poll(async () => (await sessionState(page)).cursor?.snapped ?? false).toBe(false);
    const quiet = await shoot();
    const background = quiet({ x: corner.x + 60, y: corner.y - 60 });
    const dot = best(quiet, corner);
    expect(colourDistance(dot, primary), "the corner is drawn in the accent colour").toBeLessThan(40);
    expect(contrastRatio(hex(dot), hex(background)), "the corner against the background").toBeGreaterThanOrEqual(3);
    for (const [i, end] of ends.entries()) expect(hintPixel(quiet, end).hits, `hint ${i} is not drawn`).toBe(0);

    // 5 px from the corner: both hints, from the ends of the rounding to the corner.
    await moveNear(page, ...TOP_RIGHT, 3, -4);
    await expect.poll(async () => (await sessionState(page)).cursor?.snapped ?? false).toBe(true);
    const active = await shoot();
    for (const [i, end] of ends.entries()) {
      const hint = hintPixel(active, end);
      expect(hint.hits, `hint ${i} has dashes in the accent colour`).toBeGreaterThan(3);
      expect(contrastRatio(hex(hint.dark), hex(background)), `hint ${i} against the background`).toBeGreaterThanOrEqual(3);
    }

    // Far from the corner: nothing at the corner.
    await moveNear(page, 60, 80, 0, 150);
    const gone = await shoot();
    expect(colourDistance(best(gone, corner), primary), "far away: no dot").toBeGreaterThan(40);
    expect(app.errors).toEqual([]);
  });
}
