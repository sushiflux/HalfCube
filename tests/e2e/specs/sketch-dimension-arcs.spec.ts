// The dimension tool on arcs and ellipses in the real program (native engine): the kind comes from where the label is held (radius in the
// wedge of the arc, arc length beyond the rim, diameter on the side where the arc is not; the major or the minor radius of an ellipse from
// the place that was clicked), the value box opens and drives the geometry, the right mouse button cancels like Esc, and the list of what is
// still missing names an arc and an ellipse in plain sentences, in German and English. Real pixels, the window stays inactive.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { at, click, command, openSketch, readView, rightClick, sessionState, type DriveView } from "../support/sketch-drive.ts";

const point = (v: DriveView, id: string) => v.points.find((q) => q.id === id)!;
const distance = (v: DriveView, a: string, b: string): number => Math.hypot(point(v, a).x - point(v, b).x, point(v, a).y - point(v, b).y);

/** A quarter arc of radius 20 around (cx, cy), from the right (0 degrees) to the top (90 degrees), made like a script would. */
async function quarterArc(page: Page, cx: number, cy: number): Promise<void> {
  await command(page, "sketch.arc.add", { center: { x: cx, y: cy }, start: { x: cx + 20, y: cy }, end: { x: cx, y: cy + 20 } });
}

/** Where the arc is now: its centre, radius and the direction of the middle of its wedge (the solver may move it when a dimension is set). */
function wedgeOf(view: DriveView, arcId: string): { c: [number, number]; r: number; mid: number; sweep: number } {
  const arc = view.arcs.find((q) => q.id === arcId)!;
  const c = point(view, arc.center), s = point(view, arc.start), e = point(view, arc.end);
  const from = Math.atan2(s.y - c.y, s.x - c.x);
  let sweep = Math.atan2(e.y - c.y, e.x - c.x) - from;
  if (sweep <= 0) sweep += 2 * Math.PI;
  return { c: [c.x, c.y], r: Math.hypot(s.x - c.x, s.y - c.y), mid: from + sweep / 2, sweep };
}
/** A place at `mm` from the centre in the direction of the middle of the wedge (`turn` radians further round: pi is the side where the arc is not). */
const heldIn = (w: { c: [number, number]; mid: number }, mm: number, turn = 0): [number, number] => [w.c[0] + mm * Math.cos(w.mid + turn), w.c[1] + mm * Math.sin(w.mid + turn)];

/** A place on the rim of the arc, a little off the middle of its wedge (a dimension already placed draws its line through the middle). */
const onRim = (w: { c: [number, number]; r: number; mid: number; sweep: number }): [number, number] => heldIn(w, w.r, 0.3 * w.sweep);

/** The dimension tool (key D), a click on the curve, a click for the label: the value box is open afterwards. */
async function pickAndHold(page: Page, on: [number, number], label: [number, number], prompt: "dimensionArc" | "dimensionEllipse"): Promise<void> {
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  await click(page, await at(page, on[0], on[1]));
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", prompt);
  await click(page, await at(page, label[0], label[1]));
  await expect(page.getByTestId("dim-input")).toBeVisible();
}

async function typeValue(page: Page, value: string): Promise<void> {
  await page.getByTestId("dim-input").fill(value);
  await page.getByTestId("dim-input").press("Enter");
  await expect(page.getByTestId("dim-input")).toHaveCount(0);
}

test("an arc: the label inside the wedge dimensions the radius, beyond the rim the arc length", async ({ app }) => {
  const page = await openSketch(app);
  await quarterArc(page, -30, -5);
  const arc = (await readView(page)).arcs[0]!;

  // Inside the wedge: the radius, and the box drives the arc (centre stays, the start moves to 15 mm).
  let w = wedgeOf(await readView(page), arc.id);
  await pickAndHold(page, onRim(w), heldIn(w, w.r / 2), "dimensionArc");
  await typeValue(page, "15");
  await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind)).toEqual(["radius"]);
  let view = await readView(page);
  expect(view.dimensions[0]!.refs).toEqual([arc.id]);
  expect(distance(view, arc.center, arc.start)).toBeCloseTo(15, 6);

  // Beyond the rim, in the wedge: the length of the arc (radius 15 now, so the rim of the arc is at 15 mm).
  w = wedgeOf(view, arc.id);
  await pickAndHold(page, onRim(w), heldIn(w, w.r + 17), "dimensionArc");
  await typeValue(page, "30");
  await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind).sort()).toEqual(["arcLength", "radius"]);
  view = await readView(page);
  const c = point(view, arc.center), s = point(view, arc.start), e = point(view, arc.end);
  let sweep = Math.atan2(e.y - c.y, e.x - c.x) - Math.atan2(s.y - c.y, s.x - c.x);
  if (sweep <= 0) sweep += 2 * Math.PI;
  expect(distance(view, arc.center, arc.start) * sweep).toBeCloseTo(30, 4);

  expect(app.errors).toEqual([]);
});

