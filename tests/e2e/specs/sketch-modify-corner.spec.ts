// the corner tools: fillet, the three chamfers and the blend curve, in the real program (native engine, protocol 9). What is checked:
// a corner of a rectangle rounded with a typed radius (a tangent arc, one radius dimension, ONE undo step); four
// corners in one go (one dimension, the arcs equal); a corner that a dimension to the origin holds (the corner point and the dimension stay); a
// radius that does not fit (the message at the field before any blur, nothing is made, nothing moves); a fillet between a line and a spline; the three
// chamfers (the dimensions stand at the corner point); a blend curve between two line ends (tangent at both ends, a spline with four poles); an area
// that can still be extruded after the rounding. The refusals are worded in German and English; the right mouse button, Esc and the repeat key work
// like in every tool.
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, expectNotTruncated, snapshot } from "../support/layout.ts";
import { extrudeWithDialog, readDocument } from "../support/files.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { addShape, command, openMain, openSketch, settled } from "../support/sketch-drive.ts";
import {
  arcRadius,
  bodyVolume,
  chooseModify,
  clickUV,
  dimensionsOfKind,
  expectRefusal,
  expectUnchanged,
  fieldAlert,
  fingerprint,
  hintId,
  lineEnds,
  neighbours,
  place,
  pointIdAt,
  readSketch,
  repeatKey,
  rightClickUV,
  toolOf,
  undoRestores,
  valueField,
  type Lang,
  type Sk,
} from "../support/sketch-modify.ts";

/** A free rectangle of 60 x 40 with its lower left corner at (-80, 20); its four corners are the points (-80,20), (-20,20), (-20,60), (-80,60). */
const rectangle = (page: Parameters<typeof command>[0]) => command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 20 }, corner2: { x: -20, y: 60 } });

const TOP_RIGHT: [number, number] = [-20, 60];

/** The arcs the rounding made: its radius dimension and the tangent constraints on it. */
const tangentsOn = (s: Sk, arc: string) => s.constraints.filter((c) => c.kind === "tangent" && c.refs.includes(arc));

