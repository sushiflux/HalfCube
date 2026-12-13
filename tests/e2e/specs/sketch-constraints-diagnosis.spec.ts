// what the sketch tells about its constraints : a refusal names the
// constraints that are in the way ("already determined by", "contradicts"), a constraint that repeats only a part of what is fixed is kept with a
// notice (symbol in the notice colour, a box under the palette), dragging a fixed shape is no contradiction, a full circle of two arcs never has a
// negative number of degrees of freedom, a dimension that contradicts the sketch is still refused with the two answers, and a typed angle of 89.7 degrees
// is never passed off as a right angle. In German and English, with the real mouse. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, snapshot, type LayoutSnapshot } from "../support/layout.ts";
import { at, click, command, openSketch, selectIds, sessionState } from "../support/sketch-drive.ts";
import { chooseConstraint, constraintsOf, pickCurve, pickPoint, refusalText, symbol, type Lang } from "../support/sketch-constraints.ts";
import { closeRefusal, fingerprint, lineEnds, neighbours, place, readSketch, refusalDialog, undoRestores, type Sk } from "../support/sketch-modify.ts";

const LANGS: readonly Lang[] = ["en", "de"];

const words = {
  en: {
    already: "Already determined by:",
    contradicts: "Contradicts:",
    partial: "Partly determined already:",
    stillSolved: "The sketch is still solved.",
    fixed: "Fixed:",
    constraintTitle: "Constraint not applied",
    full: "Fully defined",
    close: "Close",
    cancel: "Cancel",
    reference: "Add as reference dimension",
    dimensionTitle: "Dimension contradicts the sketch",
    partlyState: "partly determined already",
  },
  de: {
    already: "Schon festgelegt durch:",
    contradicts: "Widerspricht:",
    partial: "Zum Teil schon festgelegt:",
    stillSolved: "Die Skizze wird trotzdem gelöst.",
    fixed: "Fixiert:",
    constraintTitle: "Abhängigkeit nicht übernommen",
    full: "Vollständig bestimmt",
    close: "Schließen",
    cancel: "Abbrechen",
    reference: "Als Referenzmaß anlegen",
    dimensionTitle: "Maß widerspricht der Skizze",
    partlyState: "teilweise schon festgelegt",
  },
} as const;

/** What the dialog names after a label ("Already determined by: A; B" gives ["A", "B"]); the entries are separated by "; ". */
function listAfter(text: string, label: string): string[] {
  const line = text.split("\n").find((l) => l.startsWith(label));
  if (!line) throw new Error(`the dialog has no line "${label}": ${text}`);
  return line
    .slice(label.length)
    .trim()
    .split(";")
    .map((e) => e.trim())
    .filter((e) => e !== "");
}

/** The internal ids of the sketch never show in the words of a refusal (k5, l4, d16 ...); the names of dimensions (d0, d1) are words of the sketch. */
const noRawIds = (text: string): void => expect(text).not.toMatch(/\b[lkpcr]\d+\b|\bd\d{2,}\b/);

const line = (page: Page, a: [number, number] | { snap: string }, b: [number, number]) =>
  command(page, "sketch.line.add", { start: Array.isArray(a) ? { x: a[0], y: a[1] } : a, end: { x: b[0], y: b[1] } });

// ---------------------------------------------------------------------------------------------------------------- a refusal names the others

