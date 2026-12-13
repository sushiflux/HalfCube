// Roadmap 2.3 in the real program (Konzept E148, mockup 46 variant 2 "Seitenfeld"): the side panel "Wird benutzt von" of the parameter dialog. What is checked: the panel
// shows nothing-chosen, a used parameter (name, formula, the count of the DIRECT uses with its breakdown, one entry per use with the name marked in its formula, the
// indirect uses grouped), a parameter nothing uses, and for a value of the model the parameters it uses; a click on a dimension closes the dialog, selects that dimension
// in its sketch (opening the sketch, or finishing another open one first) and "Zurück zu Parameter ändern" opens the dialog again with the same row; a click on a field
// selects its step in the timeline; a click on the formula of another parameter chooses that row (resetting a filter that hides it) and the dialog stays; "Löschen" of a
// used parameter is refused with the existing message while the panel shows the uses; the dialog and its message line keep their size in every state; the marked name keeps
// its contrast in every theme, light and dark.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { expectNothingMoved, snapshot } from "../support/layout.ts";
import { command, openMain, readView, sessionState } from "../support/sketch-drive.ts";

type Doc = { timeline: { id: string; type: string; name: string; sketch?: { constraints: { id: string; number?: number; value?: { expression?: string } }[] } }[]; parameters: { id: string; name: string }[] };
const readDoc = (page: Page): Promise<Doc> => page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): unknown } } } }).__halfcube.model.document.getSnapshot() as Doc);

const dialog = (page: Page) => page.getByTestId("parameters-dialog");
const panel = (page: Page) => page.getByTestId("param-usage");
const message = (page: Page) => page.getByTestId("param-message");
const back = (page: Page) => page.getByTestId("param-back");

async function openDialog(page: Page): Promise<void> {
  await command(page, "parameters.open", {});
  await expect(dialog(page)).toBeVisible();
}

/** The id of the row of a user parameter by its name. */
const rowId = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => {
    const field = Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid^="param-name-"]')).find((i) => i.value === n)!;
    return field.getAttribute("data-testid")!.slice("param-name-".length);
  }, name);

/** Chooses the row of a user parameter by a click on its unit cell (no field takes the click). */
async function choose(page: Page, name: string): Promise<string> {
  const id = await rowId(page, name);
  await page.getByTestId(`param-row-${id}`).locator("td").nth(2).click();
  await expect(page.getByTestId(`param-row-${id}`)).toHaveAttribute("data-selected", "true");
  return id;
}

/**
 * A plate: parameters that use each other and two sketches whose dimensions use them, an extrusion whose distance uses one.
 *   Breite 40 mm   Wand 4 mm   Innen = Breite - 2 * Wand   Reserve 12 mm (used by nothing)
 *   Skizze1: bottom line = Breite, left line = Innen     Extrusion1: Abstand = Wand     Skizze2: bottom line = Breite - 10
 * Breite is used directly by d1 of Skizze1, d? of Skizze2 and Innen; indirectly (through Innen) by the left dimension of Skizze1.
 */
async function build(page: Page): Promise<{ sketch1: string; sketch2: string; extrusion: string }> {
  for (const [name, value] of [["Breite", "40 mm"], ["Wand", "4 mm"], ["Innen", "Breite - 2 * Wand"], ["Reserve", "12 mm"]] as const) await command(page, "parameter.add", { name, value });
  const sketchWith = async (plane: string, formulas: [string, string]): Promise<string> => {
    await command(page, "sketch.create", { plane });
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 25 } });
    const view = await readView(page);
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const bottom = view.lines.find((l) => at(l.p1).y === 0 && at(l.p2).y === 0)!;
    const left = view.lines.find((l) => at(l.p1).x === 0 && at(l.p2).x === 0)!;
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [bottom.id], value: formulas[0] });
    await command(page, "sketch.dimension.add", { kind: "distance", refs: [left.id], value: formulas[1] });
    const id = (await readDoc(page)).timeline.filter((f) => f.type === "sketch").at(-1)!.id;
    await command(page, "sketch.finish", {});
    await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
    return id;
  };
  const sketch1 = await sketchWith("xy", ["Breite", "Innen"]);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await command(page, "extrude.create", { sketch: sketch1, distance: "Wand" });
  const sketch2 = await sketchWith("xz", ["Breite - 10", "20 mm"]);
  const extrusion = (await readDoc(page)).timeline.find((f) => f.type === "extrude")!.id;
  return { sketch1, sketch2, extrusion };
}

