// part 4: the text tool in the real program (native engine, protocol 9, the fonts that ship with the program): the dialog
// (focus, Esc, Enter, the right mouse button, a click that places the text again, Space typed into the field without starting "repeat the last
// action"), the live messages of the fields in German and English (weight, height, text, a missing glyph, the width limit), the letters as areas
// (counters are holes, a line through a letter splits it), a text that is extruded into a body, a text that survives Save and Open, a fully
// determined text with the green edge, and "nothing moves": position and size of the dialog's neighbours before and after a message.
import type { Page } from "@playwright/test";
import { expect as baseExpect, test as base } from "../support/fixtures.ts";
import { test as filesTest, expect as filesExpect, fileMenu, readDocument as _readDocument, saveAs } from "../support/files.ts";
import { expectNothingMoved, expectNotTruncated, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";
import { at, chooseTool, clickAt, command, openMain, openSketch, readView, rightClick, sessionState, settled, statusOf } from "../support/sketch-drive.ts";

const test = base;
const expect = baseExpect;

const panel = (page: Page) => page.getByTestId("text-panel");
const textField = (page: Page) => page.getByTestId("text-text");
const hint = (page: Page) => page.getByTestId("text-hint");

/** The text tool with its dialog open at a point of the sketch. */
async function openDialog(page: Page, where: [number, number] = [-70, 40]): Promise<void> {
  await chooseTool(page, "text");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "textPlace");
  await clickAt(page, where);
  await expect(panel(page)).toBeVisible();
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "textForm");
}

const words: Record<Lang, Record<string, string>> = {
  en: {
    emptyText: "Enter the text.",
    spaces: "The text holds only spaces. It needs at least one visible character.",
    weightRange: "The font weight 50 is outside 100 to 900.",
    weightInteger: "“40x” is not a font weight. A whole number from 100 to 900 is allowed.",
    weightEmpty: "Enter the font weight, a whole number from 100 to 900.",
    heightZero: "The height must not be 0. It is the height of the capital letters.",
    heightEmpty: "Enter the height of the capital letters.",
    title: "Insert text",
    font: "Font",
    weight: "Font weight",
    height: "Text height",
    tooWide: "^The text would be .+ long\\. The model allows at most .+\\. Shorten the text or reduce the height\\.$",
    glyph: "^The font Geist has no glyph for .😀.[.] Remove it or choose another font[.]$",
  },
  de: {
    emptyText: "Gib den Text ein.",
    spaces: "Der Text enthält nur Leerzeichen. Er braucht mindestens ein sichtbares Zeichen.",
    weightRange: "Die Schriftstärke 50 liegt außerhalb von 100 bis 900.",
    weightInteger: "„40x“ ist keine Schriftstärke. Erlaubt ist eine ganze Zahl von 100 bis 900.",
    weightEmpty: "Gib eine Schriftstärke ein, eine ganze Zahl von 100 bis 900.",
    heightZero: "Die Höhe darf nicht 0 sein. Sie ist die Höhe der Großbuchstaben.",
    heightEmpty: "Gib die Höhe der Großbuchstaben ein.",
    title: "Text einfügen",
    font: "Schrift",
    weight: "Schriftstärke",
    height: "Schrifthöhe",
    tooWide: "^Der Text wäre .+ lang\\. Das Modell erlaubt höchstens .+\\. Kürze den Text oder verkleinere die Höhe\\.$",
    glyph: "^Die Schrift Geist hat kein Zeichen für .😀.[.] Entferne es oder wähle eine andere Schrift[.]$",
  },
};

