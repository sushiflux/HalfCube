// The tool "Measure" in the real program: what one pick and two picks of every kind that is handled differently say, against bodies of known size; the three
// displays with the drawing in the view; copying; Esc, right-click and the third click; a model that changes while something is measured; both languages, mm
// and inch. The sizes are those of measureScene (support/inspect.ts).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { addAnalysis, backendLabel, command, idle, look, measureScene, openScene, renderers, type OpenInspect, type V3 } from "../support/inspect.ts";
import { expectNotTruncated } from "../support/layout.ts";
import { clientOf } from "../support/section.ts";
import type { AppUnderTest } from "../support/fixtures.ts";

const LOOKS = { ruler: "measure-palette", dimension: "measure-strip", leader: "measure-card" } as const;

/** Places to click, all seen from the front, the right and above. */
const AT = {
  cubeTop: [-30, 3, 20], cubeFront: [-30, -10, 9], cubeRight: [-20, 2, 9], cubeEdge: [-30, -10, 20], cubeCorner: [-20, -10, 20],
  postWall: [34, -Math.sqrt(84), 12], postTop: [30, 3, 30], postEdge: [30, -10, 30],
  origin: [0, 0, 0], line: [-12, -50, 0], circle: [40, -58, 0], ellipse: [70, -56, 0],
} as const satisfies Record<string, V3>;

async function start(app: AppUnderTest, o: OpenInspect & { settings?: Record<string, unknown> } = {}): Promise<Page> {
  const { page } = app;
  // The places to click are aimed at in the perspective view (the program starts orthographic, where the hint lies over some of them).
  await openScene(app, await page.context().newCDPSession(page), measureScene(o.settings), 2, { scale: 1, ...o, set: { startProjection: "perspective", ...o.set } });
  // The scene left of the palette and above the strip.
  await look(page, [30, -25, 0], [0.45, -0.75, 0.6], 230);
  await page.getByTestId("tool-measure").click();
  await expect(page.getByTestId("measure-hint")).toBeVisible();
  return page;
}

async function pick(page: Page, at: V3, o: { shift?: boolean } = {}): Promise<void> {
  const c = await clientOf(page, at);
  await page.mouse.move(c.x - 6, c.y - 4);
  await page.mouse.move(c.x, c.y);
  if (o.shift) await page.keyboard.down("Shift");
  await page.mouse.click(c.x, c.y);
  if (o.shift) await page.keyboard.up("Shift");
}

async function clear(page: Page): Promise<void> {
  const c = await clientOf(page, [0, -90, 0]);
  await page.mouse.click(c.x, c.y, { button: "right" });
  await expect(page.getByTestId("measure-picked")).toHaveCount(0);
}

const value = (page: Page, row: string) => page.getByTestId(`measure-row-${row}`).locator("dd");
const picked = (page: Page) => page.getByTestId("measure-picked").locator("li");
const notes = (page: Page) => page.getByTestId("measure-notes");
const timeline = (page: Page) => page.evaluate(() => JSON.stringify((window as unknown as { __halfcube: { model: { document: { getSnapshot(): unknown } } } }).__halfcube.model.document.getSnapshot()));

