// the tools that cut a curve: trim, extend and break, in the real program (native engine, protocol 9). What the plan
// (5.2, spec "cut") asks for: two crossing lines trimmed (the piece goes, the new end lies on the other line, the sketch stays solved); a circle
// cut by a line (the arc keeps its dimension); an ellipse (an elliptical arc, the area stays closed and has the exact size); a fit point spline
// (the cut piece lies on the old curve to the micrometre, also after Save and Open); a line extended up to an arc; a circle broken at a line; a
// pattern of a circle trimmed at its source (every copy follows, a click on a copy is refused in words); a dimension that a formula uses (the
// refusal names it, nothing changes); the right mouse button and Esc; the repeat key; ONE undo step. The refusals are worded in German and
// English and the hint line says why before the click.
import { existsSync } from "node:fs";
import { expect, test } from "../support/fixtures.ts";
import { expect as filesExpect, test as filesTest, fileMenu, readDocument } from "../support/files.ts";
import { addShape, command, openSketch, sessionState } from "../support/sketch-drive.ts";
import {
  arcMiddle,
  arcRadius,
  chooseModify,
  clickUV,
  deviation,
  expectRefusal,
  expectUnchanged,
  fingerprint,
  geometryOf,
  hintId,
  hoverAt,
  lineBetween,
  lineEnds,
  onCurve,
  place,
  pointerAway,
  readSketch,
  repeatKey,
  rightClickUV,
  samePlace,
  toolOf,
  undoRestores,
  type Lang,
} from "../support/sketch-modify.ts";

const line = (page: Parameters<typeof command>[0], a: [number, number], b: [number, number]) => command(page, "sketch.line.add", { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } });

