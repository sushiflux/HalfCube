// Counts that follow a formula, typed the way a user types them (real program, native engine): the parameter dialog makes a plain number with the
// third choice beside length and angle and an if-then rule next to it; the count fields of the pattern tool, of editing a pattern, of the polygon and
// of the body pattern's dialog take that rule; changing the parameter in its table changes the copies. A wrong rule is named while it is typed, in
// the words of the language. The row for a new parameter fits at the narrowest window, in German and English.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNothingMoved, expectNotTruncated, settleMotion, snapshot } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";
import { at, chooseTool, clickAt, command, openSketch, readView, selectIds } from "../support/sketch-drive.ts";
import { chooseModify } from "../support/sketch-modify.ts";

const RULE = "if(Width >= 200 mm; 4; 2)";
const field = (page: Page, id: string) => page.getByTestId(`typed-${id}`);
const alert = (page: Page) => page.locator("#typed-error");

interface Stored {
  parameters: { id: string; name: string; expression?: string; value: { value: number; unit: string } }[];
  timeline: Record<string, unknown>[];
}
const stored = (page: Page): Promise<Stored> =>
  page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as { __halfcube: { model: { document: { getSnapshot(): unknown } } } }).__halfcube.model.document.getSnapshot())) as Stored);

async function openParameters(page: Page): Promise<void> {
  await command(page, "parameters.open", {});
  await expect(page.getByTestId("parameters-dialog")).toBeVisible();
  await settleMotion(page);
}
async function closeParameters(page: Page): Promise<void> {
  await page.getByTestId("param-close").click();
  await expect(page.getByTestId("parameters-dialog")).toHaveCount(0);
}
/** Adds a parameter in the dialog, key by key; `number`: with the third choice. */
async function addTyped(page: Page, name: string, text: string, number = false): Promise<void> {
  await page.getByTestId("param-add").click();
  await page.getByTestId("param-new-name").click();
  await page.keyboard.type(name);
  if (number) await page.getByTestId("param-new-number").click();
  await page.getByTestId("param-new-expression").click();
  await page.keyboard.type(text);
  await page.getByTestId("param-create").click();
  await expect(page.getByTestId("param-new")).toHaveCount(0);
}
/** Types another value for a parameter in its row of the dialog. */
async function retype(page: Page, name: string, text: string): Promise<void> {
  const id = (await stored(page)).parameters.find((p) => p.name === name)!.id;
  await openParameters(page);
  const cell = page.getByTestId(`param-expression-${id}`);
  await cell.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("param-message")).not.toHaveAttribute("data-kind", "error");
  await closeParameters(page);
}