test("an arc: the diameter and, with the right mouse button, the cancel of a started dimension", async ({ app }) => {
  const page = await openSketch(app);
  await quarterArc(page, -30, -5);
  const arc = (await readView(page)).arcs[0]!;
  let w = wedgeOf(await readView(page), arc.id);
  await pickAndHold(page, onRim(w), heldIn(w, 22, Math.PI), "dimensionArc");
  await typeValue(page, "50");
  await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind)).toEqual(["diameter"]);
  const view = await readView(page);
  expect(distance(view, arc.center, arc.start)).toBeCloseTo(25, 6);

  // A dimension that is started and not placed is dropped by the right mouse button, like Esc (E101); the tool stays on.
  w = wedgeOf(view, arc.id);
  const rim = onRim(w);
  await click(page, await at(page, rim[0], rim[1]));
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "dimensionArc");
  await rightClick(page, await at(page, 10, 10));
  await expect(page.getByTestId("sketch-prompt")).not.toHaveAttribute("data-prompt", "dimensionArc");
  expect((await sessionState(page)).tool).toBe("dimension");
  expect((await readView(page)).dimensions).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

test("an ellipse: the click near the end of the major axis dimensions the major radius, near the minor axis the minor radius", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.ellipse.add", { center: { x: 60, y: 20 }, majorEnd: { x: 160, y: 20 }, minorRadius: "40 mm" });
  const ellipse = (await readView(page)).ellipses[0]!;
  const t = 0.5;
  // A place on the curve a little away from the end of the major axis (the end itself is a point of the sketch and takes the click).
  await pickAndHold(page, [60 + 100 * Math.cos(t), 20 + 40 * Math.sin(t)], [140, 90], "dimensionEllipse");
  await typeValue(page, "90");
  await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind)).toEqual(["majorRadius"]);
  let view = await readView(page);
  expect(distance(view, ellipse.center, ellipse.majorEnd)).toBeCloseTo(90, 6);

  const u = Math.PI / 2 - 0.3;
  await pickAndHold(page, [60 + 90 * Math.cos(u), 20 + 40 * Math.sin(u)], [0, 90], "dimensionEllipse");
  await typeValue(page, "35");
  await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind).sort()).toEqual(["majorRadius", "minorRadius"]);
  view = await readView(page);
  expect(distance(view, ellipse.center, ellipse.minorEnd)).toBeCloseTo(35, 6);
  expect(distance(view, ellipse.center, ellipse.majorEnd)).toBeCloseTo(90, 6);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const) {
  test(`what is still missing names an arc in plain sentences, and its radius entry goes when the radius is dimensioned (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await quarterArc(page, -30, -5);
    await page.getByTestId("missing-chip").click();
    await expect(page.getByTestId("sketch-missing")).toBeVisible();
    // No sentence that says arcs are not covered, and none that says the sketch cannot be told.
    await expect(page.getByTestId("missing-uncovered")).toHaveCount(0);
    await expect(page.getByTestId("missing-not-analysed")).toHaveCount(0);
    await expect(page.getByTestId("missing-radius")).toHaveText(
      lang === "de" ? "Radius frei: Bogen 1 hat noch keinen festen Radius. Den Radius bemaßen." : "Radius free: Arc 1 has no fixed radius yet. Dimension the radius.",
    );
    await expect(page.getByTestId("missing-arcLength")).toContainText(lang === "de" ? "Bogenlänge frei: Die Länge von Bogen 1" : "Arc length free: The length of Arc 1");
    const arc = (await readView(page)).arcs[0]!;
    await command(page, "sketch.dimension.add", { kind: "radius", refs: [arc.id], value: "12 mm" });
    await expect(page.getByTestId("missing-radius")).toHaveCount(0);
    await expect(page.getByTestId("missing-arcLength")).toHaveCount(1);
    expect(app.errors).toEqual([]);
  });

  test(`what is still missing names the two radii of an ellipse in plain sentences (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.ellipse.add", { center: { x: 30, y: 10 }, majorEnd: { x: 60, y: 10 }, minorRadius: "12 mm" });
    await page.getByTestId("missing-chip").click();
    await expect(page.getByTestId("sketch-missing")).toBeVisible();
    await expect(page.getByTestId("missing-uncovered")).toHaveCount(0);
    await expect(page.getByTestId("missing-not-analysed")).toHaveCount(0);
    await expect(page.getByTestId("missing-majorRadius")).toContainText(lang === "de" ? "Hauptradius frei: Der Hauptradius von Ellipse 1" : "Major radius free: The major radius of Ellipse 1");
    await expect(page.getByTestId("missing-minorRadius")).toContainText(lang === "de" ? "Nebenradius frei: Der Nebenradius von Ellipse 1" : "Minor radius free: The minor radius of Ellipse 1");
    const ellipse = (await readView(page)).ellipses[0]!;
    await command(page, "sketch.dimension.add", { kind: "majorRadius", refs: [ellipse.id], value: "25 mm" });
    await expect(page.getByTestId("missing-majorRadius")).toHaveCount(0);
    await expect(page.getByTestId("missing-minorRadius")).toHaveCount(1);
    expect(app.errors).toEqual([]);
  });
}

