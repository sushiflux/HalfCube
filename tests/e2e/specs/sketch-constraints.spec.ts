// the tools of the group "Constraints" through the real window: the order of the buttons and of the menu, every kind of
// constraint made with its tool (the symbol appears, the geometry follows, one undo step takes it all back), what is picked before the tool is chosen,
// a click on something that does not fit, Esc and the right mouse button after the first pick (the tool stays), the Space bar (the last tool starts
// again), switching a fix on and off, a symbol selected with a click and removed with Delete, the polygon with its one symbol, and the symbols themselves
// (real size, lit by the pointer on the curve or point they are about, gone with the element and with the sketch). Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, expectNoHorizontalOverflow, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { click, command, openSketch, selectIds, sessionState, timelineLength } from "../support/sketch-drive.ts";
import { decodePng, differenceOf } from "../support/png.ts";
import {
  angleBetween, BUTTON_TOOLS, chooseConstraint, constraintsOf, distanceToLine, expectCount, hoverCurve, lengthOf, MENU_FAMILIES, near, ofKind, pickCurve, pickPoint, radiusOf,
  refusalText, symbol, symbolList, type Lang,
} from "../support/sketch-constraints.ts";
import { at } from "../support/sketch-drive.ts";
import { closeRefusal, fingerprint, hintId, lineEnds, place, pointerAway, readSketch, repeatKey, rightClickUV, undoRestores, type Sk } from "../support/sketch-modify.ts";

const LANGS: readonly Lang[] = ["en", "de"];
const GROUP: Record<Lang, string> = { en: "Constraints", de: "Abhängigkeiten" };
/** The names of the eight buttons, in the order of the buttons. */
const NAMES: Record<Lang, string[]> = {
  en: ["Coincident", "Horizontal", "Vertical", "Fix", "Tangent", "Parallel", "Perpendicular", "Equal"],
  de: ["Koinzident", "Horizontal", "Vertikal", "Fest", "Tangential", "Parallel", "Senkrecht", "Gleich"],
};

/** The ids of the lines that are not construction lines, in the order they were drawn. */
const lineIds = (s: Sk): [string, string, string] => s.lines.filter((l) => !l.construction).map((l) => l.id) as [string, string, string];

/** A line from the coordinates; the second call may start at an existing point (snap). */
const line = (page: Page, a: [number, number] | { snap: string }, b: [number, number]) =>
  command(page, "sketch.line.add", { start: Array.isArray(a) ? { x: a[0], y: a[1] } : a, end: { x: b[0], y: b[1] } });

// ---------------------------------------------------------------------------------------------------------------- the toolbar

