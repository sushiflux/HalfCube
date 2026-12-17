// the automatic constraints. (1) While a line is drawn: the free end is taken onto the perpendicular to the previous
// line, the tangent of a curve end (arc, spline, conic, elliptical arc), the parallel of the line the pointer was over last; the tolerance is 7 screen
// pixels at every zoom; the line and its constraint are one undo step. (2) The tool and command "Automatic": a free outline gets its coincident,
// horizontal and vertical constraints in one undo step, a second run adds nothing. (3) The setting "when finishing". The mouse is the real one;
// where an inference is visible only in the viewport, the pointer square of the session (`cursor.snapped`) is the observable. Runs in the Electron
// program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { curveEnds } from "../../../app/src/model/curve-pieces.ts";
import { at, click, command, openSketch, selectIds, sessionState } from "../support/sketch-drive.ts";
import { angleBetween, chooseConstraint, endBehaviour, joint, ofKind, zoomAt } from "../support/sketch-constraints.ts";
import { fingerprint, geometryOf, hintText, readSketch, undoRestores, type Lang, type Sk } from "../support/sketch-modify.ts";

type P = [number, number];
type Ray = { s: { x: number; y: number }; d: P; n: P; ideal: { x: number; y: number } };

/** Where an ideal direction lies on the screen: the start, the unit direction on the page, its normal and the point `lengthPx` away. */
async function ray(page: Page, start: P, dir: P, lengthPx = 150): Promise<Ray> {
  const s = await at(page, start[0], start[1]);
  const t = await at(page, start[0] + dir[0], start[1] + dir[1]);
  const len = Math.hypot(t.x - s.x, t.y - s.y);
  const d: P = [(t.x - s.x) / len, (t.y - s.y) / len];
  return { s, d, n: [-d[1], d[0]], ideal: { x: s.x + d[0] * lengthPx, y: s.y + d[1] * lengthPx } };
}

/** Moves the pointer `offsetPx` aside of the ideal ray and says whether the square sat on the ray (the end is taken onto the direction). */
async function takenAt(page: Page, r: Ray, offsetPx: number): Promise<boolean> {
  const to = { x: r.ideal.x + r.n[0] * offsetPx, y: r.ideal.y + r.n[1] * offsetPx };
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await expect.poll(async () => (await sessionState(page)).cursor !== null, { message: "the pointer square is shown" }).toBe(true);
  return (await sessionState(page)).cursor!.snapped;
}