/** A sketch with a circle of 6 mm and the parameter Width = 100 mm. */
async function start(app: AppUnderTest, lang: Lang): Promise<{ page: Page; circle: string }> {
  const page = await openSketch(app, `lang=${lang}`);
  await command(page, "parameter.add", { name: "Width", value: "100 mm" });
  await command(page, "sketch.circle.add", { center: { x: -60, y: 25 }, diameter: "6 mm" });
  return { page, circle: (await readView(page)).circles[0]!.id };
}
/** Replaces what a count field holds by typing: "=" opens the chosen field of the shape that follows the pointer, Tab goes on to the next one. */
async function typeInto(page: Page, id: string, text: string): Promise<void> {
  const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
  if (!((await focused()) ?? "").startsWith("typed-")) await page.keyboard.press("=");
  await expect.poll(focused).toMatch(/^typed-/);
  for (let k = 0; k < 4 && (await focused()) !== `typed-${id}`; k += 1) {
    await page.keyboard.press("Tab");
    await page.waitForTimeout(50);
  }
  await expect(field(page, id)).toBeFocused();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
  await expect(field(page, id)).toHaveValue(text);
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const lang of ["de", "en"] as const) {
  test(`parameter dialog: a plain number beside a length, and a rule that gives a number, typed; the row fits the narrowest window (${lang})`, async ({ app }, info) => {
    const page = await openSketch(app, `lang=${lang}`);
    await page.setViewportSize({ width: NARROWEST_WIDTH, height: 700 });
    await openParameters(page);
    await page.getByTestId("param-add").click();
    const choices = { length: page.getByTestId("param-new-length"), angle: page.getByTestId("param-new-angle"), number: page.getByTestId("param-new-number") };
    await expect(choices.number).toHaveText(lang === "de" ? "Zahl" : "No.");
    for (const [name, choice] of Object.entries(choices)) await expectNotTruncated(choice, `the choice ${name}`);
    const targets = { ...choices, name: page.getByTestId("param-new-name"), value: page.getByTestId("param-new-expression"), create: page.getByTestId("param-create") };
    await settleMotion(page);
    const before = await snapshot(page, targets);
    const boxes = await Promise.all([choices.length, choices.angle, choices.number, targets.create].map((l) => l.boundingBox()));
    for (let i = 1; i < boxes.length; i += 1) expect(boxes[i]!.x, "side by side, none on the next").toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width - 1);
    const dialog = (await page.getByTestId("parameters-dialog").boundingBox())!;
    expect(dialog.x).toBeGreaterThanOrEqual(0);
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(NARROWEST_WIDTH);
    await expectNoHorizontalOverflow(page, "the parameter dialog");
    await page.getByTestId("param-new-name").click();
    await page.keyboard.type("Columns");
    await choices.number.click();
    await targets.value.click();
    await page.keyboard.type("3");
    expectNothingMoved(before, await snapshot(page, targets), "choosing the number");
    await page.screenshot({ path: info.outputPath(`parameter-number-${lang}.png`) });
    await targets.create.click();
    await expect(page.getByTestId("param-new")).toHaveCount(0);
    await addTyped(page, "Width", "250 mm");
    await addTyped(page, "Shelves", RULE);
    await page.getByTestId("param-add").click();
    await page.getByTestId("param-new-name").click();
    await page.keyboard.type("Wrong");
    await page.getByTestId("param-new-expression").click();
    await page.keyboard.type("wenn(Width >= 200 mm; 4; 2)");
    await expect(page.getByTestId("param-message-text")).toContainText(lang === "de" ? "Schreib „if“ statt „wenn“" : "Write “if” instead of “wenn”");
    await page.screenshot({ path: info.outputPath(`parameter-wrong-word-${lang}.png`) });
    await page.getByTestId("param-cancel-new").click();
    await closeParameters(page);
    expect((await stored(page)).parameters.map((p) => [p.name, p.value.value, p.value.unit])).toEqual([["Columns", 3, "number"], ["Width", 250, "mm"], ["Shelves", 4, "number"]]);
  });

  test(`a pattern of a sketch: the rule typed into the count, and the copies follow the parameter (${lang})`, async ({ app }, info) => {
    const { page, circle } = await start(app, lang);
    await selectIds(page, [circle]);
    await chooseTool(page, "patternRect");
    const p = await at(page, -20, 26);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await expect(field(page, "count")).toBeVisible();
    await typeInto(page, "count", "if(Width >= 200 mm; 2,5; 2)".replace(",", lang === "de" ? "," : "."));
    await expect(alert(page)).toHaveCount(0); // the branch that does not count is not complained about
    await typeInto(page, "count", "if(Width < 200 mm; 1.5; 2)".replace(".", lang === "de" ? "," : "."));
    await expect(alert(page)).toContainText(lang === "de" ? "Eine Anzahl muss eine ganze Zahl sein" : "A count must be a whole number");
    await page.screenshot({ path: info.outputPath(`pattern-wrong-${lang}.png`) });
    await typeInto(page, "count", RULE);
    await expect(alert(page)).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`pattern-rule-${lang}.png`) });
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).circles.length).toBe(2);
    await retype(page, "Width", "300 mm");
    await expect.poll(async () => (await readView(page)).circles.length).toBe(4);

    // The rule stands in the field when the pattern is opened again, and another one is taken: one place is a count like any other.
    await selectIds(page, [circle]);
    await chooseModify(page, "patternEdit");
    await expect(field(page, "count")).toHaveValue(RULE);
    await typeInto(page, "count", "if(Width >= 200 mm; 1; 3)");
    await expect(alert(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).circles.length).toBe(1);
    await page.keyboard.press("Escape");
    await retype(page, "Width", "100 mm");
    await expect.poll(async () => (await readView(page)).circles.length).toBe(3);
  });
}

