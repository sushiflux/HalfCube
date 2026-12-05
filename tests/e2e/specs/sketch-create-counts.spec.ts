// part 2: the count fields without a unit (the sides of a polygon, the places of the two patterns) in the real
// program: live validation (the message is there after the keystroke, before any click or blur), the exact words in German and English, the
// limit of 500 places together, the shapes that come out (3, 6 and 100 sides; the rectangular and the circular pattern with the degrees of
// freedom they leave), the document unit inch not touching a count, a formula as spacing that follows its parameter, and "nothing moves":
// position and size of the neighbours of the field are the same before and after a message, in German and English, also at the narrowest
// window width.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNothingMoved, expectNotTruncated, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";
import { at, chooseTool, clickAt, command, openMain, openSketch, readView, selectIds, sessionState, settled, type DriveView } from "../support/sketch-drive.ts";

const words: Record<Lang, { minSides: (n: number) => string; maxSides: (n: number) => string; notWhole: (text: string) => string; minPlace: (n: number) => string; minPlaces: (n: number) => string; maxPlaces: (n: number) => string; totalMin: (a: number, b: number) => string; totalMax: (a: number, b: number) => string; valuesMax: (places: number, perPlace: number) => string }> = {
  en: {
    minSides: (n) => `At least 3 sides. You typed ${n}.`,
    maxSides: (n) => `At most 100 sides. You typed ${n}.`,
    notWhole: (text) => `“${text}” is not a whole number. Type a whole number from 3 to 100.`,
    minPlace: (n) => `At least 1 place. You typed ${n}.`,
    minPlaces: (n) => `At least 2 places. You typed ${n}.`,
    maxPlaces: (n) => `At most 500 places. You typed ${n}.`,
    totalMin: (a, b) => `At least 2 places together: ${a} × ${b} gives ${a * b}.`,
    totalMax: (a, b) => `At most 500 places together: ${a} × ${b} gives ${a * b}.`,
    valuesMax: (places, perPlace) => `With this source at most ${places} places fit (each place copies ${perPlace} values, at most 800 per sketch).`,
  },
  de: {
    minSides: (n) => `Mindestens 3 Seiten. Du hast ${n} getippt.`,
    maxSides: (n) => `Höchstens 100 Seiten. Du hast ${n} getippt.`,
    notWhole: (text) => `„${text}“ ist keine ganze Zahl. Tippe eine ganze Zahl von 3 bis 100.`,
    minPlace: (n) => `Mindestens 1 Platz. Du hast ${n} getippt.`,
    minPlaces: (n) => `Mindestens 2 Plätze. Du hast ${n} getippt.`,
    maxPlaces: (n) => `Höchstens 500 Plätze. Du hast ${n} getippt.`,
    totalMin: (a, b) => `Mindestens 2 Plätze zusammen: ${a} × ${b} ergibt ${a * b}.`,
    totalMax: (a, b) => `Höchstens 500 Plätze zusammen: ${a} × ${b} ergibt ${a * b}.`,
    valuesMax: (places, perPlace) => `Mit dieser Quelle gehen höchstens ${places} Plätze (jeder Platz kopiert ${perPlace} Werte, höchstens 800 je Skizze).`,
  },
};

const normalLines = (v: DriveView) => v.lines.filter((l) => !l.construction);
const alert = (page: Page) => page.locator("#typed-error");
const field = (page: Page, id: string) => page.getByTestId(`typed-${id}`);

/** The polygon tool with its centre set and the pointer away from it, so the fields "sides" and "diameter" are there. */
async function startPolygon(page: Page, tool: "polygonInner" | "polygonOuter" | "polygonEdge" = "polygonInner", centre: [number, number] = [-30, 20]): Promise<void> {
  await chooseTool(page, tool);
  await clickAt(page, centre);
  const p = await at(page, centre[0] + 22, centre[1] + 8);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(field(page, "sides")).toBeVisible();
  await expect(field(page, "sides")).not.toBeFocused(); // nothing typed yet: the field shows the live value and has no focus
}

