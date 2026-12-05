// the tools that move, copy and scale in the real program (native engine, protocol 9). What the plan (5.2, spec "transform")
// asks for: a free group moved by a typed 10 mm; a selection copied with a turn (what holds the elements together inside it is copied with them); a
// line that a dimension to the origin holds is not moved (the refusal lists the dimension, nothing changes); a rectangle scaled by 2 about the
// origin (its dimensions double); a dimension with a formula refuses the scaling and is named; a text moved and scaled. The message of a wrong factor
// stands at the field before any blur, in German and English, and nothing moves, also at the narrowest window width. The right mouse button, Esc and
// the repeat key work like in every tool.
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, expectNotTruncated, snapshot } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { command, openMain, openSketch, selectIds, sessionState, settled } from "../support/sketch-drive.ts";
import {
  boxOfLines,
  chooseModify,
  clickUV,
  dimensionsOfKind,
  expectRefusal,
  expectUnchanged,
  fieldAlert,
  fingerprint,
  hintId,
  hoverAt,
  lineBetween,
  lineEnds,
  neighbours,
  place,
  readSketch,
  repeatKey,
  samePlace,
  rightClickUV,
  toolOf,
  undoRestores,
  valueField,
  type Lang,
  type Sk,
} from "../support/sketch-modify.ts";

type PageOf = Parameters<typeof command>[0];

const direction = (a: [number, number], b: [number, number]): number => {
  const deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  return Math.round((((deg % 180) + 180) % 180) * 1e4) / 1e4;
};

/** Two free lines of 30 mm one above the other (nothing joins them). */
async function twoLines(page: PageOf): Promise<{ s: Sk; a: string; b: string }> {
  await command(page, "sketch.line.add", { start: { x: -90, y: 30 }, end: { x: -60, y: 30 } });
  await command(page, "sketch.line.add", { start: { x: -90, y: 50 }, end: { x: -60, y: 50 } });
  const s = await readSketch(page);
  return { s, a: lineBetween(s, [-90, 30], [-60, 30]), b: lineBetween(s, [-90, 50], [-60, 50]) };
}

/** A rectangle with its corner on the origin and both sizes dimensioned: fully determined. */
async function fixedRectangle(page: PageOf): Promise<Sk> {
  await command(page, "sketch.rectangle.add", { corner1: { snap: "@origin" }, corner2: { x: -60, y: 40 } });
  const s = await readSketch(page);
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [0, 0], [-60, 0])], value: "60 mm" });
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [-60, 0], [-60, 40])], value: "40 mm" });
  await expect.poll(async () => (await readSketch(page)).dof).toBe(0);
  return readSketch(page);
}