test("fillet: one corner of a rectangle, the radius typed: a tangent arc, one radius dimension, the sketch solved, ONE undo step, Space starts the tool again", async ({ app }) => {
  const page = await openSketch(app);
  await rectangle(page);
  const first = await readSketch(page);
  const before = fingerprint(first);

  await chooseModify(page, "fillet");
  await expect.poll(() => hintId(page)).toBe("filletPick");
  await clickUV(page, ...TOP_RIGHT);
  await expect.poll(() => hintId(page)).toBe("filletRadius");
  await page.keyboard.type("6");
  await expect(valueField(page, "filletRadius")).toBeFocused();
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);

  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const arc = after.arcs[0]!;
  expect(arcRadius(after, arc.id)).toBeCloseTo(6, 6);
  expect(place(after, arc.center), "the centre of the arc is 6 mm in from both sides").toEqual([-26, 54]);
  expect(tangentsOn(after, arc.id), "tangent to both neighbours").toHaveLength(2);
  const radius = dimensionsOfKind(after, "radius");
  expect(radius).toHaveLength(1);
  expect(radius[0]!.value.value).toBeCloseTo(6, 6);
  expect(radius[0]!.refs).toEqual([arc.id]);
  expect(after.dof, "a free rectangle stays as free as it was").toBe(first.dof);
  // The tool ends with the step; Space starts it again.
  expect(await toolOf(page)).toBe("select");
  await repeatKey(page);
  await expect.poll(() => toolOf(page)).toBe("fillet");
  await page.keyboard.press("Escape");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("fillet: the largest radius of the corner is shown under the hint with a slider, taken by a click on max., and a radius above it is refused by the field", async ({ app }) => {
  const page = await openSketch(app);
  await rectangle(page);
  const before = fingerprint(await readSketch(page));
  await chooseModify(page, "fillet");
  await clickUV(page, ...TOP_RIGHT);
  await expect.poll(() => hintId(page)).toBe("filletRadius");
  // The corner of a rectangle of 60 x 40: the radius ends at the shorter side, 40 mm, computed from the geometry (no engine).
  const line = page.getByTestId("sketch-limit-line");
  await expect(line.locator("[data-limit='max']")).toBeVisible({ timeout: 20_000 });
  const text = (await line.locator("[data-limit='max']").textContent()) ?? "";
  const max = Number(/max\.\s*([\d.,]+)/.exec(text)?.[1]?.replace(",", ".") ?? Number.NaN);
  expect(max).toBeGreaterThan(39.9);
  expect(max).toBeLessThanOrEqual(40);
  await expect(page.getByTestId("sketch-limit-slider")).toHaveAttribute("aria-valuemax", String(max));
  // A click on max. writes the value rounded down into the field of the tool; it is a plain typed value, nothing is made yet.
  await line.locator("[data-limit='max']").click();
  await expect(valueField(page, "filletRadius")).toHaveValue(String(max));
  expect((await readSketch(page)).arcs, "nothing is made by the click").toHaveLength(0);
  await valueField(page, "filletRadius").fill("45");
  await expect(fieldAlert(page)).toBeVisible();
  await page.keyboard.press("Escape");
  expect(fingerprint(await readSketch(page)), "the sketch is as it was").toBe(before);
  expect(app.errors).toEqual([]);
});

test("fillet: four corners in one go give four arcs of one radius, held by one dimension and three equal constraints", async ({ app }) => {
  const page = await openSketch(app);
  await rectangle(page);
  const before = fingerprint(await readSketch(page));
  await chooseModify(page, "fillet");
  for (const [u, v] of [[-80, 20], [-20, 20], [-20, 60], [-80, 60]] as const) await clickUV(page, u, v);
  await page.keyboard.type("4");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(4);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  for (const arc of after.arcs) expect(arcRadius(after, arc.id)).toBeCloseTo(4, 6);
  expect(dimensionsOfKind(after, "radius"), "one radius for all of them").toHaveLength(1);
  expect(after.constraints.filter((c) => c.kind === "equal" && c.refs.every((r) => after.arcs.some((a) => a.id === r)))).toHaveLength(3);
  expect(after.lines, "the four sides are still there").toHaveLength(4);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("fillet: a corner that a dimension to the origin holds keeps its corner point and the dimension", async ({ app }) => {
  const page = await openSketch(app);
  await rectangle(page);
  const first = await readSketch(page);
  const corner = pointIdAt(first, ...TOP_RIGHT);
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [corner, "@origin"], value: null });
  const held = await readSketch(page);
  const dimension = held.dimensions.find((d) => d.refs.includes(corner))!;
  expect(dimension).toBeDefined();
  const value = dimension.value.value;

  await chooseModify(page, "fillet");
  await clickUV(page, ...TOP_RIGHT);
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(place(after, corner), "the corner point stays where it was").toEqual(TOP_RIGHT);
  const still = after.dimensions.find((d) => d.id === dimension.id);
  expect(still, "the dimension to the origin stays").toBeDefined();
  expect(still!.value.value).toBeCloseTo(value, 6);
  expect(still!.refs).toEqual(dimension.refs);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`fillet: a radius that does not fit says so at the field while typed, before any blur, and Enter makes nothing (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await rectangle(page);
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "fillet");
    await clickUV(page, ...TOP_RIGHT);
    await page.keyboard.type("5");
    await expect(fieldAlert(page)).toHaveCount(0);
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);

    // 50 mm does not fit a corner of 40 mm sides: the words stand at the field at once.
    await valueField(page, "filletRadius").pressSequentially("0");
    await expect(fieldAlert(page)).toBeVisible();
    await expect(fieldAlert(page)).toContainText(lang === "de" ? "Der Radius ist zu groß für diese Ecke" : "The radius is too large for this corner");
    await expect(valueField(page, "filletRadius")).toHaveAttribute("aria-invalid", "true");
    await expectNotTruncated(fieldAlert(page), "the message of the radius");
    const during = await snapshot(page, targets);
    expectNothingMoved(calm, during, `fillet ${lang}: while the message is shown`);
    // Enter does nothing with a red value.
    await page.keyboard.press("Enter");
    await expectUnchanged(page, before, "Enter with a radius that does not fit");
    // A right value takes the message away and makes the rounding.
    await valueField(page, "filletRadius").fill("5");
    await expect(fieldAlert(page)).toHaveCount(0);
    const back = await snapshot(page, targets);
    expectNothingMoved(calm, back, `fillet ${lang}: after the message is gone`);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);
    expect(app.errors).toEqual([]);
  });

  test(`fillet: nothing moves when the message of the radius comes and goes, at the narrowest window width (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    await rectangle(page);
    await chooseModify(page, "fillet");
    await clickUV(page, ...TOP_RIGHT);
    await page.keyboard.type("5");
    await settled(page);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);
    await valueField(page, "filletRadius").pressSequentially("0");
    await expect(fieldAlert(page)).toBeVisible();
    expectNothingMoved(calm, await snapshot(page, targets), `fillet ${lang}: narrow window, while the message is shown`);
    await valueField(page, "filletRadius").fill("5");
    await expect(fieldAlert(page)).toHaveCount(0);
    expectNothingMoved(calm, await snapshot(page, targets), `fillet ${lang}: narrow window, after the message is gone`);
    expect(app.errors).toEqual([]);
  });

  test(`fillet: two lines that cross make no corner: the message names it at the field (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 } });
    await command(page, "sketch.line.add", { start: { x: -60, y: 10 }, end: { x: -60, y: 70 } });
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "fillet");
    // (Not near an end: a point within a few pixels is picked before the curve.)
    await clickUV(page, -80, 40);
    await expect.poll(() => hintId(page)).toBe("filletSecond");
    await clickUV(page, -60, 22);
    await page.keyboard.type("5");
    await expect(fieldAlert(page)).toBeVisible();
    await expect(fieldAlert(page)).toContainText(lang === "de" ? "keine Ecke zum Abrunden oder Fasen" : "no corner to round or chamfer");
    await page.keyboard.press("Enter");
    await expectUnchanged(page, before, "a corner of crossing lines");
    expect(app.errors).toEqual([]);
  });

  test(`blend: a circle has no ends, the click is refused in words (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.circle.add", { center: { x: -60, y: 40 }, diameter: "30 mm" });
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "blend");
    await expect.poll(() => hintId(page)).toBe("blendFirst");
    await clickUV(page, -45, 40);
    await expectRefusal(page, lang, lang === "de" ? "Kreise, Ellipsen und geschlossene Splines haben keine Enden" : "Circles, ellipses and closed splines have no ends");
    await expectUnchanged(page, before, "a blend at a circle");
    expect(await toolOf(page)).toBe("blend");
    expect(app.errors).toEqual([]);
  });
}