/** The ids of the dimensions of a sketch step, in the order they were made. */
const dimensionsOf = async (page: Page, sketch: string): Promise<{ id: string; number?: number; formula?: string }[]> =>
  (await readDoc(page)).timeline
    .find((f) => f.id === sketch)!
    .sketch!.constraints.filter((c) => c.number !== undefined)
    .map((c) => ({ id: c.id, ...(c.number !== undefined ? { number: c.number } : {}), ...(c.value?.expression !== undefined ? { formula: c.value.expression } : {}) }));

const entries = (page: Page) => panel(page).getByTestId("param-usage-entry");

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

test("the panel: nothing chosen, a used parameter with its direct uses and the indirect ones, one nothing uses, and a value of the model (German)", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=de");
  const { sketch1 } = await build(page);
  await openDialog(page);

  // Nothing chosen: a hint. The dialog is wider than before (the panel is part of it).
  await expect(panel(page)).toHaveAttribute("data-state", "none");
  await expect(page.getByTestId("param-usage-none")).toContainText("Wähle eine Zeile");

  // Breite: direct uses are the dimension of Skizze1, the dimension of Skizze2 and the formula of Innen (3); the left dimension of Skizze1 uses Innen (indirect).
  await choose(page, "Breite");
  await expect(panel(page)).toHaveAttribute("data-state", "used");
  await expect(page.getByTestId("param-usage-title")).toHaveText("Wird benutzt von");
  await expect(page.getByTestId("param-usage-name")).toHaveText("Breite");
  await expect(page.getByTestId("param-usage-formula")).toHaveText("40 mm");
  await expect(page.getByTestId("param-usage-count")).toHaveText("3 Verwendungen · 2 Maße, 1 Formel · dazu 1 mittelbar");
  await expect(entries(page)).toHaveCount(4);
  await expect(entries(page).nth(0)).toContainText("Maß d");
  await expect(entries(page).nth(0)).toContainText("in Skizze1");
  await expect(entries(page).nth(2)).toContainText("Parameter „Innen“");
  await expect(panel(page).getByTestId("param-usage-group")).toHaveCount(1);
  await expect(panel(page).getByTestId("param-usage-group")).toContainText("Mittelbar, über „Innen“");
  // The name stands marked in every formula, in a colour of its own (the selection accent pulled toward the text colour), never plain.
  const marks = panel(page).getByTestId("param-usage-mark");
  await expect(marks).toHaveCount(4);
  await expect(marks.first()).toHaveText("Breite");
  const colours = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--c-usage-mark)";
    document.body.appendChild(probe);
    const wanted = getComputedStyle(probe).color;
    probe.remove();
    const mark = document.querySelector('[data-testid="param-usage-mark"]') as HTMLElement;
    return { wanted, mark: getComputedStyle(mark).color, around: getComputedStyle(mark.parentElement!).color, weight: getComputedStyle(mark).fontWeight };
  });
  expect(colours.mark).toBe(colours.wanted);
  expect(colours.mark).not.toBe(colours.around);
  expect(Number(colours.weight)).toBeGreaterThanOrEqual(600);

  // Reserve: used by nothing; the dialog says so, and that Löschen has no consequences.
  await choose(page, "Reserve");
  await expect(panel(page)).toHaveAttribute("data-state", "unused");
  await expect(page.getByTestId("param-usage-count")).toHaveText("Wird nirgends benutzt");
  await expect(page.getByTestId("param-usage-unused")).toContainText("lässt sich ohne Folgen löschen");
  await expect(entries(page)).toHaveCount(0);

  // Wand: a field of a step (first) and the formula of Innen; the count says "1 Feld, 1 Formel".
  await choose(page, "Wand");
  await expect(page.getByTestId("param-usage-count")).toContainText("2 Verwendungen · 1 Feld, 1 Formel");
  await expect(entries(page).nth(0)).toContainText("Feld „Abstand“ von Extrusion1");

  // A value of the model: the reverse direction. The left dimension of Skizze1 uses the parameter Innen.
  const dims = await dimensionsOf(page, sketch1);
  const left = dims.find((d) => d.formula === "Innen")!;
  await page.getByTestId(`param-row-dimension:${sketch1}/${left.id}`).locator("td").nth(2).click();
  await expect(page.getByTestId("param-usage-title")).toHaveText("Wert im Modell");
  await expect(page.getByTestId("param-usage-name")).toHaveText(`Skizze1 › d${left.number}`);
  await expect(page.getByTestId("param-usage-refs-heading")).toHaveText("Benutzt 1 Parameter");
  await expect(page.getByTestId("param-usage-ref")).toHaveText("Innen");
  await expect(page.getByTestId("param-usage-unused")).toContainText("Keine Formel nennt diesen Wert");
  // A click on the chip chooses that parameter's row.
  await page.getByTestId("param-usage-ref").click();
  await expect(page.getByTestId(`param-row-${await rowId(page, "Innen")}`)).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("param-usage-name")).toHaveText("Innen");
});

