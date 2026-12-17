// The parameter window in the real program, with real typing and clicking: the narrow window lies over the left of the view without a veil, fits the model once
// beside itself, is moved by its title (and with the arrow keys) and keeps its place; undo, redo, orbiting and selecting work while it is open, and it steps aside
// while a function shows its own panel. A formula with "if" is typed in one field that shows all of it while it is edited and moves nothing; the number of shelves
// that follows a width is typed from start to end. German and English, 960 to 1920 px.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNothingMoved, expectNotTruncated, settleMotion, snapshot } from "../support/layout.ts";
import type { Lang } from "../support/paths.ts";
import { command, openSketch } from "../support/sketch-drive.ts";

interface Stored {
  parameters: { id: string; name: string; expression?: string; value: { value: number; unit: string } }[];
}
interface Hooks {
  __halfcube: {
    model: { document: { getSnapshot(): unknown }; commands: { run(id: string, p: unknown): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: unknown }> } };
    viewport: { getView(): { target: number[]; distance: number; azimuth: number }; contentBounds(): { min: number[]; max: number[] }; worldToClient(p: number[]): { x: number; y: number } | null; whenIdle(): Promise<void> };
  };
}
const stored = (page: Page): Promise<Stored> => page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as Hooks).__halfcube.model.document.getSnapshot())) as Stored);
const parameter = async (page: Page, name: string) => (await stored(page)).parameters.find((p) => p.name === name)!;
const run = (page: Page, id: string, params: unknown) => page.evaluate(([i, q]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, q), [id, params] as const);
const view = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getView());
const win = (page: Page) => page.getByTestId("parameters-window");

async function open(page: Page): Promise<void> {
  await command(page, "parameters.open", {});
  await expect(win(page)).toBeVisible();
  await settleMotion(page);
}
/** A box of 100 x 60 x 20 mm beside the parameters Width = 240 mm and Shelves = 2 (a number). */
async function start(app: AppUnderTest, lang: Lang, search = ""): Promise<Page> {
  const page = await openSketch(app, `lang=${lang}${search}`);
  await command(page, "parameter.add", { name: "Width", value: "240 mm" });
  await command(page, "parameter.add", { name: "Height", value: "120 mm" });
  await command(page, "parameter.add", { name: "Shelves", value: "2", kind: "number" });
  await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 100, y: 60 } });
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
  const sketch = await page.evaluate(() => ((window as unknown as Hooks).__halfcube.model.document.getSnapshot() as { timeline: { id: string }[] }).timeline[0]!.id);
  expect(await run(page, "extrude.create", { sketch, distance: "20 mm", operation: "newBody" })).toMatchObject({ ok: true });
  return page;
}
/** Where the corners of the model stand on the page. */
const corners = (page: Page) =>
  page.evaluate(async () => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    await v.whenIdle();
    const { min, max } = v.contentBounds();
    return [min[0]!, max[0]!].flatMap((x) => [min[1]!, max[1]!].flatMap((y) => [min[2]!, max[2]!].map((z) => v.worldToClient([x, y, z])!)));
  });

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