for (const lang of LANGS) {
  test(`Horizontal on a line that has both ends fixed already: the dialog names the two fixes (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    await line(page, [-250, -40], [-150, -40]);
    const s = await readSketch(page);
    const l = s.lines[0]!;
    await chooseConstraint(page, "fix");
    await pickPoint(page, l.p1);
    await pickPoint(page, l.p2);
    await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(2);
    const before = fingerprint(await readSketch(page));
    await chooseConstraint(page, "horizontal");
    await pickCurve(page, l.id);
    const text = await refusalText(page);
    expect(text).toContain(w.constraintTitle);
    expect(text).toContain("HC-SKETCH-REDUNDANT");
    // What is already there is named: the two fixes of the two ends read the same ("Fixed: Line 1"), so they are one entry with their number,
    // never two identical ones and never ids.
    const named = listAfter(text, w.already);
    expect(named).toHaveLength(1);
    expect(named[0]!.startsWith(w.fixed), named[0]).toBe(true);
    expect(named[0]!.endsWith("(2×)"), named[0]).toBe(true);
    noRawIds(text);
    expect(fingerprint(await readSketch(page))).toBe(before);
    await closeRefusal(page, lang);
    expect(fingerprint(await readSketch(page))).toBe(before);
    expect((await sessionState(page)).tool).toBe("horizontal");
    expect(app.errors).toEqual([]);
  });

  test(`Horizontal on a slanted line with both ends fixed: the dialog says it contradicts, and names the two fixes (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    await line(page, [-250, -40], [-150, -20]);
    const s = await readSketch(page);
    const l = s.lines[0]!;
    await chooseConstraint(page, "fix");
    await pickPoint(page, l.p1);
    await pickPoint(page, l.p2);
    await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(2);
    const before = fingerprint(await readSketch(page));
    await chooseConstraint(page, "horizontal");
    await pickCurve(page, l.id);
    const text = await refusalText(page);
    expect(text).toContain("HC-SKETCH-CONFLICTING");
    const named = listAfter(text, w.contradicts);
    expect(named).toHaveLength(1);
    expect(named[0]!.startsWith(w.fixed), named[0]).toBe(true);
    expect(named[0]!.endsWith("(2×)"), named[0]).toBe(true);
    noRawIds(text);
    await closeRefusal(page, lang);
    expect(fingerprint(await readSketch(page))).toBe(before);
    expect(app.errors).toEqual([]);
  });

  test(`Equal on the top and the bottom side of a rectangle: the dialog names the four constraints the rectangle already has (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.rectangle.add", { corner1: { x: -250, y: -40 }, corner2: { x: -150, y: 40 } });
    const s = await readSketch(page);
    const before = fingerprint(s);
    await chooseConstraint(page, "equal");
    await pickCurve(page, s.lines[0]!.id);
    await pickCurve(page, s.lines[2]!.id);
    const text = await refusalText(page);
    expect(text).toContain("HC-SKETCH-REDUNDANT");
    // Two horizontal and two vertical constraints of the rectangle already fix that the opposite sides are equal: the two of one kind read the same,
    // so they are one entry each, with their number.
    const named = listAfter(text, w.already);
    expect(named).toHaveLength(2);
    const kinds = named.map((e) => e.split(":")[0] ?? "").sort((a, b) => a.localeCompare(b));
    expect(kinds).toEqual(lang === "en" ? ["Horizontal", "Vertical"] : ["Horizontal", "Vertikal"]);
    for (const entry of named) expect(entry.endsWith("(2×)"), entry).toBe(true);
    noRawIds(text);
    await closeRefusal(page, lang);
    expect(fingerprint(await readSketch(page))).toBe(before);
    expect(app.errors).toEqual([]);
  });

  test(`the dialog shows text in the interface language only; the engine's own sentence is in the copied text, and no block breaks inside a word (${lang})`, { tag: "@clipboard" }, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await line(page, [-250, -40], [-150, -20]);
    const l = (await readSketch(page)).lines[0]!;
    await chooseConstraint(page, "fix");
    await pickPoint(page, l.p1);
    await pickPoint(page, l.p2);
    await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(2);
    await chooseConstraint(page, "horizontal");
    await pickCurve(page, l.id);
    const text = await refusalText(page);
    // Details are open: neither the label of the engine's line nor a word of its English sentence is on the screen, in either language.
    expect(text).not.toContain("Engine:");
    // The engine's own sentences ("Constraints of the sketch contradict each other, among them: ...", "The sketch cannot be solved ..."); the English text of the dialog itself says "Constraints and dimensions of the sketch contradict each other. Involved, among others:".
    expect(text).not.toMatch(/cannot be solved|was not solved|Constraints of the sketch contradict|among them/);
    // Whatever block is shown wraps at word borders: overflow-wrap break-word, never word-break break-all.
    const wraps = await refusalDialog(page).locator("p").evaluateAll((items) => items.map((el) => ({ mono: el.classList.contains("mono"), wordBreak: getComputedStyle(el).wordBreak, overflowWrap: getComputedStyle(el).overflowWrap })));
    expect(wraps.length).toBeGreaterThan(0);
    for (const block of wraps) expect(block.wordBreak).toBe("normal");
    for (const block of wraps.filter((b) => b.mono)) expect(block.overflowWrap).toBe("break-word");
    // The copy button copies it all: the technical line with the engine's sentence, the code, the version.
    const copy = refusalDialog(page).locator("button[data-copy-state]");
    await copy.click();
    // The label turns to "copied" once the text is on the clipboard; reading before that returns what an earlier test copied.
    await expect(copy).toHaveAttribute("data-copy-state", "copied");
    const copied = await app.readClipboard();
    expect(copied).toContain("Engine: ");
    expect(copied).toContain("HC-SKETCH-CONFLICTING");
    expect(copied).toContain(words[lang].contradicts);
    await closeRefusal(page, lang);
    expect(app.errors).toEqual([]);
  });
}

test("a dimension on the fourth side of a rectangle that equals the width is no dialog: it becomes a reference dimension at once; a script is refused", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.rectangle.add", { corner1: { x: -250, y: -40 }, corner2: { x: -150, y: 40 } });
  const s = await readSketch(page);
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [s.lines[0]!.id], value: "100 mm" });
  const withWidth = await readSketch(page);
  expect(withWidth.dimensions).toHaveLength(1);
  // With the tool: the dimension tool measures the top side (100 mm already by the rectangle), so it is added as a reference dimension.
  await page.keyboard.press("d");
  const [a, b] = lineEnds(withWidth, s.lines[2]!.id);
  const middle = await at(page, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  await click(page, middle);
  await click(page, { x: middle.x, y: middle.y - 60 });
  await expect.poll(async () => (await readSketch(page)).dimensions.length).toBe(2);
  const added = (await readSketch(page)).dimensions.at(-1)!;
  expect(added.driving).toBe(false);
  expect(added.measured).toBeCloseTo(100, 4);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "alreadyFixed");
  await expect(refusalDialog(page)).toHaveCount(0);
  // A script that asks for it as a driving dimension is refused, in words, and the sketch stays as it is.
  const before = fingerprint(await readSketch(page));
  const outcome = await page.evaluate(
    ([id]) =>
      (window as unknown as { __halfcube: { model: { commands: { run(c: string, p: unknown): Promise<{ ok: boolean; error?: { code?: string; message?: string } }> } } } }).__halfcube.model.commands.run("sketch.dimension.add", {
        kind: "distance",
        refs: [id],
        value: "100 mm",
        driving: true,
      }),
    [s.lines[2]!.id] as const,
  );
  expect(outcome.ok).toBe(false);
  expect(outcome.error?.code).toBe("refused");
  expect(fingerprint(await readSketch(page))).toBe(before);
  expect(app.errors).toEqual([]);
});

