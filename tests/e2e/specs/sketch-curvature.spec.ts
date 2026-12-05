// the constraint Curvature (G2) with the real mouse: an arc and a spline that meet at an end point run on into each other
// with the same tangent and the same curvature (measured on the curves the sketch really holds, not on the picture), it holds while the radius is
// changed, a line and a spline run on without a bend, two arcs end on one circle, a tangent on the same pair is replaced in one undo step, and the area
// the curves close can be extruded. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { command, openSketch } from "../support/sketch-drive.ts";
import { chooseConstraint, expectCount, joint, near, ofKind, pickCurve } from "../support/sketch-constraints.ts";
import { biggestArea, bodyVolume, fingerprint, hintId, place, readSketch, undoRestores, type Sk } from "../support/sketch-modify.ts";

/** A quarter arc of 50 mm (centre (-200, 0), from the right to the top) and a cubic spline that leaves its end towards the left. */
async function arcAndSpline(page: Page): Promise<{ arc: string; spline: string; at: string }> {
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -150, y: 0 }, end: { x: -200, y: 50 } });
  const arc = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ snap: arc.end }, { x: -250, y: 50 }, { x: -290, y: 20 }, { x: -300, y: -40 }] });
  const s = await readSketch(page);
  return { arc: arc.id, spline: s.splines[0]!.id, at: arc.end };
}

const at = (s: Sk, id: string): [number, number] => place(s, id);

test("an arc and a spline that meet at an end point: Curvature makes the same tangent and the same curvature there, measured on the curves; a bend before, none after", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { arc, spline, at: end } = await arcAndSpline(page);
  const drawn = await readSketch(page);
  const before = joint(drawn, arc, spline, at(drawn, end));
  // As drawn the two curves have different curvature at the joint: the spline is much flatter than the arc.
  expect(before.kappaDiff).toBeGreaterThan(0.2 * before.kappaA);
  const unmade = fingerprint(drawn);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, arc);
  expect(await hintId(page)).toBe("curvatureSecond");
  await pickCurve(page, spline);
  const s = await expectCount(page, "curvature", 1);
  expect(ofKind(s, "curvature")[0]!.state).toBe("ok");
  const after = joint(s, arc, spline, at(s, end));
  // The same tangent line, the same curvature (a length of the difference far below the curvature itself, 1/50 mm = 0.02), on the same side.
  expect(after.angle).toBeLessThan(0.01);
  expect(after.kappaDiff).toBeLessThan(1e-4);
  expect(after.kappaA).toBeGreaterThan(0.01);
  expect(after.kappaB).toBeCloseTo(after.kappaA, 4);
  await expect(page.getByTestId(`constraint-${ofKind(s, "curvature")[0]!.id}`)).toHaveAttribute("data-kind", "curvature");
  // One undo step takes it back, and the curves are as drawn.
  await undoRestores(page, unmade);
  expect(app.errors).toEqual([]);
});

test("the radius of the arc is changed afterwards: the curvature at the joint follows, the spline keeps running on into the arc", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { arc, spline, at: end } = await arcAndSpline(page);
  await command(page, "sketch.constraint.add", { kind: "curvature", refs: [arc, spline] });
  await command(page, "sketch.dimension.add", { kind: "radius", refs: [arc], value: "50 mm" });
  const dim = (await readSketch(page)).dimensions.find((d) => d.kind === "radius")!;
  for (const radius of [70, 35]) {
    await command(page, "sketch.dimension.set", { dimension: dim.id, value: `${radius} mm` });
    const s = await readSketch(page);
    const j = joint(s, arc, spline, at(s, end));
    expect(j.angle, `tangent at radius ${radius}`).toBeLessThan(0.01);
    expect(j.kappaA, `curvature of the arc at radius ${radius}`).toBeCloseTo(1 / radius, 5);
    expect(j.kappaDiff, `curvature step at radius ${radius}`).toBeLessThan(1e-4);
    expect(s.status).toBe("solved");
  }
  expect(app.errors).toEqual([]);
});

test("a line and a spline: Curvature makes them run on without a bend, the spline starts with the curvature of a line", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.line.add", { start: { x: -250, y: 0 }, end: { x: -170, y: 0 } });
  const line = (await readSketch(page)).lines[0]!;
  await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ snap: line.p2 }, { x: -130, y: 40 }, { x: -90, y: 60 }, { x: -40, y: 0 }] });
  const drawn = await readSketch(page);
  const spline = drawn.splines[0]!.id;
  const start = joint(drawn, line.id, spline, at(drawn, line.p2));
  expect(start.kappaB).toBeGreaterThan(1e-3);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, line.id);
  await pickCurve(page, spline);
  const s = await expectCount(page, "curvature", 1);
  const j = joint(s, line.id, spline, at(s, line.p2));
  expect(j.angle).toBeLessThan(0.01);
  expect(near(j.kappaA)).toBe(true);
  expect(j.kappaB).toBeLessThan(1e-4);
  expect(app.errors).toEqual([]);
});

