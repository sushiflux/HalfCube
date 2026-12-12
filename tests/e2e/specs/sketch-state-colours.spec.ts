// The colours of a sketch by state, in the real window: under-constrained lines are a light red and every closed loop is highlighted
// whatever its state (inner band by default, the full area as the setting; the band and fill of a fully constrained loop stay
// green); an open chain gets no highlight; fully constrained lines are green; a conflict is a different, stronger colour. Light and dark.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { getTheme, type Mode } from "../../../app/src/theme/themes.ts";
import { document as sampleDocument, rectangle } from "../../fixtures/engine/cases.ts";

interface View {
  points: { id: string; x: number; y: number }[];
  lines: { id: string; p1: string; p2: string; state: string }[];
  dof: number;
}
interface Hooks {
  __halfcube?: {
    editor: {
      getView(): View;
      addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>;
      addLine(a: unknown, b: unknown): Promise<{ ok: boolean }>;
    } | null;
    layer: { toScreen(u: number, v: number): { x: number; y: number } } | null;
    viewport: { setGraphics(options: Record<string, unknown>): void } | null;
  };
}

const tokensOf = (mode: Mode) => getTheme("praezision").tokens[mode];

/** How far (largest channel difference) a pixel may be from the line colour mixed with the ground to count as that colour. */
const PIXEL_MATCH = 25;
/** The same for ruling a colour out: a line really in it is within a few levels of its mixtures, but a tint of the band beside the line can be a chance match at 25. */
const PIXEL_MATCH_STRICT = 12;
/** The least share of its colour at which some pixel shows that a line is there (the tint of the band beside it reaches about 0.15). */
const LINE_SHARE = 0.5;