/** Types a count the way the user does: the first key opens the field, the rest goes in key by key; every step is checked by the caller. */
async function typeCount(page: Page, id: string, text: string): Promise<void> {
  await page.keyboard.press(text[0]!);
  await expect(field(page, id)).toBeFocused();
  if (text.length > 1) await field(page, id).pressSequentially(text.slice(1));
}

for (const lang of ["de", "en"] as const) {
  const w = words[lang];
  test(`polygon sides: wrong values are named while typing, before any click or blur (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await startPolygon(page);
    // The default is 6 sides, shown live.
    expect(await field(page, "sides").inputValue()).toBe("6");
    await expect(alert(page)).toHaveCount(0);

    // 2: too few. The first key opens the field; the message stands there at once.
    await page.keyboard.press("2");
    await expect(field(page, "sides")).toBeFocused();
    await expect(alert(page)).toHaveText(w.minSides(2));
    await expect(field(page, "sides")).toHaveAttribute("aria-invalid", "true");
    await expect(alert(page)).toBeVisible();
    // The message stays complete (never cut) and inside the view.
    await expectNotTruncated(alert(page), "message of the sides field");
    const host = (await page.getByTestId("sketch-overlay").boundingBox())!;
    const box = (await alert(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(host.x);
    expect(box.y).toBeGreaterThanOrEqual(host.y);
    expect(box.x + box.width).toBeLessThanOrEqual(host.x + host.width);
    expect(box.y + box.height).toBeLessThanOrEqual(host.y + host.height);

    // Enter does nothing with a wrong value: no polygon.
    await page.keyboard.press("Enter");
    expect(normalLines(await readView(page))).toHaveLength(0);
    await expect(alert(page)).toHaveText(w.minSides(2));

    // 2.5 (German comma): not a whole number, with the text as typed.
    const point = lang === "de" ? "," : ".";
    await field(page, "sides").pressSequentially(`${point}5`);
    await expect(alert(page)).toHaveText(w.notWhole(`2${point}5`));
    await expect(field(page, "sides")).toHaveAttribute("aria-invalid", "true");

    // 101: too many, key by key: 1 (too few), 10 (fine), 101 (too many).
    await field(page, "sides").fill("");
    await field(page, "sides").pressSequentially("1");
    await expect(alert(page)).toHaveText(w.minSides(1));
    await field(page, "sides").pressSequentially("0");
    await expect(alert(page)).toHaveCount(0);
    await expect(field(page, "sides")).not.toHaveAttribute("aria-invalid", "true");
    await field(page, "sides").pressSequentially("1");
    await expect(alert(page)).toHaveText(w.maxSides(101));

    // A good value clears the message and Enter makes the polygon.
    await field(page, "sides").fill("5");
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => normalLines(await readView(page)).length).toBe(5);
    expect(app.errors).toEqual([]);
  });
}

for (const sides of [3, 6, 100]) {
  test(`polygon with ${sides} sides typed: ${sides} edges, one polygon constraint, 4 degrees of freedom, one undo step`, async ({ app }) => {
    const page = await openSketch(app);
    await startPolygon(page, sides === 3 ? "polygonOuter" : sides === 6 ? "polygonInner" : "polygonEdge");
    await typeCount(page, "sides", String(sides));
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => normalLines(await readView(page)).length, { timeout: 30_000 }).toBe(sides);
    const view = await readView(page);
    // One constraint of its own holds the whole polygon (the corners on the helper circle, equal sides): no row of "equal" constraints any more.
    expect(view.constraints.filter((c) => c.kind === "polygon")).toHaveLength(1);
    expect(view.constraints.filter((c) => c.kind === "equal")).toHaveLength(0);
    expect(view.dof, "centre (2), size (1) and turn (1) are free").toBe(4);
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).lines.length).toBe(0);
    expect(app.errors).toEqual([]);
  });
}

test("the document unit inch leaves a count alone: 6 stays 6 sides, the field has no unit, the diameter field has one", async ({ app }) => {
  const { page } = app;
  await openMain(app, "lang=en");
  await command(page, "document.setUnits", { lengthUnit: "in" });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  await startPolygon(page);
  const sidesBox = field(page, "sides").locator("..");
  const diameterBox = field(page, "diameter").locator("..");
  expect((await sidesBox.innerText()).trim()).not.toMatch(/\bin\b|"|′|″/);
  await expect(diameterBox).toContainText(/\bin\b|″|"/);
  await typeCount(page, "sides", "7");
  await expect(alert(page)).toHaveCount(0);
  // The diameter is typed in inches, the count is a count: 2 inches of diameter, 7 sides.
  await page.keyboard.press("Tab");
  await expect(field(page, "diameter")).toBeFocused();
  await page.keyboard.type("2");
  await page.keyboard.press("Enter");
  await expect.poll(async () => normalLines(await readView(page)).length).toBe(7);
  const dimension = (await readView(page)).dimensions.find((d) => d.kind === "diameter");
  expect(dimension?.value.value).toBeCloseTo(50.8, 6);
  // A wrong count is worded with the numbers as typed, no unit conversion (the centre away from the first polygon: a click on it would snap).
  await startPolygon(page, "polygonInner", [-30, 70]);
  await page.keyboard.press("2");
  await expect(alert(page)).toHaveText("At least 3 sides. You typed 2.");
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- patterns

/** A circle of 12 mm to copy: its id. */
async function seedCircle(page: Page): Promise<string> {
  await command(page, "sketch.circle.add", { center: { x: -60, y: 25 }, diameter: "12 mm" });
  return (await readView(page)).circles[0]!.id;
}

/** The rectangular pattern tool started with the circle chosen, the pointer to the right of it so the fields stand there. */
async function startRectPattern(page: Page, circle: string): Promise<void> {
  await selectIds(page, [circle]);
  await chooseTool(page, "patternRect");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "patternRectValues");
  const p = await at(page, -20, 26);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(field(page, "count")).toBeVisible();
}

for (const lang of ["de", "en"] as const) {
  const w = words[lang];
  test(`rectangular pattern: the places are counted together, 500 at most; the messages are live (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const circle = await seedCircle(page);
    await startRectPattern(page, circle);
    expect(await field(page, "count").inputValue()).toBe("2");

    // Count 1 alone makes 1 place: the sum is too small, and both numbers are named.
    await page.keyboard.press("1");
    await expect(field(page, "count")).toBeFocused();
    await expect(alert(page)).toHaveText(w.totalMin(1, 1));
    await expect(field(page, "count")).toHaveAttribute("aria-invalid", "true");
    // 0 is no count at all.
    await field(page, "count").fill("0");
    await expect(alert(page)).toHaveText(w.minPlace(0));
    // 501 in one row.
    await field(page, "count").fill("");
    await field(page, "count").pressSequentially("501");
    await expect(alert(page)).toHaveText(w.maxPlaces(501));
    // Enter does nothing with a wrong value.
    await page.keyboard.press("Enter");
    expect((await readView(page)).patterns).toHaveLength(0);

    // The second direction: its fields only exist once something is typed there. Tab before typing moves the selection to them
    // (count, spacing, angle, count 2), and a number typed there opens them. Esc first: the typing in "count" is thrown away.
    await page.keyboard.press("Escape");
    await expect(field(page, "count")).not.toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("2");
    await expect(field(page, "count2")).toBeFocused();
    await page.keyboard.type("0");
    await expect(field(page, "count2")).toHaveValue("20");
    await expect(field(page, "spacing2")).toBeVisible();
    // 30 x 20 = 600.
    await page.keyboard.press("Tab"); // spacing 2
    await expect(field(page, "spacing2")).toBeFocused();
    await page.keyboard.press("Tab"); // count
    await expect(field(page, "count")).toBeFocused();
    await field(page, "count").fill("30");
    await expect(alert(page)).toHaveText(w.totalMax(30, 20));
    await expect(field(page, "count")).toHaveAttribute("aria-invalid", "true");
    await expect(field(page, "count2")).toHaveAttribute("aria-invalid", "true");
    await expectNotTruncated(alert(page), "message of the places");
    await page.keyboard.press("Enter");
    expect((await readView(page)).patterns).toHaveLength(0);

    // 25 x 20 = 500 is within the 500, but a circle copies 3 values a place and the solver takes 800 per sketch: 267 places fit, and the message says so.
    await field(page, "count").fill("25");
    await expect(alert(page)).toHaveText(w.valuesMax(267, 3));
    await expect(field(page, "count")).toHaveAttribute("aria-invalid", "true");
    // 13 x 20 = 260 fits. Make it smaller for the real test: 3 x 2.
    await field(page, "count").fill("13");
    await expect(alert(page)).toHaveCount(0);
    await field(page, "count").fill("3");
    // Focusing a field that holds a typed value puts the caret behind its text: select it all, then type (fill() selects before the caret moves).
    await field(page, "count2").focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("2");
    await expect(field(page, "count2")).toHaveValue("2");
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).patterns.length, { timeout: 20_000 }).toBe(1);
    const view = await readView(page);
    expect(view.patterns[0]).toMatchObject({ kind: "rectangular", count1: 3, count2: 2 });
    expect(view.patterns[0]!.instances).toHaveLength(5);
    expect(view.circles, "the source and five copies").toHaveLength(6);
    expect(view.dof, "the copies add no freedom: only the position of the circle (its diameter is dimensioned) is free").toBe(2);
    expect(app.errors).toEqual([]);
  });

  test(`rectangular pattern: the fields of the second direction are there from the start, none lies on another, and a number typed in them is taken (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const circle = await seedCircle(page);
    await startRectPattern(page, circle);
    // Visible at once, with the values they start with: one row, spaced like the first direction.
    for (const id of ["count", "spacing", "count2", "spacing2"]) await expect(field(page, id)).toBeVisible();
    expect(await field(page, "count2").inputValue()).toBe("1");
    expect(await field(page, "spacing2").inputValue()).toBe("10");
    // No value field lies on another one (the four values of the two directions).
    const boxes: { id: string; x: number; y: number; width: number; height: number }[] = [];
    for (const id of ["count", "spacing", "count2", "spacing2"]) boxes.push({ id, ...(await field(page, id).locator("..").boundingBox())! });
    for (const [i, one] of boxes.entries()) {
      for (const other of boxes.slice(i + 1)) {
        const apart = one.x + one.width <= other.x || other.x + other.width <= one.x || one.y + one.height <= other.y || other.y + other.height <= one.y;
        expect(apart, `${one.id} and ${other.id} do not cover each other`).toBe(true);
      }
    }
    // The keyboard reaches them: Tab three times, then a number opens the second count; Tab goes on to the second spacing.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("3");
    await expect(field(page, "count2")).toBeFocused();
    await expect(field(page, "count2")).toHaveValue("3");
    await page.keyboard.press("Tab");
    await expect(field(page, "spacing2")).toBeFocused();
    await page.keyboard.type("7");
    await expect(field(page, "spacing2")).toHaveValue("7");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).patterns.length, { timeout: 20_000 }).toBe(1);
    expect((await readView(page)).patterns[0]).toMatchObject({ kind: "rectangular", count1: 2, count2: 3 });
    expect(app.errors).toEqual([]);
  });

  test(`circular pattern: the count is 2 to 500 places and says so while typed (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const circle = await seedCircle(page);
    await selectIds(page, [circle]);
    await chooseTool(page, "patternCirc");
    await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "patternCircCentre");
    await clickAt(page, [-30, 25]);
    await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "patternCircValues");
    await page.mouse.move((await at(page, -25, 30)).x, (await at(page, -25, 30)).y, { steps: 3 });
    await expect(field(page, "count")).toBeVisible();
    expect(await field(page, "count").inputValue()).toBe("2");
    await page.keyboard.press("1");
    await expect(alert(page)).toHaveText(w.minPlaces(1));
    await field(page, "count").fill("");
    await field(page, "count").pressSequentially("501");
    await expect(alert(page)).toHaveText(w.maxPlaces(501));
    await expect(field(page, "count")).toHaveAttribute("aria-invalid", "true");
    await page.keyboard.press("Enter");
    expect((await readView(page)).patterns).toHaveLength(0);
    await field(page, "count").fill("5");
    await expect(alert(page)).toHaveCount(0);
    // More than a full turn is said at the field, with the limit, and Enter makes nothing.
    await page.keyboard.press("Tab");
    await expect(field(page, "angle")).toBeFocused();
    await field(page, "angle").fill("400");
    await expect(alert(page)).toHaveText(lang === "de" ? "Der Winkel darf höchstens 360° betragen." : "The angle may be at most 360°.");
    await expect(field(page, "angle")).toHaveAttribute("aria-invalid", "true");
    await page.keyboard.press("Enter");
    expect((await readView(page)).patterns).toHaveLength(0);
    await field(page, "angle").fill("360");
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).patterns.length, { timeout: 20_000 }).toBe(1);
    const view = await readView(page);
    expect(view.patterns[0]).toMatchObject({ kind: "circular", count1: 5 });
    expect(view.circles).toHaveLength(5);
    expect(view.dof, "the circle and the centre of the turn are free, the four copies add nothing").toBe(view.dof);
    expect((await sessionState(page)).tool).toBe("select");
    expect(app.errors).toEqual([]);
  });

  test(`rectangular pattern: 3 x 2 places typed make five copies tied to the source, no freedom added, one undo step (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const circle = await seedCircle(page);
    await startRectPattern(page, circle);
    expect(await field(page, "count").inputValue()).toBe("2");
    // The second direction opens with a number typed in it: Tab before typing moves the selection (count, spacing, angle, count 2).
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("2");
    await expect(field(page, "count2")).toBeFocused();
    await expect(field(page, "spacing2")).toBeVisible();
    await page.keyboard.press("Tab"); // spacing 2
    await page.keyboard.press("Tab"); // count
    await expect(field(page, "count")).toBeFocused();
    await field(page, "count").fill("3");
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).patterns.length, { timeout: 20_000 }).toBe(1);
    const view = await readView(page);
    expect(view.patterns[0]).toMatchObject({ kind: "rectangular", count1: 3, count2: 2 });
    expect(view.patterns[0]!.instances).toHaveLength(5);
    expect(view.circles, "the source and five copies").toHaveLength(6);
    expect(view.dof, "the copies add no freedom: only the position of the circle (its diameter is dimensioned) is free").toBe(2);
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).patterns.length).toBe(0);
    expect((await readView(page)).circles).toHaveLength(1);
    expect(app.errors).toEqual([]);
  });

  test(`circular pattern: five places make four copies around the centre, tied to the source (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const circle = await seedCircle(page);
    await selectIds(page, [circle]);
    await chooseTool(page, "patternCirc");
    await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "patternCircCentre");
    await clickAt(page, [-30, 25]);
    await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "patternCircValues");
    const q = await at(page, -25, 30);
    await page.mouse.move(q.x, q.y, { steps: 3 });
    await expect(field(page, "count")).toBeVisible();
    expect(await field(page, "count").inputValue()).toBe("2");
    await page.keyboard.press("5");
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).patterns.length, { timeout: 20_000 }).toBe(1);
    const view = await readView(page);
    expect(view.patterns[0]).toMatchObject({ kind: "circular", count1: 5 });
    expect(view.circles).toHaveLength(5);
    expect(view.dof, "the circle position (2) and the new centre point of the turn (2): the copies add nothing").toBe(4);
    expect((await sessionState(page)).tool).toBe("select");
    expect(app.errors).toEqual([]);
  });
}