for (const lang of LANGS) {
  test(`the group "${GROUP[lang]}": eight buttons in the order Coincident, Horizontal, Vertical, Fix | Tangent, Parallel, Perpendicular, Equal, and a menu with the rest (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const group = page.getByTestId("tool-row").getByRole("group", { name: GROUP[lang], exact: true }).first();
    await expect(group).toBeVisible();
    const buttons = await group.evaluate((g) => [...g.querySelectorAll("button")].map((b) => b.getAttribute("data-testid")));
    expect(buttons).toEqual([...BUTTON_TOOLS.map((id) => `tool-${id}`), "toolgroup-constraints-menu"]);
    // The tools are not drawing tools: a normal pointer, so none of them is pressed at the start, and every button has a name.
    for (const [i, id] of BUTTON_TOOLS.entries()) {
      await expect(page.getByTestId(`tool-${id}`)).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByTestId(`tool-${id}`)).toHaveAttribute("aria-label", NAMES[lang][i]!);
    }
    // The menu: the families in the order of the plan, separated by a rule; the tools that have a button are not in it.
    await page.getByTestId("toolgroup-constraints-menu").click();
    const list = page.getByTestId("toolgroup-constraints-list");
    await expect(list).toBeVisible();
    const layout = await list.evaluate((el) => [...el.querySelectorAll("[role='menuitem'], [role='separator']")].map((e) => (e.getAttribute("role") === "separator" ? "|" : e.getAttribute("data-testid")!.replace("toolmenu-", ""))));
    expect(layout.join(",")).toBe(MENU_FAMILIES.map((family) => family.join(",")).join(",|,"));
    for (const id of BUTTON_TOOLS) await expect(page.getByTestId(`toolmenu-${id}`)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

for (const lang of LANGS) {
  test(`the group at the narrowest width: the row fits, and the menu opens inside the window (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });
    await expectNoHorizontalOverflow(page, "sketch toolbar");
    const targets: Targets = { toolbar: page.getByTestId("toolbar"), row: page.getByTestId("tool-row"), palette: page.getByTestId("sketch-palette"), viewport: page.getByTestId("viewport") };
    for (const id of BUTTON_TOOLS) targets[`tool ${id}`] = page.getByTestId(`tool-${id}`);
    const before = await snapshot(page, targets);
    // The menu opens over the work area and the row stays where it is; its entries are whole (the longest name is "Add constraints automatically").
    await page.getByTestId("toolgroup-constraints-menu").click();
    const list = page.getByTestId("toolgroup-constraints-list");
    await expect(list).toBeVisible();
    const box = (await list.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(innerWidth);
    for (const id of ["auto", "curvature", "symmetric"]) {
      const entry = page.getByTestId(`toolmenu-${id}`);
      const clipped = await entry.evaluate((e) => [...e.querySelectorAll("span")].some((s) => s.scrollWidth > s.clientWidth + 1));
      expect(clipped, `menu entry ${id} is cut off`).toBe(false);
    }
    expectNothingMoved(before, await snapshot(page, targets), "constraint menu open");
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------- every kind with its tool

interface Scene {
  /** What the picks are: ids of points or curves, in the order they are clicked (read from the sketch the scene made). */
  picks: (s: Sk) => string[];
  /** Draws the scene (commands). */
  draw: (page: Page) => Promise<void>;
  /** The tool that is chosen. */
  tool: string;
  /** The kind the constraint has afterwards (the tool "coincident" on a point and a curve makes a point on a curve). */
  kind: string;
  /** What is true of the geometry afterwards. */
  holds: (s: Sk, ids: string[]) => void;
  /** The kinds of the picks: a point is clicked at its place, a curve at a place no symbol covers. */
  pickKinds: ("point" | "curve")[];
  /** The degrees of freedom the sketch loses (at least); omitted: no claim. */
  loses?: number;
}

/** The id of the i-th line that is not a construction line (the scenes draw them in order). */
const L = (s: Sk, i: number): string => s.lines.filter((l) => !l.construction)[i]!.id;

const endOf = (s: Sk, id: string, end: 0 | 1): string => {
  const l = s.lines.find((x) => x.id === id)!;
  return end === 0 ? l.p1 : l.p2;
};

const SCENES: Record<string, Scene> = {
  coincident: {
    tool: "coincident",
    kind: "coincident",
    pickKinds: ["point", "point"],
    draw: async (page) => {
      await line(page, [-250, -40], [-170, -40]);
      await line(page, [-120, 20], [-120, 90]);
    },
    picks: (s) => [endOf(s, L(s, 0), 1), endOf(s, L(s, 1), 0)],
    holds: (s, ids) => expect(Math.hypot(...(place(s, ids[0]!).map((v, i) => v - place(s, ids[1]!)[i]!) as [number, number]))).toBeLessThan(1e-4),
  },
  "point on a curve (tool Coincident: a point, then a curve)": {
    tool: "coincident",
    kind: "pointOnCurve",
    pickKinds: ["point", "curve"],
    draw: async (page) => {
      await line(page, [-250, -40], [-150, -40]);
      await line(page, [-200, 30], [-200, 90]);
    },
    picks: (s) => [endOf(s, L(s, 1), 0), L(s, 0)],
    holds: (s, ids) => expect(distanceToLine(s, ids[0]!, ids[1]!)).toBeLessThan(1e-4),
  },
  "point on a curve (tool Point on curve: a curve, then a point)": {
    tool: "pointOnCurve",
    kind: "pointOnCurve",
    pickKinds: ["curve", "point"],
    draw: async (page) => {
      await line(page, [-250, -40], [-150, -40]);
      await line(page, [-200, 30], [-200, 90]);
    },
    picks: (s) => [L(s, 0), endOf(s, L(s, 1), 0)],
    holds: (s, ids) => expect(distanceToLine(s, ids[1]!, ids[0]!)).toBeLessThan(1e-4),
  },
  horizontal: {
    tool: "horizontal",
    kind: "horizontal",
    pickKinds: ["curve"],
    draw: (page) => line(page, [-250, -40], [-150, 0]),
    picks: (s) => [L(s, 0)],
    holds: (s) => expect(Math.abs(lineEnds(s, L(s, 0))[0][1] - lineEnds(s, L(s, 0))[1][1])).toBeLessThan(1e-4),
  },
  vertical: {
    tool: "vertical",
    kind: "vertical",
    pickKinds: ["curve"],
    draw: (page) => line(page, [-250, -40], [-210, 60]),
    picks: (s) => [L(s, 0)],
    holds: (s) => expect(Math.abs(lineEnds(s, L(s, 0))[0][0] - lineEnds(s, L(s, 0))[1][0])).toBeLessThan(1e-4),
  },
  fix: {
    tool: "fix",
    kind: "fix",
    pickKinds: ["point"],
    loses: 2,
    draw: (page) => line(page, [-250, -40], [-150, 0]),
    picks: (s) => [endOf(s, L(s, 0), 0)],
    holds: (s, ids) => {
      const [x, y] = place(s, ids[0]!);
      expect([x, y]).toEqual([-250, -40]);
    },
  },
  parallel: {
    tool: "parallel",
    kind: "parallel",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await line(page, [-250, -60], [-150, -30]);
      await line(page, [-250, 20], [-170, 80]);
    },
    picks: (s) => [L(s, 0), L(s, 1)],
    holds: (s) => expect(Math.min(angleBetween(s, L(s, 0), L(s, 1)), 180 - angleBetween(s, L(s, 0), L(s, 1)))).toBeLessThan(1e-3),
  },
  perpendicular: {
    tool: "perpendicular",
    kind: "perpendicular",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await line(page, [-250, -60], [-150, -30]);
      await line(page, [-250, 20], [-170, 80]);
    },
    picks: (s) => [L(s, 0), L(s, 1)],
    holds: (s) => expect(angleBetween(s, L(s, 0), L(s, 1))).toBeCloseTo(90, 2),
  },
  equal: {
    tool: "equal",
    kind: "equal",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await line(page, [-250, -60], [-150, -60]);
      await line(page, [-250, 20], [-190, 20]);
    },
    picks: (s) => [L(s, 0), L(s, 1)],
    holds: (s) => expect(lengthOf(s, L(s, 0))).toBeCloseTo(lengthOf(s, L(s, 1)), 3),
  },
  tangent: {
    tool: "tangent",
    kind: "tangent",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await command(page, "sketch.circle.add", { center: { x: -170, y: 20 }, diameter: "80 mm" });
      await line(page, [-250, -100], [-110, -70]);
    },
    picks: (s) => [s.lines[0]!.id, s.circles[0]!.id],
    holds: (s) => expect(distanceToLine(s, s.circles[0]!.center, s.lines[0]!.id)).toBeCloseTo(radiusOf(s, s.circles[0]!.id), 3),
  },
  midpoint: {
    tool: "midpoint",
    kind: "midpoint",
    pickKinds: ["point", "curve"],
    draw: async (page) => {
      await line(page, [-250, -40], [-150, -40]);
      await line(page, [-170, 40], [-170, 90]);
    },
    picks: (s) => [endOf(s, L(s, 1), 0), L(s, 0)],
    holds: (s, ids) => {
      const [a, b] = lineEnds(s, L(s, 0));
      const [x, y] = place(s, ids[0]!);
      expect(x).toBeCloseTo((a[0] + b[0]) / 2, 3);
      expect(y).toBeCloseTo((a[1] + b[1]) / 2, 3);
    },
  },
  concentric: {
    tool: "concentric",
    kind: "concentric",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await command(page, "sketch.circle.add", { center: { x: -200, y: 0 }, diameter: "120 mm" });
      await command(page, "sketch.circle.add", { center: { x: -120, y: 30 }, diameter: "50 mm" });
    },
    picks: (s) => [s.circles[0]!.id, s.circles[1]!.id],
    holds: (s) => {
      const [a, b] = [place(s, s.circles[0]!.center), place(s, s.circles[1]!.center)];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-4);
    },
  },
  collinear: {
    tool: "collinear",
    kind: "collinear",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await line(page, [-250, -40], [-180, -40]);
      await line(page, [-150, -10], [-90, 20]);
    },
    picks: (s) => [L(s, 0), L(s, 1)],
    holds: (s) => {
      const [a] = lineEnds(s, L(s, 0));
      const [c] = lineEnds(s, L(s, 1));
      const d = [lineEnds(s, L(s, 0))[1][0] - a[0], lineEnds(s, L(s, 0))[1][1] - a[1]] as [number, number];
      expect(Math.abs(d[0] * (c[1] - a[1]) - d[1] * (c[0] - a[0])) / Math.hypot(...d)).toBeLessThan(1e-4);
      expect(Math.min(angleBetween(s, L(s, 0), L(s, 1)), 180 - angleBetween(s, L(s, 0), L(s, 1)))).toBeLessThan(1e-3);
    },
  },
  symmetric: {
    tool: "symmetric",
    kind: "symmetric",
    pickKinds: ["point", "point", "curve"],
    draw: async (page) => {
      await line(page, [-260, 40], [-230, 40]);
      await line(page, [-150, 70], [-120, 70]);
      await line(page, [-200, -80], [-200, 100]);
    },
    picks: (s) => [endOf(s, L(s, 0), 0), endOf(s, L(s, 1), 0), L(s, 2)],
    holds: (s, ids) => {
      const [p, q] = [place(s, ids[0]!), place(s, ids[1]!)];
      // The middle of the two points lies on the mirror line, and the connection of the two is square to it.
      expect(distanceToLine(s, ids[0]!, L(s, 2)) - distanceToLine(s, ids[1]!, L(s, 2))).toBeCloseTo(0, 3);
      const d = lineEnds(s, L(s, 2));
      const axis: [number, number] = [d[1][0] - d[0][0], d[1][1] - d[0][1]];
      expect(Math.abs((q[0] - p[0]) * axis[0] + (q[1] - p[1]) * axis[1]) / Math.hypot(...axis)).toBeLessThan(1e-3);
    },
  },
  curvature: {
    tool: "curvature",
    kind: "curvature",
    pickKinds: ["curve", "curve"],
    draw: async (page) => {
      await line(page, [-250, 0], [-170, 0]);
      await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ snap: "p3" }, { x: -130, y: 40 }, { x: -90, y: 60 }, { x: -40, y: 0 }] });
    },
    picks: (s) => [L(s, 0), s.splines[0]!.id],
    holds: (s) => {
      // A line with the same curvature as the spline at the joint: the first three poles of the spline lie on the line.
      const poles = s.splines[0]!.poles.map((id) => place(s, id));
      const d = lineEnds(s, L(s, 0));
      const axis: [number, number] = [d[1][0] - d[0][0], d[1][1] - d[0][1]];
      for (const p of poles.slice(0, 3)) expect(Math.abs(axis[0] * (p[1] - d[0][1]) - axis[1] * (p[0] - d[0][0])) / Math.hypot(...axis)).toBeLessThan(1e-3);
    },
  },
};