test("move: two free lines shifted by a typed 10 mm along the u axis: both move, nothing else, the tool ends, Space starts it again, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  const { s: first, a, b } = await twoLines(page);
  const before = fingerprint(first);
  await selectIds(page, [a, b]);
  await chooseModify(page, "move");
  await expect.poll(() => hintId(page)).toBe("moveBase");
  await clickUV(page, -100, 10);
  await expect.poll(() => hintId(page)).toBe("moveValues");
  await hoverAt(page, -80, 10);
  await page.keyboard.type("10");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => lineEnds(await readSketch(page), a)[0][0], { timeout: 20_000 }).toBeCloseTo(-80, 6);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(lineEnds(after, a)).toEqual([[-80, 30], [-50, 30]]);
  expect(lineEnds(after, b)).toEqual([[-80, 50], [-50, 50]]);
  expect(after.lines, "no element added or lost").toHaveLength(2);
  expect(await toolOf(page)).toBe("select");
  await repeatKey(page);
  await expect.poll(() => toolOf(page)).toBe("move");
  await page.keyboard.press("Escape");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("move with the switch \"copy\": a turned copy of two parallel lines with their dimension; the source stays, the copy holds what held the source together, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 30 }, end: { x: -60, y: 30 }, length: "30 mm" });
  await command(page, "sketch.line.add", { start: { x: -90, y: 50 }, end: { x: -60, y: 52 } });
  const s0 = await readSketch(page);
  const [a, b] = s0.lines.map((l) => l.id) as [string, string];
  await command(page, "sketch.constraint.add", { kind: "parallel", refs: [a, b] });
  const first = await readSketch(page);
  const before = fingerprint(first);
  await selectIds(page, [a, b]);
  await chooseModify(page, "move");
  const copy = page.getByTestId("tool-option-copy");
  await expect(copy).toBeVisible();
  await copy.check();
  await clickUV(page, -100, 10);
  await hoverAt(page, -80, 10);
  await page.keyboard.type("15");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0");
  await page.keyboard.press("Tab");
  await page.keyboard.type("30");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(4);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  // The source is as it was.
  expect(lineEnds(after, a)).toEqual(lineEnds(first, a));
  expect(lineEnds(after, b)).toEqual(lineEnds(first, b));
  // The copies lie turned by 30 degrees from the sources, and are parallel to each other.
  const copies = after.lines.filter((l) => l.id !== a && l.id !== b);
  const turned = copies.map((l) => direction(...lineEnds(after, l.id))).sort((x, y) => x - y);
  const original = direction(...lineEnds(first, a));
  expect(turned[0]).toBeCloseTo((original + 30) % 180, 3);
  expect(turned[1]).toBeCloseTo((original + 30) % 180, 3);
  expect(after.constraints.filter((c) => c.kind === "parallel"), "the parallel constraint is copied with the lines").toHaveLength(2);
  expect(dimensionsOfKind(after, "distance"), "the length dimension is copied with its line").toHaveLength(2);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`move: a line that a dimension to the origin holds is not moved: the refusal names the dimension and nothing changes (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.line.add", { start: { x: -60, y: 30 }, end: { x: -20, y: 30 } });
    const s0 = await readSketch(page);
    const line = s0.lines[0]!;
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [line.p1, "@origin"], value: null });
    const held = await readSketch(page);
    const name = `d${held.dimensions[0]!.number}`;
    const before = fingerprint(held);
    await selectIds(page, [line.id]);
    await chooseModify(page, "move");
    await clickUV(page, -100, 10);
    await hoverAt(page, -80, 10);
    await page.keyboard.type("10");
    await page.keyboard.press("Tab");
    await page.keyboard.type("0");
    await page.keyboard.press("Enter");
    await expectRefusal(page, lang, new RegExp(`\\b${name}\\b`));
    await expectUnchanged(page, before, "a move against a dimension");
    // The values stay, so they can be changed and tried again; the tool is still the move tool.
    expect(await toolOf(page)).toBe("move");
    expect(app.errors).toEqual([]);
  });

  test(`scale: a dimension with a formula refuses the scaling and is named, nothing changes (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const first = await fixedRectangle(page);
    const second = dimensionsOfKind(first, "distance")[1]!;
    const firstDimension = dimensionsOfKind(first, "distance")[0]!;
    await command(page, "sketch.dimension.set", { dimension: second.id, value: `d${firstDimension.number} * 2 / 3` });
    const held = await readSketch(page);
    expect(dimensionsOfKind(held, "distance")[1]!.value.expression).toBeDefined();
    const before = fingerprint(held);
    await selectIds(page, held.lines.map((l) => l.id));
    await chooseModify(page, "scale");
    await clickUV(page, 0, 0);
    await hoverAt(page, -40, -20);
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await expectRefusal(page, lang, new RegExp(`\\bd${second.number}\\b`));
    await expectUnchanged(page, before, "a scaling against a formula");
    expect(await toolOf(page)).toBe("scale");
    expect(app.errors).toEqual([]);
  });
}