test("a script that adds a constraint or a dimension the sketch refuses is told which others take part, in the message and in details.explained", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -40], [-150, -40]);
  const l = (await readSketch(page)).lines[0]!;
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [l.p1] });
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [l.p2] });
  const fixes = (await readSketch(page)).constraints.map((c) => c.id).sort();
  expect(fixes).toHaveLength(2);
  const before = fingerprint(await readSketch(page));
  type Answer = { ok: boolean; error?: { code?: string; message?: string; details?: { explained?: string[]; redundant?: string[] } } };
  const ask = (id: string, params: unknown): Promise<Answer> =>
    page.evaluate(
      ([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(c: string, p: unknown): Promise<Answer> } } } }).__halfcube.model.commands.run(c, p),
      [id, params] as const,
    );
  // Both ends of the line are held and it is horizontal and 100 mm long already: each of the two is repeated by the two fixes.
  for (const [id, params] of [
    ["sketch.constraint.add", { kind: "horizontal", refs: [l.id] }],
    ["sketch.dimension.add", { kind: "distance", refs: [l.id], value: "100 mm", driving: true }],
  ] as const) {
    const answer = await ask(id, params);
    expect(answer.ok, id).toBe(false);
    expect(answer.error?.code, id).toBe("refused");
    // The same two constraints the dialog of the mouse path names, as ids a script can use.
    expect([...(answer.error?.details?.explained ?? [])].sort(), id).toEqual(fixes);
    expect(answer.error?.message, id).toContain("Taking part with it:");
    for (const fix of fixes) expect(answer.error?.message, id).toContain(fix);
    expect(fingerprint(await readSketch(page)), id).toBe(before);
  }
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- partly determined: a notice, not an error

