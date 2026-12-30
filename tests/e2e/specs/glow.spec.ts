// Parts that give off light, in the real program with a floor lamp a user could have modelled: the check box of a whole body and of a single face, one undo step each,
// the two sliders by keyboard and by drag, the coloured light, glass, a part from a file, the project saved and opened again, nothing that moves, every theme.
// With HALFCUBE_GLOW_SHOTS=<folder> it saves pictures of the panel, and pictures of the lamp as the real render program makes them.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import type { Appearance, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { GLOW_COLOURS, GLOW_DEFAULT_STRENGTH, KELVIN_DEFAULT, kelvinColor } from "../../../app/src/materials/glow.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";
import { clickWorld } from "../support/block4.ts";
import { readContrast } from "../support/contrast.ts";
import { expect, extrudeWithDialog, fileMenu, makeSketchWithRectangle, openMain, saveAs, test } from "../support/files.ts";
import { engineExecutable, sizeWindow } from "../support/electron-app.ts";
import { openImport, runImport } from "../support/import.ts";
import { bodiesBuilt, look, openScene, type V3 } from "../support/inspect.ts";
import { LAMP, lampDocument } from "../support/lamp.ts";
import { documentOf, lookOf, redoByKey, run, selectBody, undoByKey, undoDepth } from "../support/materials.ts";

type App = Parameters<typeof openScene>[0];
const SHOTS = process.env.HALFCUBE_GLOW_SHOTS;
/** A point on the inner wall of the shade that is seen through its open top. */
const INSIDE_SHADE: V3 = [70, 191.6, 1430];

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

interface Options {
  lang?: "de" | "en" | "es" | "fr" | "it" | "ru";
  mode?: "light" | "dark";
  theme?: string;
  width?: number;
  height?: number;
  globe?: boolean;
}

async function open(app: App, o: Options = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), lampDocument({ globe: o.globe ?? false }), 5, { lang: o.lang ?? "de", mode: o.mode ?? "light", scale: 1, size: { width: o.width ?? 1440, height: o.height ?? 900 }, ...(o.theme ? { theme: o.theme } : {}) });
  // Down into the shade.
  await look(page, [120, 0, 900], [0, -0.7, 1] as V3, 2100);
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await page.getByTestId("render-tab-surfaces").click();
  return page;
}

const bodyOf = (doc: HalfCubeDocument, id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)!;
const appearanceOf = async (page: Page, body: string): Promise<Appearance | undefined> => {
  const doc = await documentOf(page);
  return doc.appearances?.find((a) => a.id === bodyOf(doc, body).appearance);
};
const glowOf = async (page: Page, body: string) => (await appearanceOf(page, body))?.glow;
const check = (page: Page) => page.getByTestId("glow-check");
const word = (page: Page) => page.getByTestId("glow-word");
const slider = (page: Page, which: "strength" | "kelvin" | "hue" | "saturation") => page.getByTestId(`glow-${which}`);
const boxes = (page: Page, ids: readonly string[]) => Promise.all(ids.map(async (id) => (await page.getByTestId(id).boundingBox())!));
/** What stands above the sliders: none of it may move when they come or go. */
const ABOVE = ["surface-target", "appearance-list", "glow", "glow-check", "surface-values"] as const;