test("scale: a fully determined rectangle scaled by 2 about the origin: the dimensions double, it stays fully determined, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  const first = await fixedRectangle(page);
  const before = fingerprint(first);
  await selectIds(page, first.lines.map((l) => l.id));
  await chooseModify(page, "scale");
  await expect.poll(() => hintId(page)).toBe("scaleBase");
  await clickUV(page, 0, 0);
  await expect.poll(() => hintId(page)).toBe("scaleValues");
  await hoverAt(page, -40, -20);
  await page.keyboard.type("2");
  await expect(valueField(page, "scaleFactor")).toBeFocused();
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => Math.max(...dimensionsOfKind(await readSketch(page), "distance").map((d) => d.value.value)), { timeout: 20_000 }).toBeCloseTo(120, 6);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(dimensionsOfKind(after, "distance").map((d) => Math.round(d.value.value * 1e6) / 1e6).sort((x, y) => x - y)).toEqual([80, 120]);
  const box = boxOfLines(after, after.lines.map((l) => l.id));
  expect([box.x0, box.x1, box.y0, box.y1].map((n) => Math.round(n * 1e5) / 1e5)).toEqual([-120, 0, 0, 80]);
  expect(after.dof).toBe(0);
  expect(await toolOf(page)).toBe("select");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("a text is moved and scaled with its anchor and its outlines", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.text.add", { text: "Deco", anchor: { x: -90, y: 30 }, height: "20 mm", weight: 700 });
  const first = await readSketch(page);
  const text = first.texts[0]!;
  const before = fingerprint(first);
  const outlines = text.contours.length;
  expect(outlines).toBeGreaterThan(0);
  await selectIds(page, [text.id]);
  await chooseModify(page, "move");
  await clickUV(page, -100, 10);
  await hoverAt(page, -80, 10);
  await page.keyboard.type("20");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect.poll(async () => place(await readSketch(page), (await readSketch(page)).texts[0]!.anchor)[0], { timeout: 20_000 }).toBeCloseTo(-70, 6);
  let s = await readSketch(page);
  expect(place(s, s.texts[0]!.anchor)).toEqual([-70, 30]);
  expect(s.texts[0]!.contours, "the outlines are made anew at the new place").toHaveLength(outlines);
  expect(s.texts[0]!.height.value).toBeCloseTo(20, 6);
  const afterMove = fingerprint(s);
  // Scaled by 2 about (-100, 10): the height doubles, the anchor goes to (-40, 50).
  await selectIds(page, [text.id]);
  await chooseModify(page, "scale");
  await clickUV(page, -100, 10);
  await hoverAt(page, -60, 40);
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).texts[0]!.height.value, { timeout: 20_000 }).toBeCloseTo(40, 6);
  s = await readSketch(page);
  // (The solver takes the anchor to a few millionths of a millimetre.)
  expect(samePlace(place(s, s.texts[0]!.anchor), [-40, 50], 1e-4), `the anchor is at ${place(s, s.texts[0]!.anchor).join(", ")}`).toBe(true);
  expect(s.texts[0]!.contours).toHaveLength(outlines);
  // One undo step takes the scaling back, one more the move.
  await undoRestores(page, afterMove);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`scale: a wrong factor is named at the field while typed, before any blur; nothing moves (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const first = await fixedRectangle(page);
    const before = fingerprint(first);
    await selectIds(page, first.lines.map((l) => l.id));
    await chooseModify(page, "scale");
    await clickUV(page, 0, 0);
    await hoverAt(page, -40, -20);
    await page.keyboard.type("2");
    await expect(fieldAlert(page)).toHaveCount(0);
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);
    await valueField(page, "scaleFactor").fill("abc");
    await expect(fieldAlert(page)).toBeVisible();
    await expect(fieldAlert(page)).toContainText(lang === "de" ? "ist weder ein Parameter noch ein Maß" : "is neither a parameter nor a dimension");
    await expect(valueField(page, "scaleFactor")).toHaveAttribute("aria-invalid", "true");
    await expectNotTruncated(fieldAlert(page), "the message of the factor");
    expectNothingMoved(calm, await snapshot(page, targets), `scale ${lang}: while the message is shown`);
    await page.keyboard.press("Enter");
    await expectUnchanged(page, before, "Enter with a wrong factor");
    await valueField(page, "scaleFactor").fill("2");
    await expect(fieldAlert(page)).toHaveCount(0);
    expectNothingMoved(calm, await snapshot(page, targets), `scale ${lang}: after the message is gone`);
    expect(app.errors).toEqual([]);
  });

  test(`scale: nothing moves when the message of the factor comes and goes, at the narrowest window width (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    const first = await fixedRectangle(page);
    await selectIds(page, first.lines.map((l) => l.id));
    await chooseModify(page, "scale");
    await clickUV(page, 0, 0);
    await hoverAt(page, -40, -20);
    await page.keyboard.type("2");
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);
    await valueField(page, "scaleFactor").fill("abc");
    await expect(fieldAlert(page)).toBeVisible();
    expectNothingMoved(calm, await snapshot(page, targets), `scale ${lang}: narrow window, while the message is shown`);
    await valueField(page, "scaleFactor").fill("2");
    await expect(fieldAlert(page)).toHaveCount(0);
    expectNothingMoved(calm, await snapshot(page, targets), `scale ${lang}: narrow window, after the message is gone`);
    expect(app.errors).toEqual([]);
  });
}

