// editing a pattern after it was made, in the real program (native engine, protocol 9). What the plan (5.2, spec "pattern edit")
// asks for: the count of a rectangular pattern 3 -> 5 -> 2 (the places that stay keep their copies, each change is ONE undo step); a place that was
// switched off is switched on again with its marker; the spacing as a formula on a parameter (the copies follow the parameter); the fields of the
// second direction stand where they stand: the pointer does not move them and a click into one types into it. A wrong count is named at the field
// before any blur, in German and English, and nothing moves. The right mouse button, Esc and the repeat key work like in every tool.
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, expectNotTruncated, snapshot } from "../support/layout.ts";
import { addShape, command, openSketch, selectIds, settled } from "../support/sketch-drive.ts";
import {
  chooseModify,
  clickUV,
  expectUnchanged,
  fieldAlert,
  fingerprint,
  hintId,
  hoverAt,
  neighbours,
  place,
  pointerAway,
  readSketch,
  repeatKey,
  rightClickUV,
  toolOf,
  undoRestores,
  valueField,
  type Lang,
  type Sk,
} from "../support/sketch-modify.ts";

type PageOf = Parameters<typeof command>[0];

/** A circle of 10 mm at (-90, 40) and a rectangular pattern of it along u: `count` places 20 mm apart (and `rows` rows 20 mm apart). Returns the source. */
async function patterned(page: PageOf, count: number, rows = 1): Promise<string> {
  await command(page, "sketch.circle.add", { center: { x: -90, y: 40 }, diameter: "10 mm" });
  const source = (await readSketch(page)).circles[0]!.id;
  await addShape(page, "pattern", {
    kind: "rectangular",
    sources: [source],
    count1: count,
    direction1: { value: 0, unit: "deg" },
    spacing1: { value: 20, unit: "mm" },
    ...(rows > 1 ? { count2: rows, spacing2: { value: 20, unit: "mm" } } : {}),
  });
  return source;
}

/** The copies of every place of the pattern by the key of the place. */
const copiesByPlace = (s: Sk): Record<string, string[]> => Object.fromEntries(s.patterns[0]!.instances.map((i) => [i.index.join(","), i.copies]));

/** The centre of every circle of the sketch, sorted by u then v. */
const centres = (s: Sk): [number, number][] => s.circles.map((c) => place(s, c.center)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

/** The pattern tool started with the source selected: the pattern is open with its values. */
async function openPattern(page: PageOf, source: string): Promise<void> {
  await selectIds(page, [source]);
  await chooseModify(page, "patternEdit");
  await expect.poll(() => hintId(page)).toBe("patternEditValues");
}

/** The pattern tool started by a click on the source circle. */
async function clickOpenPattern(page: PageOf): Promise<void> {
  await chooseModify(page, "patternEdit");
  await expect.poll(() => hintId(page)).toBe("patternEditChoose");
  await clickUV(page, -85, 40);
  await expect.poll(() => hintId(page)).toBe("patternEditValues");
}

test("pattern edit: the count 3 -> 5 -> 2: the places that stay keep their copies, every change is ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  const source = await patterned(page, 3);
  const three = await readSketch(page);
  expect(three.circles).toHaveLength(3);
  const threeFingerprint = fingerprint(three);
  const threeCopies = copiesByPlace(three);

  await openPattern(page, source);
  await page.keyboard.type("5");
  await expect(valueField(page, "count")).toHaveValue("5");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length, { timeout: 20_000 }).toBe(5);
  const five = await readSketch(page);
  expect(five.status).toBe("solved");
  expect(five.patterns[0]!.count1).toBe(5);
  expect(Object.keys(threeCopies)).toEqual(["1,0", "2,0"]);
  for (const [index, copies] of Object.entries(threeCopies)) expect(copiesByPlace(five)[index], `the copies of the place ${index} stay`).toEqual(copies);
  expect(centres(five).map((c) => c[0])).toEqual([-90, -70, -50, -30, -10]);
  const fiveFingerprint = fingerprint(five);

  await clickOpenPattern(page);
  await page.keyboard.type("2");
  await expect(valueField(page, "count")).toHaveValue("2");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length, { timeout: 20_000 }).toBe(2);
  const two = await readSketch(page);
  expect(two.patterns[0]!.count1).toBe(2);
  expect(threeCopies["1,0"], "the first copy exists").toHaveLength(1);
  expect(copiesByPlace(two)["1,0"], "the first copy stays").toEqual(threeCopies["1,0"]);
  expect(centres(two).map((c) => c[0])).toEqual([-90, -70]);

  // Each change is one undo step: 2 -> 5 -> 3.
  await undoRestores(page, fiveFingerprint);
  await undoRestores(page, threeFingerprint);
  expect(app.errors).toEqual([]);
});