/** Presses at `offsetPx` aside of the ray (a click for the end of the line). */
async function pressAt(page: Page, r: Ray, offsetPx: number): Promise<void> {
  await page.mouse.move(r.ideal.x + r.n[0] * offsetPx, r.ideal.y + r.n[1] * offsetPx, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
}

const lineTool = async (page: Page): Promise<void> => {
  if ((await sessionState(page)).tool !== "line") await page.getByTestId("tool-line").click();
  await expect.poll(async () => (await sessionState(page)).tool).toBe("line");
};

/** The newest constraint of a kind and what it names. */
const last = (s: Sk, kind: string): { id: string; refs: string[] } => {
  const list = ofKind(s, kind);
  expect(list.length, `a constraint of the kind ${kind}`).toBeGreaterThan(0);
  return list[list.length - 1]!;
};

const place0 = (s: Sk, id: string): P => {
  const p = s.points.find((q) => q.id === id);
  if (!p) throw new Error(`no point ${id}`);
  return [p.x, p.y];
};

async function chooseTrim(page: Page): Promise<void> {
  const button = page.getByTestId("tool-trim");
  if (await button.count()) await button.click();
  else {
    await page.getByTestId("toolgroup-modify-menu").click();
    await page.getByTestId("toolmenu-trim").click();
  }
  await expect.poll(async () => (await sessionState(page)).tool).toBe("trim");
}

test("a line that follows another one: the end is taken onto the perpendicular within 7 px on both sides, not at 9 px; the line and its constraint are one undo step", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await lineTool(page);
  await click(page, await at(page, -250, -60));
  await click(page, await at(page, -150, -20));
  // The line is there once the engine has solved the sketch with it, some ten milliseconds after the click.
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(1);
  const one = await readSketch(page);
  const first = one.lines[0]!.id;
  expect(one.constraints, "a slanted first line has no constraint").toEqual([]);
  const before = fingerprint(one);
  // The perpendicular to (100, 40) through its end: (-40, 100) normalised.
  const n = Math.hypot(40, 100);
  const r = await ray(page, [-150, -20], [-40 / n, 100 / n]);
  expect(await takenAt(page, r, 4), "4 px aside: taken onto the perpendicular").toBe(true);
  expect(await takenAt(page, r, -4), "4 px aside on the other side: taken").toBe(true);
  expect(await takenAt(page, r, 9), "9 px aside: free").toBe(false);
  expect(await takenAt(page, r, -12), "12 px aside: free").toBe(false);
  await pressAt(page, r, 5);
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(2);
  const s = await readSketch(page);
  const second = s.lines.find((l) => l.id !== first)!.id;
  expect(last(s, "perpendicular").refs.slice().sort()).toEqual([first, second].sort());
  expect(Math.abs(angleBetween(s, first, second) - 90), "exactly perpendicular").toBeLessThan(1e-6);
  // One undo step takes the line AND the constraint.
  await page.keyboard.press("Escape");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

/** A curve of one kind, drawn by a command: the id of the curve. Neither end runs horizontally or vertically (else horizontal / vertical wins). */
const SCENES: {
  name: string;
  build: (page: Page) => Promise<string>;
  /** How far along the way back the pointer looks, px (default 150): clear of the points of the curve, which the end of a line is taken onto as well. */
  back?: number;
}[] = [
  {
    name: "arc",
    build: async (page) => {
      const c = { x: -200, y: 0 };
      const on = (deg: number) => ({ x: c.x + 50 * Math.cos((deg * Math.PI) / 180), y: c.y + 50 * Math.sin((deg * Math.PI) / 180) });
      await command(page, "sketch.arc.add", { center: c, start: on(20), end: on(70) });
      return (await readSketch(page)).arcs[0]!.id;
    },
  },
  {
    name: "spline",
    build: async (page) => {
      await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ x: -225, y: -40 }, { x: -175, y: -10 }, { x: -135, y: 30 }, { x: -95, y: 40 }] });
      return (await readSketch(page)).splines[0]!.id;
    },
  },
  {
    name: "conic",
    // The way back runs through the apex, some 130 to 145 px away at the zoom a sketch opens with.
    back: 190,
    build: async (page) => {
      await command(page, "sketch.conic.add", { start: { x: -250, y: -30 }, apex: { x: -200, y: 30 }, end: { x: -140, y: -10 }, rho: 0.5 });
      return (await readSketch(page)).conics[0]!.id;
    },
  },
  {
    name: "elliptical arc",
    build: async (page) => {
      // An ellipse cut by a slanted line (trim), then the line removed: the arc keeps its two ends, with slanted tangents.
      await command(page, "sketch.ellipse.add", { center: { x: -200, y: 0 }, majorEnd: { x: -160, y: 0 }, minorRadius: "20 mm" });
      await command(page, "sketch.line.add", { start: { x: -190, y: -40 }, end: { x: -178, y: 40 } });
      await chooseTrim(page);
      const s0 = await readSketch(page);
      const major = place0(s0, s0.ellipses[0]!.majorEnd);
      await click(page, await at(page, major[0], major[1]));
      await expect.poll(async () => (await readSketch(page)).ellipseArcs.length, { timeout: 20_000 }).toBe(1);
      const lineId = (await readSketch(page)).lines[0]!.id;
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
      await selectIds(page, [lineId]);
      await page.keyboard.press("Delete");
      await expect.poll(async () => (await readSketch(page)).lines.length).toBe(0);
      return (await readSketch(page)).ellipseArcs[0]!.id;
    },
  },
];

for (const scene of SCENES) {
  test(`a line from an end of ${scene.name === "elliptical arc" ? "an" : "a"} ${scene.name}: taken onto the tangent within 7 px at both ends, then tangent and one undo step`, async ({ app }) => {
    const page = await openSketch(app, "lang=en");
    const curve = await scene.build(page);
    const drawn = await readSketch(page);
    const ends = curveEnds(geometryOf(drawn, curve))!;
    for (const [index, end] of ends.entries()) {
      const s = await readSketch(page);
      const before = fingerprint(s);
      // The tangent of the curve at this end, pointing away from the curve (past its end).
      const t = endBehaviour(s, curve, [end[0], end[1]]).tangent;
      const out: P = index === 1 ? t : [-t[0], -t[1]];
      expect(Math.abs(out[0]) > 0.05 && Math.abs(out[1]) > 0.05, `the tangent of the ${scene.name} at end ${index} is slanted`).toBe(true);
      await lineTool(page);
      await click(page, await at(page, end[0], end[1]));
      const r = await ray(page, [end[0], end[1]], out);
      expect(await takenAt(page, r, 4), `${scene.name} end ${index}: 4 px aside is taken onto the tangent`).toBe(true);
      expect(await takenAt(page, r, 10), `${scene.name} end ${index}: 10 px aside is free`).toBe(false);
      // The way back along the curve is no continuation of the tangent.
      const back = await ray(page, [end[0], end[1]], [-out[0], -out[1]], scene.back);
      expect(await takenAt(page, back, 0), `${scene.name} end ${index}: the way back is not taken`).toBe(false);
      await pressAt(page, r, 3);
      await expect.poll(async () => ofKind(await readSketch(page), "tangent").length).toBe(1);
      const made = await readSketch(page);
      const k = ofKind(made, "tangent")[0]!;
      const lineId = made.lines.find((l) => !s.lines.some((o) => o.id === l.id))!.id;
      expect(k.refs.slice().sort()).toEqual([curve, lineId].sort());
      expect(joint(made, curve, lineId, [end[0], end[1]]).angle, "the line runs on the tangent of the curve").toBeLessThan(0.01);
      await page.keyboard.press("Escape");
      await undoRestores(page, before);
    }
    expect(app.errors).toEqual([]);
  });
}