test("move: a wrong length is named at the field while typed; nothing is moved", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { s: first, a, b } = await twoLines(page);
  const before = fingerprint(first);
  await selectIds(page, [a, b]);
  await chooseModify(page, "move");
  await clickUV(page, -100, 10);
  await hoverAt(page, -80, 10);
  await page.keyboard.type("1");
  await valueField(page, "moveLength").pressSequentially("x");
  await expect(fieldAlert(page)).toBeVisible();
  await expect(valueField(page, "moveLength")).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Enter");
  await expectUnchanged(page, before, "Enter with a wrong length");
  expect(app.errors).toEqual([]);
});

test("the right mouse button and Esc: move and scale take back the base point and keep the set and the tool; Esc with nothing open leaves the tool; Space starts it again", async ({ app }) => {
  const page = await openSketch(app);
  const { s: first, a, b } = await twoLines(page);
  const before = fingerprint(first);
  for (const [tool, base] of [["move", "moveValues"], ["scale", "scaleValues"]] as const) {
    await selectIds(page, [a, b]);
    await chooseModify(page, tool);
    await clickUV(page, -100, 10);
    await expect.poll(() => hintId(page)).toBe(base);
    await rightClickUV(page, -20, 10);
    // Only the base point is taken back: the set stays (the tool asks for a base point again), and the tool stays.
    const asksBase = tool === "move" ? "moveBase" : "scaleBase";
    await expect.poll(() => hintId(page)).toBe(asksBase);
    expect(await toolOf(page), `${tool}: the right button keeps the tool`).toBe(tool);
    // A second right click has nothing left to take back.
    await rightClickUV(page, -20, 10);
    await expect.poll(() => hintId(page)).toBe(asksBase);
    expect(await toolOf(page)).toBe(tool);
    // The set is still there: a new base point goes on with it, and Esc takes that back again.
    await clickUV(page, -100, 10);
    await expect.poll(() => hintId(page)).toBe(base);
    await page.keyboard.press("Escape");
    await expect.poll(() => hintId(page)).toBe(asksBase);
    expect(await toolOf(page), `${tool}: Esc with an open base point keeps the tool`).toBe(tool);
    await page.keyboard.press("Escape");
    await expect.poll(() => toolOf(page)).toBe("select");
    await repeatKey(page);
    await expect.poll(() => toolOf(page), { message: `${tool}: Space starts the tool again` }).toBe(tool);
    await page.keyboard.press("Escape");
    await expect.poll(() => toolOf(page)).toBe("select");
  }
  await expectUnchanged(page, before, "choosing and cancelling");
  expect((await sessionState(page)).inProgress).toBe(false);
  expect(app.errors).toEqual([]);
});