test("the window lies over the left of the view without a veil; the model is fitted beside it once, and undo, redo, orbiting and selecting work", async ({ app }, info) => {
  const page = await start(app, "de");
  await open(page);
  const area = (await page.locator("[data-view-area]").boundingBox())!;
  const box = (await win(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(area.x);
  expect(box.x + box.width).toBeLessThan(area.x + area.width / 2 + 60);
  expect(box.y).toBeGreaterThanOrEqual(area.y);
  expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
  // The program around it does not scroll.
  expect(await page.evaluate(() => [document.documentElement.scrollTop, document.documentElement.scrollHeight - document.documentElement.clientHeight])).toEqual([0, 0]);
  expect(await page.locator("[aria-modal='true']").count()).toBe(0);
  await expect.poll(async () => Math.min(...(await corners(page)).map((c) => c.x)), { message: "the model stands right of the window" }).toBeGreaterThanOrEqual(box.x + box.width);
  for (const c of await corners(page)) expect(c.x).toBeLessThanOrEqual(area.x + area.width);
  await page.screenshot({ path: info.outputPath("window-fit.png") });

  // A change of a value does not move the view.
  const held = await view(page);
  const id = (await parameter(page, "Width")).id;
  await page.getByTestId(`param-expression-${id}`).click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("300 mm");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await parameter(page, "Width")).value.value).toBe(300);
  expect(await view(page)).toEqual(held);
  // Undo and redo from inside the window (the field is applied), then with the focus in the view.
  await page.keyboard.press("Control+Z");
  await expect.poll(async () => (await parameter(page, "Width")).value.value).toBe(240);
  await page.keyboard.press("Control+Y");
  await expect.poll(async () => (await parameter(page, "Width")).value.value).toBe(300);
  // A typed text that is not applied is the field's own: Ctrl+Z takes back letters, not a step.
  await page.keyboard.press("Control+A");
  await page.keyboard.type("5");
  await page.keyboard.press("Control+Z");
  expect((await parameter(page, "Width")).value.value).toBe(300);
  await page.keyboard.press("Escape");
  await expect(win(page)).toBeVisible();

  // A click selects the body, a drag with the middle button orbits, the window stays.
  const points = await corners(page);
  const middle = { x: points.reduce((s, p) => s + p.x, 0) / 8, y: points.reduce((s, p) => s + p.y, 0) / 8 };
  await page.mouse.click(middle.x, middle.y);
  await expect(page.getByTestId("status-bar").or(page.locator("[data-testid^='status']")).first()).toBeVisible();
  await page.keyboard.press("Control+Z");
  await expect.poll(async () => (await parameter(page, "Width")).value.value).toBe(240);
  await page.mouse.move(middle.x, middle.y);
  await page.keyboard.down("Shift");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(middle.x + 80, middle.y + 20, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  await page.keyboard.up("Shift");
  await expect.poll(async () => (await view(page)).azimuth).not.toBe(held.azimuth);
  await expect(win(page)).toBeVisible();
});

test("the window is moved by its title and by the keys, stays inside the view and keeps its place", async ({ app }) => {
  const page = await start(app, "de");
  await open(page);
  const first = (await win(page).boundingBox())!;
  const title = (await page.getByTestId("param-window-title").boundingBox())!;
  await page.mouse.move(title.x + 200, title.y + 20);
  await page.mouse.down();
  await page.mouse.move(title.x + 320, title.y + 80, { steps: 6 });
  await page.mouse.up();
  const moved = (await win(page).boundingBox())!;
  expect([Math.round(moved.x - first.x), Math.round(moved.y - first.y)]).toEqual([120, 60]);
  await page.getByTestId("param-window-grip").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Math.round((await win(page).boundingBox())!.x - moved.x)).toBe(10);
  const kept = (await win(page).boundingBox())!;
  await page.getByTestId("param-close").click();
  await expect(win(page)).toHaveCount(0);
  await open(page);
  expect(await win(page).boundingBox()).toEqual(kept);
  // Far outside: it stops at the edges, above the navigation bar.
  await page.mouse.move(kept.x + 200, kept.y + 20);
  await page.mouse.down();
  await page.mouse.move(5000, 5000, { steps: 3 });
  await page.mouse.up();
  const area = (await page.locator("[data-view-area]").boundingBox())!;
  const far = (await win(page).boundingBox())!;
  expect(far.x + far.width).toBeLessThanOrEqual(area.x + area.width + 1);
  expect(far.y + far.height).toBeLessThanOrEqual(area.y + area.height - 55);
  await page.getByTestId("param-window-grip").focus();
  await page.keyboard.press("Home");
  await expect.poll(async () => await win(page).boundingBox()).toEqual(first);
});

test("the window steps aside while a function shows its own panel and comes back with everything typed", async ({ app }) => {
  const page = await start(app, "de");
  await open(page);
  const place = await win(page).boundingBox();
  const id = (await parameter(page, "Shelves")).id;
  const cell = page.getByTestId(`param-expression-${id}`);
  await cell.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("if(Width >= ");
  const extrude = await page.evaluate(() => ((window as unknown as Hooks).__halfcube.model.document.getSnapshot() as { timeline: { id: string }[] }).timeline[1]!.id);
  await page.getByTestId(`timeline-step-${extrude}`).dblclick();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible();
  await expect(win(page)).toBeHidden();
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(win(page)).toBeVisible();
  expect(await win(page).boundingBox()).toEqual(place);
  await expect(cell).toHaveValue("if(Width >= ");
  await expect(page.getByTestId("param-message")).toHaveAttribute("data-kind", "error");
});