for (const [name, scene] of Object.entries(SCENES)) {
  test(`${name}: the tool makes the constraint, its symbol appears at the geometry, the geometry follows, one undo step takes it back`, async ({ app }) => {
    const page = await openSketch(app, "lang=en");
    await scene.draw(page);
    const drawn = await readSketch(page);
    const before = fingerprint(drawn);
    const ids = scene.picks(drawn);
    await chooseConstraint(page, scene.tool);
    for (let i = 0; i < ids.length; i += 1) {
      if (scene.pickKinds[i] === "point") await pickPoint(page, ids[i]!);
      else await pickCurve(page, ids[i]!);
    }
    const after = await expectCount(page, scene.kind, 1);
    const made = ofKind(after, scene.kind)[0]!;
    expect(made.state).toBe("ok");
    scene.holds(after, ids);
    if (scene.loses !== undefined) expect(drawn.dof - after.dof).toBeGreaterThanOrEqual(scene.loses);
    // The symbol: there is one at the geometry, with the kind of the constraint, and a name that says what it is.
    const symbols = (await symbolList(page)).filter((b) => b.testId === `constraint-${made.id}` || b.testId.startsWith(`constraint-${made.id}#`));
    expect(symbols.length, "symbols of the new constraint").toBeGreaterThanOrEqual(1);
    for (const b of symbols) {
      expect(b.kind).toBe(scene.kind);
      expect(b.state).toBe("ok");
      expect(b.label.length).toBeGreaterThan(3);
    }
    // The tool stays on (it is repeatable), and the hint line asks for the first pick again.
    expect((await sessionState(page)).tool).toBe(scene.tool);
    await undoRestores(page, before);
    await expect(page.locator(`[data-testid^='constraint-${made.id}']`)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------- what is picked first, and what does not fit

test("what is selected before the tool is chosen is taken by the tool: two lines and Parallel make the constraint at once", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await line(page, [-250, 20], [-170, 80]);
  const [A, B] = lineIds(await readSketch(page));
  const before = fingerprint(await readSketch(page));
  await selectIds(page, [A, B]);
  await page.getByTestId("tool-parallel").click();
  const s = await expectCount(page, "parallel", 1);
  expect(Math.min(angleBetween(s, A, B), 180 - angleBetween(s, A, B))).toBeLessThan(1e-3);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("a selection that does not fit the tool is not turned into a constraint: the tool waits for picks", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await command(page, "sketch.circle.add", { center: { x: -170, y: 40 }, diameter: "60 mm" });
  const s0 = await readSketch(page);
  const [A, K] = [s0.lines[0]!.id, s0.circles[0]!.id];
  await selectIds(page, [A, K]);
  await page.getByTestId("tool-parallel").click();
  await expect.poll(async () => (await sessionState(page)).tool).toBe("parallel");
  expect((await readSketch(page)).constraints).toEqual([]);
  expect(await hintId(page)).toBe("parallel");
  expect(app.errors).toEqual([]);
});

test("a pick that does not fit changes nothing and says why: curvature of a line and an arc, and tangent of two lines", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, 0], [-170, 0]);
  await command(page, "sketch.arc.add", { center: { x: -170, y: 40 }, start: { snap: "p3" }, end: { x: -130, y: 40 } });
  await line(page, [-250, -60], [-150, -90]);
  const before = fingerprint(await readSketch(page));
  const s0 = await readSketch(page);
  const arc = s0.arcs[0]!.id;
  const lineA = s0.lines[0]!.id;
  const lineB = s0.lines[1]!.id;

  await chooseConstraint(page, "curvature");
  await pickCurve(page, lineA);
  expect(await hintId(page)).toBe("curvatureSecond");
  await pickCurve(page, arc);
  // The arc is bent everywhere, the line is not: the notice says so; nothing was made, the first pick still stands.
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "curvatureLineCurved");
  await expect(page.getByTestId("sketch-prompt")).toContainText("A line is straight");
  expect(fingerprint(await readSketch(page))).toBe(before);
  expect(await page.locator("button[data-testid^='constraint-']").count()).toBe(0);
  expect((await sessionState(page)).tool).toBe("curvature");

  await chooseConstraint(page, "tangent");
  await pickCurve(page, lineA);
  await pickCurve(page, lineB);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "tangentTwoLines");
  expect(fingerprint(await readSketch(page))).toBe(before);
  expect((await sessionState(page)).tool).toBe("tangent");
  expect(app.errors).toEqual([]);
});