async function openSketch(app: AppUnderTest, mode: Mode, extra = ""): Promise<Page> {
  const { page } = app;
  await app.open(`?screen=main&lang=en&theme=praezision&mode=${mode}${extra}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  return page;
}

/** The view turns to the sketch plane with a short animation; positions are only reliable once it has stopped. */
async function settled(page: Page): Promise<void> {
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => {
          const layer = (window as unknown as Hooks).__halfcube?.layer;
          const a = layer?.toScreen(0, 0);
          const b = layer?.toScreen(10, 10);
          return a && b ? `${a.x.toFixed(2)},${a.y.toFixed(2)},${b.x.toFixed(2)},${b.y.toFixed(2)}` : "";
        });
        still = now !== "" && now === last ? still + 1 : 0;
        last = now;
        return still;
      },
      { message: "the view kept moving after the sketch opened", intervals: [120], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
}

const readView = (page: Page): Promise<View> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.getView());

async function at(page: Page, u: number, v: number, dx = 0, dy = 0): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(
    ([a, b]) => {
      const layer = (window as unknown as Hooks).__halfcube?.layer;
      const host = document.querySelector("[data-testid='viewport']");
      if (!layer || !host) throw new Error("no sketch layer");
      const s = layer.toScreen(a, b);
      const r = host.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    },
    [u, v] as const,
  );
  return { x: p.x + dx, y: p.y + dy };
}

/** Pixels of the sketch view with the symbols and value labels hidden, so only the drawing is left. */
async function shoot(page: Page) {
  await page.getByRole("checkbox", { name: "Constraints" }).uncheck();
  await page.getByRole("checkbox", { name: "Dimensions" }).uncheck();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  const host = page.getByTestId("viewport-host");
  const img = decodePng(await host.screenshot());
  const box = (await host.boundingBox())!;
  const scale = img.width / box.width;
  const pixel = (p: { x: number; y: number }): Rgb => pixelAt(img, Math.round((p.x - box.x) * scale), Math.round((p.y - box.y) * scale));
  /**
   * How much of `colour` the line around p shows, 0 to 1, whatever its sub-pixel position. A line about two device pixels wide covers a
   * pixel only partly (a thin line is anti-aliased, so with the line on a pixel border no pixel shows its full colour, and in the light
   * themes, where the lines are far from the ground, even a quarter missing is a large step): a pixel of it is the ground mixed with the
   * line colour, `ground + share * (colour - ground)`. Of the pixels around p (3 px each way) those within `tolerance` of such a mixture
   * (largest channel difference, share clamped to 0 .. 1) are in the colour; the answer is the largest share among them, 0 when none is.
   * Another colour is not near its own mixture at any share, so it answers about 0.
   */
  const shareOf = (p: { x: number; y: number }, colour: Rgb, ground: Rgb, tolerance = PIXEL_MATCH): number => {
    const m = [colour[0] - ground[0], colour[1] - ground[1], colour[2] - ground[2]] as const;
    const mm = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
    let best = 0;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const q = pixel({ x: p.x + dx, y: p.y + dy });
        const d = [q[0] - ground[0], q[1] - ground[1], q[2] - ground[2]] as const;
        const share = Math.min(1, Math.max(0, (d[0] * m[0] + d[1] * m[1] + d[2] * m[2]) / mm));
        const off = Math.max(Math.abs(d[0] - share * m[0]), Math.abs(d[1] - share * m[1]), Math.abs(d[2] - share * m[2]));
        if (off <= tolerance && share > best) best = share;
      }
    }
    return best;
  };
  /** The pixel around p that is closest to `colour` (3 px each way): the core of a line that is wide enough to have one. */
  const nearest = (p: { x: number; y: number }, colour: Rgb): Rgb => {
    let best: Rgb = pixel(p);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const q = pixel({ x: p.x + dx, y: p.y + dy });
      if (colourDistance(q, colour) < colourDistance(best, colour)) best = q;
    }
    return best;
  };
  /** The largest channel difference between this picture and `other` inside the rectangle (page coordinates, 1 px grown). */
  const differenceFrom = (other: { image: ReturnType<typeof decodePng> }, rect: { x0: number; y0: number; x1: number; y1: number }): number => {
    let worst = 0;
    for (let y = Math.floor((rect.y0 - box.y) * scale) - 1; y <= Math.ceil((rect.y1 - box.y) * scale) + 1; y++) {
      for (let x = Math.floor((rect.x0 - box.x) * scale) - 1; x <= Math.ceil((rect.x1 - box.x) * scale) + 1; x++) {
        worst = Math.max(worst, colourDistance(pixelAt(img, x, y), pixelAt(other.image, x, y)));
      }
    }
    return worst;
  };
  return { pixel, shareOf, nearest, image: img, differenceFrom };
}

/**
 * A place (mm) inside the rectangle the tests draw (-60, 20 to -20, 50) that lies on no grid line: the lines run every 10 mm (at (-40, 35) the pixel is one of
 * the line x = -40, and how much of its colour a pixel shows depends on where in the pixel the line falls, so on the size of the window). The band and the
 * places beside an edge are sampled at the same u.
 */
const OFF_GRID = { u: -42.5, v: 32.5 };

const statusOf = (page: Page) => page.getByTestId("sketch-status");

async function setFill(page: Page): Promise<void> {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-tab-sketch").click();
  await page.getByTestId("sketch-fill-fill").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}

for (const mode of ["light", "dark"] as const) {
  test(`an under-constrained closed rectangle: light red lines, the band inside, and the full area as the setting (${mode})`, async ({ app }) => {
    const tokens = tokensOf(mode);
    const page = await openSketch(app, mode);
    const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addRectangle({ x: -60, y: 20 }, { x: -20, y: 50 }));
    expect(drawn.ok).toBe(true);
    await expect(statusOf(page)).toHaveAttribute("data-status", "under", { timeout: 15_000 });
    await expect(page.getByTestId("sketch-status-word")).toHaveText("Under-defined");
    await page.keyboard.press("Escape");
    const bg = hexToRgb(tokens.viewport);
    const under = hexToRgb(tokens.sketchUnder);

    const band = await shoot(page);
    const edge = await at(page, -40, 20);
    expect(band.shareOf(edge, under, bg), "the bottom edge is drawn in the colour of the under-constrained lines").toBeGreaterThan(LINE_SHARE);
    expect(band.shareOf(edge, hexToRgb(tokens.sketchFullBlue), bg, PIXEL_MATCH_STRICT), "and it is no longer the old blue").toBeLessThan(LINE_SHARE);
    expect(band.shareOf(edge, hexToRgb(tokens.sketchFull), bg, PIXEL_MATCH_STRICT), "nor the green of a fully constrained line").toBeLessThan(LINE_SHARE);
    // The inner band: right inside the contour the ground is tinted (reddish), further in the middle of the area it is not.
    const inside = band.pixel(await at(page, OFF_GRID.u, 20, 0, -3.5));
    expect(colourDistance(inside, bg), "a band along the inside of the closed loop").toBeGreaterThan(14);
    expect(inside[0] - inside[2], "in the tone of the under-constrained lines (reddish)").toBeGreaterThan(mode === "light" ? 4 : 2);
    expect(colourDistance(band.pixel(await at(page, OFF_GRID.u, OFF_GRID.v)), bg), "the middle of the area stays empty").toBeLessThan(10);

    await setFill(page);
    await expect.poll(async () => colourDistance((await shoot(page)).pixel(await at(page, OFF_GRID.u, OFF_GRID.v)), bg)).toBeGreaterThan(12);
    const fill = await shoot(page);
    const middle = fill.pixel(await at(page, OFF_GRID.u, OFF_GRID.v));
    expect(middle[0] - middle[2], "the area is filled in the tone of the under-constrained lines").toBeGreaterThan(mode === "light" ? 4 : 2);
    expect(colourDistance(fill.pixel(await at(page, OFF_GRID.u, 20, 0, 40)), bg), "outside the loop nothing").toBeLessThan(10);
    expect(app.errors).toEqual([]);
  });
}

test("the drawing of a sketch does not depend on tone mapping, environment light, ground shadow or ambient occlusion", async ({ app }) => {
  // Lines, band and fill are work graphics: their colours come from the theme alone. The effects of the graphics levels light and shade the
  // bodies; none of them may reach the sketch (the colour set for a line would not be the one on the screen, and its contrast with the ground
  // would no longer be the one the theme guarantees).
  const page = await openSketch(app, "light");
  const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addRectangle({ x: -60, y: 20 }, { x: -20, y: 50 }));
  expect(drawn.ok).toBe(true);
  await page.keyboard.press("Escape");
  await setFill(page);
  const plain = { toneMapping: false, environment: false, groundShadow: false, shadowMapSize: 2048, resolutionScale: 1, restSamples: 0, ambientOcclusion: false, reflections: false };
  const effects = { ...plain, toneMapping: true, environment: true, groundShadow: true, ambientOcclusion: true };
  const setGraphics = (g: typeof plain) => page.evaluate((x) => (window as unknown as Hooks).__halfcube!.viewport!.setGraphics(x), g);
  await setGraphics(plain);
  await page.waitForTimeout(800);
  const without = await shoot(page);
  await setGraphics(effects);
  await page.waitForTimeout(1500);
  const withEffects = await shoot(page);
  const [a, b] = [await at(page, -60, 20), await at(page, -20, 50)];
  const rect = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
  expect(withEffects.differenceFrom(without, rect), "the lines and the fill look the same with every effect on").toBeLessThanOrEqual(2);
  expect(app.errors).toEqual([]);
});

test("an open chain of lines is light red and gets no highlight, band or fill", async ({ app }) => {
  const tokens = tokensOf("light");
  const page = await openSketch(app, "light");
  const ok = await page.evaluate(async () => {
    const editor = (window as unknown as Hooks).__halfcube!.editor!;
    await editor.addLine({ x: -60, y: 20 }, { x: -20, y: 20 });
    const end = editor.getView().points[1]!.id;
    return editor.addLine({ snap: end }, { x: -20, y: 50 });
  });
  expect(ok.ok).toBe(true);
  await page.keyboard.press("Escape");
  const bg = hexToRgb(tokens.viewport);
  const band = await shoot(page);
  expect(band.shareOf(await at(page, -40, 20), hexToRgb(tokens.sketchUnder), bg), "the open chain is drawn light red").toBeGreaterThan(LINE_SHARE);
  expect(colourDistance(band.pixel(await at(page, OFF_GRID.u, 20, 0, -4)), bg), "no band beside it").toBeLessThan(10);
  expect(colourDistance(band.pixel(await at(page, OFF_GRID.u, OFF_GRID.v)), bg), "no area where nothing is closed").toBeLessThan(10);
  await setFill(page);
  const fill = await shoot(page);
  expect(colourDistance(fill.pixel(await at(page, OFF_GRID.u, OFF_GRID.v)), bg), "no fill either").toBeLessThan(10);
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`a fully constrained rectangle stays green with its band, and differs from the under-constrained one (${mode})`, async ({ app }) => {
    const tokens = tokensOf(mode);
    const page = await openSketch(app, mode);
    await page.getByTestId("tool-rectangle").click();
    const o = await at(page, 0, 0);
    await page.mouse.move(o.x, o.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.move(o.x - 120, o.y - 70, { steps: 4 });
    await page.keyboard.press("6");
    await page.keyboard.type("0");
    await page.keyboard.press("Tab");
    await page.keyboard.type("40");
    await page.keyboard.press("Enter");
    await expect(statusOf(page)).toHaveAttribute("data-status", "full", { timeout: 15_000 });
    await page.keyboard.press("Escape");
    const bg = hexToRgb(tokens.viewport);
    const shot = await shoot(page);
    // The left edge: the bottom one lies on the origin axis, whose red is no help for telling green from the under-constrained red.
    const edge = await at(page, -60, 20);
    expect(shot.shareOf(edge, hexToRgb(tokens.sketchFull), bg), "fully constrained lines are green").toBeGreaterThan(LINE_SHARE);
    expect(shot.shareOf(edge, hexToRgb(tokens.sketchUnder), bg, PIXEL_MATCH_STRICT), "not the under-constrained red").toBeLessThan(LINE_SHARE);
    const inside = shot.pixel(await at(page, -30, 0, 0, -3.5));
    expect(colourDistance(inside, bg)).toBeGreaterThan(14);
    expect(inside[1], "the band is green").toBeGreaterThan(inside[0]);
    expect(app.errors).toEqual([]);
  });
}

test("a conflict is a different colour than the under-constrained lines, and the sketch says so", async ({ app }) => {
  const tokens = tokensOf("light");
  const conflicting = sampleDocument(rectangle(3));
  const feature = conflicting.timeline[0] as { sketch: { constraints: unknown[] } };
  feature.sketch.constraints.push({ id: "d9", kind: "distance", refs: ["l1"], value: { value: 70, unit: "mm" }, driving: true, label: { x: 0, y: 0 } });
  const { page } = app;
  await app.open("?screen=main&lang=en&theme=praezision&mode=light");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), ["halfcube.session.document.2", serializeDocument(conflicting as never)]);
  await page.goto(app.url("/index.html?screen=main&lang=en&theme=praezision&mode=light&sketch=f1"));
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page)).toHaveAttribute("data-status", "over", { timeout: 30_000 });
  await settled(page);
  const view = await readView(page);
  const over = view.lines.find((l) => l.state === "over");
  expect(over, "a line is marked as conflicting").toBeDefined();
  const a = view.points.find((p) => p.id === over!.p1)!;
  const b = view.points.find((p) => p.id === over!.p2)!;
  const shot = await shoot(page);
  const mid = await at(page, (a.x + b.x) / 2, (a.y + b.y) / 2);
  // The conflict line is the thick one: some pixel shows its full colour. Its anti-aliased fringe is a blend with the ground and
  // passes through the under-constrained colour on its way, so only that core says which colour the line has.
  const core = shot.nearest(mid, hexToRgb(tokens.sketchOver));
  expect(colourDistance(core, hexToRgb(tokens.sketchOver)), "a conflicting line is drawn in the conflict colour").toBeLessThan(40);
  expect(colourDistance(core, hexToRgb(tokens.sketchUnder)), "which is clearly not the under-constrained one").toBeGreaterThan(30);
  expect(app.errors).toEqual([]);
});

test("the colour for fully constrained is 'auto': blue only in Farbsicher light, green elsewhere; an explicit green wins and survives a reload", async ({ app }) => {
  const { page } = app;
  // Only the sketch: the extruded body of the fixture would stand in front of the lines.
  const fully = sampleDocument(rectangle(3));
  fully.timeline.splice(1);
  fully.components[0]!.bodies = [];
  // No theme or mode parameter: the dev override would hide what the settings dialog chooses.
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), ["halfcube.session.document.2", serializeDocument(fully as never)]);
  await page.goto(app.url("/index.html?screen=main&lang=en&sketch=f1"));
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
  await expect(statusOf(page)).toHaveAttribute("data-status", "full", { timeout: 30_000 });
  await settled(page);

  const choose = async (theme: string, mode: "light" | "dark") => {
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-display").click();
    await page.getByTestId(`mode-${mode}`).click();
    await page.getByTestId(`theme-${theme}`).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
    await page.getByTestId("settings-tab-sketch").click();
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  };
  /** The right edge of the 60 x 40 mm rectangle (the left one lies on the origin axis) is drawn in `colour` (a token of the current theme), and not in the other full-state colour. */
  const expectDrawn = async (mode: "light" | "dark", want: "sketchFull" | "sketchFullBlue") => {
    const tokens = getTheme("farbsicher").tokens[mode];
    const other = want === "sketchFull" ? "sketchFullBlue" : "sketchFull";
    const bg = hexToRgb(tokens.viewport);
    const edge = await at(page, 60, 20);
    await expect
      .poll(async () => (await shoot(page)).shareOf(edge, hexToRgb(tokens[want]), bg), { message: `the loop is drawn in ${want}` })
      .toBeGreaterThan(LINE_SHARE);
    expect((await shoot(page)).shareOf(edge, hexToRgb(tokens[other]), bg, PIXEL_MATCH_STRICT), `and not in ${other}`).toBeLessThan(LINE_SHARE);
  };

  // Farbsicher light: the effective choice shown is blue, and the loop is blue.
  await choose("farbsicher", "light");
  await expect(page.getByTestId("sketch-colour-blue")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("sketch-colour-green")).toHaveAttribute("aria-checked", "false");
  expect(app.settings.read("settings.sketchColour")).not.toBe("green");
  await close();
  await expectDrawn("light", "sketchFullBlue");

  // Farbsicher dark: green.
  await choose("farbsicher", "dark");
  await expect(page.getByTestId("sketch-colour-green")).toHaveAttribute("aria-checked", "true");
  await close();
  await expectDrawn("dark", "sketchFull");

  // An explicit green in Farbsicher light wins and stays after a reload.
  await choose("farbsicher", "light");
  await page.getByTestId("sketch-colour-green").click();
  await expect.poll(() => app.settings.read("settings.sketchColour")).toBe("green");
  await close();
  await expectDrawn("light", "sketchFull");
  await page.reload();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "farbsicher");
  await expect(page.locator("html")).toHaveAttribute("data-mode", "light");
  await settled(page);
  await expectDrawn("light", "sketchFull");
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-tab-sketch").click();
  await expect(page.getByTestId("sketch-colour-green")).toHaveAttribute("aria-checked", "true");
  expect(app.errors).toEqual([]);
});