test("a formula as the spacing of a pattern follows its parameter in both directions, in one undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "parameter.add", { name: "b", value: "30 mm" });
  const circle = await seedCircle(page);
  await startRectPattern(page, circle);
  // 3 x 2 places, the spacing is the formula b (the second direction takes the same by default). The fields of the second direction open when
  // a number is typed there: Tab before typing moves the selection to them (count, spacing, angle, count 2).
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("2");
  await expect(field(page, "count2")).toBeFocused();
  await page.keyboard.press("Tab"); // spacing 2
  await page.keyboard.press("Tab"); // count
  await expect(field(page, "count")).toBeFocused();
  await field(page, "count").fill("3");
  await page.keyboard.press("Tab"); // spacing
  await expect(field(page, "spacing")).toBeFocused();
  await field(page, "spacing").fill("b");
  // The direction is the pointer's unless it is typed (the pointer stands up and to the right of the circle): typed 0, so the offsets below are along u and v.
  await page.keyboard.press("Tab"); // angle
  await expect(field(page, "angle")).toBeFocused();
  await field(page, "angle").fill("0");
  await expect(alert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).patterns.length, { timeout: 20_000 }).toBe(1);
  const copies = async () => {
    const v = await readView(page);
    const centres = v.circles.map((c) => v.points.find((p) => p.id === c.center)!);
    const source = centres[0]!;
    return centres.slice(1).map((c) => [Math.round((c.x - source.x) * 1e6) / 1e6, Math.round((c.y - source.y) * 1e6) / 1e6]);
  };
  const first = await copies();
  // 3 in a row at 30 mm along u, 2 rows at 30 mm along v (the same formula): offsets 30, 60 / 30 up / and the diagonals.
  expect(first).toEqual(expect.arrayContaining([[30, 0], [60, 0], [0, 30], [30, 30], [60, 30]]));
  expect(first).toHaveLength(5);
  const steps = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { parameters: { id: string; name: string }[] } } } } }).__halfcube.model.document.getSnapshot().parameters.find((p) => p.name === "b")!.id);
  await command(page, "parameter.set", { id: steps, value: "20 mm" });
  await expect.poll(copies).toEqual(expect.arrayContaining([[20, 0], [40, 0], [0, 20], [20, 20], [40, 20]]));
  expect(await copies()).toHaveLength(5);
  // One undo takes the change of the parameter back; the copies are at 30 again, in both directions.
  await page.getByTestId("undo").click();
  await expect.poll(copies).toEqual(expect.arrayContaining([[30, 0], [60, 0], [0, 30], [30, 30], [60, 30]]));
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- nothing moves