test("two arcs that meet at an end point: Curvature puts both on one circle", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -150, y: 0 }, end: { x: -200, y: 50 } });
  const first = (await readSketch(page)).arcs[0]!;
  // The second arc runs on from the end of the first one with another radius and its centre on the other side (an S, curvature jumps): centre (-200, 110),
  // radius 60, from the angle -150 degrees to the joint at -90 degrees.
  await command(page, "sketch.arc.add", { center: { x: -200, y: 110 }, start: { x: -200 - 60 * Math.cos(Math.PI / 6), y: 110 - 30 }, end: { snap: first.end } });
  const arcs = (await readSketch(page)).arcs;
  const second = arcs[1]!;
  const radius = (s: Sk, a: Sk["arcs"][number]): number => Math.hypot(place(s, a.start)[0] - place(s, a.center)[0], place(s, a.start)[1] - place(s, a.center)[1]);
  const drawn = await readSketch(page);
  expect(Math.abs(radius(drawn, first) - radius(drawn, second))).toBeGreaterThan(1);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, first.id);
  await pickCurve(page, second.id);
  const s = await expectCount(page, "curvature", 1);
  const [a, b] = [s.arcs.find((x) => x.id === first.id)!, s.arcs.find((x) => x.id === second.id)!];
  // One circle: the same centre, the same radius, and the same curvature vector at the joint.
  expect(Math.hypot(place(s, a.center)[0] - place(s, b.center)[0], place(s, a.center)[1] - place(s, b.center)[1])).toBeLessThan(1e-4);
  expect(Math.abs(radius(s, a) - radius(s, b))).toBeLessThan(1e-4);
  const j = joint(s, first.id, second.id, at(s, first.end));
  expect(j.kappaDiff).toBeLessThan(1e-4);
  expect(j.angle).toBeLessThan(0.01);
  expect(app.errors).toEqual([]);
});

test("Curvature on a pair that is tangent already replaces the tangent in one undo step and says so; one undo brings the tangent back", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { arc, spline } = await arcAndSpline(page);
  await chooseConstraint(page, "tangent");
  await pickCurve(page, arc);
  await pickCurve(page, spline);
  const tangent = await expectCount(page, "tangent", 1);
  const withTangent = fingerprint(tangent);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, arc);
  await pickCurve(page, spline);
  const s = await expectCount(page, "curvature", 1);
  expect(ofKind(s, "tangent")).toHaveLength(0);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "curvatureReplacesTangent");
  await expect(page.getByTestId("sketch-prompt")).toContainText("Tangent replaced by curvature.");
  // One undo step: the tangent is back, the curvature is gone.
  await undoRestores(page, withTangent);
  expect(ofKind(await readSketch(page), "curvature")).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("two curves that do not meet, and a curve without ends: the tool says why, nothing is made", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.line.add", { start: { x: -250, y: -60 }, end: { x: -170, y: -60 } });
  await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ x: -250, y: 20 }, { x: -230, y: 60 }, { x: -190, y: 60 }, { x: -170, y: 20 }] });
  await command(page, "sketch.circle.add", { center: { x: -110, y: 0 }, diameter: "60 mm" });
  const s0 = await readSketch(page);
  const before = fingerprint(s0);
  await chooseConstraint(page, "curvature");
  // A circle has no ends: refused at the first pick, with the reason.
  await pickCurve(page, s0.circles[0]!.id);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "curvatureNoEnds");
  await expect(page.getByTestId("sketch-prompt")).toContainText("have no end points");
  // Two curves with ends that do not touch.
  await pickCurve(page, s0.lines[0]!.id);
  await pickCurve(page, s0.splines[0]!.id);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "curvatureNoJoint");
  await expect(page.getByTestId("sketch-prompt")).toContainText("shared end point");
  expect(fingerprint(await readSketch(page))).toBe(before);
  expect(app.errors).toEqual([]);
});

test("the area a line, a spline with curvature and a line close can be extruded: the body has the volume of the area", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.line.add", { start: { x: -250, y: -40 }, end: { x: -170, y: -40 } });
  const line = (await readSketch(page)).lines[0]!;
  await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ snap: line.p2 }, { x: -130, y: -40 }, { x: -90, y: -40 }, { x: -70, y: 40 }] });
  const withSpline = await readSketch(page);
  const spline = withSpline.splines[0]!;
  const last = spline.poles[spline.poles.length - 1]!;
  await command(page, "sketch.line.add", { start: { snap: last }, end: { snap: line.p1 } });
  await command(page, "sketch.constraint.add", { kind: "curvature", refs: [line.id, spline.id] });
  const s = await readSketch(page);
  expect(ofKind(s, "curvature")).toHaveLength(1);
  const area = biggestArea(s);
  expect(area).toBeGreaterThan(1000);
  // The closed area is made of the three curves, so the extrusion exists and its volume is the area times the distance.
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-distance").fill("10");
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(area * 10, -1);
  expect(app.errors).toEqual([]);
});