/** How much of the text of a field is out of sight, in pixels. */
const hidden = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight, 0));
/** The element lies wholly inside every area that scrolls or cuts, and nothing lies over it. */
const inSight = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible") continue;
      const b = p.getBoundingClientRect();
      if (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5 || r.left < b.left - 0.5 || r.right > b.right + 0.5) return false;
    }
    return [[r.left + 3, r.top + 3], [r.right - 3, r.bottom - 3]].every(([x, y]) => el.contains(document.elementFromPoint(x!, y!)));
  });

for (const [width, height] of [[960, 600], [1280, 800], [1920, 1080]] as const)
  for (const lang of ["de", "en"] as const)
    test(`a formula is in sight as a whole while it is edited, nothing moves and nothing is cut at ${width} x ${height} (${lang})`, async ({ app }, info) => {
      const page = await start(app, lang);
      await page.setViewportSize({ width, height });
      await open(page);
      const id = (await parameter(page, "Shelves")).id;
      const cell = `param-expression-${id}`;
      const targets = {
        star: page.getByTestId(`param-favorite-${id}`),
        name: page.getByTestId(`param-name-${id}`),
        value: page.getByTestId(`param-value-${id}`),
        table: page.getByTestId("param-table-area"),
        tabs: page.getByTestId("param-tab-usage"),
        message: page.getByTestId("param-message"),
        auto: page.getByTestId("param-auto"),
      };
      await page.getByTestId(cell).click();
      const before = await snapshot(page, targets);
      const rest = (await page.getByTestId(cell).boundingBox())!;
      // In the lowest window a click on a tab scrolls, so the field is also measured against the name in its row.
      const inRow = async () => {
        const [a, b] = [(await page.getByTestId(cell).boundingBox())!, (await targets.name.boundingBox())!];
        return [a.x - b.x, a.y - b.y, a.width, a.height].map(Math.round);
      };
      const restInRow = await inRow();
      await page.keyboard.press("Control+A");
      await page.keyboard.type("if(Width >= 300 mm; 3; if(Width >= 200 mm; 2; 1))");
      await settleMotion(page);
      await page.screenshot({ path: info.outputPath(`formula-${width}-${lang}.png`) });
      expect(await hidden(page, cell), "the whole formula is in sight").toBeLessThanOrEqual(1);
      expect(await inSight(page, cell), "nothing cuts or covers the field").toBe(true);
      const wide = (await page.getByTestId(cell).boundingBox())!;
      // It starts at its cell; at the lower edge of the table it grows upwards instead of scrolling the rows.
      expect(wide.x).toBe(rest.x);
      expect(Math.min(Math.abs(wide.y - rest.y), Math.abs(wide.y + wide.height - rest.y - rest.height))).toBeLessThanOrEqual(0.5);
      const box = (await win(page).boundingBox())!;
      expect(wide.x + wide.width).toBeLessThanOrEqual(box.x + box.width);
      expectNothingMoved(before, await snapshot(page, targets), "a long formula is typed");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await parameter(page, "Shelves")).value).toEqual({ value: 2, unit: "number" });
      // Left: the field is a cell again, with its name, value and uses beside and under it.
      await page.getByTestId("param-tab-comment").click();
      expect(await inRow()).toEqual(restInRow);
      await expect(page.getByTestId("param-chosen")).toContainText("Shelves");
      await expect(page.getByTestId("param-chosen-value")).toHaveText("2");

      // The last row at the lower edge, with a formula of several lines: it grows upwards or comes into sight by itself.
      for (let k = 1; k <= 8; k += 1) await command(page, "parameter.add", { name: `Part${k}`, value: `${k} mm` });
      const last = `param-expression-${(await parameter(page, "Part8")).id}`;
      // The lowest window has room for three lines; a longer formula scrolls inside its field there and stands in the message line as a whole.
      const long =
        height > 600
          ? "if(Width >= 400 mm and Height >= 100 mm; 12 mm; if(Width >= 300 mm; 9 mm; if(Width >= 200 mm or Height < 50 mm; 6 mm; 3 mm)))"
          : "if(Width >= 400 mm; 12 mm; if(Width >= 300 mm; 9 mm; if(Width >= 200 mm; 6 mm; 3 mm)))";
      await page.getByTestId(last).click();
      await page.keyboard.press("Control+A");
      await page.keyboard.type(long);
      await settleMotion(page);
      expect(await hidden(page, last), "every line is in sight").toBeLessThanOrEqual(1);
      expect(await inSight(page, last), "the field is in sight at the lower edge").toBe(true);
      await page.screenshot({ path: info.outputPath(`formula-last-${width}-${lang}.png`) });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId(last)).toHaveValue("8 mm");

      // The row of a new parameter: the same field, over the whole width.
      await page.getByTestId("param-add").click();
      await page.keyboard.type("Boards");
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("param-new-expression")).toBeFocused();
      await page.keyboard.type("if(Width >= 300 mm; 3; if(Width >= 200 mm; 2; 1))");
      await settleMotion(page);
      expect(await hidden(page, "param-new-expression")).toBeLessThanOrEqual(1);
      expect(await inSight(page, "param-new-expression")).toBe(true);
      for (const what of ["param-filter-all", "param-filter-favorite", "param-filter-user", "param-filter-model", "param-tab-usage", "param-tab-comment", "param-new-number"]) await expectNotTruncated(page.getByTestId(what), what);
      await expectNoHorizontalOverflow(page, "the parameter window");
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      await page.screenshot({ path: info.outputPath(`formula-new-${width}-${lang}.png`) });
    });