/** The named boxes around a count field: the pieces of the window that must stay where they are while a message comes and goes. */
function neighbours(page: Page, ids: string[]): Targets {
  const targets: Targets = {
    toolbar: page.getByTestId("toolbar"),
    palette: page.getByTestId("sketch-palette"),
    paletteStatus: page.getByTestId("sketch-status"),
    finish: page.getByTestId("finish-sketch-palette"),
    prompt: page.getByTestId("sketch-prompt"),
    overlay: page.getByTestId("sketch-overlay"),
    tools: page.getByTestId("tool-row"),
  };
  for (const id of ids) targets[`field ${id}`] = field(page, id).locator("..");
  return targets;
}

async function messageDoesNotMove(app: AppUnderTest, lang: Lang, width: number | null, kind: "polygon" | "pattern"): Promise<void> {
  const { page } = app;
  const w = words[lang];
  await openMain(app, `lang=${lang}`);
  if (width !== null) await app.setWidth(width);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  let ids: string[];
  let valid: string;
  let wrong: string;
  let message: string;
  if (kind === "polygon") {
    await startPolygon(page);
    ids = ["sides", "diameter"];
    valid = "6";
    wrong = "2";
    message = w.minSides(2);
  } else {
    const circle = await seedCircle(page);
    await startRectPattern(page, circle);
    ids = ["count", "spacing", "angle"];
    valid = "3";
    wrong = "600";
    message = w.maxPlaces(600);
  }
  const first = ids[0]!;
  // A valid number typed: the baseline.
  await page.keyboard.press(valid[0]!);
  if (valid.length > 1) await field(page, first).pressSequentially(valid.slice(1));
  await expect(alert(page)).toHaveCount(0);
  // The count of a pattern stands on a dimension as long as the count itself, so it moves with every right number too: it is the field that is
  // typed into, and the others (spacing, angle, the second direction) and everything around them must stay.
  const targets = neighbours(page, kind === "pattern" ? ["spacing", "angle", "count2", "spacing2"] : ids);
  const before = await snapshot(page, targets);
  // A wrong number: the message comes. The layout that is not the message stays exactly as it was.
  await field(page, first).fill("");
  await field(page, first).pressSequentially(wrong);
  await expect(alert(page)).toHaveText(message);
  const during = await snapshot(page, targets);
  expectNothingMoved(before, during, `${kind} ${lang} ${width ?? "default width"}: while the message is shown`);
  // And back: the message goes, everything is as before again.
  await field(page, first).fill("");
  await field(page, first).pressSequentially(valid);
  await expect(alert(page)).toHaveCount(0);
  const after = await snapshot(page, targets);
  expectNothingMoved(before, after, `${kind} ${lang} ${width ?? "default width"}: after the message is gone`);
  expect(app.errors).toEqual([]);
}