test("pattern edit: a place switched off with its marker is switched on again with the marker, with a new copy", async ({ app }) => {
  const page = await openSketch(app);
  const source = await patterned(page, 4);
  const full = await readSketch(page);
  expect(full.circles).toHaveLength(4);
  const fullFingerprint = fingerprint(full);
  const oldCopy = copiesByPlace(full)["2,0"]![0]!;

  await openPattern(page, source);
  // The marker of the third place (index 2) stands on its circle: -90 + 2 * 20 = -50.
  await clickUV(page, -50, 40);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length, { timeout: 20_000 }).toBe(3);
  const off = await readSketch(page);
  expect(off.patterns[0]!.instances.find((i) => i.index[0] === 2)!.suppressed, "the place is off").toBe(true);
  expect(centres(off).map((c) => c[0])).toEqual([-90, -70, -30]);
  const offFingerprint = fingerprint(off);

  await clickOpenPattern(page);
  await clickUV(page, -50, 40);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length, { timeout: 20_000 }).toBe(4);
  const on = await readSketch(page);
  const place2 = on.patterns[0]!.instances.find((i) => i.index[0] === 2)!;
  expect(place2.suppressed === true, "the place is on").toBe(false);
  expect(place2.copies[0], "a new copy, not the old id").not.toBe(oldCopy);
  expect(centres(on).map((c) => c[0])).toEqual([-90, -70, -50, -30]);
  await undoRestores(page, offFingerprint);
  await undoRestores(page, fullFingerprint);
  expect(app.errors).toEqual([]);
});

test("pattern edit: the spacing as a formula on a parameter: the copies follow the parameter, and the formula stands in the field when the pattern is opened again", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "parameter.add", { name: "b", value: "25 mm" });
  const source = await patterned(page, 3);
  await openPattern(page, source);
  // Tab moves to the spacing; the first digit opens the field, the formula replaces it.
  await page.keyboard.press("Tab");
  await page.keyboard.type("1");
  await expect(valueField(page, "spacing")).toBeFocused();
  await valueField(page, "spacing").fill("b");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => centres(await readSketch(page)).map((c) => c[0]).join(","), { timeout: 20_000 }).toBe("-90,-65,-40");
  const made = await readSketch(page);
  expect(made.patterns[0]!.spacing1!.expression).toBe("b");

  const id = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { parameters: { id: string; name: string }[] } } } } }).__halfcube.model.document.getSnapshot().parameters.find((p) => p.name === "b")!.id);
  await command(page, "parameter.set", { id, value: "30 mm" });
  await expect.poll(async () => centres(await readSketch(page)).map((c) => c[0]).join(","), { timeout: 20_000 }).toBe("-90,-60,-30");

  await clickOpenPattern(page);
  await expect(valueField(page, "spacing")).toHaveValue("b");
  expect(app.errors).toEqual([]);
});