test("fillet: a line and a spline that meet at a point: a tangent arc of the radius typed between them", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 10 }, end: { x: -90, y: 40 } });
  const s0 = await readSketch(page);
  const meet = s0.lines[0]!.p2;
  await addShape(page, "spline", { kind: "fit", points: [{ snap: meet }, { x: -75, y: 52 }, { x: -58, y: 38 }, { x: -42, y: 50 }] });
  const first = await readSketch(page);
  expect(first.splines).toHaveLength(1);
  const before = fingerprint(first);
  await chooseModify(page, "fillet");
  await clickUV(page, -90, 40);
  await page.keyboard.type("3");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const arc = after.arcs[0]!;
  expect(arcRadius(after, arc.id)).toBeCloseTo(3, 4);
  expect(tangentsOn(after, arc.id), "tangent to the line and to the spline").toHaveLength(2);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("fillet: the rounded rectangle is still one closed area that can be extruded to the exact volume", async ({ app }) => {
  const page = await openSketch(app);
  await rectangle(page);
  await chooseModify(page, "fillet");
  await clickUV(page, ...TOP_RIGHT);
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);
  const s = await readSketch(page);
  const expectedArea = 60 * 40 - (1 - Math.PI / 4) * 25;
  expect(s.profiles, "one closed area").toHaveLength(1);
  expect(Math.abs(s.profiles[0]!.area - expectedArea) / expectedArea).toBeLessThan(1e-4);
  await page.getByTestId("finish-sketch-palette").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
  await extrudeWithDialog(page, "10");
  await expect.poll(async () => bodyVolume(page), { timeout: 30_000 }).toBeGreaterThan(0);
  const volume = await bodyVolume(page);
  expect(Math.abs(volume - expectedArea * 10) / (expectedArea * 10), `volume ${volume} of the extruded rounded rectangle`).toBeLessThan(2e-3);
  expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch", "extrude"]);
  expect(app.errors).toEqual([]);
});