test("a line from an arc end whose tangent is horizontal: horizontal wins over tangent (the documented order)", async ({ app }, testInfo) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -150, y: 0 }, end: { x: -200, y: 50 } });
  const arc = (await readSketch(page)).arcs[0]!;
  const end = place0(await readSketch(page), arc.end);
  await lineTool(page);
  await click(page, await at(page, end[0], end[1]));
  const r = await ray(page, end, [-1, 0]);
  expect(await takenAt(page, r, 3)).toBe(true);
  await pressAt(page, r, 3);
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(1);
  const s = await readSketch(page);
  expect(ofKind(s, "horizontal")).toHaveLength(1);
  expect(ofKind(s, "tangent")).toHaveLength(0);
  testInfo.annotations.push({ type: "observation", description: "At an arc end whose tangent is horizontal or vertical a line gets horizontal/vertical, not tangent (order in auto-constraints.ts). The joint is tangent as drawn, but the sketch holds no tangent constraint, so changing the arc later can bend it." });
  expect(app.errors).toEqual([]);
});

test("the reference line is the line the pointer was over last: parallel follows the newest hover, the older line is no reference any more", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  // Two lines that are not connected: one at about 18 degrees, one at about 49 degrees.
  await command(page, "sketch.line.add", { start: { x: -120, y: 60 }, end: { x: -60, y: 80 } });
  await command(page, "sketch.line.add", { start: { x: -280, y: 50 }, end: { x: -250, y: 76 } });
  const s0 = await readSketch(page);
  const [l1, l2] = [s0.lines[0]!.id, s0.lines[1]!.id];
  await lineTool(page);
  const over1 = await at(page, -90, 70);
  await page.mouse.move(over1.x, over1.y, { steps: 4 });
  const start: P = [-200, -40];
  await click(page, await at(page, start[0], start[1]));
  const unit = (dx: number, dy: number): P => [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)];
  const dir1 = unit(60, 20);
  const dir2 = unit(30, 26);
  expect(await takenAt(page, await ray(page, start, dir1), 3), "parallel to the first line, the last one the pointer was over").toBe(true);
  expect(await takenAt(page, await ray(page, start, dir2), 3), "the second line has not been hovered yet").toBe(false);
  const over2 = await at(page, -265, 63);
  await page.mouse.move(over2.x, over2.y, { steps: 6 });
  const r2 = await ray(page, start, dir2);
  expect(await takenAt(page, r2, 3), "parallel to the second line, now the reference").toBe(true);
  expect(await takenAt(page, await ray(page, start, dir1), 3), "the first line is no reference any more").toBe(false);
  await pressAt(page, r2, 3);
  await expect.poll(async () => ofKind(await readSketch(page), "parallel").length).toBe(1);
  const s = await readSketch(page);
  const made = s.lines.find((l) => l.id !== l1 && l.id !== l2)!.id;
  expect(last(s, "parallel").refs.slice().sort()).toEqual([l2, made].sort());
  expect(app.errors).toEqual([]);
});

test("the same decision at three zoom levels: 5 px aside is taken, 9 px is free (the tolerance is fixed in pixels, not in mm)", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await lineTool(page);
  await click(page, await at(page, -250, -60));
  await click(page, await at(page, -150, -20));
  const n = Math.hypot(40, 100);
  const dir: P = [-40 / n, 100 / n];
  const results: boolean[][] = [];
  for (const notches of [0, 3, -3]) {
    if (notches !== 0) {
      const p = await at(page, -150, -20);
      await zoomAt(page, p, notches);
    }
    const r = await ray(page, [-150, -20], dir, 130);
    results.push([await takenAt(page, r, 5), await takenAt(page, r, -5), await takenAt(page, r, 9), await takenAt(page, r, -9)]);
  }
  expect(results, "taken at 5 px on both sides and free at 9 px, at the start zoom and after zooming in and out").toEqual([
    [true, true, false, false],
    [true, true, false, false],
    [true, true, false, false],
  ]);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the tool and the command "Automatic"

/** Four separate lines of an outline that is nearly a rectangle (the corners 0.02 mm apart): what the rules should close and square. */
async function looseRectangle(page: Page): Promise<void> {
  const rect: P[] = [[-250, -40], [-150, -40.03], [-150.02, 40], [-250, 40.01]];
  for (let i = 0; i < 4; i += 1) {
    const a = rect[i]!;
    const b = rect[(i + 1) % 4]!;
    await command(page, "sketch.line.add", { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } });
  }
}