test("the same notices in German, in full", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  await line(page, [-250, 0], [-170, 0]);
  await command(page, "sketch.arc.add", { center: { x: -170, y: 40 }, start: { snap: "p3" }, end: { x: -130, y: 40 } });
  const s0 = await readSketch(page);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, s0.lines[0]!.id);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "curvatureSecond");
  await expect(page.getByTestId("sketch-prompt")).toContainText("Die zweite Kurve wählen, die am selben Endpunkt anschließt.");
  await pickCurve(page, s0.arcs[0]!.id);
  const prompt = page.getByTestId("sketch-prompt");
  await expect(prompt).toHaveAttribute("data-prompt", "curvatureLineCurved");
  await expect(prompt).toContainText("Eine Linie hat keine Krümmung, ein Bogen, Ellipsenbogen oder Kegelschnitt dagegen an jeder Stelle.");
  await expect(prompt).toContainText("An der Stoßstelle können sie nicht gleich gekrümmt sein.");
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- Esc, right button, Space

test("the right mouse button and Esc after the first pick take it back; the tool stays on; Space starts the tool that was left", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await line(page, [-250, 20], [-170, 80]);
  const [A, B] = lineIds(await readSketch(page));
  const before = fingerprint(await readSketch(page));

  await chooseConstraint(page, "perpendicular");
  expect(await hintId(page)).toBe("perpendicular");
  // Right button: the first pick goes, the tool stays, nothing is made.
  await pickCurve(page, A);
  expect(await hintId(page)).toBe("perpendicularSecond");
  await rightClickUV(page, -100, -100);
  await expect.poll(() => hintId(page)).toBe("perpendicular");
  expect((await sessionState(page)).tool).toBe("perpendicular");
  expect(fingerprint(await readSketch(page))).toBe(before);
  // Esc after the first pick: the same.
  await pickCurve(page, B);
  expect(await hintId(page)).toBe("perpendicularSecond");
  await page.keyboard.press("Escape");
  await expect.poll(() => hintId(page)).toBe("perpendicular");
  expect((await sessionState(page)).tool).toBe("perpendicular");
  expect(fingerprint(await readSketch(page))).toBe(before);
  // The right button with nothing picked changes nothing and never leaves the tool.
  await rightClickUV(page, -100, -100);
  expect((await sessionState(page)).tool).toBe("perpendicular");
  // Esc with nothing picked leaves the tool; Space brings it back, fresh.
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).not.toBe("perpendicular");
  await repeatKey(page);
  await expect.poll(async () => (await sessionState(page)).tool).toBe("perpendicular");
  expect(await hintId(page)).toBe("perpendicular");
  // The restarted tool works.
  await pickCurve(page, A);
  await pickCurve(page, B);
  const s = await expectCount(page, "perpendicular", 1);
  expect(angleBetween(s, A, B)).toBeCloseTo(90, 2);
  expect(app.errors).toEqual([]);
});