/** The numbers of the rows that are shown, with their units. */
async function expectRows(page: Page, rows: Record<string, string | RegExp>): Promise<void> {
  for (const [id, text] of Object.entries(rows)) await expect(value(page, id), id).toHaveText(text);
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const renderer of renderers) {
  test.describe(backendLabel(renderer), () => {
    test("one pick of every kind says what it is and its exact numbers", async ({ app }) => {
      test.setTimeout(120_000);
      const page = await start(app, { renderer });
      const one = async (name: string, at: V3, rows: Record<string, string | RegExp>, shift = false) => {
        await test.step(name, async () => {
          await pick(page, at, { shift });
          await expect(picked(page)).toHaveText([new RegExp(`${name}$`)]);
          await expectRows(page, rows);
          await clear(page);
        });
      };
      await one("Face of Cube", AT.cubeTop, { area: "400 mm²", boundary: "80 mm", direction: "0 · 0 · 1" });
      await one("Edge of Cube", AT.cubeEdge, { length: "20 mm" });
      await one("Corner of Cube", AT.cubeCorner, { position: "X −20 · Y −10 · Z 20 mm" });
      await one("Body Cube", AT.cubeTop, { volume: "8000 mm³", area: "2400 mm²" }, true);
      await one("Face of Post", AT.postWall, { area: "1884.956 mm²", radius: "10 mm", diameter: "20 mm" });
      await one("Edge of Post", AT.postEdge, { length: "62.832 mm", radius: "10 mm", diameter: "20 mm", centre: "X 30 · Y 0 · Z 30 mm" });
      await one("Origin", AT.origin, { position: "X 0 · Y 0 · Z 0 mm" });
      await one("Line in Outline", AT.line, { length: "40 mm" });
      await one("Circle in Outline", AT.circle, { radius: "8 mm", diameter: "16 mm", length: "50.265 mm", centre: "X 40 · Y −50 · Z 0 mm" });
      // Something without a size of this kind changes nothing and says so.
      await pick(page, AT.ellipse);
      await expect(notes(page)).toContainText("This cannot be measured.");
      await expect(picked(page)).toHaveCount(0);
    });

    test("two picks: distance, its parts along the axes, the angle, and what is special about the two", async ({ app }) => {
      test.setTimeout(120_000);
      const page = await start(app, { renderer });
      const two = async (name: string, a: V3, b: V3, rows: Record<string, string | RegExp>, note?: RegExp) => {
        await test.step(name, async () => {
          await pick(page, a);
          await expect(picked(page)).toHaveCount(1);
          await pick(page, b);
          await expect(picked(page)).toHaveCount(2);
          await expectRows(page, rows);
          if (note) await expect(notes(page)).toContainText(note);
          await clear(page);
        });
      };
      await two("a flat face and a round one", AT.cubeRight, AT.postWall, { distance: "40 mm", dx: "40 mm", dy: "0 mm", dz: "0 mm" });
      await two("two parallel faces", AT.cubeTop, AT.postTop, { distance: "41.231 mm", dz: "10 mm", angle: "0°" }, /parallel/);
      await two("two faces that meet", AT.cubeTop, AT.cubeFront, { distance: "0 mm", angle: "90°", sharedEdge: "20 mm" }, /shared edge/);
      await two("a corner and the origin", AT.cubeCorner, AT.origin, { distance: "30 mm", dx: "20 mm", dy: "10 mm", dz: "−20 mm" });
      await two("a line and a circle of a sketch", AT.line, AT.circle, { distance: "30 mm" }, /measured by their centre/);
      await two("the same thing twice", AT.cubeTop, AT.cubeTop, { distance: "0 mm", angle: "0°" }, /same object twice/);
    });
  });
}

for (const measureLook of ["ruler", "dimension", "leader"] as const) {
  test(`display ${measureLook}: the numbers and the drawing in the view, which follows the camera`, async ({ app }) => {
    test.setTimeout(120_000);
    const page = await start(app, { set: { measureLook } });
    const panel = page.getByTestId(LOOKS[measureLook]);
    await pick(page, AT.cubeCorner);
    await pick(page, AT.origin);
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("measure-row-distance")).toContainText("30 mm");
    for (const [id, text] of [["dx", "20 mm"], ["dy", "10 mm"], ["dz", "−20 mm"]] as const) await expect(panel.getByTestId(`measure-row-${id}`)).toContainText(text);
    for (const other of Object.values(LOOKS)) if (other !== LOOKS[measureLook]) await expect(page.getByTestId(other)).toHaveCount(0);
    // The drawing ends at the two measured places, also after the camera was turned.
    const ends = async () => {
      const a = await clientOf(page, AT.cubeCorner), b = await clientOf(page, AT.origin);
      return page.getByTestId("measure-drawing").evaluate((svg, [p, q]) => {
        const box = svg.getBoundingClientRect();
        const places = [...svg.querySelectorAll("line, path, circle")].flatMap((e) => {
          const r = e.getBoundingClientRect();
          return [[r.left, r.top], [r.right, r.bottom], [r.left, r.bottom], [r.right, r.top], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]];
        });
        const nearest = (c: { x: number; y: number }) => Math.min(...places.map(([x, y]) => Math.hypot(x! - c.x, y! - c.y)));
        return { size: box.width, a: nearest(p!), b: nearest(q!) };
      }, [a, b]);
    };
    const follows = async () => {
      await expect.poll(async () => { const e = await ends(); return Math.max(e.a, e.b); }, { message: "how far the drawing ends from the measured places (px)" }).toBeLessThan(6);
    };
    await follows();
    await look(page, [30, -25, 0], [0.8, -0.5, 0.5], 260);
    await idle(page);
    await follows();
  });
}