test("the panel in English, and a rename keeps it true", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=en");
  await build(page);
  await openDialog(page);
  await choose(page, "Breite");
  await expect(page.getByTestId("param-usage-title")).toHaveText("Used by");
  await expect(page.getByTestId("param-usage-count")).toHaveText("3 uses · 2 dimensions, 1 formula · plus 1 indirect");
  await expect(panel(page)).toContainText("Indirect, through “Innen”");
  await choose(page, "Reserve");
  await expect(page.getByTestId("param-usage-count")).toHaveText("Not used anywhere");
  // Renaming Breite changes the formulas that use it; the panel shows the new name marked, with the same uses.
  const breite = await rowId(page, "Breite");
  const field = page.getByTestId(`param-name-${breite}`);
  await field.fill("Weite");
  await field.press("Enter");
  await expect(page.getByTestId("param-usage-name")).toHaveText("Weite");
  await expect(page.getByTestId("param-usage-count")).toHaveText("3 uses · 2 dimensions, 1 formula · plus 1 indirect");
  await expect(panel(page).getByTestId("param-usage-mark").first()).toHaveText("Weite");
});

test("Löschen of a used parameter is refused with the known message while the panel shows the uses; an unused one goes", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=de");
  await build(page);
  await openDialog(page);
  await choose(page, "Breite");
  await page.getByTestId("param-delete").click();
  await expect(message(page)).toHaveAttribute("data-kind", "error");
  await expect(message(page)).toContainText("Löschen nicht möglich");
  await expect(message(page)).toContainText("wird noch gebraucht, und zwar");
  // The message names the same places as the panel does, in the same order (the dimensions first).
  const text = (await page.getByTestId("param-message-text").textContent()) ?? "";
  expect(text.indexOf("Maß d")).toBeGreaterThan(-1);
  expect(text.indexOf("Maß d")).toBeLessThan(text.indexOf("Parameter „Innen“"));
  await expect(entries(page).first()).toContainText("Maß d");
  await expect(panel(page)).toHaveAttribute("data-state", "used");
  await expect(entries(page)).toHaveCount(4);
  expect((await readDoc(page)).parameters.map((p) => p.name)).toContain("Breite");

  // Reserve is used by nothing: it goes, and the panel goes back to the hint.
  await choose(page, "Reserve");
  await page.getByTestId("param-delete").click();
  await expect.poll(async () => (await readDoc(page)).parameters.map((p) => p.name)).not.toContain("Reserve");
});

test("a click on a dimension closes the dialog, opens its sketch and selects the dimension; the way back opens the dialog with the same row", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=de");
  const { sketch1 } = await build(page);
  await openDialog(page);
  const breite = await choose(page, "Breite");
  const dims = await dimensionsOf(page, sketch1);
  const first = dims.find((d) => d.formula === "Breite")!;

  await entries(page).nth(0).click();
  await expect(dialog(page)).toHaveCount(0);
  // The sketch is open and the dimension is selected in it; the way back stands over the view and names the row.
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([first.id]);
  await expect(back(page)).toBeVisible();
  await expect(page.getByTestId("param-back-button")).toHaveText("Zurück zu „Parameter ändern“");
  await expect(page.getByTestId("param-back-context")).toHaveText("Zeile Breite");

  // Back: the dialog opens again with the same row chosen and its panel showing; the way back is gone.
  await page.getByTestId("param-back-button").click();
  await expect(dialog(page)).toBeVisible();
  await expect(back(page)).toHaveCount(0);
  await expect(page.getByTestId(`param-row-${breite}`)).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("param-usage-name")).toHaveText("Breite");
  await expect(entries(page)).toHaveCount(4);
});