test.describe("parts that give off light", () => {
  test.beforeEach(() => test.setTimeout(240_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  test("a whole body: ticked it glows, one step, nothing above moves, and the tick undone takes everything away", async ({ app }) => {
    const page = await open(app);
    await expect(check(page)).toBeDisabled();
    await expect(word(page)).toHaveText("");
    await selectBody(page, LAMP.bulb);
    await expect(check(page)).toBeEnabled();
    await expect(word(page)).toHaveText("gibt kein Licht");
    await expect(page.getByTestId("glow-values")).toHaveCount(0);
    const before = await boxes(page, ABOVE), steps = await undoDepth(page), format = (await documentOf(page)).format;
    await shot(page, "panel-1-aus");

    await check(page).check();
    await expect.poll(() => glowOf(page, LAMP.bulb)).toEqual({ color: kelvinColor(KELVIN_DEFAULT), strength: GLOW_DEFAULT_STRENGTH });
    expect(await undoDepth(page)).toBe(steps + 1);
    await expect(word(page)).toHaveText("Licht kommt von diesem Teil");
    await expect(page.getByTestId("glow-strength-text")).toHaveText(String(GLOW_DEFAULT_STRENGTH));
    await expect(page.getByTestId("glow-kelvin-text")).toHaveText("2.700 K");
    expect(await boxes(page, ABOVE)).toEqual(before);
    await expect.poll(async () => (await lookOf(page, LAMP.bulb))?.body?.glow?.strength).toBe(GLOW_DEFAULT_STRENGTH);
    await shot(page, "panel-2-an");

    await undoByKey(page);
    await expect.poll(() => glowOf(page, LAMP.bulb)).toBeUndefined();
    await expect(check(page)).not.toBeChecked();
    await redoByKey(page);
    await expect(check(page)).toBeChecked();
    await check(page).uncheck();
    await expect.poll(async () => bodyOf(await documentOf(page), LAMP.bulb).appearance).toBeUndefined();
    expect((await documentOf(page)).appearances ?? []).toEqual([]);
    expect((await documentOf(page)).format).toBe(format);
  });

  test("the sliders by keyboard and by drag, and the coloured light: live, one step each", async ({ app }) => {
    const page = await open(app);
    await selectBody(page, LAMP.bulb);
    await check(page).focus();
    await page.keyboard.press("Space");
    await expect(check(page)).toBeChecked();
    let steps = await undoDepth(page);

    await slider(page, "strength").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.strength).toBe(60);
    expect(await undoDepth(page)).toBe(++steps);
    await page.keyboard.press("Home");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.strength).toBe(0.5);
    await expect(page.getByTestId("glow-strength-text")).toHaveText("0,5");
    expect(await undoDepth(page)).toBe(++steps);
    await page.keyboard.press("End");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.strength).toBe(100);
    expect(await undoDepth(page)).toBe(++steps);

    // A drag is shown at once and stored when it ends.
    const track = (await slider(page, "strength").boundingBox())!;
    await page.mouse.move(track.x + track.width - 8, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2, { steps: 6 });
    await expect.poll(async () => (await lookOf(page, LAMP.bulb))?.body?.glow?.strength ?? 100).toBeLessThan(40);
    expect((await glowOf(page, LAMP.bulb))?.strength).toBe(100);
    expect(await undoDepth(page)).toBe(steps);
    await page.mouse.up();
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.strength).toBeLessThan(40);
    expect(await undoDepth(page)).toBe(++steps);

    await slider(page, "kelvin").focus();
    await page.keyboard.press("End");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toBe(kelvinColor(6500));
    await expect(page.getByTestId("glow-kelvin-text")).toHaveText("6.500 K");
    expect(await undoDepth(page)).toBe(++steps);

    // Any colour: the choice beside "Lichtfarbe", then hue and saturation, and a few ready colours.
    const colour = (id: string) => GLOW_COLOURS.find((c) => c.id === id)!.color;
    await page.getByTestId("glow-white").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toBe(colour("blue"));
    expect(await undoDepth(page)).toBe(++steps);
    await expect(page.getByTestId("glow-coloured")).toHaveAttribute("aria-checked", "true");
    await expect(slider(page, "kelvin")).toHaveCount(0);
    const before = await boxes(page, ABOVE);
    await slider(page, "hue").focus();
    await page.keyboard.press("Home");
    // Red, as vivid as the blue was.
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toMatch(/^#ff([0-9a-f]{2})\1$/);
    expect(await undoDepth(page)).toBe(++steps);
    await slider(page, "saturation").focus();
    await page.keyboard.press("Home");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toBe("#ffffff");
    expect(await undoDepth(page)).toBe(++steps);
    // A pale light reads like a white one: what the user is working on stays.
    await expect(slider(page, "hue")).toBeVisible();
    await page.keyboard.press("End");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).not.toBe("#ffffff");
    expect(await undoDepth(page)).toBe(++steps);
    await page.getByTestId("glow-colour-blue").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("glow-colour-turquoise")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toBe(colour("green"));
    expect(await undoDepth(page)).toBe(++steps);
    expect(await boxes(page, ABOVE)).toEqual(before);
    await shot(page, "panel-3-bunt");
    // Back to white: the warmth it had.
    await page.getByTestId("glow-white").click();
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toBe(kelvinColor(6500));
    await expect(slider(page, "kelvin")).toBeVisible();
  });

  test("a strip of diodes: each its own colour, all of them at once from a selection set, and kept when the pattern changes", async ({ app }) => {
    const { page } = app;
    await openMain(app, "de");
    await sizeWindow(app.electron, page, 1440, 900);
    await makeSketchWithRectangle(page, 5, 5);
    await extrudeWithDialog(page, "2");
    const bodies = async () => (await documentOf(page)).components.flatMap((c) => c.bodies).map((b) => b.id);
    const first = (await bodies())[0]!;
    await run(page, "pattern.create", { source: "bodies", objects: [first], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: 12, spacing1: "16 mm" });
    await expect.poll(async () => (await bodies()).length).toBe(12);
    const diodes = await bodies();
    const colours = GLOW_COLOURS.map((c) => c.color);
    const shown = async () => Promise.all(diodes.map(async (id) => (await glowOf(page, id))?.color));
    const strengths = async () => Promise.all(diodes.map(async (id) => (await glowOf(page, id))?.strength));
    const wanted = diodes.map((_, i) => colours[i % colours.length]);
    // Every copy of a pattern is a body of its own and takes its own colour.
    for (const [i, id] of diodes.entries()) await run(page, "body.setGlow", { bodies: [id], on: true, color: wanted[i] });
    expect(await shown()).toEqual(wanted);
    const pattern = ((await documentOf(page)) as unknown as { timeline: { id: string; type: string }[] }).timeline.find((f) => f.type === "pattern")!.id;
    await run(page, "pattern.edit", { feature: pattern, count1: 13 });
    await expect.poll(async () => (await bodies()).length).toBe(13);
    expect(await shown()).toEqual(wanted);
    await run(page, "pattern.edit", { feature: pattern, count1: 12 });
    await expect.poll(async () => (await bodies()).length).toBe(12);
    await run(page, "selectionSet.create", { name: "Streifen", members: diodes.map((body) => ({ kind: "body", body })) });

    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-render").click();
    await page.getByTestId("render-tab-surfaces").click();
    // A click on the set in the tree hands its bodies to the tool.
    const set = page.locator("[data-testid^='tree-row-']").filter({ hasText: "Streifen" });
    if ((await set.count()) === 0) await page.locator("[data-testid^='tree-row-']").filter({ hasText: "Auswahlsätze" }).click();
    await set.click();
    await expect(page.getByTestId("surface-target")).toContainText("12");
    await expect(check(page)).toBeChecked();
    await expect(page.getByTestId("glow-coloured")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("glow-hue-text")).toHaveText("gemischt");
    await expect(page.getByTestId("glow-saturation-text")).toHaveText("gemischt");
    await expect(slider(page, "saturation")).toHaveAttribute("aria-disabled", "true");
    let steps = await undoDepth(page);
    await slider(page, "strength").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(strengths).toEqual(diodes.map(() => 60));
    expect(await undoDepth(page)).toBe(++steps);
    expect(await shown(), "brightness alone keeps every colour").toEqual(wanted);
    await shot(page, "panel-6-streifen");
    await check(page).click();
    await expect.poll(strengths).toEqual(diodes.map(() => undefined));
    expect(await undoDepth(page)).toBe(++steps);
    await undoByKey(page);
    await expect.poll(shown).toEqual(wanted);

    // Different brightness and white beside colour: the panel says so instead of showing one of them.
    await run(page, "body.setGlow", { bodies: [diodes[0]], on: true, color: kelvinColor(3000), strength: 5 });
    await set.click();
    await expect(page.getByTestId("glow-strength-text")).toHaveText("gemischt");
    await expect(page.getByTestId("glow-mixed")).toHaveText("gemischt");
    await expect(page.getByTestId("glow-white")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("glow-coloured")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("glow-kelvin-text")).toHaveText("gemischt");
    await shot(page, "panel-7-gemischt");
  });

  test("single faces: a second click picks the inner face of the shade, only it glows, and the whole part says so", async ({ app }) => {
    const page = await open(app);
    await clickWorld(page, INSIDE_SHADE, "face");
    await expect(page.getByTestId("surface-target")).toContainText("Schirm");
    await clickWorld(page, INSIDE_SHADE);
    await expect(page.getByTestId("surface-target")).toContainText("1 Fläche · Schirm");
    const steps = await undoDepth(page);
    await check(page).check();
    await expect(word(page)).toHaveText("Licht kommt von diesen Flächen");
    expect(await undoDepth(page)).toBe(steps + 1);
    const lit = async () => {
      const doc = await documentOf(page);
      return (bodyOf(doc, LAMP.shade).faceAppearances ?? []).map((f) => [f.face, doc.appearances?.find((a) => a.id === f.appearance)?.glow?.strength]);
    };
    expect(await lit()).toEqual([["f7:side", GLOW_DEFAULT_STRENGTH]]);
    expect(await glowOf(page, LAMP.shade)).toBeUndefined();
    await shot(page, "panel-4-flaeche");

    // The whole part: ticked for some of it, and a slider changes only what glows.
    await selectBody(page, LAMP.shade);
    await expect(word(page)).toHaveText("Nur manche Flächen leuchten");
    await expect.poll(() => check(page).evaluate((box) => (box as HTMLInputElement).indeterminate)).toBe(true);
    await shot(page, "panel-5-manche");
    await slider(page, "strength").focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(lit).toEqual([["f7:side", 40]]);
    expect(await glowOf(page, LAMP.shade)).toBeUndefined();
    // A click takes all of it, the next takes everything off.
    await check(page).click();
    await expect(word(page)).toHaveText("Licht kommt von diesem Teil");
    expect((await glowOf(page, LAMP.shade))?.strength).toBe(40);
    await check(page).click();
    await expect(word(page)).toHaveText("gibt kein Licht");
    expect(bodyOf(await documentOf(page), LAMP.shade).faceAppearances).toBeUndefined();
    expect((await documentOf(page)).appearances ?? []).toEqual([]);
  });

  for (const mode of ["light", "dark"] as const) {
    test(`in a group with a colour gradient the line stands for the colour controls; brightness and the tick stay (${mode})`, async ({ app }) => {
      const page = await open(app, { mode });
      await run(page, "body.setGlow", { bodies: [LAMP.bulb, LAMP.ball], on: true });
      const { id } = (await run(page, "lightGroup.create", { name: "Licht", members: [{ kind: "body", body: LAMP.bulb }] })) as { id: string };
      await selectBody(page, LAMP.bulb);
      await expect(page.getByTestId("glow-kelvin")).toBeVisible();
      const before = await boxes(page, ABOVE);
      await run(page, "lightGroup.setGradient", { group: id, gradient: { colors: [GLOW_COLOURS[1].color, GLOW_COLOURS[4].color] } });
      const line = page.getByTestId("glow-colour-by");
      await expect(line).toHaveText("Die Farbe kommt vom Farbverlauf der Gruppe.");
      for (const gone of ["glow-white", "glow-coloured", "glow-kelvin"]) await expect(page.getByTestId(gone)).toHaveCount(0);
      await expect(slider(page, "strength")).toBeVisible();
      await expect(check(page)).toBeChecked();
      expect(await boxes(page, ABOVE)).toEqual(before);
      await shot(page, `panel-8-verlauf-${mode}`);

      // With a part that is not in the group the controls work for that one, so they stay.
      await page.locator("[data-testid^='tree-row-']").filter({ hasText: "Kugel" }).click({ modifiers: ["Control"] });
      await expect(page.getByTestId("surface-target")).toContainText("2");
      await expect(page.getByTestId("glow-kelvin")).toBeVisible();
      await expect(line).toHaveCount(0);
      await run(page, "lightGroup.add", { group: id, members: [{ kind: "body", body: LAMP.ball }] });
      await expect(line).toBeVisible();
      await run(page, "lightGroup.setGradient", { group: id });
      await expect(page.getByTestId("glow-kelvin")).toBeVisible();
      await expect(line).toHaveCount(0);
    });
  }

  test("glass says what happens before and after the tick", async ({ app }) => {
    const page = await open(app, { globe: true });
    await selectBody(page, LAMP.shade);
    await run(page, "body.setAppearance", { bodies: [LAMP.shade], library: "glass" });
    await expect(word(page)).toHaveText("Solange es leuchtet, ist es kein Glas");
    const before = await boxes(page, ABOVE);
    await check(page).check();
    await expect.poll(async () => (await lookOf(page, LAMP.shade))?.body?.glass).toBeUndefined();
    await expect(word(page)).toHaveText("Solange es leuchtet, ist es kein Glas");
    expect(await boxes(page, ABOVE)).toEqual(before);
    await check(page).uncheck();
    await expect.poll(async () => (await lookOf(page, LAMP.shade))?.body?.glass).toBe("glass");
  });

  test("saved and opened again it still glows", async ({ app, files }) => {
    const page = await open(app);
    await selectBody(page, LAMP.bulb);
    await check(page).check();
    await slider(page, "kelvin").focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(async () => (await glowOf(page, LAMP.bulb))?.color).toBe(kelvinColor(2600));
    const saved = await appearanceOf(page, LAMP.bulb), path = files.path("Stehlampe.hcube");
    await files.answerSave(path);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText(basename(path));
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await run(page, "document.new", {});
    await expect.poll(async () => (await documentOf(page)).appearances ?? []).toEqual([]);
    await files.answerOpen(path);
    await run(page, "document.open", {});
    await bodiesBuilt(page, 5);
    await expect.poll(() => appearanceOf(page, LAMP.bulb)).toEqual(saved);
    expect((await documentOf(page)).format).toBe(11);
    if ((await page.getByTestId("render-panel").count()) === 0) {
      await page.getByTestId("workspace-button").click();
      await page.getByTestId("workspace-render").click();
    }
    await page.getByTestId("render-tab-surfaces").click();
    await selectBody(page, LAMP.bulb);
    await expect(check(page)).toBeChecked();
    await expect(page.getByTestId("glow-kelvin-text")).toHaveText("2.600 K");
  });

  test("a part from a file keeps its looks", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "de");
    const part = files.path("Kreis.hcube"), host = files.path("Zimmer.hcube");
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "10");
    await bodiesBuilt(page, 1);
    await saveAs(page, files, part);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);
    await openImport(page, files, part);
    await page.getByTestId("import-target-linked").click();
    await runImport(page);
    await bodiesBuilt(page, 1);
    await saveAs(page, files, host);
    // A part from a file stands in the tree as one component.
    const component = (await documentOf(page) as unknown as { links: { component: string }[] }).links[0]!.component;
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-render").click();
    await page.getByTestId("render-tab-surfaces").click();
    await page.getByTestId(`tree-row-component:${component}`).click();
    await expect(page.getByTestId("surface-target")).not.toContainText("Klick ein Teil an");
    await expect(check(page)).toBeDisabled();
    await expect(word(page)).toHaveText("");
    await expect(page.getByTestId("appearance-row-surface:oaknatural")).toHaveAttribute("aria-disabled", "true");
  });

  test("the narrowest and lowest window in every language: nothing is cut off and every control is reached", async ({ app }) => {
    for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
      const page = await open(app, { lang, width: 960, height: 600 });
      await selectBody(page, LAMP.bulb);
      await check(page).check();
      for (const id of ["glow-check", "glow-word", "glow-strength-text", "glow-kelvin-text", "glow-white", "glow-coloured"]) {
        expect(await page.getByTestId(id).evaluate((el) => el.scrollWidth <= el.clientWidth + 1 || getComputedStyle(el).display === "inline"), `${lang} ${id}`).toBe(true);
      }
      // All of it lies inside the panel or is reached by scrolling: the tiles keep their height, and every control can be brought into sight.
      const panel = (await page.getByTestId("render-panel").boundingBox())!;
      expect((await page.getByTestId("appearance-list").boundingBox())!.height, `${lang} tiles`).toBeGreaterThanOrEqual(60);
      for (const id of ["glow-check", "glow-strength", "glow-white", "glow-kelvin"]) {
        await page.getByTestId(id).focus();
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.y, `${lang} ${id}`).toBeGreaterThanOrEqual(panel.y);
        expect(box.y + box.height, `${lang} ${id}`).toBeLessThanOrEqual(panel.y + panel.height + 0.5);
        expect(box.x + box.width, `${lang} ${id}`).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
      }
      await shot(page, `klein-${lang}-unten`);
      await page.getByTestId("glow-coloured").click();
      for (const id of ["glow-hue", "glow-saturation"]) {
        await page.getByTestId(id).focus();
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.y + box.height, `${lang} ${id}`).toBeLessThanOrEqual(panel.y + panel.height + 0.5);
      }
      await page.getByTestId("glow-colour-violet").focus();
      const violet = (await page.getByTestId("glow-colour-violet").boundingBox())!;
      expect(violet.x + violet.width, lang).toBeLessThanOrEqual(panel.x + panel.width);
      expect(violet.y + violet.height, lang).toBeLessThanOrEqual(panel.y + panel.height + 0.5);
      await shot(page, `klein-${lang}`);
    }
  });

  test("every text can be read in all seven themes, light and dark", async ({ app }) => {
    const report: string[] = [];
    for (const theme of themeKeys) {
      for (const mode of ["light", "dark"] as const) {
        const page = await open(app, { theme, mode });
        await selectBody(page, LAMP.bulb);
        await check(page).check();
        await expect(page.getByTestId("glow-values")).toBeVisible();
        const id = (name: string, selector: string, need = 4.5) => ({ name, selector, need });
        const read = await readContrast(page, [
          id("check", "[data-testid=glow] label > span:last-child > span"),
          id("word", "[data-testid=glow-word]"),
          id("brightness name", "[data-testid=glow-values] span"),
          id("brightness value", "[data-testid=glow-strength-text]"),
          id("warmth value", "[data-testid=glow-kelvin-text]"),
          id("end word", "[data-testid=glow-values] [aria-hidden=true] > span"),
          id("white chosen", "[data-testid=glow-white]"),
          id("colour not chosen", "[data-testid=glow-coloured]"),
        ]);
        report.push(...read.filter((r) => r.ratio < r.need).map((r) => `${theme} ${mode} ${r.name} ${r.ratio.toFixed(2)} ${r.foreground} on ${r.background}`));
        if (theme === themeKeys[0] || mode === "dark") await shot(page, `thema-${theme}-${mode}`);
      }
    }
    expect(report).toEqual([]);
  });

  test("pictures of the lamp from the render program", async ({ app }) => {
    // Every other test draws with the stand-in, which knows no light: these pictures need the real program.
    const real = join(dirname(engineExecutable()), "halfcube-render.exe");
    test.skip(!SHOTS || !existsSync(real), "only on request: HALFCUBE_GLOW_SHOTS=<folder>, with the picture program built");
    test.setTimeout(900_000);
    const { page } = app;
    mkdirSync(SHOTS!, { recursive: true });
    const standIn = await app.electron.evaluate((_, exe) => {
      const old = process.env.HALFCUBE_RENDER_EXE ?? "";
      process.env.HALFCUBE_RENDER_EXE = exe;
      return old;
    }, real);
    const picture = async (name: string): Promise<void> => {
      type Session = { getState(): { job: unknown; last: { job: number; kind: string; checksum: string | null } | null; failure: unknown } };
      type Hooks = { __halfcube: { model: { render: Session; pictures: { byChecksum(checksum: string): { bytes: Uint8Array } | undefined } } } };
      const { job } = (await run(page, "render.start", { quality: "standard", size: "small" })) as { job: number };
      const state = () => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState());
      await expect.poll(async () => (await state()).last?.job, { timeout: 300_000 }).toBe(job);
      const { last, failure } = await state();
      expect(last, `${name} ${JSON.stringify(failure)}`).toMatchObject({ kind: "done" });
      const bytes = await page.evaluate((checksum) => Array.from((window as unknown as Hooks).__halfcube.model.pictures.byChecksum(checksum)!.bytes), last!.checksum!);
      writeFileSync(join(SHOTS!, `${name}.png`), Buffer.from(bytes));
    };
    const dark = { ...lampDocument(), render: undefined };
    for (const globe of [false, true]) {
      await openScene(app, await page.context().newCDPSession(page), globe ? lampDocument({ globe: true }) : dark, 5, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
      await page.getByTestId("workspace-button").click();
      await page.getByTestId("workspace-render").click();
      await run(page, "render.setCamera", { aspect: "wide", focalLength: 35 });
      // From a little above: the floor, the table and, through the open top, the inside of the shade.
      await look(page, [200, 0, 730], [0.15, -1, 0.4] as V3, 4100);
      // Level: a picture of a room does not lean.
      await page.evaluate(() => {
        const view = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(pose: object, animate: boolean): void } } }).__halfcube.viewport;
        view.setCameraPose({ ...view.getCameraPose(), up: [0, 0, 1] }, false);
      });
      await run(page, "body.setAppearance", { bodies: [LAMP.stand], library: "rubberblack" });
      await run(page, "body.setAppearance", { bodies: [LAMP.table], library: "beech" });
      if (globe) await run(page, "body.setAppearance", { bodies: [LAMP.shade], library: "glass" });
      for (const mood of globe ? (["dark", "evening"] as const) : (["dark", "evening", "studio"] as const)) {
        await run(page, "render.setLight", { mood });
        const name = `${globe ? "kugel" : "lampe"}-${mood}`;
        await picture(`${name}-1-vorher`);
        await run(page, "body.setGlow", { bodies: [LAMP.bulb], on: true, strength: globe ? 100 : GLOW_DEFAULT_STRENGTH });
        await picture(`${name}-2-birne`);
        await run(page, "body.setGlow", { bodies: [LAMP.bulb], on: false });
        if (globe) continue;
        await run(page, "body.setGlow", { bodies: [LAMP.shade], faces: ["f7:side"], on: true });
        await picture(`${name}-3-schirm-innen`);
        await run(page, "body.setGlow", { bodies: [LAMP.bulb], on: true, strength: 100 });
        await picture(`${name}-4-beides`);
        await run(page, "body.setGlow", { bodies: [LAMP.bulb], on: false });
        await run(page, "body.setGlow", { bodies: [LAMP.shade], faces: ["f7:side"], on: false });
      }
    }
    await app.electron.evaluate((_, exe) => {
      process.env.HALFCUBE_RENDER_EXE = exe;
    }, standIn);
  });
});