// ------------------------------------------------------------------------------------------------------------ what holds the selection

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  const held = lang === "de" ? "Festgehalten wird sie von:" : "held in place by:";

  test(`move: what holds a line is listed as it stands in the sketch, never with internal ids; the click and Enter give the same dialog, the tool keeps its values (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const first = await fixedRectangle(page);
    const bottom = lineBetween(first, [0, 0], [-60, 0]);
    const before = fingerprint(first);
    await selectIds(page, [bottom]);
    await chooseModify(page, "move");
    await clickUV(page, -100, 10);
    await hoverAt(page, -80, 10);
    await page.keyboard.type("10");
    await page.keyboard.press("Tab");
    await page.keyboard.type("0");
    const dialog = page.getByTestId("sketch-reject-dialog");
    // Enter ...
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    const sentence = (text: string): string => /(?:Diese Änderung|This change)[^\n]*/.exec(text)?.[0] ?? "";
    const byEnter = sentence(await dialog.innerText());
    expect(byEnter).toContain(held);
    // The dimension stands as in the sketch ("d1 · 40 mm"), the constraint with its name and its shape: no id of the sketch (k2, p3, l4) anywhere.
    expect(byEnter).toMatch(/\bd\d+ · \d+(?:[.,]\d+)? mm/);
    expect(byEnter).toContain(lang === "de" ? "Rechteck 1" : "Rectangle 1");
    expect(byEnter).not.toMatch(/\b[klp]\d+\b/);
    await expectRefusal(page, lang, held);
    expect(await toolOf(page)).toBe("move");
    await expectUnchanged(page, before, "a move against what holds it (Enter)");
    // ... and the click: the same words. The values the user typed are still there.
    await expect(valueField(page, "moveLength")).toHaveValue(/^10/);
    await clickUV(page, -70, 10);
    await expect(dialog).toBeVisible();
    expect(sentence(await dialog.innerText())).toBe(byEnter);
    await expectRefusal(page, lang, held);
    expect(await toolOf(page)).toBe("move");
    await expectUnchanged(page, before, "a move against what holds it (click)");
    expect(app.errors).toEqual([]);
  });

  test(`move: a line that only constraints hold says which ones, not only "the dimension" (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.rectangle.add", { corner1: { snap: "@origin" }, corner2: { x: -60, y: 40 } });
    const first = await readSketch(page);
    const bottom = lineBetween(first, [0, 0], [-60, 0]);
    const before = fingerprint(first);
    await selectIds(page, [bottom]);
    await chooseModify(page, "move");
    await clickUV(page, -100, 10);
    await hoverAt(page, -80, 10);
    await page.keyboard.type("10");
    await page.keyboard.press("Tab");
    await page.keyboard.type("0");
    await page.keyboard.press("Enter");
    const dialog = page.getByTestId("sketch-reject-dialog");
    await expect(dialog).toBeVisible();
    const text = await dialog.innerText();
    expect(text).toContain(held);
    expect(text, "the constraint is named").toContain(lang === "de" ? "Koinzident" : "Coincident");
    expect(text).not.toMatch(/\b[klp]\d+\b/);
    await expectRefusal(page, lang, held);
    await expectUnchanged(page, before, "a move against a constraint");
    expect(app.errors).toEqual([]);
  });
}

test("the fields of move and scale carry their marks: the direction \"∠\", the turn \"↻\", the factor \"×\"; the switch \"copy\" is a checkbox under the hint line", async ({ app }) => {
  const page = await openSketch(app);
  const { s: first, a, b } = await twoLines(page);
  expect(first.lines).toHaveLength(2);
  await selectIds(page, [a, b]);
  await chooseModify(page, "move");
  await expect(page.getByTestId("sketch-tool-options")).toBeVisible();
  await expect(page.getByTestId("tool-option-copy")).not.toBeChecked();
  await clickUV(page, -100, 10);
  await hoverAt(page, -80, 10);
  const label = (id: string) => valueField(page, id).locator("xpath=ancestor::label");
  await expect(label("moveDirection")).toContainText("∠");
  await expect(label("moveTurn")).toContainText("↻");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await selectIds(page, [a, b]);
  await chooseModify(page, "scale");
  await clickUV(page, -100, 10);
  await hoverAt(page, -80, 10);
  await expect(label("scaleFactor")).toContainText("×");
  expect(app.errors).toEqual([]);
});