for (const lang of LANGS) {
  test(`a text with its anchor and its direction point fixed: the second fix is kept, its symbol shows the notice state, a box under the palette says why, the sketch is solved (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.text.add", { text: "Ab", anchor: { x: -200, y: 0 }, height: "30 mm" });
    const s = await readSketch(page);
    const t = s.texts[0]! as unknown as { anchor: string; direction: string };
    await chooseConstraint(page, "fix");
    await pickPoint(page, t.anchor);
    await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(1);
    // Nothing is partly determined yet: no box.
    await expect(page.getByTestId("sketch-status-partial")).toHaveCount(0);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);
    await pickPoint(page, t.direction);
    const after = await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(2).then(() => readSketch(page));
    const partial = constraintsOf(after).filter((c) => c.state === "partiallyRedundant");
    expect(partial).toHaveLength(1);
    // The sketch is solved and fully defined: the palette says so, and it is no error.
    expect(after.status).toBe("solved");
    expect(after.dof).toBe(0);
    await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full");
    await expect(page.getByTestId("sketch-status-word")).toHaveText(w.full);
    await expect(refusalDialog(page)).toHaveCount(0);
    // The symbol: notice state (a dashed rim, no error corner), and its name says the state in words.
    const sym = symbol(page, partial[0]!.id);
    await expect(sym).toHaveAttribute("data-state", "partial");
    await expect(sym).toHaveAttribute("aria-label", new RegExp(w.partlyState));
    await expect(page.getByTestId("constraint-corner")).toHaveCount(0);
    // The box under the palette: its text names the constraint, says the sketch is still solved and stands in full.
    const box = page.getByTestId("sketch-status-partial");
    await expect(box).toBeVisible();
    await expect(box).toContainText(w.partial);
    await expect(box).toContainText(w.stillSolved);
    const boxBox = (await box.boundingBox())!;
    const paletteBox = (await page.getByTestId("sketch-palette").boundingBox())!;
    expect(boxBox.y).toBeGreaterThanOrEqual(paletteBox.y + paletteBox.height - 1);
    expect(boxBox.x).toBeGreaterThanOrEqual(paletteBox.x - 1);
    expect(boxBox.x + boxBox.width).toBeLessThanOrEqual(paletteBox.x + paletteBox.width + 1);
    // Nothing else moves because the box appears: the toolbar, the palette, its status and its button keep their place and size.
    expectNothingMoved(calm, await snapshot(page, targets), "box under the palette", { all: ["paletteStatus"] });
    // Taking the partly redundant fix away takes the box and the notice with it.
    await page.keyboard.press("Escape");
    await sym.click();
    await page.keyboard.press("Delete");
    await expect(box).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

test("three fixed points of an ellipse: the third fix is partly determined (a notice), the sketch stays solved and fully defined", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.ellipse.add", { center: { x: -200, y: 0 }, majorEnd: { x: -140, y: 0 }, minorRadius: "30 mm" });
  const e = (await readSketch(page)).ellipses[0]!;
  await chooseConstraint(page, "fix");
  await pickPoint(page, e.center);
  await pickPoint(page, e.majorEnd);
  await pickPoint(page, e.minorEnd);
  await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(3);
  const s = await readSketch(page);
  expect(constraintsOf(s).map((c) => c.state)).toEqual(["ok", "ok", "partiallyRedundant"]);
  expect(s.status).toBe("solved");
  expect(s.dof).toBe(0);
  await expect(page.getByTestId("sketch-status-partial")).toContainText("Partly determined already:");
  await expect(page.getByTestId("sketch-status-partial")).toContainText("Ellipse 1");
  expect(app.errors).toEqual([]);
});

test("an ellipse with three fixed points: pulling on each of them or on the curve is no contradiction, nothing moves, no dialog, the hint says it cannot move", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.ellipse.add", { center: { x: -200, y: 0 }, majorEnd: { x: -140, y: 0 }, minorRadius: "30 mm" });
  const e = (await readSketch(page)).ellipses[0]!;
  await chooseConstraint(page, "fix");
  await pickPoint(page, e.center);
  await pickPoint(page, e.majorEnd);
  await pickPoint(page, e.minorEnd);
  await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(3);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const before = fingerprint(await readSketch(page));
  const pulls: { name: string; at: [number, number] }[] = [
    { name: "major end", at: place(await readSketch(page), e.majorEnd) },
    { name: "minor end", at: place(await readSketch(page), e.minorEnd) },
    { name: "centre", at: place(await readSketch(page), e.center) },
    // A place on the curve itself (parameter 1 rad: a = 60, b = 30 around the centre).
    { name: "curve", at: [-200 + 60 * Math.cos(1), 30 * Math.sin(1)] },
  ];
  for (const pull of pulls) {
    const start = await at(page, pull.at[0], pull.at[1]);
    await page.mouse.move(start.x, start.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y - 30, { steps: 8 });
    // While the pointer is down the sketch says the shape cannot be moved; it never says anything is wrong.
    await expect.poll(async () => (await sessionState(page)).dragBlocked, { message: `pulling on the ${pull.name}` }).toBe(true);
    await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "dragBlocked");
    await page.mouse.up();
    await expect(refusalDialog(page)).toHaveCount(0);
    const s = await readSketch(page);
    expect(fingerprint(s), `after pulling on the ${pull.name}`).toBe(before);
    expect(s.status).toBe("solved");
    expect(s.dof).toBe(0);
    expect(constraintsOf(s).every((c) => c.state !== "conflicting"), `no conflict after pulling on the ${pull.name}`).toBe(true);
  }
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the full circle of two arcs

test("a full circle made of two arcs: the number of degrees of freedom is never below 0, and the palette says fully defined when it is", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -150, y: 0 }, end: { x: -250, y: 0 } });
  const first = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.arc.add", { center: { snap: first.center }, start: { snap: first.end }, end: { snap: first.start } });
  const dofs: number[] = [];
  const note = async (): Promise<number> => {
    const s = await readSketch(page);
    dofs.push(s.dof);
    return s.dof;
  };
  // Two arcs on one circle with shared ends: the centre (2), the radius (1) and the two ends (2) are free.
  expect(await note()).toBe(5);
  await chooseConstraint(page, "fix");
  await pickPoint(page, first.center);
  await expect.poll(async () => (await readSketch(page)).dof).toBe(3);
  await note();
  // The start point fixes the radius as well: the radius and the start angle are gone, only the angle of the other end is left.
  await pickPoint(page, first.start);
  await expect.poll(async () => (await readSketch(page)).dof).toBe(1);
  expect(await note()).toBe(1);
  await pickPoint(page, first.end);
  // All three points are held: nothing is free, the sketch is fully defined, and the count stops at 0, it never goes to -1.
  await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full");
  await expect(page.getByTestId("sketch-status-word")).toHaveText("Fully defined");
  expect(await note()).toBe(0);
  expect(Math.min(...dofs)).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId("sketch-status")).not.toContainText("-1");
  expect(app.errors).toEqual([]);
});

test("a full circle made of two arcs, determined by its centre, its radius and its two ends on the axis: dof 0, one less gives dof 1", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -150, y: 0 }, end: { x: -250, y: 0 } });
  const first = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.arc.add", { center: { snap: first.center }, start: { snap: first.end }, end: { snap: first.start } });
  const arcs = (await readSketch(page)).arcs;
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [first.center] });
  await command(page, "sketch.dimension.add", { kind: "radius", refs: [arcs[0]!.id], value: "50 mm" });
  const afterRadius = await readSketch(page);
  expect(afterRadius.dof).toBe(2);
  await command(page, "sketch.constraint.add", { kind: "pointOnCurve", refs: [first.start, "@axisU"] });
  const oneLess = await readSketch(page);
  expect(oneLess.dof).toBe(1);
  expect(oneLess.status).toBe("solved");
  await command(page, "sketch.constraint.add", { kind: "pointOnCurve", refs: [first.end, "@axisU"] });
  const full = await readSketch(page);
  expect(full.dof).toBe(0);
  await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full");
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- a dimension that contradicts

for (const lang of LANGS) {
  test(`a typed dimension that contradicts the sketch: the dialog with its two answers is as before; Cancel keeps the sketch, the reference dimension is made (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    // The rectangle with its width fixed at 100 mm: the diagonal can not be 60 mm.
    await command(page, "sketch.rectangle.add", { corner1: { x: -250, y: -40 }, corner2: { x: -150, y: 40 } });
    const s = await readSketch(page);
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [s.lines[0]!.id], value: "100 mm" });
    const withWidth = await readSketch(page);
    const cornerAt = (x: number, y: number) => withWidth.points.find((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)!;
    const a = cornerAt(-250, -40);
    const c = cornerAt(-150, 40);
    await page.keyboard.press("d");
    await click(page, await at(page, a.x, a.y));
    await click(page, await at(page, c.x, c.y));
    await click(page, await at(page, -200, 0));
    const input = page.getByTestId("dim-input");
    await expect(input).toBeVisible();
    await input.fill("60");
    await input.press("Enter");
    const dialog = refusalDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(w.dimensionTitle);
    await expect(dialog).toContainText("HC-SKETCH-");
    await expect(page.getByRole("button", { name: w.reference })).toBeVisible();
    await expect(page.getByRole("button", { name: w.cancel })).toBeVisible();
    noRawIds(await dialog.innerText());
    // The diagonal was placed with its measured value, not with the typed one; that is the state while the dialog is up, and Cancel leaves it.
    const placed = await readSketch(page);
    expect(placed.dimensions).toHaveLength(2);
    const diagonal = placed.dimensions.at(-1)!;
    expect(diagonal.value.value).toBeGreaterThan(100);
    expect(diagonal.driving).toBe(true);
    await page.getByRole("button", { name: w.cancel }).click();
    await expect(dialog).toHaveCount(0);
    expect(fingerprint(await readSketch(page))).toBe(fingerprint(placed));
    // The same value again, answered with the reference dimension: the measured value is shown in brackets and determines nothing.
    await page.getByTestId(`dim-${diagonal.id}`).dblclick();
    await page.getByTestId("dim-input").fill("60");
    await page.getByTestId("dim-input").press("Enter");
    await expect(dialog).toBeVisible();
    await page.getByRole("button", { name: w.reference }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await readSketch(page)).dimensions.filter((d) => !d.driving).length).toBe(1);
    const reference = (await readSketch(page)).dimensions.find((d) => !d.driving)!;
    expect(reference.id).toBe(diagonal.id);
    await expect(page.getByTestId(`dim-${reference.id}`)).toHaveAttribute("data-reference", "true");
    expect(app.errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------- 89.7 degrees is not a right angle

/** Two lines from one corner point, 100 mm and 100 mm, at about a right angle. */
async function corner(page: Page): Promise<{ a: string; b: string }> {
  await line(page, [-250, -40], [-150, -40]);
  const s = await readSketch(page);
  await line(page, { snap: s.lines[0]!.p1 }, [-250, 60]);
  const t = await readSketch(page);
  return { a: t.lines[0]!.id, b: t.lines[1]!.id };
}

const runCommand = (page: Page, id: string, params: unknown) =>
  page.evaluate(
    ([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(c: string, p: unknown): Promise<{ ok: boolean; error?: { code?: string; message?: string } }> } } } }).__halfcube.model.commands.run(c, p),
    [id, params] as const,
  );

