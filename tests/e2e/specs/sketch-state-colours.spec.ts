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
  };
}

const tokensOf = (mode: Mode) => getTheme("praezision").tokens[mode];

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
  /** The pixel around p that is closest to `colour`: the line's own colour, wherever the anti-aliasing put it (3 px each way). */
  const closest = (p: { x: number; y: number }, colour: Rgb): number => {
    let best = Infinity;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) best = Math.min(best, colourDistance(pixel({ x: p.x + dx, y: p.y + dy }), colour));
    return best;
  };
  return { pixel, closest };
}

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
    expect(band.closest(edge, under), "the bottom edge is drawn in the colour of the under-constrained lines").toBeLessThan(40);
    expect(band.closest(edge, hexToRgb(tokens.sketchFullBlue)), "and it is no longer the old blue").toBeGreaterThan(60);
    expect(band.closest(edge, hexToRgb(tokens.sketchFull)), "nor the green of a fully constrained line").toBeGreaterThan(60);
    // The inner band: right inside the contour the ground is tinted (reddish), further in the middle of the area it is not.
    const inside = band.pixel(await at(page, -40, 20, 0, -3.5));
    expect(colourDistance(inside, bg), "a band along the inside of the closed loop").toBeGreaterThan(14);
    expect(inside[0] - inside[2], "in the tone of the under-constrained lines (reddish)").toBeGreaterThan(mode === "light" ? 4 : 2);
    expect(colourDistance(band.pixel(await at(page, -40, 35)), bg), "the middle of the area stays empty").toBeLessThan(10);

    await setFill(page);
    await expect.poll(async () => colourDistance((await shoot(page)).pixel(await at(page, -40, 35)), bg)).toBeGreaterThan(12);
    const fill = await shoot(page);
    const middle = fill.pixel(await at(page, -40, 35));
    expect(middle[0] - middle[2], "the area is filled in the tone of the under-constrained lines").toBeGreaterThan(mode === "light" ? 4 : 2);
    expect(colourDistance(fill.pixel(await at(page, -40, 20, 0, 40)), bg), "outside the loop nothing").toBeLessThan(10);
    expect(app.errors).toEqual([]);
  });
}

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
  expect(band.closest(await at(page, -40, 20), hexToRgb(tokens.sketchUnder)), "the open chain is drawn light red").toBeLessThan(40);
  expect(colourDistance(band.pixel(await at(page, -40, 20, 0, -4)), bg), "no band beside it").toBeLessThan(10);
  expect(colourDistance(band.pixel(await at(page, -40, 35)), bg), "no area where nothing is closed").toBeLessThan(10);
  await setFill(page);
  const fill = await shoot(page);
  expect(colourDistance(fill.pixel(await at(page, -40, 35)), bg), "no fill either").toBeLessThan(10);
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
    const edge = await at(page, -30, 0);
    expect(shot.closest(edge, hexToRgb(tokens.sketchFull)), "fully constrained lines are green").toBeLessThan(40);
    expect(shot.closest(edge, hexToRgb(tokens.sketchUnder)), "not the under-constrained red").toBeGreaterThan(60);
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
  expect(shot.closest(mid, hexToRgb(tokens.sketchOver)), "a conflicting line is drawn in the conflict colour").toBeLessThan(40);
  expect(shot.closest(mid, hexToRgb(tokens.sketchUnder)), "which is clearly not the under-constrained one").toBeGreaterThan(30);
  expect(app.errors).toEqual([]);
});