test("pattern edit: the fields of the second direction stay where they are when the pointer moves, and a click into one types into it", async ({ app }) => {
  const page = await openSketch(app);
  const source = await patterned(page, 3, 2);
  expect((await readSketch(page)).circles).toHaveLength(6);
  const before = fingerprint(await readSketch(page));
  await openPattern(page, source);
  const boxes = async () => {
    const out: Record<string, unknown> = {};
    for (const id of ["count", "spacing", "angle", "count2", "spacing2"]) out[id] = await valueField(page, id).locator("xpath=ancestor::label").boundingBox();
    return out;
  };
  await pointerAway(page);
  await settled(page);
  const calm = await boxes();
  // The pointer goes to the far corners and over the places: not a field moves.
  for (const [u, v] of [[-20, 10], [-100, 80], [-50, 60], [-90, 20]] as const) {
    await hoverAt(page, u, v);
    await settled(page);
    expect(await boxes(), `the fields with the pointer at (${u}, ${v})`).toEqual(calm);
  }
  // A click into the field of the second count types into it: Ctrl+A selects the shown value, the new one replaces it.
  const count2 = (await valueField(page, "count2").locator("xpath=ancestor::label").boundingBox())!;
  await page.mouse.click(count2.x + count2.width / 2, count2.y + count2.height / 2);
  await page.keyboard.press("Control+A");
  await page.keyboard.type("3");
  await expect(valueField(page, "count2")).toHaveValue("3");
  expect(await toolOf(page)).toBe("patternEdit");
  expect((await readSketch(page)).circles, "the click made nothing").toHaveLength(6);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length, { timeout: 20_000 }).toBe(9);
  expect((await readSketch(page)).patterns[0]!.count2).toBe(3);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  const words = lang === "de" ? (n: number) => `Höchstens 500 Plätze. Du hast ${n} getippt.` : (n: number) => `At most 500 places. You typed ${n}.`;

  test(`pattern edit: a count that is too large is named at the field while typed, before any blur; nothing moves (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    const source = await patterned(page, 3);
    const before = fingerprint(await readSketch(page));
    await openPattern(page, source);
    await page.keyboard.type("4");
    await expect(valueField(page, "count")).toBeFocused();
    await expect(fieldAlert(page)).toHaveCount(0);
    await settled(page);
    const targets = neighbours(page, ["spacing", "angle", "count2", "spacing2"]);
    const calm = await snapshot(page, targets);
    await valueField(page, "count").fill("600");
    await expect(fieldAlert(page)).toHaveText(words(600));
    await expect(valueField(page, "count")).toHaveAttribute("aria-invalid", "true");
    await expectNotTruncated(fieldAlert(page), "the message of the places");
    expectNothingMoved(calm, await snapshot(page, targets), `pattern edit ${lang}: while the message is shown`);
    await page.keyboard.press("Enter");
    await expectUnchanged(page, before, "Enter with a count that is too large");
    await valueField(page, "count").fill("4");
    await expect(fieldAlert(page)).toHaveCount(0);
    expectNothingMoved(calm, await snapshot(page, targets), `pattern edit ${lang}: after the message is gone`);
    expect(app.errors).toEqual([]);
  });
}

test("pattern edit: the right mouse button and Esc take back the typed value and the opened pattern and keep the tool; a second Esc leaves it; Space starts it again", async ({ app }) => {
  const page = await openSketch(app);
  const source = await patterned(page, 3);
  const before = fingerprint(await readSketch(page));
  await openPattern(page, source);
  await page.keyboard.type("5");
  await expect(valueField(page, "count")).toBeFocused();
  // The right button throws the typed value and the open pattern away; the tool stays.
  await rightClickUV(page, -20, 10);
  await expect.poll(() => hintId(page)).toBe("patternEditChoose");
  expect(await toolOf(page)).toBe("patternEdit");
  await clickUV(page, -85, 40);
  await expect.poll(() => hintId(page)).toBe("patternEditValues");
  await page.keyboard.press("Escape");
  await expect.poll(() => hintId(page)).toBe("patternEditChoose");
  expect(await toolOf(page)).toBe("patternEdit");
  // An opened pattern without a typed value is let go by the right button too.
  await clickUV(page, -85, 40);
  await expect.poll(() => hintId(page)).toBe("patternEditValues");
  await rightClickUV(page, -20, 10);
  await expect.poll(() => hintId(page)).toBe("patternEditChoose");
  expect(await toolOf(page)).toBe("patternEdit");
  await page.keyboard.press("Escape");
  await expect.poll(() => toolOf(page)).toBe("select");
  await repeatKey(page);
  await expect.poll(() => toolOf(page)).toBe("patternEdit");
  await expectUnchanged(page, before, "opening and cancelling");
  expect(app.errors).toEqual([]);
});