test("trim: the piece past the crossing goes, the line ends on the other line, the sketch stays solved, the tool stays, one undo step takes it all back", async ({ app }) => {
  const page = await openSketch(app);
  await line(page, [-90, 40], [-30, 40]);
  await line(page, [-60, 10], [-60, 70]);
  const first = await readSketch(page);
  const l1 = lineBetween(first, [-90, 40], [-30, 40]);
  const l2 = lineBetween(first, [-60, 10], [-60, 70]);
  const before = fingerprint(first);

  await chooseModify(page, "trim");
  await clickUV(page, -40, 40);
  await expect.poll(async () => (await readSketch(page)).points.length, { timeout: 20_000 }).toBe(first.points.length);
  await expect.poll(async () => lineEnds(await readSketch(page), l1).some((p) => samePlace(p, [-60, 40])), { timeout: 20_000 }).toBe(true);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const ends = lineEnds(after, l1);
  expect(samePlace(ends[0], [-90, 40]), "the near end stays").toBe(true);
  expect(samePlace(ends[1], [-60, 40]), "the new end lies where the other line crosses").toBe(true);
  const newEnd = after.lines.find((l) => l.id === l1)!.p2;
  expect(after.constraints.some((c) => c.kind === "pointOnCurve" && c.refs.includes(newEnd) && c.refs.includes(l2)), "the new end is held on the other line").toBe(true);
  expect(lineEnds(after, l2), "the other line is not touched").toEqual(lineEnds(first, l2));
  // The tool stays, so the next piece can be trimmed at once; the user leaves it with Esc.
  expect(await toolOf(page)).toBe("trim");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("trim: a circle cut by a line through its centre loses its upper half: an arc that keeps its centre, its dimension and its ends on the line", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.circle.add", { center: { x: -60, y: 40 }, diameter: "40 mm" });
  await line(page, [-90, 40], [-30, 40]);
  const first = await readSketch(page);
  const circle = first.circles[0]!.id;
  const centre = first.circles[0]!.center;
  // The command that makes the circle with a typed diameter has made its diameter dimension.
  expect(first.dimensions.find((d) => d.refs.includes(circle))?.kind).toBe("diameter");
  const before = fingerprint(await readSketch(page));

  await chooseModify(page, "trim");
  await clickUV(page, -60, 60);
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(1);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(after.circles, "the circle became an arc").toHaveLength(0);
  const arc = after.arcs[0]!;
  expect(arc.center, "the arc keeps the centre of the circle").toBe(centre);
  expect(arcRadius(after, arc.id)).toBeCloseTo(20, 6);
  const mid = arcMiddle(after, arc.id);
  expect(mid[0]).toBeCloseTo(-60, 5);
  expect(mid[1], "the lower half stays").toBeCloseTo(20, 5);
  for (const end of [arc.start, arc.end]) expect(place(after, end)[1]).toBeCloseTo(40, 6);
  const dimension = after.dimensions.find((d) => d.refs.includes(arc.id));
  expect(dimension, "the diameter follows the circle to its arc").toBeDefined();
  expect(["radius", "diameter"]).toContain(dimension!.kind);
  expect(dimension!.value.value).toBeCloseTo(dimension!.kind === "radius" ? 20 : 40, 6);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("trim: an ellipse cut by a line becomes an elliptical arc; trimming the line to the chord leaves a closed area of the exact size", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.ellipse.add", { center: { x: -70, y: 40 }, majorEnd: { x: -40, y: 40 }, minorRadius: "15 mm" });
  await line(page, [-55, 10], [-55, 70]);
  await chooseModify(page, "trim");
  // The right part of the ellipse goes (it lies at the right of the line).
  await clickUV(page, -40, 40);
  await expect.poll(async () => (await readSketch(page)).ellipseArcs.length, { timeout: 20_000 }).toBe(1);
  let s = await readSketch(page);
  expect(s.ellipses, "no whole ellipse is left").toHaveLength(0);
  expect(s.status).toBe("solved");
  // The line is cut at the two ends of the arc; the pieces above and below go.
  const chord = async (): Promise<[number, number][]> => {
    const t = await readSketch(page);
    return lineEnds(t, t.lines[0]!.id);
  };
  await clickUV(page, -55, 65);
  await expect.poll(async () => Math.max(...(await chord()).map((p) => p[1])), { timeout: 20_000 }).toBeLessThan(54);
  await clickUV(page, -55, 15);
  await expect.poll(async () => Math.min(...(await chord()).map((p) => p[1])), { timeout: 20_000 }).toBeGreaterThan(26);
  s = await readSketch(page);
  expect(s.status).toBe("solved");
  // The area at the left of x = -55 of the ellipse with the half axes 30 and 15: the segment of the unit circle at t = 0.5 times a * b.
  const t = 0.5;
  const expected = 30 * 15 * (Math.PI / 2 + Math.asin(t) + t * Math.sqrt(1 - t * t));
  const areas = s.profiles.map((p) => p.area);
  expect(areas.some((a) => Math.abs(a - expected) / expected < 1e-3), `an area of ${expected.toFixed(2)} mm²; the sketch has ${JSON.stringify(areas)}`).toBe(true);
  expect(app.errors).toEqual([]);
});

test("trim: a fit point spline cut at a line keeps its form: the piece lies on the old curve to the micrometre", async ({ app }) => {
  const page = await openSketch(app);
  const points = [{ x: -95, y: 40 }, { x: -80, y: 52 }, { x: -65, y: 34 }, { x: -50, y: 48 }, { x: -35, y: 40 }];
  await addShape(page, "spline", { kind: "fit", points });
  await line(page, [-62, 10], [-62, 70]);
  const first = await readSketch(page);
  const id = first.splines[0]!.id;
  const original = geometryOf(first, id);
  const before = fingerprint(first);

  await chooseModify(page, "trim");
  const [u, v] = onCurve(first, id, 0.1);
  await clickUV(page, u, v);
  await expect.poll(async () => (await readSketch(page)).splines[0]?.startTangent, { timeout: 20_000 }).toBe("cut");
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(after.splines).toHaveLength(1);
  expect(deviation(original, geometryOf(after, id)), "the remaining piece lies on the old curve").toBeLessThan(1e-6);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

filesTest("trim: the cut spline stays on its old curve after Save, New and Open (the cut end is stored)", async ({ app, files }) => {
  const page = await openSketch(app);
  await addShape(page, "spline", { kind: "fit", points: [{ x: -95, y: 40 }, { x: -80, y: 52 }, { x: -65, y: 34 }, { x: -50, y: 48 }, { x: -35, y: 40 }] });
  await line(page, [-62, 10], [-62, 70]);
  const first = await readSketch(page);
  const id = first.splines[0]!.id;
  const original = geometryOf(first, id);
  await chooseModify(page, "trim");
  const [u, v] = onCurve(first, id, 0.1);
  await clickUV(page, u, v);
  await expect.poll(async () => (await readSketch(page)).splines[0]?.startTangent, { timeout: 20_000 }).toBe("cut");
  const sketchStep = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string; type: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.find((f) => f.type === "sketch")!.id);
  await page.getByTestId("finish-sketch-palette").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });

  const target = files.path("trimmed.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await filesExpect.poll(() => existsSync(target), { timeout: 20_000 }).toBe(true);
  await fileMenu(page, "new");
  await filesExpect.poll(async () => (await readDocument(page)).timeline, { timeout: 20_000 }).toEqual([]);
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await filesExpect.poll(async () => (await readDocument(page)).timeline.length, { timeout: 30_000 }).toBe(1);
  await command(page, "sketch.edit", { sketch: sketchStep });
  await filesExpect.poll(async () => (await readSketch(page)).splines.length, { timeout: 30_000 }).toBe(1);
  const reopened = await readSketch(page);
  expect(reopened.status).toBe("solved");
  expect(reopened.splines[0]!.startTangent).toBe("cut");
  expect(deviation(original, geometryOf(reopened, id)), "the same form after Open").toBeLessThan(1e-6);
});

test("extend: a line goes on up to an arc and ends on it, the sketch stays solved, one undo step", async ({ app }) => {
  const page = await openSketch(app);
  await line(page, [-90, 40], [-75, 40]);
  // The left half of a circle of 20 mm radius round (-30, 40): the arc runs counter-clockwise from the top to the bottom.
  await command(page, "sketch.arc.add", { center: { x: -30, y: 40 }, start: { x: -30, y: 60 }, end: { x: -30, y: 20 } });
  const first = await readSketch(page);
  const l = lineBetween(first, [-90, 40], [-75, 40]);
  const arc = first.arcs[0]!.id;
  const before = fingerprint(first);

  await chooseModify(page, "extend");
  await clickUV(page, -78, 40);
  await expect.poll(async () => lineEnds(await readSketch(page), l).some((p) => samePlace(p, [-50, 40])), { timeout: 20_000 }).toBe(true);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const end = after.lines.find((x) => x.id === l)!.p2;
  expect(after.constraints.some((c) => c.kind === "pointOnCurve" && c.refs.includes(end) && c.refs.includes(arc)), "the new end is held on the arc").toBe(true);
  expect(samePlace(lineEnds(after, l)[0], [-90, 40]), "the other end stays").toBe(true);
  expect(await toolOf(page)).toBe("extend");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`extend: an end that meets no curve says so before the click and refuses it in words (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await line(page, [-90, 10], [-75, 10]);
    await command(page, "sketch.arc.add", { center: { x: -30, y: 40 }, start: { x: -30, y: 60 }, end: { x: -30, y: 20 } });
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "extend");
    await hoverAt(page, -78, 10);
    await expect.poll(() => hintId(page)).toBe("extendNothing");
    await clickUV(page, -78, 10);
    await expectRefusal(page, lang, lang === "de" ? "Verlängert trifft dieses Ende auf keine andere Kurve" : "Extended, this end meets no other curve");
    expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
    expect(await toolOf(page)).toBe("extend");
    expect(app.errors).toEqual([]);
  });

  test(`trim: a line that nothing cuts says so before the click and refuses it in words (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await line(page, [-90, 40], [-30, 40]);
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "trim");
    await hoverAt(page, -60, 40);
    await expect.poll(() => hintId(page)).toBe("trimNothing");
    await clickUV(page, -60, 40);
    await expectRefusal(page, lang, lang === "de" ? "es gibt nichts zu stutzen" : "nothing to trim");
    expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
    expect(app.errors).toEqual([]);
  });

  test(`break: a circle that nothing cuts says so before the click and refuses it in words (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.circle.add", { center: { x: -60, y: 40 }, diameter: "40 mm" });
    const before = fingerprint(await readSketch(page));
    await chooseModify(page, "break");
    await hoverAt(page, -40, 40);
    await expect.poll(() => hintId(page)).toBe("breakNothing");
    await clickUV(page, -40, 40);
    await expectRefusal(page, lang, lang === "de" ? "es gibt nichts zu unterbrechen" : "nothing to break");
    expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
    expect(app.errors).toEqual([]);
  });
}

test("break: a circle cut by a line becomes two arcs round the same centre, each with its ends on the line, one undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.circle.add", { center: { x: -60, y: 40 }, diameter: "40 mm" });
  await line(page, [-60, 5], [-60, 75]);
  const first = await readSketch(page);
  const centre = first.circles[0]!.center;
  const l = lineBetween(first, [-60, 5], [-60, 75]);
  const before = fingerprint(first);

  await chooseModify(page, "break");
  await clickUV(page, -40, 40);
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(2);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(after.circles).toHaveLength(0);
  expect(after.arcs.every((a) => a.center === centre)).toBe(true);
  const sides = after.arcs.map((a) => Math.sign(Math.round(arcMiddle(after, a.id)[0] + 60))).sort((x, y) => x - y);
  expect(sides, "one arc at the right of the line, one at the left").toEqual([-1, 1]);
  for (const a of after.arcs) for (const end of [a.start, a.end]) expect(place(after, end)[0]).toBeCloseTo(-60, 6);
  expect(lineEnds(after, l), "the line is not changed").toEqual(lineEnds(first, l));
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`trim: the source of a pattern of a circle trimmed, every copy follows; a click on a copy is refused in words (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.circle.add", { center: { x: -90, y: 40 }, diameter: "20 mm" });
    const source = (await readSketch(page)).circles[0]!.id;
    await addShape(page, "pattern", { kind: "rectangular", sources: [source], count1: 3, direction1: { value: 0, unit: "deg" }, spacing1: { value: 30, unit: "mm" } });
    await line(page, [-110, 40], [-10, 40]);
    const first = await readSketch(page);
    expect(first.circles).toHaveLength(3);
    const copy = first.circles.find((c) => c.id !== source)!;
    const before = fingerprint(first);

    await chooseModify(page, "trim");
    // A copy: the hint says why, the click is refused, nothing changes.
    // (At the bottom of the copy: the label of the diameter of the source reaches over the upper half of its neighbour at small zoom.)
    const [cu, cv] = onCurve(first, copy.id, 0.75);
    await hoverAt(page, cu, cv);
    await expect.poll(() => hintId(page)).toBe("cutRefusedCopy");
    await clickUV(page, cu, cv);
    await expectRefusal(page, lang, lang === "de" ? "Kopien einer Anordnung lassen sich nicht ändern" : "Copies of a pattern cannot be changed");
    await expectUnchanged(page, before, "a copy of a pattern");

    // The source: its upper half goes; the copies follow in the same step.
    // (Not at the very top: the dimension of the pattern stands there.)
    const [su, sv] = onCurve(first, source, 0.4);
    await clickUV(page, su, sv);
    await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(3);
    const after = await readSketch(page);
    expect(after.status).toBe("solved");
    expect(after.circles).toHaveLength(0);
    const radii = after.arcs.map((a) => arcRadius(after, a.id));
    for (const r of radii) expect(r).toBeCloseTo(10, 6);
    // Every arc is the lower half: its middle lies 10 mm under its centre, at y = 30.
    for (const a of after.arcs) expect(arcMiddle(after, a.id)[1]).toBeCloseTo(30, 5);
    // A click on a copy arc is refused as before.
    const sourceCentre = first.circles.find((x) => x.id === source)!.center;
    const copyArc = after.arcs.find((a) => a.center !== sourceCentre)!;
    const [au, av] = onCurve(after, copyArc.id, 0.35);
    await hoverAt(page, au, av);
    await expect.poll(() => hintId(page)).toBe("cutRefusedCopy");
    await clickUV(page, au, av);
    await expectRefusal(page, lang, lang === "de" ? "Kopien einer Anordnung lassen sich nicht ändern" : "Copies of a pattern cannot be changed");
    // One undo step brings back the circles of the source and of all its copies.
    await undoRestores(page, before);
    expect(app.errors).toEqual([]);
  });

  test(`trim: a dimension that a formula uses would go with the piece: the refusal names it and nothing changes (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 }, length: "60 mm" });
    await line(page, [-60, 20], [-60, 50]);
    const s0 = await readSketch(page);
    const l1 = lineBetween(s0, [-90, 40], [-30, 40]);
    const l2 = lineBetween(s0, [-60, 20], [-60, 50]);
    const d0 = s0.dimensions.find((d) => d.refs.includes(l1))!;
    expect(d0.kind).toBe("distance");
    // The second dimension is a formula on the first: d0 / 2.
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [l2], value: `d${d0.number} / 2` });
    const before = fingerprint(await readSketch(page));

    await chooseModify(page, "trim");
    await clickUV(page, -40, 40);
    await expectRefusal(page, lang, new RegExp(`d${d0.number}\\b`));
    expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
    expect(await toolOf(page)).toBe("trim");
    expect(app.errors).toEqual([]);
  });
}

test("the right mouse button and Esc: the tools that cut have nothing to cancel, the right button keeps the tool, Esc leaves it, Space starts it again", async ({ app }) => {
  const page = await openSketch(app);
  await line(page, [-90, 40], [-30, 40]);
  await line(page, [-60, 10], [-60, 70]);
  const before = fingerprint(await readSketch(page));
  for (const tool of ["trim", "extend", "break"]) {
    await chooseModify(page, tool);
    await rightClickUV(page, -20, 10);
    expect(await toolOf(page), `${tool}: the right button leaves the tool`).toBe(tool);
    await pointerAway(page);
    await page.keyboard.press("Escape");
    await expect.poll(() => toolOf(page)).toBe("select");
    await repeatKey(page);
    await expect.poll(() => toolOf(page), { message: `${tool}: Space starts the tool again` }).toBe(tool);
    await page.keyboard.press("Escape");
    await expect.poll(() => toolOf(page)).toBe("select");
  }
  await expectUnchanged(page, before, "choosing, cancelling and repeating the tools");
  expect(app.errors).toEqual([]);
});

test("trim twice: the repeat key after a trim starts the tool again, and each piece is its own undo step", async ({ app }) => {
  const page = await openSketch(app);
  await line(page, [-90, 40], [-30, 40]);
  await line(page, [-60, 10], [-60, 70]);
  const start = fingerprint(await readSketch(page));
  await chooseModify(page, "trim");
  await clickUV(page, -40, 40);
  await expect.poll(async () => fingerprint(await readSketch(page))).not.toBe(start);
  const one = fingerprint(await readSketch(page));
  await clickUV(page, -60, 60);
  await expect.poll(async () => fingerprint(await readSketch(page))).not.toBe(one);
  expect((await sessionState(page)).tool).toBe("trim");
  await undoRestores(page, one);
  await undoRestores(page, start);
  expect(app.errors).toEqual([]);
});