const count = (s: Sk, kind: string): number => ofKind(s, kind).length;

for (const lang of ["en", "de"] as const satisfies readonly Lang[]) {
  test(`the tool "Automatic" (${lang}): a loose outline gets coincident, horizontal and vertical in ONE undo step; a second run adds nothing and says so`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await looseRectangle(page);
    const drawn = await readSketch(page);
    expect(drawn.constraints).toEqual([]);
    const before = fingerprint(drawn);
    await chooseConstraint(page, "auto");
    await expect.poll(async () => (await readSketch(page)).constraints.length).toBe(8);
    const s = await readSketch(page);
    expect([count(s, "coincident"), count(s, "horizontal"), count(s, "vertical")]).toEqual([4, 2, 2]);
    await expect(hintText(page)).toContainText(lang === "en" ? "8 constraints added." : "8 Abhängigkeiten");
    expect((await sessionState(page)).tool, "the tool ends itself: back to selecting").toBe("select");
    // The second run finds nothing new: no duplicates, and the line says so.
    await chooseConstraint(page, "auto");
    await expect(hintText(page)).toContainText(lang === "en" ? "No matching constraints found." : "Keine passenden");
    expect((await readSketch(page)).constraints, "no duplicate constraints").toHaveLength(8);
    // One undo step takes all eight; the second run made no step of its own.
    await undoRestores(page, before);
    expect(app.errors).toEqual([]);
  });
}

type Run = { ok: boolean; result?: { found: number; added: { constraints: string[]; points: string[]; lines: string[]; circles: string[] }; dropped: unknown[] } };
const runAuto = (page: Page): Promise<Run> =>
  page.evaluate(() => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<Run> } } } }).__halfcube.model.commands.run("sketch.autoConstrain", {}));

test("the command sketch.autoConstrain does the same as the tool: found and added are reported, a second run adds nothing, one undo step takes all", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await looseRectangle(page);
  const before = fingerprint(await readSketch(page));
  const first = await runAuto(page);
  expect(first.ok).toBe(true);
  expect(first.result!.added.constraints).toHaveLength(8);
  expect(first.result!.found).toBeGreaterThanOrEqual(8);
  const again = await runAuto(page);
  expect(again.ok).toBe(true);
  expect(again.result!.added.constraints, "nothing is added a second time").toHaveLength(0);
  expect((await readSketch(page)).constraints).toHaveLength(8);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the setting "when finishing"

/** The constraints of the first sketch step of the document (after the sketch is finished). */
const savedConstraints = (page: Page): Promise<{ kind: string }[]> =>
  page.evaluate(() => {
    const doc = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { type: string; sketch?: { constraints?: { kind: string }[] } }[] } } } } }).__halfcube.model.document.getSnapshot();
    return JSON.parse(JSON.stringify(doc.timeline.find((f) => f.type === "sketch")?.sketch?.constraints ?? [])) as { kind: string }[];
  });

/** The settings dialog the way the user does it: the button, the page "Sketch", the switch. */
async function setAutoOnFinish(page: Page, on: boolean): Promise<void> {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-tab-sketch").click();
  const row = page.getByTestId("setting-sketch-auto-on-finish");
  await expect(row).toBeVisible();
  const toggle = page.getByTestId("sketch-auto-on-finish");
  const checked = async (): Promise<boolean> => (await toggle.getAttribute("aria-checked")) === "true" || (await toggle.isChecked().catch(() => false));
  if ((await checked()) !== on) await toggle.click();
  await expect.poll(checked).toBe(on);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}

for (const lang of ["en", "de"] as const satisfies readonly Lang[]) {
  test(`the setting "when finishing" is on (${lang}): "Finish sketch" adds the constraints and says how many in the status line`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await setAutoOnFinish(page, true);
    await looseRectangle(page);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
    await expect(page.getByTestId("status-message")).toContainText(lang === "en" ? "Sketch finished. 8 constraints added automatically." : "Skizze beendet. 8 Abhängigkeiten automatisch gesetzt.");
    await expect.poll(async () => (await savedConstraints(page)).length).toBe(8);
    expect(app.errors).toEqual([]);
  });
}

test("the setting is off (the default): finishing the sketch adds nothing and says nothing about it", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await setAutoOnFinish(page, false);
  await looseRectangle(page);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).not.toContainText("added automatically");
  expect(await savedConstraints(page)).toEqual([]);
  expect(app.errors).toEqual([]);
});