test("from an open sketch: the same sketch selects the dimension at once, another sketch finishes the open one first", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=de");
  const { sketch1, sketch2 } = await build(page);
  await command(page, "sketch.edit", { sketch: sketch1 });
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await openDialog(page);
  await choose(page, "Breite");
  // Direct uses in the order: dimensions of the document (Skizze1 first, then Skizze2), then the formula of Innen.
  await expect(entries(page).nth(0)).toContainText("in Skizze1");
  await expect(entries(page).nth(1)).toContainText("in Skizze2");
  const d1 = (await dimensionsOf(page, sketch1)).find((d) => d.formula === "Breite")!;
  const d2 = (await dimensionsOf(page, sketch2)).find((d) => d.formula?.startsWith("Breite - 10"))!;

  await entries(page).nth(0).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([d1.id]);
  await expect(back(page)).toBeVisible();

  // Another sketch: the open one ends, the other opens, its dimension is selected.
  await page.getByTestId("param-back-button").click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId("param-usage-name")).toHaveText("Breite");
  await entries(page).nth(1).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __halfcube: { editor: { sketchId: string } | null } }).__halfcube.editor?.sketchId ?? null), { timeout: 30_000 }).toBe(sketch2);
  await expect.poll(async () => (await sessionState(page)).selection, { timeout: 30_000 }).toEqual([d2.id]);
  await expect(back(page)).toBeVisible();
  // The way back can also be dismissed without using it.
  await page.getByTestId("param-back-dismiss").click();
  await expect(back(page)).toHaveCount(0);
});

test("a click on a field selects its step in the timeline and the way back works from there too", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=en");
  const { extrusion } = await build(page);
  await openDialog(page);
  await choose(page, "Wand");
  await expect(entries(page).nth(0)).toContainText("Field “Distance” of Extrude1");
  await entries(page).nth(0).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByTestId(`timeline-step-${extrusion}`)).toHaveAttribute("aria-current", "step");
  await expect(back(page)).toBeVisible();
  await expect(page.getByTestId("param-back-button")).toHaveText("Back to “Change parameters”");
  await page.getByTestId("param-back-button").click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId("param-usage-name")).toHaveText("Wand");
  // Opening the dialog any other way ends the way back: nothing stays over the view.
  await page.getByTestId("param-close").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(back(page)).toHaveCount(0);
});

test("a click on the formula of another parameter chooses that row, resets a filter that hides it and leaves the dialog open", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=de");
  await build(page);
  await openDialog(page);
  await choose(page, "Breite");
  // A view and a search text that hide Innen: only the favourites, and a text that Breite has.
  await page.getByTestId(`param-favorite-${await rowId(page, "Breite")}`).click();
  await page.getByTestId("param-filter-favorite").click();
  await page.getByTestId("param-search").fill("Breite");
  await expect(page.locator('[data-testid^="param-row-"]')).toHaveCount(1);
  await expect(page.getByTestId("param-usage-name")).toHaveText("Breite");
  const formula = entries(page).filter({ hasText: "Parameter „Innen“" });
  await expect(formula).toHaveCount(1);

  await formula.click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId("param-search")).toHaveValue("");
  await expect(page.getByTestId("param-filter-all")).toHaveAttribute("aria-checked", "true");
  const innen = await rowId(page, "Innen");
  await expect(page.getByTestId(`param-row-${innen}`)).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId(`param-row-${innen}`)).toHaveAttribute("data-flash", "true");
  await expect(page.getByTestId("param-usage-name")).toHaveText("Innen");
  // The row is in sight (the table scrolls to it).
  const inSight = await page.getByTestId(`param-row-${innen}`).evaluate((row) => {
    const box = row.getBoundingClientRect();
    let list: HTMLElement | null = row.parentElement;
    while (list && !(list.scrollHeight > list.clientHeight && /auto|scroll/.test(getComputedStyle(list).overflowY))) list = list.parentElement;
    const view = (list ?? document.body).getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  });
  expect(inSight).toBe(true);
});

