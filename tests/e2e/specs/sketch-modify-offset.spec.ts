// the offset tool in the real program (native engine, protocol 9). What the plan (5.2, spec "offset") asks for: a rectangle
// offset to the outside by the start distance of 10 mm (one dimension "offset", the sketch stays fully determined); the dimension changed to 5 mm and
// the copy follows; a slot offset to the inside by more than its round ends allow (the message at the field before any blur, nothing is made, nothing
// moves); an open chain with an arc (concentric, linked); a spline (a fixed approximation, the hint says it is not linked, the curve is fixed); the side
// chosen by the pointer; the switch "whole chain". The right mouse button and Esc take back the picked curve and keep the tool; Space starts it again.
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, expectNotTruncated, snapshot } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { addShape, command, openMain, openSketch, sessionState, settled } from "../support/sketch-drive.ts";
import {
  arcRadius,
  boxOfLines,
  chooseModify,
  clickUV,
  dimensionsOfKind,
  distanceBand,
  expectUnchanged,
  fieldAlert,
  fingerprint,
  geometryOf,
  hintId,
  hoverAt,
  lineBetween,
  neighbours,
  normalLines,
  onCurve,
  place,
  readSketch,
  repeatKey,
  rightClickUV,
  toolOf,
  undoRestores,
  valueField,
  type Lang,
  type Sk,
} from "../support/sketch-modify.ts";

/** A rectangle with its corner on the origin and both sizes dimensioned: fully determined. Its lines go (0,0)-(-60,0) at the bottom, (-60,0)-(-60,40) on the left, the top and the right. */
async function fixedRectangle(page: Parameters<typeof command>[0]): Promise<{ sketch: Sk; bottom: string }> {
  await command(page, "sketch.rectangle.add", { corner1: { snap: "@origin" }, corner2: { x: -60, y: 40 } });
  const s = await readSketch(page);
  const bottom = lineBetween(s, [0, 0], [-60, 0]);
  const side = lineBetween(s, [-60, 0], [-60, 40]);
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [bottom], value: "60 mm" });
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [side], value: "40 mm" });
  await expect.poll(async () => (await readSketch(page)).dof).toBe(0);
  return { sketch: await readSketch(page), bottom };
}

/** The lines the sketch has now and `first` did not have. */
const newLines = (s: Sk, first: Sk): string[] => s.lines.filter((l) => !first.lines.some((o) => o.id === l.id)).map((l) => l.id);