function angleDegrees(s: Sk, a: string, b: string): number {
  const [a1, a2] = lineEnds(s, a);
  const [b1, b2] = lineEnds(s, b);
  // The lines start at one corner point: the angle between their directions away from it.
  const corner = a1[0] === b1[0] && a1[1] === b1[1] ? a1 : a2;
  const da = a1 === corner ? [a2[0] - a1[0], a2[1] - a1[1]] : [a1[0] - a2[0], a1[1] - a2[1]];
  const db = b1 === corner ? [b2[0] - b1[0], b2[1] - b1[1]] : [b1[0] - b2[0], b1[1] - b2[1]];
  return (Math.acos((da[0]! * db[0]! + da[1]! * db[1]!) / (Math.hypot(...(da as [number, number])) * Math.hypot(...(db as [number, number])))) * 180) / Math.PI;
}

test("two lines at a driving angle of 89.7 degrees, then Perpendicular: the sketch is never passed off as solved with a wrong angle, the constraint is refused and names the angle", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { a, b } = await corner(page);
  const set = await runCommand(page, "sketch.dimension.add", { kind: "angle", refs: [a, b], value: "89.7 deg" });
  expect(set.ok).toBe(true);
  const dimmed = await readSketch(page);
  // The dimension holds 89.7 degrees: the lines are 0.3 degrees off a right angle (which side of 90 depends on the sector the dimension measures).
  const angle = dimmed.dimensions.find((d) => d.kind === "angle")!;
  expect(angle.value.value).toBeCloseTo(89.7, 6);
  expect(Math.abs(angleDegrees(dimmed, a, b) - 90)).toBeCloseTo(0.3, 3);
  const before = fingerprint(dimmed);
  await chooseConstraint(page, "perpendicular");
  await pickCurve(page, a);
  await pickCurve(page, b);
  const text = await refusalText(page);
  expect(text).toContain("HC-SKETCH-CONFLICTING");
  // The angle is named in the words of the sketch (value included), and the constraint is not kept.
  expect(listAfter(text, "Contradicts:").join(" ")).toContain("89.7°");
  noRawIds(text);
  await closeRefusal(page, "en");
  const after = await readSketch(page);
  expect(fingerprint(after)).toBe(before);
  expect(Math.abs(angleDegrees(after, a, b) - 90)).toBeCloseTo(0.3, 3);
  expect(constraintsOf(after).filter((c) => c.kind === "perpendicular")).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("Perpendicular first, then a driving angle of 89.7 degrees: the angle is refused, the lines stay at 90 degrees", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { a, b } = await corner(page);
  await command(page, "sketch.constraint.add", { kind: "perpendicular", refs: [a, b] });
  const before = await readSketch(page);
  expect(angleDegrees(before, a, b)).toBeCloseTo(90, 4);
  const refused = await runCommand(page, "sketch.dimension.add", { kind: "angle", refs: [a, b], value: "89.7 deg" });
  expect(refused.ok).toBe(false);
  expect(refused.error?.code).toBe("refused");
  const after = await readSketch(page);
  expect(fingerprint(after)).toBe(fingerprint(before));
  expect(angleDegrees(after, a, b)).toBeCloseTo(90, 4);
  expect(app.errors).toEqual([]);
});

test("Parallel and a driving angle of 10 degrees between the same two lines: refused; the lines stay parallel", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await line(page, [-250, -60], [-150, -60]);
  await line(page, [-250, 20], [-150, 20]);
  const s = await readSketch(page);
  const [a, b] = [s.lines[0]!.id, s.lines[1]!.id];
  await command(page, "sketch.constraint.add", { kind: "parallel", refs: [a, b] });
  const refused = await runCommand(page, "sketch.dimension.add", { kind: "angle", refs: [a, b], value: "10 deg" });
  expect(refused.ok).toBe(false);
  const after = await readSketch(page);
  const da = [lineEnds(after, a)[1][0] - lineEnds(after, a)[0][0], lineEnds(after, a)[1][1] - lineEnds(after, a)[0][1]];
  const db = [lineEnds(after, b)[1][0] - lineEnds(after, b)[0][0], lineEnds(after, b)[1][1] - lineEnds(after, b)[0][1]];
  expect(Math.abs(da[0]! * db[1]! - da[1]! * db[0]!) / (Math.hypot(da[0]!, da[1]!) * Math.hypot(db[0]!, db[1]!))).toBeLessThan(1e-6);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- pulling with Perpendicular or Parallel

test("pulling the free end of a line that is perpendicular to another keeps the right angle at every step; the side of the pull is reported, not judged", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { a, b } = await corner(page);
  await command(page, "sketch.constraint.add", { kind: "perpendicular", refs: [a, b] });
  // The first line is held at both ends, so the second one can only swing about the corner and change its length.
  const held = await readSketch(page);
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [held.lines[0]!.p1] });
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [held.lines[0]!.p2] });
  const free = held.lines[1]!.p2;
  const start = place(await readSketch(page), free);
  const sides: string[] = [];
  const pointer = await at(page, start[0], start[1]);
  await page.mouse.move(pointer.x, pointer.y, { steps: 3 });
  await page.mouse.down();
  // Pull to the right of the corner, then to the left, then back: the line must stay square to the first one all the time.
  for (const [dx, dy] of [[60, 0], [120, 10], [30, 20], [-60, 0], [-120, 10], [-30, 20], [0, -20]] as const) {
    await page.mouse.move(pointer.x + dx, pointer.y + dy, { steps: 6 });
    const s = await readSketch(page);
    expect(angleDegrees(s, a, b), `right angle with the pointer at (${dx}, ${dy})`).toBeCloseTo(90, 3);
    expect(s.status).toBe("solved");
    sides.push(place(s, free)[0] > place(s, held.lines[0]!.p1)[0] ? "right" : "left");
  }
  await page.mouse.up();
  await expect(refusalDialog(page)).toHaveCount(0);
  // The observation for the owner: on which side of the first line the end was while the pointer was on the left and on the right.
  test.info().annotations.push({ type: "observation", description: `side of the free end while pulling right/left: ${sides.join(", ")}` });
  const final = await readSketch(page);
  expect(angleDegrees(final, a, b)).toBeCloseTo(90, 3);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- the column under the palette