test("fillet: the right mouse button and Esc take back what is chosen and keep the tool, a second Esc leaves it", async ({ app }) => {
  const page = await openSketch(app);
  await rectangle(page);
  const before = fingerprint(await readSketch(page));
  await chooseModify(page, "fillet");
  await clickUV(page, ...TOP_RIGHT);
  await expect.poll(() => hintId(page)).toBe("filletRadius");
  // The right button: the corner is let go, the tool stays.
  await rightClickUV(page, -50, 10);
  await expect.poll(() => hintId(page)).toBe("filletPick");
  expect(await toolOf(page)).toBe("fillet");
  // A typed radius first: the right button takes the field back, then the corner.
  await clickUV(page, ...TOP_RIGHT);
  await page.keyboard.type("7");
  await expect(valueField(page, "filletRadius")).toBeFocused();
  await rightClickUV(page, -50, 10);
  await expect(valueField(page, "filletRadius")).not.toBeFocused();
  expect(await toolOf(page)).toBe("fillet");
  await page.keyboard.press("Escape");
  await expect.poll(() => hintId(page)).toBe("filletPick");
  expect(await toolOf(page)).toBe("fillet");
  await page.keyboard.press("Escape");
  await expect.poll(() => toolOf(page)).toBe("select");
  await repeatKey(page);
  await expect.poll(() => toolOf(page)).toBe("fillet");
  await expectUnchanged(page, before, "choosing and cancelling");
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------------------- chamfers

/** The corner point and the dimensions "distance" that stand at it, after a chamfer typed with `keys` (each text is typed into the next field with Tab). */
async function chamfer(page: Parameters<typeof command>[0], tool: string, keys: string[]): Promise<{ s: Sk; corner: string; before: string }> {
  await rectangle(page);
  const first = await readSketch(page);
  const corner = pointIdAt(first, ...TOP_RIGHT);
  const before = fingerprint(first);
  await chooseModify(page, tool);
  await clickUV(page, ...TOP_RIGHT);
  for (const [i, text] of keys.entries()) {
    if (i > 0) await page.keyboard.press("Tab");
    await page.keyboard.type(text);
  }
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).lines.length, { timeout: 20_000 }).toBe(first.lines.length + 1);
  return { s: await readSketch(page), corner, before };
}