test("offset: a rectangle to the outside by the start distance of 10 mm: one offset dimension, four new lines, fully determined, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  const { sketch: first } = await fixedRectangle(page);
  const before = fingerprint(first);
  await chooseModify(page, "offset");
  await expect.poll(() => hintId(page)).toBe("offsetPick");
  // The top side: the dimension of the bottom side stands under its line and covers it.
  await clickUV(page, -30, 40);
  await expect.poll(() => hintId(page)).toBe("offsetDistance");
  await hoverAt(page, -30, 60);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(8);

  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const copies = newLines(after, first);
  expect(copies).toHaveLength(4);
  const offsets = dimensionsOfKind(after, "offset");
  expect(offsets, "one dimension for the whole chain").toHaveLength(1);
  expect(offsets[0]!.value.value).toBeCloseTo(10, 6);
  expect(offsets[0]!.driving).toBe(true);
  expect(after.dof, "the copy is fully held by the source and the dimension").toBe(0);
  await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full");
  const box = boxOfLines(after, copies);
  expect(box.x0).toBeCloseTo(-70, 5);
  expect(box.x1).toBeCloseTo(10, 5);
  expect(box.y0).toBeCloseTo(-10, 5);
  expect(box.y1).toBeCloseTo(50, 5);
  // The tool ends with the step; Space starts it again.
  expect(await toolOf(page)).toBe("select");
  await repeatKey(page);
  await expect.poll(() => toolOf(page)).toBe("offset");
  await page.keyboard.press("Escape");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("offset: changing the offset dimension to 5 mm moves the whole copy, the sketch stays fully determined", async ({ app }) => {
  const page = await openSketch(app);
  const { sketch: first } = await fixedRectangle(page);
  await chooseModify(page, "offset");
  // The top side: the dimension of the bottom side stands under its line and covers it.
  await clickUV(page, -30, 40);
  await hoverAt(page, -30, 60);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(8);
  const made = await readSketch(page);
  const dimension = dimensionsOfKind(made, "offset")[0]!;
  await command(page, "sketch.dimension.set", { dimension: dimension.id, value: "5 mm" });
  await expect.poll(async () => boxOfLines(await readSketch(page), newLines(made, first)).x0, { timeout: 20_000 }).toBeCloseTo(-65, 5);
  const after = await readSketch(page);
  const box = boxOfLines(after, newLines(made, first));
  expect([box.x0, box.x1, box.y0, box.y1].map((n) => Math.round(n * 1e5) / 1e5)).toEqual([-65, 5, -5, 45]);
  expect(after.dof).toBe(0);
  expect(after.status).toBe("solved");
  expect(app.errors).toEqual([]);
});

test("offset: the distance typed (8) replaces the start value; Enter with a typed field makes it", async ({ app }) => {
  const page = await openSketch(app);
  const { sketch: first } = await fixedRectangle(page);
  await chooseModify(page, "offset");
  // The top side: the dimension of the bottom side stands under its line and covers it.
  await clickUV(page, -30, 40);
  await hoverAt(page, -30, 60);
  await page.keyboard.type("8");
  await expect(valueField(page, "offsetDistance")).toBeFocused();
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(8);
  const after = await readSketch(page);
  expect(dimensionsOfKind(after, "offset")[0]!.value.value).toBeCloseTo(8, 6);
  const box = boxOfLines(after, newLines(after, first));
  expect([box.x0, box.x1, box.y0, box.y1].map((n) => Math.round(n * 1e5) / 1e5)).toEqual([-68, 8, -8, 48]);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  /** A straight slot of 10 mm width (round ends of 5 mm radius), its top side picked, the pointer inside it. */
  async function slotToInside(page: Parameters<typeof command>[0]): Promise<string> {
    await addShape(page, "slot", { kind: "straight", c1: { x: -80, y: 40 }, c2: { x: -30, y: 40 }, width: { value: 10, unit: "mm" } });
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "offset");
    await clickUV(page, -55, 45);
    await hoverAt(page, -55, 40);
    return before;
  }

  test(`offset: a distance that turns the round ends of a slot inside out is named at the field while typed, before any blur; nothing moves (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const before = await slotToInside(page);
    await page.keyboard.type("2");
    await expect(valueField(page, "offsetDistance")).toBeFocused();
    await expect(fieldAlert(page)).toHaveCount(0);
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);

    // 6 mm to the inside is more than the 5 mm of the round ends: the words stand at the field at once.
    await valueField(page, "offsetDistance").fill("6");
    await expect(fieldAlert(page)).toBeVisible();
    await expect(fieldAlert(page)).toContainText(lang === "de" ? "Der Versatz ist zu groß" : "The offset is too large");
    await expect(valueField(page, "offsetDistance")).toHaveAttribute("aria-invalid", "true");
    await expectNotTruncated(fieldAlert(page), "the message of the offset");
    expectNothingMoved(calm, await snapshot(page, targets), `offset ${lang}: while the message is shown`);
    // Enter does nothing with a red value: no copy.
    await page.keyboard.press("Enter");
    await expectUnchanged(page, before, "Enter with a distance that is too large");

    // A distance that fits takes the message away and makes the copy: two lines and two arcs inside the slot.
    await valueField(page, "offsetDistance").fill("2");
    await expect(fieldAlert(page)).toHaveCount(0);
    expectNothingMoved(calm, await snapshot(page, targets), `offset ${lang}: after the message is gone`);
    await page.keyboard.press("Enter");
    await expect.poll(async () => normalLines(await readSketch(page)).length, { timeout: 20_000 }).toBe(4);
    const after = await readSketch(page);
    expect(after.arcs).toHaveLength(4);
    expect(after.status).toBe("solved");
    const radii = after.arcs.map((a) => Math.round(arcRadius(after, a.id) * 1e6) / 1e6).sort((x, y) => x - y);
    expect(radii, "the copies of the round ends have the radius 5 - 2").toEqual([3, 3, 5, 5]);
    expect(app.errors).toEqual([]);
  });

  test(`offset: nothing moves when the message of the distance comes and goes, at the narrowest window width (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    await slotToInside(page);
    await page.keyboard.type("2");
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);
    await valueField(page, "offsetDistance").fill("6");
    await expect(fieldAlert(page)).toBeVisible();
    expectNothingMoved(calm, await snapshot(page, targets), `offset ${lang}: narrow window, while the message is shown`);
    await valueField(page, "offsetDistance").fill("2");
    await expect(fieldAlert(page)).toHaveCount(0);
    expectNothingMoved(calm, await snapshot(page, targets), `offset ${lang}: narrow window, after the message is gone`);
    expect(app.errors).toEqual([]);
  });
}