test("Space with a constraint tool that was used last starts that tool, also after another tool was used in between", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await chooseConstraint(page, "horizontal");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).not.toBe("horizontal");
  await chooseConstraint(page, "midpoint");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).not.toBe("midpoint");
  await repeatKey(page);
  await expect.poll(async () => (await sessionState(page)).tool).toBe("midpoint");
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- Fix switches

test("Fix on something that is held already releases it, in one undo step; a second pick holds it again", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -40], [-150, 0]);
  const start = await readSketch(page);
  const point = start.lines[0]!.p1;
  await chooseConstraint(page, "fix");
  await pickPoint(page, point);
  const held = await expectCount(page, "fix", 1);
  expect(held.dof).toBe(start.dof - 2);
  const heldPrint = fingerprint(held);
  // Releasing: the constraint is gone, a notice says so.
  await pickPoint(page, point);
  const free = await expectCount(page, "fix", 0);
  expect(free.dof).toBe(start.dof);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "fixReleased");
  await expect(page.getByTestId("sketch-prompt")).toContainText("Fix released.");
  // One undo step brings the fix back, the next takes it away again.
  await page.getByTestId("undo").click();
  await expect.poll(async () => fingerprint(await readSketch(page))).toBe(heldPrint);
  // Fixing a whole curve and a point of it in one go: a mixed pick holds what is free (one undo step for all).
  await pickPoint(page, start.lines[0]!.p2);
  const two = await expectCount(page, "fix", 2);
  expect(two.dof).toBe(start.dof - 4);
  await page.getByTestId("undo").click();
  await expectCount(page, "fix", 1);
  expect(app.errors).toEqual([]);
});

test("Fix on something that is fixed already, with everything selected: the selection is released in one step; a mixed selection holds what is free", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -40], [-150, 0]);
  await line(page, [-120, 30], [-60, 90]);
  const s0 = await readSketch(page);
  const [a, b] = [s0.lines[0]!.p1, s0.lines[1]!.p1];
  await chooseConstraint(page, "fix");
  await pickPoint(page, a);
  await expectCount(page, "fix", 1);
  // Mixed: one point is held, the other is not -> the free one is held, the held one stays.
  await page.keyboard.press("Escape");
  await selectIds(page, [a, b]);
  await page.getByTestId("tool-fix").click();
  const both = await expectCount(page, "fix", 2);
  const mixedPrint = fingerprint(both);
  // All selected points are held now: the same selection releases them all, in one undo step.
  await page.keyboard.press("Escape");
  await selectIds(page, [a, b]);
  await page.getByTestId("tool-fix").click();
  await expectCount(page, "fix", 0);
  await page.getByTestId("undo").click();
  await expect.poll(async () => fingerprint(await readSketch(page))).toBe(mixedPrint);
  expect(app.errors).toEqual([]);
});

test("Fix on several points, one of which the engine refuses: nothing is held, the dialog says why, and no undo step is left behind", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -40], [-150, -40]);
  await line(page, [-120, 30], [-60, 90]);
  const s0 = await readSketch(page);
  const [a, b] = [s0.lines[0]!.p2, s0.lines[1]!.p1];
  // Two points that are one place: holding both repeats itself, so the engine refuses the second fix. The coincident constraint is the last undo step.
  const beforeCoincident = fingerprint(s0);
  await command(page, "sketch.constraint.add", { kind: "coincident", refs: [a, b] });
  const joined = await readSketch(page);
  expect(ofKind(joined, "coincident")).toHaveLength(1);
  const joinedPrint = fingerprint(joined);
  await selectIds(page, [a, b]);
  await page.getByTestId("tool-fix").click();
  const text = await refusalText(page);
  expect(text).toContain("HC-SKETCH-REDUNDANT");
  await closeRefusal(page, "en");
  // The sketch is exactly as it was: no fix constraint, not even a short-lived one with another id.
  expect(fingerprint(await readSketch(page))).toBe(joinedPrint);
  // And no step of the refused edit: one undo takes the coincident constraint, not an empty step.
  await undoRestores(page, beforeCoincident);
  expect(app.errors).toEqual([]);
});