for (const lang of ["de", "en"] as const) {
  const w = words[lang];
  test(`text dialog: the fields name wrong values while typed, before any click or blur (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await openDialog(page);
    await expect(page.getByTestId("text-dialog")).toContainText(w.title!);
    // The text field has the keyboard when the dialog opens; nothing typed is no red message, only the calm hint of what is needed.
    await expect(textField(page)).toBeFocused();
    await expect(hint(page)).toHaveText(w.emptyText!);
    await expect(hint(page)).not.toHaveAttribute("data-invalid", "true");
    await expect(page.getByTestId("text-ok")).toBeDisabled();

    // Spaces only: the text is "there" but has no letter.
    await textField(page).pressSequentially("  ");
    await expect(hint(page)).toHaveText(w.spaces!);
    await expect(hint(page)).toHaveAttribute("data-invalid", "true");
    await expect(textField(page)).toHaveAttribute("aria-invalid", "true");
    // Deleting it again: the message asks for the text (now in red: the user has typed there).
    await textField(page).fill("");
    await expect(hint(page)).toHaveText(w.emptyText!);
    await expect(hint(page)).toHaveAttribute("data-invalid", "true");

    // A good text: the hint tells the width, OK is available.
    await textField(page).pressSequentially("Hello");
    await expect(hint(page)).toContainText(lang === "de" ? /^Breite \d+,\d+ mm\./ : /^Width \d+\.\d+ mm\./);
    await expect(hint(page)).not.toHaveAttribute("data-invalid", "true");
    await expect(page.getByTestId("text-ok")).toBeEnabled();

    // The weight: out of range, not a whole number, empty. Each is named after the keystroke.
    const weight = page.getByTestId("text-weight");
    await weight.fill("");
    await expect(hint(page)).toHaveText(w.weightEmpty!);
    await weight.pressSequentially("50");
    await expect(hint(page)).toHaveText(w.weightRange!);
    await expect(weight).toHaveAttribute("aria-invalid", "true");
    await weight.fill("40x");
    await expect(hint(page)).toHaveText(w.weightInteger!);
    await weight.fill("700");
    await expect(hint(page)).not.toHaveAttribute("data-invalid", "true");

    // The height: 0 has its own words, empty too.
    const height = page.getByTestId("text-height");
    await height.fill("0");
    await expect(hint(page)).toHaveText(w.heightZero!);
    await expect(height).toHaveAttribute("aria-invalid", "true");
    await height.fill("");
    await expect(hint(page)).toHaveText(w.heightEmpty!);
    await height.fill("12");
    await expect(hint(page)).not.toHaveAttribute("data-invalid", "true");
    await expect(page.getByTestId("text-ok")).toBeEnabled();

    // A character the font has no glyph for, then the width limit (a text of 20 wide letters, 50 m high).
    await textField(page).fill("😀");
    // The quotation marks around the character are matched loosely here; their style per language is the case of the next test.
    await expect(hint(page)).toHaveText(new RegExp(w.glyph!));
    await expect(hint(page)).toHaveAttribute("data-invalid", "true");
    await textField(page).fill("WWWWWWWWWWWWWWWWWWWW");
    await height.fill("50000");
    await expect(hint(page)).toHaveText(new RegExp(w.tooWide!));
    await expect(hint(page)).toHaveAttribute("data-invalid", "true");
    const message = await hint(page).innerText();
    expect(message, "the message names the width and the highest value").toMatch(/\d/);
    await expectNotTruncated(hint(page), "the width message");
    await expect(page.getByTestId("text-ok")).toBeDisabled();
    // Enter with a wrong value makes no text.
    await page.keyboard.press("Enter");
    expect((await readView(page)).texts).toHaveLength(0);
    expect(app.errors).toEqual([]);
  });
}

test("text dialog: Esc and the right mouse button throw the text away and keep the tool; Enter makes it; a click places it again with the typing kept", async ({ app }) => {
  const page = await openSketch(app);
  await openDialog(page, [-70, 40]);
  await textField(page).pressSequentially("Part");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  expect((await sessionState(page)).tool).toBe("text");
  expect((await readView(page)).texts).toHaveLength(0);
  // Again, thrown away with the right mouse button.
  await clickAt(page, [-70, 40]);
  await expect(panel(page)).toBeVisible();
  await textField(page).pressSequentially("Part");
  await rightClick(page, await at(page, -40, 20));
  await expect(panel(page)).toHaveCount(0);
  expect((await sessionState(page)).tool).toBe("text");
  expect((await readView(page)).texts).toHaveLength(0);

  // A click in the sketch while the dialog is open places the text again, what was typed stays.
  await clickAt(page, [-70, 40]);
  await textField(page).pressSequentially("Part");
  await clickAt(page, [-50, 25]);
  await expect(panel(page)).toBeVisible();
  await expect(textField(page)).toHaveValue("Part");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).texts.length).toBe(1);
  const view = await readView(page);
  const text = view.texts[0]!;
  const anchor = view.points.find((p) => p.id === text.anchor)!;
  expect(text.text).toBe("Part");
  expect(Math.hypot(anchor.x + 50, anchor.y - 25), "the baseline starts where the last click was").toBeLessThan(0.6);
  await expect(panel(page)).toHaveCount(0);
  expect(view.dof, "the text can still be moved (2) and turned (1)").toBe(3);
  await expect(statusOf(page)).toHaveAttribute("data-status", "under");
  // One undo step takes it away.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).texts.length).toBe(0);
  expect(app.errors).toEqual([]);
});

test("a drag sets the direction of the baseline; vertical stays exactly vertical", async ({ app }) => {
  const page = await openSketch(app);
  await chooseTool(page, "text");
  const from = await at(page, -70, 30);
  await page.mouse.move(from.x, from.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(from.x + 3, from.y - 60, { steps: 8 });
  await page.mouse.up();
  await expect(panel(page)).toBeVisible();
  await textField(page).pressSequentially("Up");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).texts.length).toBe(1);
  const view = await readView(page);
  const text = view.texts[0]!;
  const a = view.points.find((p) => p.id === text.anchor)!, d = view.points.find((p) => p.id === text.direction)!;
  expect(Math.abs(d.x - a.x), "the baseline is exactly vertical").toBeLessThan(1e-6);
  expect(d.y).toBeGreaterThan(a.y);
  expect(app.errors).toEqual([]);
});

test("Space in the text field is a space: it does not start 'repeat the last action', and the keys of the tools are letters there", async ({ app }) => {
  const page = await openSketch(app);
  // The last tool the user used: the line. Space would start it again outside a text field.
  await chooseTool(page, "line");
  await page.keyboard.press("Escape");
  await openDialog(page);
  await page.keyboard.type("a b l r c");
  await expect(textField(page)).toHaveValue("a b l r c");
  expect((await sessionState(page)).tool).toBe("text");
  await expect(page.getByTestId("status-message")).not.toContainText(/Repeated|Wiederholt/);
  // Also in the other fields of the dialog (the weight is a number: a space there is just a wrong character, not a command).
  await page.getByTestId("text-weight").focus();
  await page.keyboard.press("Space");
  expect((await sessionState(page)).tool).toBe("text");
  await expect(panel(page)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("the fonts load in the window: Geist and Geist Mono make different widths, a heavier weight is wider", async ({ app }) => {
  const page = await openSketch(app);
  await openDialog(page);
  await textField(page).pressSequentially("Hello World");
  await expect(hint(page)).toContainText(/^Width /);
  const width = async (): Promise<number> => Number(/Width ([\d.]+) mm/.exec(await hint(page).innerText())![1]);
  const geist = await width();
  await page.getByTestId("text-font-geist-mono").click();
  await expect.poll(width).not.toBeCloseTo(geist, 1);
  const mono = await width();
  await page.getByTestId("text-font-geist").click();
  await expect.poll(width).toBeCloseTo(geist, 3);
  await page.getByTestId("text-weight").fill("800");
  await expect.poll(width).toBeGreaterThan(geist + 0.1);
  expect(mono).toBeGreaterThan(0);
  // Geist Mono: every letter has the same advance, so "iiii" and "WWWW" are as wide as each other; in Geist they are not.
  await page.getByTestId("text-weight").fill("400");
  await page.getByTestId("text-font-geist-mono").click();
  await textField(page).fill("iiii");
  await expect.poll(width).toBeGreaterThan(0);
  const narrow = await width();
  await textField(page).fill("WWWW");
  await expect.poll(width).toBeCloseTo(narrow, 3);
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- what the engine makes of a text

test("the engine reads a text: every letter is an area, the counters of e and o are holes, a line through a letter splits it", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.text.add", { text: "Hello", anchor: { x: -90, y: 30 }, height: "20 mm" });
  const view = await readView(page);
  expect(view.texts).toHaveLength(1);
  expect(view.texts[0]!.contours, "H, e (2), l, l, o (2)").toHaveLength(7);
  expect(view.dof).toBe(3);
  const letters = view.profiles.filter((p) => p.holes > 0);
  expect(letters, "the e and the o have a counter").toHaveLength(2);
  expect(view.profiles.reduce((s, p) => s + p.holes, 0)).toBe(2);
  expect(view.profiles.length, "five letters and the two counters inside them").toBe(7);

  // A single bar letter, a line across it: two areas instead of one.
  await command(page, "sketch.text.add", { text: "I", anchor: { x: -90, y: 80 }, height: "20 mm" });
  const withBar = await readView(page);
  const before = withBar.profiles.length;
  await command(page, "sketch.line.add", { start: { x: -100, y: 90 }, end: { x: -80, y: 90 } });
  await expect.poll(async () => (await readView(page)).profiles.length).toBe(before + 1);
  expect(app.errors).toEqual([]);
});

test("a text is extruded into a body with a plausible volume", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app);
  await command(page, "sketch.text.add", { text: "I", anchor: { x: -40, y: 20 }, height: "20 mm" });
  const sketchId = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string; type: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.find((f) => f.type === "sketch")!.id);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
  await command(page, "extrude.create", { sketch: sketchId, distance: "5 mm" });
  const bodies = () =>
    page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; preview: boolean; volume: number; bbox: { min: unknown; max: unknown } }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview));
  await expect.poll(async () => (await bodies()).length, { timeout: 30_000 }).toBe(1);
  const body = (await bodies())[0]!;
  const axis = (p: unknown, i: number): number => (Array.isArray(p) ? (p[i] as number) : (p as Record<string, number>)[["x", "y", "z"][i]!]!);
  const size = [0, 1, 2].map((i) => axis(body.bbox.max, i) - axis(body.bbox.min, i));
  // A bar of 20 mm cap height and 5 mm depth: its volume is the area of the letter times 5, below the box around it.
  expect(size[2]).toBeCloseTo(5, 3);
  expect(body.volume).toBeGreaterThan(20);
  expect(body.volume).toBeLessThan(size[0]! * size[1]! * 5);
  expect(app.errors).toEqual([]);
});

filesTest("a text survives Save, New and Open with the same letters", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "lang=en");
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  await command(page, "sketch.text.add", { text: "HalfCube", anchor: { x: -90, y: 30 }, height: "12 mm", weight: 600, font: "Geist Mono" });
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
  const stored = () =>
    page.evaluate(() => {
      const doc = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { type: string; sketch?: { texts?: unknown[] } }[] } } } } }).__halfcube.model.document.getSnapshot();
      return JSON.parse(JSON.stringify(doc.timeline.find((f) => f.type === "sketch")!.sketch!.texts ?? [])) as { text: string; font: string; weight: number; contours: unknown[] }[];
    });
  const before = await stored();
  expect(before).toHaveLength(1);
  const target = files.path("text.hcube");
  await saveAs(page, files, target);
  await fileMenu(page, "new");
  await expect.poll(async () => (await _readDocument(page)).timeline).toEqual([]);
  await files.answerOpen(target);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText("text.hcube");
  const after = await stored();
  expect(after).toEqual(before);
  expect(after[0]).toMatchObject({ text: "HalfCube", font: "Geist Mono", weight: 600 });
  expect(after[0]!.contours.length).toBeGreaterThan(8);
  filesExpect(app.errors).toEqual([]);
});

test("a fully determined text shows the green edge", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.text.add", { text: "I", anchor: { x: -40, y: 20 }, height: "20 mm" });
  let view = await readView(page);
  const text = view.texts[0]!;
  // Fix both baseline points (the text is rigid otherwise): then the position and the turn are determined and nothing is free.
  // The anchor and the direction point are two different points; the engine reports "fully determined" and takes both (the second one is only
  // partly redundant, because the run of the text is a rule of the text itself: no refusal, no dialog).
  expect(text.anchor).not.toBe(text.direction);
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [text.anchor] });
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [text.direction] });
  view = await readView(page);
  expect(new Set(view.constraints.filter((c) => c.kind === "fix").map((c) => c.refs[0]))).toEqual(new Set([text.anchor, text.direction]));
  expect(view.dof).toBe(0);
  expect(view.status).toBe("solved");
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  await expect(statusOf(page)).toHaveAttribute("data-status", "full", { timeout: 15_000 });
  expect(view.profiles[0]!.determined, "the area of the letter is determined").toBe(true);
  // The edge is green: its pixels carry the colour of the fully determined state, and are not the under-defined one.
  await page.getByRole("checkbox", { name: "Constraints" }).uncheck();
  await page.getByRole("checkbox", { name: "Dimensions" }).uncheck();
  await page.mouse.move(2, 2);
  const { shootHost } = await import("../support/viewport.ts");
  const shot = await shootHost(page);
  const { getTheme } = await import("../../../app/src/theme/themes.ts");
  const { hexToRgb, colourDistance, pixelAt } = await import("../support/png.ts");
  const tokens = getTheme("praezision").tokens.light;
  const full = hexToRgb(tokens.sketchFull);
  const under = hexToRgb(tokens.sketchUnder);
  // Look along the stem of the I (a vertical bar 20 mm high): the closest pixel to each colour anywhere in a small box around the letter.
  const a = shot.at(await at(page, -40, 20)), b = shot.at(await at(page, -37, 40));
  let nearFull = 255, nearUnder = 255;
  for (let y = Math.min(a.y, b.y) - 4; y <= Math.max(a.y, b.y) + 4; y += 1) {
    for (let x = Math.min(a.x, b.x) - 12; x <= Math.max(a.x, b.x) + 12; x += 1) {
      const p = pixelAt(shot.image, x, y);
      nearFull = Math.min(nearFull, colourDistance(p, full));
      nearUnder = Math.min(nearUnder, colourDistance(p, under));
    }
  }
  expect(nearFull, "some pixel is the colour of a fully determined edge").toBeLessThan(25);
  expect(nearUnder, "no pixel of the letter is still the under-defined colour").toBeGreaterThan(25);
  expect(app.errors).toEqual([]);
});

test("fixing the same anchor point twice: a script is refused as redundant (code and constraint named), the Fix tool of the mouse releases the fix in one undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.text.add", { text: "I", anchor: { x: -40, y: 20 }, height: "20 mm" });
  const text = (await readView(page)).texts[0]!;
  await command(page, "sketch.constraint.add", { kind: "fix", refs: [text.anchor] });
  const before = await readView(page);
  expect(before.dof, "the turn of the text is still free").toBe(1);
  await expect(statusOf(page)).toHaveAttribute("data-status", "under", { timeout: 15_000 });

  // A script: the command is refused, with the code and the redundant constraint named.
  const refused = await page.evaluate(
    (id) =>
      (
        window as unknown as {
          __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean; error?: { details?: { problem?: { code: string }; redundant?: string[] } } }> } } };
        }
      ).__halfcube.model.commands.run("sketch.constraint.add", { kind: "fix", refs: [id] }),
    text.anchor,
  );
  expect(refused.ok).toBe(false);
  expect(refused.error?.details?.problem?.code).toBe("sketch_redundant");
  expect(refused.error?.details?.redundant).toHaveLength(1);
  expect((await readView(page)).constraints.filter((c) => c.kind === "fix")).toHaveLength(1);

  // The mouse: the Fix tool on a point that is held already releases it (no dialog, a notice says so); the anchor is free again.
  await chooseTool(page, "fix");
  const anchor = before.points.find((p) => p.id === text.anchor)!;
  await clickAt(page, [anchor.x, anchor.y]);
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  await expect.poll(async () => (await readView(page)).constraints.filter((c) => c.kind === "fix").length).toBe(0);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "fixReleased");
  expect((await readView(page)).dof, "the anchor moves freely again: two more degrees of freedom").toBe(before.dof + 2);
  await expect(statusOf(page)).toHaveAttribute("data-status", "under");

  // One undo step holds the anchor again.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).constraints.filter((c) => c.kind === "fix").length).toBe(1);
  expect((await readView(page)).dof).toBe(before.dof);
  expect(app.errors).toEqual([]);
});

test("the quotation marks around a missing character follow the language of the interface", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await openDialog(page);
  await textField(page).fill("😀");
  await expect(hint(page)).toHaveText("The font Geist has no glyph for “😀”. Remove it or choose another font.");
});

// -------------------------------------------------------------------------------------------------------------- nothing moves

async function dialogNeighbours(page: Page): Promise<Targets> {
  return {
    toolbar: page.getByTestId("toolbar"),
    palette: page.getByTestId("sketch-palette"),
    panel: panel(page),
    dialog: page.getByTestId("text-dialog"),
    title: page.getByTestId("text-dialog").locator("h2"),
    text: textField(page),
    weight: page.getByTestId("text-weight"),
    height: page.getByTestId("text-height"),
    fontGeist: page.getByTestId("text-font-geist"),
    fontMono: page.getByTestId("text-font-geist-mono"),
    cancel: page.getByTestId("text-cancel"),
    ok: page.getByTestId("text-ok"),
    close: page.getByTestId("text-close"),
    prompt: page.getByTestId("sketch-prompt"),
  };
}

for (const lang of ["de", "en"] as const) {
  for (const width of [null, NARROWEST_WIDTH] as const) {
    test(`nothing moves in the text dialog when a message comes and goes (${lang}${width ? `, ${width} px wide` : ""})`, async ({ app }) => {
      // The area under the fields is as tall as the longest message of the language (FeatureDialog messageReserve), so the German three-line one moves nothing.
      const { page } = app;
      await openMain(app, `lang=${lang}`);
      if (width !== null) await app.setWidth(width);
      await page.getByTestId("tool-sketch").click();
      await page.getByTestId("tree-row-plane:xy").click();
      await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
      await settled(page);
      await openDialog(page, [-50, 40]);
      await textField(page).pressSequentially("Hello");
      await expect(hint(page)).not.toHaveAttribute("data-invalid", "true");
      const targets = await dialogNeighbours(page);
      const before = await snapshot(page, targets);
      // Messages of every field: the longest ones are the German ones. Between them the calm hint comes back.
      const steps: [string, () => Promise<void>][] = [
        ["weight out of range", () => page.getByTestId("text-weight").fill("50")],
        ["weight not a number", () => page.getByTestId("text-weight").fill("40x")],
        ["height zero", async () => { await page.getByTestId("text-weight").fill("400"); await page.getByTestId("text-height").fill("0"); }],
        ["no glyph", async () => { await page.getByTestId("text-height").fill("10"); await textField(page).fill("😀"); }],
        ["too wide", async () => { await textField(page).fill("WWWWWWWWWWWWWWWWWWWW"); await page.getByTestId("text-height").fill("50000"); }],
        ["height unknown unit", async () => { await page.getByTestId("text-height").fill("10 furlong"); }],
        ["height not a number", async () => { await page.getByTestId("text-height").fill("abc"); }],
        ["empty text", async () => { await page.getByTestId("text-height").fill("10"); await textField(page).fill(""); }],
        ["back to a good text", async () => { await textField(page).fill("Hello"); }],
      ];
      for (const [name, run] of steps) {
        await run();
        const shown = await snapshot(page, targets);
        expectNothingMoved(before, shown, `text dialog ${lang} ${width ?? "default width"}: ${name}`);
        await expectNotTruncated(hint(page), `text dialog message (${name})`);
      }
      await expect(hint(page)).not.toHaveAttribute("data-invalid", "true");
      expect(app.errors).toEqual([]);
    });
  }
}

for (const lang of ["de", "en"] as const) {
  test(`the text dialog stands under the real height of the hint line at the narrowest window, and the two never cover each other (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    await openDialog(page, [-50, 40]);
    const prompt = (await page.getByTestId("sketch-prompt").boundingBox())!;
    const dialog = (await page.getByTestId("text-dialog").boundingBox())!;
    const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
    expect(dialog.y, "under the hint line, whatever its height").toBeGreaterThanOrEqual(prompt.y + prompt.height);
    expect(dialog.x + dialog.width, "clear of the palette").toBeLessThan(palette.x);
    expect(app.errors).toEqual([]);
  });
}

test("the text dialog stands inside the view, below the hint line, clear of the palette", async ({ app }) => {
  const page = await openSketch(app);
  await openDialog(page, [-50, 40]);
  const view = (await page.getByTestId("sketch-overlay").boundingBox())!;
  const dialog = (await page.getByTestId("text-dialog").boundingBox())!;
  const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
  const prompt = (await page.getByTestId("sketch-prompt").boundingBox())!;
  expect(dialog.x).toBeGreaterThanOrEqual(view.x);
  expect(dialog.y).toBeGreaterThanOrEqual(view.y);
  expect(dialog.x + dialog.width).toBeLessThanOrEqual(view.x + view.width);
  expect(dialog.y + dialog.height).toBeLessThanOrEqual(view.y + view.height);
  expect(dialog.x + dialog.width, "clear of the palette on the right").toBeLessThan(palette.x);
  expect(dialog.y, "under the hint line").toBeGreaterThanOrEqual(prompt.y + prompt.height - 1);
  expect(app.errors).toEqual([]);
});