for (const lang of ["de", "en"] as const)
  test(`shelves that follow a width: typed from the first parameter to the number of bodies (${lang})`, async ({ app }, info) => {
    const page = await openSketch(app, `lang=${lang}`);
    const [breite, faecher] = lang === "de" ? ["Breite", "Faecher"] : ["Width", "Shelves"];
    const formula = `if(${breite} >= 300 mm; 3; if(${breite} >= 200 mm; 2; 1))`;
    await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 80, y: 30 } });
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
    const sketch = await page.evaluate(() => ((window as unknown as Hooks).__halfcube.model.document.getSnapshot() as { timeline: { id: string }[] }).timeline[0]!.id);
    const board = await run(page, "extrude.create", { sketch, distance: "5 mm", operation: "newBody" });
    expect(board).toMatchObject({ ok: true });
    const pattern = await run(page, "pattern.create", { objects: [board.result!["body"]], layout: "rectangular", direction1: { kind: "originAxis", axis: "z" }, count1: 2, spacing1: "40 mm" });
    expect(pattern).toMatchObject({ ok: true });
    const bodies = () => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: unknown[] } } } }).__halfcube.model.getModelView().bodies.length);

    // The two parameters, by the keyboard and one click on the kind.
    await open(page);
    await page.getByTestId("param-add").click();
    await page.keyboard.type(breite);
    await page.keyboard.press("Tab");
    await page.keyboard.type("100 mm");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("param-new")).toHaveCount(0);
    await page.getByTestId("param-add").click();
    await page.keyboard.type(faecher);
    await page.getByTestId("param-new-number").click();
    await page.getByTestId("param-new-expression").click();
    await page.keyboard.type(formula);
    await settleMotion(page);
    await page.screenshot({ path: info.outputPath(`shelf-new-${lang}.png`) });
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("param-new")).toHaveCount(0);
    expect(await parameter(page, faecher)).toMatchObject({ expression: formula, value: { value: 1, unit: "number" } });

    // The number of the pattern is the name of the parameter. The window steps aside for the dialog and comes back.
    await page.getByTestId(`timeline-step-${pattern.result!["feature"] as string}`).dblclick();
    await page.getByTestId("pattern-count1").click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(faecher);
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    await expect(win(page)).toBeVisible();
    await expect.poll(bodies).toBe(1);

    const width = (await parameter(page, breite)).id;
    const shelves = (await parameter(page, faecher)).id;
    for (const [text, count] of [["200 mm", 2], ["300 mm", 3], ["299 mm", 2], ["199 mm", 1], ["300 mm", 3], ["100 mm", 1]] as const) {
      await page.getByTestId(`param-expression-${width}`).click();
      await page.keyboard.press("Control+A");
      await page.keyboard.type(text);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId(`param-value-${shelves}`)).toHaveText(String(count));
      await expect.poll(bodies, { message: `${breite} = ${text}` }).toBe(count);
      if (text === "300 mm") await page.screenshot({ path: info.outputPath(`shelf-300-${lang}.png`) });
    }

    // A wrong formula: the exact message while it is typed, and the model stays as it was.
    const held = await stored(page);
    await page.getByTestId(`param-expression-${shelves}`).click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type(formula.slice(0, -1));
    await expect(page.getByTestId("param-message")).toHaveAttribute("data-kind", "error");
    await page.keyboard.press("Enter");
    expect(await stored(page)).toEqual(held);
    expect(await bodies()).toBe(1);
    await page.screenshot({ path: info.outputPath(`shelf-wrong-${lang}.png`) });
  });