test("the dialog and its message line keep their size and place in every state of the panel", async ({ app }) => {
  test.setTimeout(240_000);
  const page = app.page;
  await openMain(app, "lang=de");
  const { sketch1 } = await build(page);
  await openDialog(page);
  const targets = {
    dialog: dialog(page),
    panel: panel(page),
    message: message(page),
    close: page.getByTestId("param-close"),
    table: page.getByTestId("param-col-expression"),
    search: page.getByTestId("param-search"),
  };
  const none = await snapshot(page, targets);
  // The panel is as wide as designed and stands at the right of the table.
  expect(none.boxes.panel!.width).toBe(288);
  expect(none.boxes.panel!.x).toBeGreaterThan(none.boxes.table!.x);
  for (const name of ["Breite", "Reserve", "Wand", "Innen"]) {
    await choose(page, name);
    expectNothingMoved(none, await snapshot(page, targets), `the panel shows ${name}`);
  }
  const left = (await dimensionsOf(page, sketch1)).find((d) => d.formula === "Innen")!;
  await page.getByTestId(`param-row-dimension:${sketch1}/${left.id}`).locator("td").nth(2).click();
  expectNothingMoved(none, await snapshot(page, targets), "the panel shows a value of the model");
  // The refusal of Löschen fills the message line: the panel and the dialog stay as they were.
  await choose(page, "Breite");
  await page.getByTestId("param-delete").click();
  await expect(message(page)).toHaveAttribute("data-kind", "error");
  expectNothingMoved(none, await snapshot(page, targets), "a message in the message line");
});

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;
for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`the marked name in a formula keeps its contrast on the panel and on an entry under the pointer: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = app.page;
      await openMain(app, `lang=de&theme=${theme}&mode=${mode}`);
      for (const [name, value] of [["Breite", "40 mm"], ["Innen", "Breite - 20 mm"]] as const) await command(page, "parameter.add", { name, value });
      await openDialog(page);
      await choose(page, "Breite");
      const mark = panel(page).getByTestId("param-usage-mark").first();
      await expect(mark).toBeVisible();
      await entries(page).first().hover();
      const drawn = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        const rgb = (css: string): [number, number, number] => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = "#000";
          ctx.fillStyle = css;
          ctx.fillRect(0, 0, 1, 1);
          const d = ctx.getImageData(0, 0, 1, 1).data;
          return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
        };
        const lum = (c: [number, number, number]): number => c.reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i]! * (v / 255 <= 0.04045 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4)), 0);
        const ratio = (a: string, b: string): number => {
          const la = lum(rgb(a));
          const lb = lum(rgb(b));
          return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
        };
        const el = document.querySelector('[data-testid="param-usage-mark"]') as HTMLElement;
        const root = getComputedStyle(document.documentElement);
        const fg = getComputedStyle(el).color;
        const entry = el.closest("button") as HTMLElement;
        return {
          fg,
          onSurface: ratio(fg, root.getPropertyValue("--c-surface").trim()),
          onSurface2: ratio(fg, root.getPropertyValue("--c-surface-2").trim()),
          onEntryHover: ratio(fg, getComputedStyle(entry).backgroundColor),
          onSelected: ratio(fg, root.getPropertyValue("--c-primary-soft").trim()),
        };
      });
      const needs = theme === "kontrast" ? 7 : 4.5;
      expect(drawn.onSurface, `on the surface ${drawn.fg}`).toBeGreaterThanOrEqual(needs);
      expect(drawn.onSurface2, "on surface 2").toBeGreaterThanOrEqual(needs);
      expect(drawn.onEntryHover, "under the pointer").toBeGreaterThanOrEqual(needs);
      expect(drawn.onSelected, "on the selected surface").toBeGreaterThanOrEqual(needs);
    });
  }
}