/** The window sizes of the layout test: a common laptop, one lower, and the smallest the program supports. */
const WINDOW_SIZES = [
  [1280, 800],
  [1280, 720],
  [960, 600],
] as const;

/**
 * Hit-tests the four corners (a little inside) and the centre of the element, each after scrolling the column of the sketch palette just until that point is inside its
 * visible part: each must hit the element itself or something inside it, so nothing covers it (the timeline, the navigation bar, the cut of the scroll area) and nothing
 * of it lies outside the window. Point by point, because an element can be higher than the column: in the smallest window the list of what is missing (308 px) does not
 * fit the column (190 px) at any scroll position, but all of it can be scrolled to. Returns the points that fail.
 */
async function coveredPoints(page: Page, testId: string): Promise<string[]> {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid='${id}']`);
    const scroll = document.querySelector("[data-testid='sketch-column-scroll']");
    if (!el || !scroll) return [`${id}: not there`];
    const INSET = 6;
    const size = el.getBoundingClientRect();
    const spots: [number, number][] = [[INSET, INSET], [size.width - INSET, INSET], [INSET, size.height - INSET], [size.width - INSET, size.height - INSET], [size.width / 2, size.height / 2]];
    return spots.flatMap(([dx, dy]) => {
      const s = scroll.getBoundingClientRect();
      // The point with its inset: at a corner that is the edge of the element, so the whole edge comes into sight.
      const spot = el.getBoundingClientRect().y + dy;
      if (spot - INSET < s.top) scroll.scrollTop -= s.top - (spot - INSET);
      else if (spot + INSET > s.bottom) scroll.scrollTop += spot + INSET - s.bottom;
      const b = el.getBoundingClientRect();
      const [x, y] = [b.x + dx, b.y + dy];
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return [`${id}: (${Math.round(x)}, ${Math.round(y)}) lies outside the window`];
      const hit = document.elementFromPoint(x, y);
      // The slim scroll bar lies over the right edge of the column (it takes no room), so a hit on it is a hit on the element under it.
      return hit && (el.contains(hit) || hit.closest("[data-scroll-thumb]") !== null) ? [] : [`${id}: (${Math.round(x)}, ${Math.round(y)}) is covered by ${hit ? `${hit.tagName.toLowerCase()}[${hit.getAttribute("data-testid") ?? hit.className.toString().slice(0, 30)}]` : "nothing"}`];
    });
  }, testId);
}

/** The same snapshot with every number rounded to a hundredth of a pixel: a column scrolled by a fraction of a pixel reads back with noise in the seventh decimal. */
const tidy = (shot: LayoutSnapshot): LayoutSnapshot => ({
  ...shot,
  boxes: Object.fromEntries(Object.entries(shot.boxes).map(([name, b]) => [name, { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 }])),
});

/** The column's place against the timeline and the navigation bar (the bar only counts where it meets the column sideways). */
async function columnClearances(page: Page): Promise<{ aboveTimeline: number; aboveNavBar: number | null; top: number; inside: boolean }> {
  return page.evaluate(() => {
    const rect = (id: string) => document.querySelector(`[data-testid='${id}']`)!.getBoundingClientRect();
    const column = rect("sketch-column");
    const nav = rect("navbar");
    const timeline = rect("timeline");
    const meets = nav.right > column.left && nav.left < column.right;
    return { aboveTimeline: timeline.top - column.bottom, aboveNavBar: meets ? nav.top - column.bottom : null, top: column.top, inside: column.left >= 0 && column.right <= innerWidth };
  });
}

for (const [width, height] of WINDOW_SIZES) {
  test(`the column under the palette (palette, "what is still missing", "partly determined" box) stays inside the view, above the timeline and the navigation bar, and the box moves nothing, in a ${width} x ${height} window (hit tests)`, async ({ app }) => {
    const page = await openSketch(app, "lang=en");
    await page.setViewportSize({ width, height });
    await command(page, "sketch.ellipse.add", { center: { x: -200, y: 0 }, majorEnd: { x: -140, y: 0 }, minorRadius: "30 mm" });
    const e = (await readSketch(page)).ellipses[0]!;
    const column = page.getByTestId("sketch-column");
    const palette = page.getByTestId("sketch-palette");
    const parts = ["sketch-palette-name", "sketch-status", "show-constraints", "show-dimensions", "show-profile", "show-points", "show-helpers", "show-projected", "line-type-section", "finish-sketch-palette"];

    // The palette alone: everything of it can be reached, and the column keeps clear of the timeline and the bar.
    const settledAlone = await snapshot(page, { column, palette });
    const alone = await columnClearances(page);
    expect(alone.aboveTimeline, "the column ends above the timeline").toBeGreaterThanOrEqual(0);
    expect(alone.aboveNavBar ?? 0, "the column ends above the navigation bar where the bar meets it").toBeGreaterThanOrEqual(0);
    expect(alone.inside).toBe(true);
    for (const part of parts) expect(await coveredPoints(page, part), `${part} of the palette`).toEqual([]);

    // "What is still missing" open, then the box appears (three fixes on an ellipse repeat a part of what is fixed already): neither moves the palette, and the list
    // stays where it is when the box comes (the box is last in the column).
    await page.getByTestId("missing-chip").click();
    await expect(page.getByTestId("sketch-missing")).toBeVisible();
    const list = page.getByTestId("sketch-missing");
    expect(await coveredPoints(page, "sketch-missing"), "the open list").toEqual([]);
    const withList = await snapshot(page, { column, palette, finish: page.getByTestId("finish-sketch-palette"), list });
    expectNothingMoved(tidy(settledAlone), tidy({ ...withList, boxes: { column: withList.boxes.column!, palette: withList.boxes.palette! } }), "the palette when the list opens");
    await chooseConstraint(page, "fix");
    await pickPoint(page, e.center);
    await pickPoint(page, e.majorEnd);
    await pickPoint(page, e.minorEnd);
    await expect.poll(async () => constraintsOf(await readSketch(page)).length).toBe(3);
    const box = page.getByTestId("sketch-status-partial");
    await expect(box).toBeVisible();
    const withBox = await snapshot(page, { column, palette, finish: page.getByTestId("finish-sketch-palette"), list });
    expectNothingMoved(tidy(withList), tidy(withBox), "palette, button and list when the box appears", { height: ["list"] });
    expect(tidy(withBox).boxes.list!.y).toBe(tidy(withList).boxes.list!.y);

    // Everything reachable with the list open and the box there, and the column is still clear of the timeline and the bar.
    const full = await columnClearances(page);
    expect(full.aboveTimeline).toBeGreaterThanOrEqual(0);
    expect(full.aboveNavBar ?? 0).toBeGreaterThanOrEqual(0);
    for (const part of [...parts, "sketch-missing", "sketch-status-partial"]) expect(await coveredPoints(page, part), `${part} with the list open and the box`).toEqual([]);
    // The scrolled column does not cut anything: at the end of the scroll the box ends inside the column, and the content is exactly what the scroll covers.
    const reach = await page.evaluate(() => {
      const scroll = document.querySelector<HTMLElement>("[data-testid='sketch-column-scroll']")!;
      scroll.scrollTop = scroll.scrollHeight;
      const s = scroll.getBoundingClientRect();
      const last = document.querySelector("[data-testid='sketch-status-partial']")!.getBoundingClientRect();
      return { slack: s.bottom - last.bottom, scrolls: scroll.scrollHeight > scroll.clientHeight };
    });
    expect(reach.slack, "the end of the box lies inside the column at the end of the scroll").toBeGreaterThanOrEqual(-0.5);
    // A column that does not fit scrolls with the overlay bar (no gutter: the palette keeps the full column width).
    expect((await palette.boundingBox())!.width).toBe(236);
    if (!reach.scrolls) expect((await columnClearances(page)).top).toBeGreaterThan(0);
    expect(app.errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------- driving or reference

const modeButton = (page: Page) => page.getByTestId("sketch-dimension-mode-button");
const dimLabel = (page: Page, id: string) => page.getByTestId(`dim-${id}`);

for (const lang of LANGS) {
  test(`a selected dimension is switched to a reference dimension and back with the card under the hint line: the value stays, the number is in brackets, one undo step each way (${lang})`, async ({ app }) => {
    const names = lang === "de" ? { asReference: "Als Referenzmaß", asDriving: "Als treibendes Maß" } : { asReference: "As reference dimension", asDriving: "As driving dimension" };
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.line.add", { start: { x: -200, y: 0 }, end: { x: -160, y: 0 } });
    const line = (await readSketch(page)).lines[0]!.id;
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [line], value: "40 mm" });
    const dim = (await readSketch(page)).dimensions[0]!;
    expect(dim.driving).toBe(true);

    // Nothing selected: no card. The dimension selected: the card offers the reference dimension.
    await expect(page.getByTestId("sketch-dimension-mode")).toHaveCount(0);
    await selectIds(page, [dim.id]);
    await expect(modeButton(page)).toBeVisible();
    await expect(modeButton(page)).toContainText(names.asReference);
    await expect(dimLabel(page, dim.id)).not.toHaveAttribute("data-reference", /.*/);
    const driving = fingerprint(await readSketch(page));
    const endsBefore = lineEnds(await readSketch(page), line);

    await modeButton(page).click();
    await expect.poll(async () => (await readSketch(page)).dimensions[0]!.driving).toBe(false);
    const reference = (await readSketch(page)).dimensions[0]!;
    // The value stays (it is what the dimension measures), the line did not move, the id and the number are the same.
    expect(reference.id).toBe(dim.id);
    expect(reference.number).toBe(dim.number);
    expect(reference.value.value).toBeCloseTo(40, 6);
    expect(reference.measured ?? 40).toBeCloseTo(40, 6);
    expect(lineEnds(await readSketch(page), line)).toEqual(endsBefore);
    // The rendering changes: brackets and the muted colour class; the card now offers the way back and the selection stays.
    await expect(dimLabel(page, dim.id)).toHaveAttribute("data-reference", "true");
    await expect(dimLabel(page, dim.id)).toHaveText(/^\(.*40.*\)$/);
    await expect(dimLabel(page, dim.id)).toHaveClass(/text-muted/);
    await expect(modeButton(page)).toContainText(names.asDriving);
    expect((await sessionState(page)).selection).toEqual([dim.id]);

    // One undo step brings the driving dimension back, with nothing else changed (undoRestores undoes once and compares the whole sketch).
    await undoRestores(page, driving);
    await expect(dimLabel(page, dim.id)).not.toHaveAttribute("data-reference", /.*/);
    await expect(dimLabel(page, dim.id)).not.toHaveText(/\(/);

    // And the other way round: reference first, then driving again, the value it measured is the value it drives with.
    await modeButton(page).click();
    await expect.poll(async () => (await readSketch(page)).dimensions[0]!.driving).toBe(false);
    await modeButton(page).click();
    await expect.poll(async () => (await readSketch(page)).dimensions[0]!.driving).toBe(true);
    const again = (await readSketch(page)).dimensions[0]!;
    expect(again.value.value).toBeCloseTo(40, 6);
    await expect(refusalDialog(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

for (const lang of LANGS) {
  test(`a reference dimension that cannot become a driving one (the sketch is determined there already) opens the message, offers no reference dimension, and changes nothing (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await command(page, "sketch.rectangle.add", { corner1: { x: -250, y: -40 }, corner2: { x: -150, y: 40 } });
    const s = await readSketch(page);
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [s.lines[0]!.id], value: "100 mm" });
    // The opposite side is 100 mm by the rectangle itself: its dimension is a reference dimension.
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [s.lines[2]!.id], value: null, driving: false });
    const reference = (await readSketch(page)).dimensions.find((d) => !d.driving)!;
    await selectIds(page, [reference.id]);
    await expect(modeButton(page)).toContainText(lang === "de" ? "Als treibendes Maß" : "As driving dimension");
    const before = fingerprint(await readSketch(page));

    await modeButton(page).click();
    const dialog = refusalDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(lang === "de" ? "nicht als treibendes Maß übernommen" : "not applied as a driving dimension");
    // It is a reference dimension already: no "add as reference dimension" button, only the close button.
    await expect(page.getByRole("button", { name: words[lang].reference })).toHaveCount(0);
    await closeRefusal(page, lang);

    // Nothing changed: same sketch, still a reference dimension in brackets, no step left behind.
    expect(fingerprint(await readSketch(page))).toBe(before);
    await expect(dimLabel(page, reference.id)).toHaveAttribute("data-reference", "true");
    expect(app.errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------- a kept constraint that is fixed already

// Two lines from a shared corner, drawn at about 3 and 93 degrees. Horizontal, Vertical and Perpendicular come in ONE edit (one solve at the drawn
// geometry, where the perpendicular has a row of its own): at the solution the lines lie along the axes and the perpendicular repeats the other two.
// The sketch stays solved and keeps it; the mouse tools solve after every single constraint, where the geometry is exact already and the engine refuses
// it as redundant (the dialog above), so this edit goes through the session the way the tools hand an edit to it (the session's own `run`).
for (const lang of LANGS) {
  test(`a perpendicular next to a horizontal and a vertical on slightly skewed lines is kept: a calm note names the two that fix it, a click selects one, the next action takes it away (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    await line(page, [-250, -40], [-230, -39]);
    const first = await readSketch(page);
    await line(page, { snap: first.lines[0]!.p2 }, [-230.5, -29]);
    const s = await readSketch(page);
    const [a, b] = [s.lines[0]!.id, s.lines[1]!.id];
    await expect(page.getByTestId("sketch-status-explained")).toHaveCount(0);
    const targets = neighbours(page);
    const calm = await snapshot(page, targets);

    const outcome = await page.evaluate(
      async ([x, y]) => {
        const hooks = (window as unknown as { __halfcube: { editor: { changeConstraints(c: unknown): Promise<unknown> }; session: { run(a: unknown, f: () => Promise<unknown>): Promise<{ ok: boolean; explained?: string[] }> } } }).__halfcube;
        return hooks.session.run({ kind: "constraint" }, () =>
          hooks.editor.changeConstraints({
            remove: [],
            add: [
              { kind: "horizontal", refs: [x] },
              { kind: "vertical", refs: [y] },
              { kind: "perpendicular", refs: [x, y] },
            ],
            explain: 2,
          }),
        );
      },
      [a, b] as const,
    );
    expect(outcome.ok).toBe(true);
    const after = await readSketch(page);
    expect(after.status).toBe("solved");
    expect(constraintsOf(after).map((c) => c.kind)).toEqual(["horizontal", "vertical", "perpendicular"]);
    await expect(refusalDialog(page)).toHaveCount(0);
    const [h, v] = constraintsOf(after);
    expect(outcome.explained?.slice().sort()).toEqual([h!.id, v!.id].sort());

    // The note under the palette: the lead, one button per constraint that fixes it, and that the sketch is still solved.
    const note = page.getByTestId("sketch-status-explained");
    await expect(note).toBeVisible();
    await expect(note).toContainText(w.already);
    await expect(note).toContainText(w.stillSolved);
    const entries = note.getByTestId("explained-entry");
    await expect(entries).toHaveCount(2);
    const ids = (await entries.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.ids ?? ""))).sort();
    expect(ids).toEqual([h!.id, v!.id].sort());
    noRawIds(await note.innerText());
    // Nothing else moves because the note appears.
    expectNothingMoved(calm, await snapshot(page, targets), "note under the palette", { all: ["paletteStatus"] });

    // A click on a name selects what it names, and the note stays for the next look.
    await entries.first().click();
    const clicked = (await entries.first().getAttribute("data-ids"))!;
    await expect.poll(async () => (await sessionState(page)).selection).toEqual([clicked]);
    await expect(note).toBeVisible();

    // The next action takes it away: a key, here the choice of a tool.
    await page.keyboard.press("Escape");
    await expect(note).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}