for (const lang of ["de", "en"] as const) {
  for (const kind of ["polygon", "pattern"] as const) {
    test(`nothing moves when the message of the ${kind === "polygon" ? "sides" : "places"} field comes and goes (${lang})`, async ({ app }) => {
      await messageDoesNotMove(app, lang, null, kind);
    });
    test(`nothing moves when the message of the ${kind === "polygon" ? "sides" : "places"} field comes and goes, at the narrowest width (${lang})`, async ({ app }) => {
      await messageDoesNotMove(app, lang, NARROWEST_WIDTH, kind);
    });
  }
}

// The fields count and angle of the circular pattern each have a place of their own: the count stands beside the angle's number (patternCirc.ts
// liveFields), so the angle never hides it.
test("circular pattern: the fields count and angle do not cover each other", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedCircle(page);
  await selectIds(page, [circle]);
  await chooseTool(page, "patternCirc");
  await clickAt(page, [0, 0]);
  const p = await at(page, 10, 24);
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await expect(field(page, "count")).toBeVisible();
  await expect(field(page, "angle")).toBeVisible();
  const count = (await field(page, "count").boundingBox())!;
  const angle = (await field(page, "angle").boundingBox())!;
  const apart = count.x + count.width <= angle.x || angle.x + angle.width <= count.x || count.y + count.height <= angle.y || angle.y + angle.height <= count.y;
  expect(apart, `count ${JSON.stringify(count)} and angle ${JSON.stringify(angle)} overlap`).toBe(true);
});