for (const lang of ["de", "en"] as const) {
  for (const measureLook of ["ruler", "dimension", "leader"] as const) {
    test(`${lang}, ${measureLook}: nothing of the panel is cut or sticks out, and it stays inside the view`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await start(app, { lang, set: { measureLook } });
      const panel = page.getByTestId(LOOKS[measureLook]);
      const check = async (what: string) => {
        await idle(page);
        // All places of one moment: the panel gets another width with every answer.
        const out = await panel.evaluate((el) => {
          const p = el.getBoundingClientRect(), v = document.querySelector('[data-testid="measure-layer"]')!.getBoundingClientRect();
          const buttons = [...el.querySelectorAll("button")].map((b) => ({ label: (b.textContent ?? "").trim(), over: b.getBoundingClientRect().right - p.right }));
          return { left: v.left - p.left, right: p.right - v.right, bottom: p.bottom - v.bottom, buttons };
        });
        for (const side of ["left", "right", "bottom"] as const) expect.soft(out[side], `${what}: how far the panel sticks out of the view, ${side}`).toBeLessThanOrEqual(0.5);
        for (const b of out.buttons) expect.soft(b.over, `${what}: how far the button "${b.label}" sticks out of the panel`).toBeLessThanOrEqual(0.5);
        for (const button of await panel.getByRole("button").all()) await expectNotTruncated(button, what);
      };
      await pick(page, AT.cubeCorner);
      await expect(panel.getByTestId("measure-row-position")).toBeVisible();
      await check("one pick");
      await pick(page, AT.origin);
      await expect(panel.getByTestId("measure-row-distance")).toBeVisible();
      await check("two picks");
    });
  }
}

test("copying gives every value with what was picked, in cells of a table; without a pick there is nothing to copy", { tag: "@clipboard" }, async ({ app }) => {
  const page = await start(app);
  await expect(page.getByTestId("measure-palette").getByRole("button", { name: /copy/i })).toBeDisabled();
  await pick(page, AT.cubeRight);
  await pick(page, AT.postWall);
  await expectRows(page, { distance: "40 mm" });
  await page.getByTestId("measure-palette").getByRole("button", { name: /copy/i }).click();
  await expect.poll(() => app.readClipboard()).toContain("Distance	40	mm");
  const text = await app.readClipboard();
  for (const line of ["Measure", "A	Face of Cube", "B	Face of Post", "Distance	40	mm", "ΔX	40	mm", "ΔY	0	mm", "ΔZ	0	mm"]) expect(text.split(/\r?\n/)).toContain(line);
});