test("chamfer with equal legs: a new line, both legs 4 mm from the corner point; the second dimension is a formula on the first", async ({ app }) => {
  const page = await openSketch(app);
  const { s, corner, before } = await chamfer(page, "chamferEqual", ["4"]);
  expect(s.status).toBe("solved");
  expect(place(s, corner), "the corner point stays").toEqual(TOP_RIGHT);
  const legs = dimensionsOfKind(s, "distance").filter((d) => d.refs.includes(corner));
  expect(legs, "two distances at the corner point").toHaveLength(2);
  for (const leg of legs) expect(leg.value.value).toBeCloseTo(4, 6);
  expect(legs.filter((d) => /^d\d+$/.test(d.value.expression ?? "")), "the second leg follows the first by a formula").toHaveLength(1);
  const cut = s.lines.at(-1)!;
  const [a, b] = lineEnds(s, cut.id);
  expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(4 * Math.SQRT2, 5);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("chamfer with a distance and an angle: the distance and the angle are held, the corner point stays", async ({ app }) => {
  const page = await openSketch(app);
  const { s, corner, before } = await chamfer(page, "chamferDistAngle", ["4", "30"]);
  expect(s.status).toBe("solved");
  expect(place(s, corner)).toEqual(TOP_RIGHT);
  const distances = dimensionsOfKind(s, "distance").filter((d) => d.refs.includes(corner));
  expect(distances).toHaveLength(1);
  expect(distances[0]!.value.value).toBeCloseTo(4, 6);
  const angles = dimensionsOfKind(s, "angle");
  expect(angles).toHaveLength(1);
  expect(angles[0]!.value.value).toBeCloseTo(30, 6);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("chamfer with two distances: each leg has its own dimension at the corner point", async ({ app }) => {
  const page = await openSketch(app);
  const { s, corner, before } = await chamfer(page, "chamferTwoDist", ["3", "5"]);
  expect(s.status).toBe("solved");
  expect(place(s, corner)).toEqual(TOP_RIGHT);
  const legs = dimensionsOfKind(s, "distance").filter((d) => d.refs.includes(corner));
  expect(legs.map((d) => Math.round(d.value.value * 1e6) / 1e6).sort((x, y) => x - y)).toEqual([3, 5]);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`chamfer: a leg that is longer than the line is named at the field, before any blur (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await rectangle(page);
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "chamferEqual");
    await clickUV(page, ...TOP_RIGHT);
    await page.keyboard.type("5");
    await valueField(page, "chamferDistance").pressSequentially("00");
    await expect(fieldAlert(page)).toBeVisible();
    await expect(fieldAlert(page)).not.toHaveText("");
    await page.keyboard.press("Enter");
    await expectUnchanged(page, before, "a chamfer that does not fit");
    await valueField(page, "chamferDistance").fill("5");
    await expect(fieldAlert(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

// -------------------------------------------------------------------------------------------------------------------------- blend curve

test("blend: a spline joins two line ends and is tangent to both; four poles, two degrees of freedom left, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 30 }, end: { x: -60, y: 30 } });
  await command(page, "sketch.line.add", { start: { x: -40, y: 50 }, end: { x: -10, y: 50 } });
  const s0 = await readSketch(page);
  for (const l of s0.lines) await command(page, "sketch.constraint.add", { kind: "fix", refs: [l.id] });
  const first = await readSketch(page);
  expect(first.dof).toBe(0);
  const before = fingerprint(first);
  await chooseModify(page, "blend");
  await expect.poll(() => hintId(page)).toBe("blendFirst");
  await clickUV(page, -70, 30);
  await expect.poll(() => hintId(page)).toBe("blendSecond");
  await clickUV(page, -30, 50);
  await expect.poll(async () => (await readSketch(page)).splines.length, { timeout: 20_000 }).toBe(1);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const spline = after.splines[0]!;
  expect(spline.poles, "a cubic with four poles").toHaveLength(4);
  expect(after.constraints.filter((c) => c.kind === "tangent" && c.refs.includes(spline.id)), "tangent at both ends").toHaveLength(2);
  expect(after.dof, "the two inner poles slide along the tangents").toBe(2);
  expect(place(after, spline.poles[1]!)[1], "the first inner pole lies on the first line").toBeCloseTo(30, 5);
  expect(place(after, spline.poles[2]!)[1], "the second inner pole lies on the second line").toBeCloseTo(50, 5);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});