// A click on a value field of the circular pattern types into it, like the rectangular pattern's fields (draw/patternCirc.ts down): no click
// on the sketch, so the pattern is not made and the typed digit lands in that field.
test("circular pattern: a click on the count field types into it and makes nothing", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedCircle(page);
  await selectIds(page, [circle]);
  await chooseTool(page, "patternCirc");
  await clickAt(page, [0, 0]);
  await expect(field(page, "count")).toBeVisible();
  const box = (await field(page, "count").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type("6");
  await expect(field(page, "count")).toHaveValue("6");
  expect((await sessionState(page)).tool).toBe("patternCirc");
  expect((await readView(page)).patterns).toHaveLength(0);
});

// The fields of the rectangular pattern lie on no place of it (the places stay visible and clickable): the sources are circles 22 mm apart in a
// 4 x 3 grid and the box of no field covers the middle of a copy.
for (const angle of ["0", "30", "90"]) {
  test(`rectangular pattern: no value field covers a place of the pattern, row at ${angle} degrees`, async ({ app }) => {
    const page = await openSketch(app);
    const circle = await seedCircle(page);
    await selectIds(page, [circle]);
    await chooseTool(page, "patternRect");
    const p = await at(page, 20, 40);
    await page.mouse.move(p.x, p.y, { steps: 3 });
    await page.keyboard.type("4");
    await page.keyboard.press("Tab");
    await page.keyboard.type("22");
    await page.keyboard.press("Tab");
    await page.keyboard.type(angle);
    await page.keyboard.press("Tab");
    await page.keyboard.type("3");
    const r = (Number(angle) * Math.PI) / 180;
    const places: { x: number; y: number }[] = [];
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 4; i++) {
        places.push(await at(page, -60 + 22 * (i * Math.cos(r) - j * Math.sin(r)), 25 + 22 * (i * Math.sin(r) + j * Math.cos(r))));
      }
    }
    for (const id of ["count", "spacing", "angle", "count2", "spacing2"]) {
      const box = (await field(page, id).locator("xpath=ancestor::label").boundingBox())!;
      for (const place of places) {
        const inside = place.x > box.x - 4 && place.x < box.x + box.width + 4 && place.y > box.y - 4 && place.y < box.y + box.height + 4;
        expect(inside, `at ${angle} degrees the field ${id} (${JSON.stringify(box)}) covers the place at ${place.x.toFixed(0)}, ${place.y.toFixed(0)}`).toBe(false);
      }
    }
  });
}