test("a third click starts anew; right-click and Esc clear first, then Esc leaves; the document is never touched", async ({ app }) => {
  const page = await start(app);
  const before = await timeline(page);
  await pick(page, AT.cubeTop);
  await pick(page, AT.postTop);
  await expect(picked(page)).toHaveCount(2);
  await pick(page, AT.cubeEdge);
  await expect(picked(page)).toHaveText([/Edge of Cube$/]);
  await expectRows(page, { length: "20 mm" });

  await clear(page);
  // With nothing picked a right-click does nothing: the tool stays.
  const free = await clientOf(page, [0, -90, 0]);
  await page.mouse.click(free.x, free.y, { button: "right" });
  await expect(page.getByTestId("measure-hint")).toBeVisible();

  await pick(page, AT.cubeTop);
  await expect(picked(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(picked(page)).toHaveCount(0);
  await expect(page.getByTestId("measure-hint")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("measure-hint")).toHaveCount(0);
  await expect(page.getByTestId("measure-palette")).toHaveCount(0);

  expect(await timeline(page)).toBe(before);
  await page.keyboard.press("Control+z");
  expect(await timeline(page)).toBe(before);
});

test("the model changes while something is measured: the number follows, and a thing that is gone is taken out with a word about it", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await start(app);
  await page.keyboard.press("Escape");
  // The cube grows to 40 mm: its right side moves from x = -20 to x = -10. Undo and redo go back and forth between the two while it is measured.
  await command(page, "box.edit", { feature: "f1", width: { value: 40, unit: "mm" } });
  await page.getByTestId("tool-measure").click();
  await pick(page, [-10, 2, 9]);
  await pick(page, AT.postWall);
  await expectRows(page, { distance: "30 mm", dx: "30 mm" });
  await command(page, "edit.undo", {});
  await expectRows(page, { distance: "40 mm", dx: "40 mm" });
  await command(page, "edit.redo", {});
  await expectRows(page, { distance: "30 mm" });
  await command(page, "timeline.delete", { steps: ["f2"] });
  await expect(picked(page)).toHaveText([/Face of Cube$/]);
  await expect(notes(page)).toContainText("no longer there");
  await expectRows(page, { area: "400 mm²" });
});

test("measuring and choosing something for an analysis never take the same click: starting one ends the other", async ({ app }) => {
  const page = await start(app);
  await pick(page, AT.cubeTop);
  await expect(picked(page)).toHaveCount(1);
  await expect(page.getByTestId("status-bar")).toContainText("Face of Cube");
  // Measuring only reads: undo and the unit need nothing to be confirmed first.
  await expect(page.locator("body")).not.toContainText("Confirm the running function");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await addAnalysis(page, "draft");
  await page.getByTestId("tool-measure").click();
  await pick(page, AT.cubeTop);
  await page.getByTestId("analysis-pick-direction").click();
  await expect(page.getByTestId("measure-hint")).toHaveCount(0);
  await expect(page.getByTestId("analysis-pick-direction")).toHaveText("Done");

  // The other way round: the click is measured and changes nothing of the analysis.
  await page.getByTestId("tool-measure").click();
  await expect(page.getByTestId("analysis-pick-direction")).not.toHaveText("Done");
  const before = await timeline(page);
  await pick(page, AT.postTop);
  await expect(picked(page)).toHaveText([/Face of Post$/]);
  expect(await timeline(page)).toBe(before);
  // The tool keeps its picks: an edge can still be chosen as the second one.
  await pick(page, AT.postEdge);
  await expect(picked(page)).toHaveText([/Face of Post$/, /Edge of Post$/]);
});

test("a command changes the size of a measured body: the face is still there, so it stays picked and the number follows", async ({ app }) => {
  const page = await start(app);
  await pick(page, AT.cubeRight);
  await pick(page, AT.postWall);
  await expectRows(page, { distance: "40 mm" });
  await command(page, "box.edit", { feature: "f1", width: { value: 40, unit: "mm" } });
  await expect(picked(page)).toHaveCount(2);
  await expectRows(page, { distance: "30 mm" });
});

for (const [lang, unit, texts] of [
  ["de", "mm", { face: /Fläche von Cube$/, area: "1884,956 mm²", radius: "10 mm", distance: "41,231 mm" }],
  ["en", "in", { face: /Face of Cube$/, area: /^2\.92\d* in²$/, radius: /^0\.39\d* in$/, distance: /^1\.62\d* in$/ }],
  ["de", "in", { face: /Fläche von Cube$/, area: /^2,92\d* in²$/, radius: /^0,39\d* in$/, distance: /^1,62\d* in$/ }],
] as const) {
  test(`${lang}, ${unit}: numbers with the decimal sign of the language and the unit of the document`, async ({ app }) => {
    const page = await start(app, { lang, settings: { lengthUnit: unit } });
    await pick(page, AT.postWall);
    await expectRows(page, { area: texts.area, radius: texts.radius });
    await clear(page);
    await pick(page, AT.cubeTop);
    await expect(picked(page)).toHaveText([texts.face]);
    await pick(page, AT.postTop);
    await expectRows(page, { distance: texts.distance });
  });
}