for (const lang of ["de", "en"] as const) {
  test(`what is still missing names a spline, a conic and a text, a click on an entry selects what it is about, and an entry goes when its points are fixed (${lang})`, async ({ app }) => {
    const words =
      lang === "de"
        ? { spline: "Punkte frei", conic: "Punkte frei", position: "Lage frei", rotation: "Drehung frei" }
        : { spline: "Points free", conic: "Points free", position: "Position free", rotation: "Rotation free" };
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.spline.add", { kind: "fit", points: [{ x: -250, y: -40 }, { x: -220, y: 20 }, { x: -190, y: -10 }] });
    await command(page, "sketch.conic.add", { start: { x: -150, y: -30 }, apex: { x: -110, y: 30 }, end: { x: -70, y: -10 }, rho: 0.5 });
    await command(page, "sketch.text.add", { text: "Ab", anchor: { x: -250, y: 60 }, height: "20 mm" });
    const view = await readView(page);
    const spline = view.splines[0]!;
    const conic = view.conics[0]!;
    const text = view.texts[0]!;

    await page.getByTestId("missing-chip").click();
    await expect(page.getByTestId("sketch-missing")).toBeVisible();
    // Real entries instead of the one fallback sentence; nothing else in the sketch is left unnamed, so the honesty note stays away.
    await expect(page.getByTestId("missing-splinePoints")).toContainText(words.spline);
    await expect(page.getByTestId("missing-conicPoints")).toContainText(words.conic);
    await expect(page.getByTestId("missing-textPosition")).toContainText(words.position);
    await expect(page.getByTestId("missing-textRotation")).toContainText(words.rotation);
    await expect(page.getByTestId("missing-uncovered")).toHaveCount(0);
    await expect(page.getByTestId("missing-not-analysed")).toHaveCount(0);
    await expect(page.getByTestId("missing-chip-count")).toHaveText("4");

    // A click selects the curve and its free points (the view centres on them like on the entries of lines and circles).
    await page.getByTestId("missing-splinePoints").click();
    await expect.poll(async () => (await sessionState(page)).selection).toContain(spline.id);
    await page.getByTestId("missing-conicPoints").click();
    await expect.poll(async () => (await sessionState(page)).selection).toContain(conic.id);
    await page.getByTestId("missing-textRotation").click();
    await expect.poll(async () => (await sessionState(page)).selection).toEqual(expect.arrayContaining([text.id, text.direction]));

    // Fixing the anchor of the text takes its position entry away, the others stay.
    await command(page, "sketch.constraint.add", { kind: "fix", refs: [text.anchor] });
    await expect(page.getByTestId("missing-textPosition")).toHaveCount(0);
    await expect(page.getByTestId("missing-textRotation")).toHaveCount(1);
    await expect(page.getByTestId("missing-splinePoints")).toHaveCount(1);
    await expect(page.getByTestId("missing-chip-count")).toHaveText("3");
    expect(app.errors).toEqual([]);
  });

  test(`a line next to a spline is not analysed by the engine: the list says so once, in one sentence, and still names the spline (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.spline.add", { kind: "fit", points: [{ x: -250, y: -40 }, { x: -220, y: 20 }, { x: -190, y: -10 }] });
    await command(page, "sketch.line.add", { start: { x: -100, y: 0 }, end: { x: -60, y: 0 } });
    await page.getByTestId("missing-chip").click();
    await expect(page.getByTestId("sketch-missing")).toBeVisible();
    await expect(page.getByTestId("missing-splinePoints")).toHaveCount(1);
    await expect(page.getByTestId("missing-uncovered")).toContainText(lang === "de" ? "Für die übrigen Formen dieser Skizze" : "For the other shapes of this sketch");
    expect(app.errors).toEqual([]);
  });
}