test("Curvature on a tangent pair that the engine refuses: the dialog says why, the tangent keeps its id and its place, no undo step is left behind", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  // A quarter arc of 50 mm and a spline that leaves its end towards the left; the spline is held, so its curvature there (a radius of about 125 mm) is a given.
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -150, y: 0 }, end: { x: -200, y: 50 } });
  const arc = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ snap: arc.end }, { x: -250, y: 50 }, { x: -290, y: 20 }, { x: -300, y: -40 }] });
  const spline = (await readSketch(page)).splines[0]!;
  for (const pole of spline.poles) await command(page, "sketch.constraint.add", { kind: "fix", refs: [pole] });
  await chooseConstraint(page, "tangent");
  await pickCurve(page, arc.id);
  await pickCurve(page, spline.id);
  await expectCount(page, "tangent", 1);
  // The arc keeps a radius of 50 mm: it cannot also take the curvature of the spline.
  await command(page, "sketch.dimension.add", { kind: "radius", refs: [arc.id], value: "50 mm" });
  const held = await readSketch(page);
  const tangent = ofKind(held, "tangent")[0]!;
  const heldPrint = fingerprint(held);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, arc.id);
  await pickCurve(page, spline.id);
  const text = await refusalText(page);
  expect(text).toContain("HC-SKETCH-CONFLICTING");
  await closeRefusal(page, "en");
  const after = await readSketch(page);
  expect(ofKind(after, "curvature")).toHaveLength(0);
  expect(ofKind(after, "tangent")).toEqual([tangent]);
  expect(fingerprint(after)).toBe(heldPrint);
  // No notice of a replacement, and the symbol of the tangent is still there.
  await expect(page.getByTestId("sketch-prompt")).not.toHaveAttribute("data-prompt", "curvatureReplacesTangent");
  await expect(page.getByTestId(`constraint-${tangent.id}`)).toBeVisible();
  // One undo takes the radius dimension (the step before), not an empty step of the refused edit; the tangent is still there then.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readSketch(page)).dimensions.length).toBe(0);
  expect(ofKind(await readSketch(page), "tangent")).toEqual([tangent]);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the symbols