test("offset: an open chain of a line, a tangent arc and a line: the copies share the centre of the arc, one dimension holds them, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 20 }, end: { x: -60, y: 20 } });
  const l1 = (await readSketch(page)).lines[0]!;
  await addShape(page, "arc", { center: { x: -60, y: 40 }, start: { snap: l1.p2 }, end: { x: -40, y: 40 }, tangentTo: l1.id });
  const arc = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.line.add", { start: { snap: arc.end }, end: { x: -40, y: 70 } });
  const first = await readSketch(page);
  expect(first.lines).toHaveLength(2);
  const before = fingerprint(first);

  await chooseModify(page, "offset");
  await clickUV(page, -75, 20);
  await expect.poll(() => hintId(page)).toBe("offsetDistance");
  await hoverAt(page, -35, 15);
  await page.keyboard.type("5");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(2);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(after.lines).toHaveLength(4);
  const copy = after.arcs.find((a) => a.id !== arc.id)!;
  expect(copy.center, "the copy of the arc shares the centre of its source").toBe(arc.center);
  expect(Math.abs(arcRadius(after, copy.id) - arcRadius(after, arc.id)), "5 mm from the source").toBeCloseTo(5, 6);
  const offsets = dimensionsOfKind(after, "offset");
  expect(offsets).toHaveLength(1);
  expect(offsets[0]!.value.value).toBeCloseTo(5, 6);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("offset: a spline is offset as a fixed approximation: the hint says it is not linked before and after, the curve is fixed, no dimension", async ({ app }) => {
  const page = await openSketch(app);
  await addShape(page, "spline", { kind: "fit", points: [{ x: -95, y: 40 }, { x: -80, y: 47 }, { x: -65, y: 37 }, { x: -50, y: 45 }, { x: -35, y: 40 }] });
  const first = await readSketch(page);
  const source = first.splines[0]!.id;
  const original = geometryOf(first, source);
  const before = fingerprint(first);
  await chooseModify(page, "offset");
  const [u, v] = onCurve(first, source, 0.35);
  await clickUV(page, u, v);
  // The hint names it before the click that makes the copy.
  await expect.poll(() => hintId(page)).toBe("offsetApprox");
  await hoverAt(page, -65, 75);
  await page.keyboard.type("4");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).splines.length, { timeout: 30_000 }).toBe(2);
  await expect.poll(() => hintId(page)).toBe("approxNotLinked");
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(dimensionsOfKind(after, "offset"), "no dimension: the copy is not linked").toHaveLength(0);
  const copy = after.splines.find((n) => n.id !== source)!;
  expect(after.constraints.some((c) => c.kind === "fix" && c.refs.includes(copy.id)), "the approximation is fixed").toBe(true);
  const band = distanceBand(original, geometryOf(after, copy.id));
  expect(band.min, "4 mm from the source everywhere").toBeGreaterThan(4 - 2e-3);
  expect(band.max).toBeLessThan(4 + 2e-3);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("offset: the side is the one the pointer is on: above or below a line", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -80, y: 40 }, end: { x: -20, y: 40 } });
  const first = await readSketch(page);
  const before = fingerprint(first);
  const copyY = async (): Promise<number> => {
    const s = await readSketch(page);
    const copy = newLines(s, first)[0]!;
    return place(s, s.lines.find((l) => l.id === copy)!.p1)[1];
  };
  for (const [pointerAt, expected] of [[60, 50], [20, 30]] as const) {
    await chooseModify(page, "offset");
    await clickUV(page, -50, 40);
    await hoverAt(page, -50, pointerAt);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(2);
    expect(await copyY(), `the pointer at v = ${pointerAt}`).toBeCloseTo(expected, 6);
    await undoRestores(page, before);
  }
  expect(app.errors).toEqual([]);
});

test("offset: the switch \"whole chain\" is a checkbox under the palette; off, only the picked curve is copied", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 20 }, corner2: { x: -20, y: 60 } });
  await chooseModify(page, "offset");
  const chain = page.getByTestId("tool-option-chain");
  await expect(chain).toBeVisible();
  await expect(chain).toBeChecked();
  await chain.click();
  await expect(chain).not.toBeChecked();
  await clickUV(page, -50, 20);
  await hoverAt(page, -50, 5);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(5);
  const after = await readSketch(page);
  expect(dimensionsOfKind(after, "offset")).toHaveLength(1);
  expect(after.status).toBe("solved");
  expect(app.errors).toEqual([]);
});

test("offset: the right mouse button and Esc take back the picked curve and keep the tool, a second Esc leaves it, Space starts it again", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 20 }, corner2: { x: -20, y: 60 } });
  const before = fingerprint(await readSketch(page));
  await chooseModify(page, "offset");
  await clickUV(page, -50, 20);
  await expect.poll(() => hintId(page)).toBe("offsetDistance");
  await rightClickUV(page, -10, 10);
  await expect.poll(() => hintId(page)).toBe("offsetPick");
  expect(await toolOf(page)).toBe("offset");
  await clickUV(page, -50, 20);
  await page.keyboard.type("7");
  await expect(valueField(page, "offsetDistance")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(valueField(page, "offsetDistance")).not.toBeFocused();
  expect(await toolOf(page)).toBe("offset");
  await page.keyboard.press("Escape");
  await expect.poll(() => hintId(page)).toBe("offsetPick");
  expect(await toolOf(page)).toBe("offset");
  await page.keyboard.press("Escape");
  await expect.poll(() => toolOf(page)).toBe("select");
  await repeatKey(page);
  await expect.poll(() => toolOf(page)).toBe("offset");
  expect((await sessionState(page)).inProgress).toBe(false);
  await expectUnchanged(page, before, "picking and cancelling");
  expect(app.errors).toEqual([]);
});