for (const lang of ["de", "en"] as const)
  test(`the hint line says how a formula begins, and no letter over a waiting field is lost without a word (${lang})`, async ({ app }, info) => {
    const { page, circle } = await start(app, lang);
    const de = lang === "de";
    const hint = page.getByTestId("sketch-prompt");
    const how = de ? "Eine Formel beginnt mit =." : "A formula starts with =.";
    await page.setViewportSize({ width: NARROWEST_WIDTH, height: 600 });
    await chooseTool(page, "polygonInner");
    await expect(hint).not.toContainText(how);
    await clickAt(page, [-30, 10]);
    const p = await at(page, -8, 18);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await expect(field(page, "sides")).toBeVisible();
    await expect(hint).toContainText(how);
    await settleMotion(page);
    await page.screenshot({ path: info.outputPath(`formula-hint-${lang}.png`) });
    // A letter no command has: the line answers, the shape stays.
    await page.keyboard.press("w");
    await expect(hint).toHaveAttribute("data-prompt", "formulaKey");
    await expect(hint).toHaveText(de ? "Eine Formel beginnt mit =, zum Beispiel =breite / 2." : "A formula starts with =, for example =width / 2.");
    await expect(field(page, "sides")).toBeVisible();
    // Tab chooses a field: from then on every letter is its own, also the one of a tool. Two fields, so Tab twice is the first again.
    await page.keyboard.press("Tab");
    await expect(hint).toHaveAttribute("data-prompt", "fieldPicked");
    await page.keyboard.press("Tab");
    await page.keyboard.type("ceil(Width / 20 mm)");
    await expect(field(page, "sides")).toHaveValue("ceil(Width / 20 mm)");
    await expect(hint).not.toContainText(how);
    await page.keyboard.press("Tab");
    await page.keyboard.type("Width / 5");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readView(page)).lines.filter((l) => !l.construction).length).toBe(5);
    await page.keyboard.press("Escape");
    // The card under the line stays where it is when the typing begins.
    await selectIds(page, [circle]);
    await chooseModify(page, "move");
    await clickAt(page, [-60, 25]);
    const q = await at(page, -50, 20);
    await page.mouse.move(q.x, q.y, { steps: 4 });
    const card = { card: page.getByTestId("sketch-tool-options") };
    await expect(card.card).toBeVisible();
    await settleMotion(page);
    await expect(hint).toContainText(how);
    const before = await snapshot(page, card);
    await page.screenshot({ path: info.outputPath(`formula-hint-move-${lang}.png`) });
    await page.keyboard.press("=");
    await expect(hint).toHaveAttribute("data-prompt", "typing");
    expectNothingMoved(before, await snapshot(page, card), "the typing begins");
  });

test("a polygon whose sides are typed as a rule", async ({ app }) => {
  const { page } = await start(app, "en");
  await chooseTool(page, "polygonInner");
  await clickAt(page, [-30, 20]);
  const p = await at(page, -8, 28);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(field(page, "sides")).toBeVisible();
  await typeInto(page, "sides", "if(Width >= 200 mm; 8; 5)");
  await page.keyboard.press("Tab");
  await page.keyboard.type("30");
  await page.keyboard.press("Enter");
  const sides = async () => (await readView(page)).lines.filter((l) => !l.construction).length;
  await expect.poll(sides).toBe(5);
  await retype(page, "Width", "200 mm");
  await expect.poll(sides).toBe(8);
});

test("the dialog of a body pattern: the rule typed into the count, one place included, and the bodies follow the parameter", async ({ app }) => {
  const { page, circle } = await start(app, "en");
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
  const run = (id: string, params: unknown) =>
    page.evaluate(([i, q]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: unknown }> } } } }).__halfcube.model.commands.run(i, q), [id, params] as const);
  const sketch = (await stored(page)).timeline[0]!["id"];
  expect(circle).toBeTruthy();
  const made = await run("extrude.create", { sketch, distance: "5 mm", operation: "newBody" });
  expect(made).toMatchObject({ ok: true });
  const pattern = await run("pattern.create", { objects: [made.result!["body"]], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: 3, spacing1: "10 mm" });
  expect(pattern, JSON.stringify(pattern)).toMatchObject({ ok: true });
  const feature = pattern.result!["feature"] as string;
  const bodies = () =>
    page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: unknown[] } } } }).__halfcube.model.getModelView().bodies.length);
  await expect.poll(bodies).toBe(3);
  await page.getByTestId(`timeline-step-${feature}`).dblclick();
  await page.getByTestId("pattern-count1").click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("if(Width >= 200 mm; 4; 1)");
  await expect(page.getByTestId("pattern-ok")).toBeEnabled();
  await page.getByTestId("pattern-ok").click();
  await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(bodies).toBe(1);
  await retype(page, "Width", "200 mm");
  await expect.poll(bodies).toBe(4);
});