test("a symbol is 24 px wide and high, a click selects it, Delete removes the constraint and both symbols of it, undo brings it back", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await line(page, [-250, 20], [-170, 80]);
  const [A, B] = lineIds(await readSketch(page));
  await chooseConstraint(page, "perpendicular");
  await pickCurve(page, A);
  await pickCurve(page, B);
  const s = await expectCount(page, "perpendicular", 1);
  const id = ofKind(s, "perpendicular")[0]!.id;
  const withConstraint = fingerprint(s);
  // A constraint on two lines has a symbol at each line; each is a 24 px square (the thin lines of the glyph need that room).
  const mine = (await symbolList(page)).filter((b) => b.testId.startsWith(`constraint-${id}`));
  expect(mine.map((b) => b.testId).sort()).toEqual([`constraint-${id}`, `constraint-${id}#2`]);
  for (const b of mine) {
    expect(b.w).toBeCloseTo(24, 0);
    expect(b.h).toBeCloseTo(24, 0);
  }
  // The symbol is a button with a name; a click selects the constraint (the ring), the sketch session says so.
  await page.keyboard.press("Escape");
  await symbol(page, id).click();
  await expect(symbol(page, id)).toHaveAttribute("aria-pressed", "true");
  expect((await sessionState(page)).selection).toEqual([id]);
  await page.keyboard.press("Delete");
  await expectCount(page, "perpendicular", 0);
  await expect(page.locator(`[data-testid^='constraint-${id}']`)).toHaveCount(0);
  await page.getByTestId("undo").click();
  await expect.poll(async () => fingerprint(await readSketch(page))).toBe(withConstraint);
  await expect(symbol(page, id)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("the pointer on a point or a curve lights the symbols about it; a curve the symbols are not about lights none", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  // Two lines from one corner (perpendicular), and a third line far away with a horizontal constraint of its own.
  await line(page, [-250, -60], [-150, -60]);
  await line(page, { snap: "p3" }, [-150, 40]);
  await line(page, [-230, 60], [-190, 90]);
  const s0 = await readSketch(page);
  const [a, b, c] = s0.lines.map((l) => l.id) as [string, string, string];
  await command(page, "sketch.constraint.add", { kind: "perpendicular", refs: [a, b] });
  await command(page, "sketch.constraint.add", { kind: "horizontal", refs: [c] });
  const s = await readSketch(page);
  const perpendicular = ofKind(s, "perpendicular")[0]!.id;
  const horizontal = ofKind(s, "horizontal")[0]!.id;
  const lit = async (id: string) => (await symbol(page, id).getAttribute("data-lit")) === "true";
  await page.mouse.move(2, 2);
  await expect.poll(() => lit(perpendicular)).toBe(false);
  // The pointer on the shared corner point lights the symbols of both lines (a point wins at the end of a line, but the lines it ends are lit too).
  const [u, v] = place(s, s0.lines[0]!.p2);
  const corner = await at(page, u, v);
  await page.mouse.move(corner.x, corner.y, { steps: 4 });
  await expect.poll(() => lit(perpendicular)).toBe(true);
  expect(await lit(horizontal)).toBe(false);
  // The pointer on the line with the horizontal constraint lights that symbol, not the other.
  await hoverCurve(page, c);
  await expect.poll(() => lit(horizontal)).toBe(true);
  expect(await lit(perpendicular)).toBe(false);
  expect(app.errors).toEqual([]);
});

test("the symbols go with the element they are about, and with the sketch when it is finished", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await line(page, [-250, 20], [-170, 80]);
  const [A, B] = lineIds(await readSketch(page));
  await command(page, "sketch.constraint.add", { kind: "parallel", refs: [A, B] });
  await command(page, "sketch.constraint.add", { kind: "horizontal", refs: [A] });
  await expect.poll(async () => (await symbolList(page)).length).toBeGreaterThanOrEqual(3);
  // Removing a line takes every constraint of it with it, and their symbols.
  await command(page, "sketch.remove", { ids: [B] });
  await expect.poll(async () => ofKind(await readSketch(page), "parallel").length).toBe(0);
  const left = await symbolList(page);
  expect(left.map((b) => b.kind)).toEqual(["horizontal"]);
  // Finishing the sketch takes the symbols off the screen.
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await expect(page.locator("button[data-testid^='constraint-']")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("the display switch of the palette hides the symbols and shows them again; the constraints stay", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -30]);
  await command(page, "sketch.constraint.add", { kind: "horizontal", refs: [(await readSketch(page)).lines[0]!.id] });
  await expect(page.locator("button[data-testid^='constraint-']")).toHaveCount(1);
  await page.getByTestId("show-constraints").uncheck();
  await expect(page.locator("button[data-testid^='constraint-']")).toHaveCount(0);
  expect(constraintsOf(await readSketch(page))).toHaveLength(1);
  await page.getByTestId("show-constraints").check();
  await expect(page.locator("button[data-testid^='constraint-']")).toHaveCount(1);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the display checkboxes

type Hit = { kind: string; id?: string; key?: string } | null;

/** What the sketch layer would pick at a sketch point (its own pixel), the same call the tools make. */
const pickAtUV = (page: Page, u: number, v: number): Promise<Hit> =>
  page.evaluate(
    ([a, b]) => {
      const layer = (window as unknown as { __halfcube: { layer: { toScreen(u: number, v: number): { x: number; y: number }; pick(x: number, y: number): Hit } } }).__halfcube.layer;
      const s = layer.toScreen(a, b);
      const hit = layer.pick(s.x, s.y);
      return hit ? (JSON.parse(JSON.stringify(hit)) as Hit) : null;
    },
    [u, v] as const,
  );

/** The pixels of a box of the sketch (sketch coordinates, in mm), without anything of the palette. */
async function boxShot(page: Page, a: readonly [number, number], b: readonly [number, number]) {
  const p = await at(page, a[0], a[1]);
  const q = await at(page, b[0], b[1]);
  return decodePng(await page.screenshot({ clip: { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) } }));
}

test("the display checkboxes Profile, Points and Construction geometry hide what they name: not drawn, not picked, not selected; the sketch itself and its undo steps stay as they are", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.rectangle.add", { corner1: { x: -250, y: -40 }, corner2: { x: -150, y: 40 } });
  await command(page, "sketch.line.add", { start: { x: -250, y: 80 }, end: { x: -150, y: 80 }, construction: true });
  await command(page, "sketch.circle.add", { center: { x: -60, y: 0 }, diameter: "40 mm" });
  const sketch = await readSketch(page);
  const helper = sketch.lines.find((l) => l.construction)!.id;
  const circle = sketch.circles[0]!;
  const rows = ["show-constraints", "show-dimensions", "show-profile", "show-points", "show-helpers"] as const;
  for (const row of rows) await expect(page.getByTestId(row)).toBeChecked();
  // The four new checkboxes sit in the palette with their names, the same component as the first two.
  await expect(page.getByTestId("show-profile")).toHaveAccessibleName("Profile");
  await expect(page.getByTestId("show-points")).toHaveAccessibleName("Points");
  await expect(page.getByTestId("show-helpers")).toHaveAccessibleName("Construction geometry");
  await expect(page.getByTestId("show-projected")).toHaveAccessibleName("Projected geometry");

  const regions = { profile: [[-254, -44], [-146, 44]], points: [[-66, -4], [-54, 4]], helpers: [[-254, 76], [-146, 84]] } as const;
  const shots = async () => ({
    profile: await boxShot(page, regions.profile[0], regions.profile[1]),
    points: await boxShot(page, regions.points[0], regions.points[1]),
    helpers: await boxShot(page, regions.helpers[0], regions.helpers[1]),
  });
  await pointerAway(page);
  const shown = await shots();
  const before = fingerprint(await readSketch(page));
  const stepsBefore = await timelineLength(page);

  // Everything is on at the start and everything of it is picked.
  expect(await pickAtUV(page, -200, 80)).toMatchObject({ kind: "line", id: helper });
  expect(await pickAtUV(page, -60, 0)).toEqual({ kind: "point", id: circle.center });
  expect((await pickAtUV(page, -200, 10))?.kind).toBe("region");

  // Construction geometry off: the line is gone from the picture and from picking, and a click on it selects nothing.
  await selectIds(page, [helper]);
  await page.getByTestId("show-helpers").uncheck();
  await pointerAway(page);
  await expect.poll(async () => differenceOf(shown.helpers, (await shots()).helpers).largest, { message: "the construction line is still drawn" }).toBeGreaterThan(60);
  expect(await pickAtUV(page, -200, 80)).toBeNull();
  expect(await pickAtUV(page, -250, 80)).toBeNull();
  await expect.poll(async () => (await sessionState(page)).selection, { message: "a hidden element stays selected" }).toEqual([]);
  await click(page, await at(page, -200, 80));
  expect((await sessionState(page)).selection).toEqual([]);
  // What is not helper geometry is unaffected.
  expect(await pickAtUV(page, -200, -40)).toMatchObject({ kind: "line" });
  expect(differenceOf(shown.points, (await shots()).points).largest).toBeLessThan(30);
  await page.getByTestId("show-helpers").check();
  await pointerAway(page);
  await expect.poll(async () => differenceOf(shown.helpers, (await shots()).helpers).largest, { message: "the construction line did not come back" }).toBeLessThan(30);
  expect(await pickAtUV(page, -200, 80)).toMatchObject({ kind: "line", id: helper });
  await click(page, await at(page, -200, 80));
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([helper]);

  // Points off: no marker, and the centre of the circle is no point any more (the circle's area is there instead).
  await selectIds(page, [circle.center]);
  await page.getByTestId("show-points").uncheck();
  await pointerAway(page);
  await expect.poll(async () => differenceOf(shown.points, (await shots()).points).largest, { message: "the point marker is still drawn" }).toBeGreaterThan(60);
  expect((await pickAtUV(page, -60, 0))?.kind).not.toBe("point");
  expect((await pickAtUV(page, -250, -40))?.kind).not.toBe("point");
  expect(await pickAtUV(page, -200, -40)).toMatchObject({ kind: "line" });
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([]);
  await page.getByTestId("show-points").check();
  await pointerAway(page);
  await expect.poll(async () => differenceOf(shown.points, (await shots()).points).largest).toBeLessThan(30);
  expect(await pickAtUV(page, -60, 0)).toEqual({ kind: "point", id: circle.center });

  // Profile off: no band, and a click inside the rectangle takes no region.
  await page.getByTestId("show-profile").uncheck();
  await pointerAway(page);
  await expect.poll(async () => differenceOf(shown.profile, (await shots()).profile).pixels, { message: "the band of the area is still drawn" }).toBeGreaterThan(40);
  expect(await pickAtUV(page, -200, 10)).toBeNull();
  expect(await pickAtUV(page, -200, -40)).toMatchObject({ kind: "line" });
  await page.getByTestId("show-profile").check();
  await pointerAway(page);
  await expect.poll(async () => differenceOf(shown.profile, (await shots()).profile).largest).toBeLessThan(30);
  expect((await pickAtUV(page, -200, 10))?.kind).toBe("region");

  // All three off at once and on again; a work switch only: the sketch is the same, nothing was added to the timeline, no undo step was made.
  for (const row of ["show-profile", "show-points", "show-helpers"] as const) await page.getByTestId(row).uncheck();
  expect(fingerprint(await readSketch(page))).toBe(before);
  for (const row of ["show-profile", "show-points", "show-helpers"] as const) await page.getByTestId(row).check();
  expect(fingerprint(await readSketch(page))).toBe(before);
  expect(await timelineLength(page)).toBe(stepsBefore);
  // One undo takes back the last thing drawn (the circle), not a switch.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(0);
  expect((await readSketch(page)).lines.filter((l) => l.construction)).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the polygon

test("a polygon has one symbol, one constraint; changing its diameter moves all corners onto the new circle", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.polygon.add", { mode: "inner", sides: 6, center: { x: -180, y: 0 }, diameter: "100 mm", angle: 0 });
  const s = await readSketch(page);
  expect(ofKind(s, "polygon")).toHaveLength(1);
  expect(s.lines.filter((l) => !l.construction)).toHaveLength(6);
  const poly = ofKind(s, "polygon")[0]!;
  // One symbol for the whole polygon (not one per corner or side).
  await expect(page.locator(`button[data-testid^='constraint-${poly.id}']`)).toHaveCount(1);
  await expect(symbol(page, poly.id)).toHaveAttribute("data-kind", "polygon");
  const radiusOfCorners = (view: Sk): number[] => {
    const c = place(view, view.circles.find((x) => x.construction)!.center);
    return view.lines.filter((l) => !l.construction).map((l) => Math.hypot(place(view, l.p1)[0] - c[0], place(view, l.p1)[1] - c[1]));
  };
  for (const r of radiusOfCorners(s)) expect(r).toBeCloseTo(50, 3);
  // The diameter dimension of the helper circle follows: all corners move to the new radius, all sides stay equal.
  const dim = s.dimensions.find((d) => d.kind === "diameter")!;
  await command(page, "sketch.dimension.set", { dimension: dim.id, value: "70 mm" });
  await expect.poll(async () => radiusOfCorners(await readSketch(page))[0]).toBeCloseTo(35, 3);
  const after = await readSketch(page);
  for (const r of radiusOfCorners(after)) expect(r).toBeCloseTo(35, 3);
  const sides = after.lines.filter((l) => !l.construction).map((l) => lengthOf(after, l.id));
  for (const len of sides) expect(len).toBeCloseTo(sides[0]!, 3);
  // Deleting one side takes the whole polygon constraint with it, never half of it.
  await command(page, "sketch.remove", { ids: [after.lines.find((l) => !l.construction)!.id] });
  await expect.poll(async () => ofKind(await readSketch(page), "polygon").length).toBe(0);
  expect(near(0)).toBe(true);
  expect(app.errors).toEqual([]);
});
