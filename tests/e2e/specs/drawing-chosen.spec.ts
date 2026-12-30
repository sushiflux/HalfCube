// What is chosen on the sheet of the program: its bar stands beside it and not on it, only one thing is chosen at a time whoever it belongs to, the number that is being
// changed is framed as it will be, and an exploded view keeps a scale at which all of it is on the sheet. In light and dark, in German and English.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const fixture = (name: string): HalfCubeDocument => (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", `${name}.json`), "utf8")) as { document: HalfCubeDocument }).document;
const shots = join(repoRoot, "_build", "drawing-chosen");

type Hooks = {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument; undo(): void }; commands: { run(id: string, params: unknown, options: unknown): Promise<{ ok: boolean }> } } };
};
const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const sheets = async (page: Page): Promise<readonly DrawingSheet[]> => (await documentOf(page)).drawings![0]!.sheets;
const run = (page: Page, id: string, params: unknown) => page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values, { source: "ui" }), [id, params] as const);
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 120_000 });
};
const apart = async (a: Locator, b: Locator): Promise<boolean> => {
  const [p, q] = [(await a.boundingBox())!, (await b.boundingBox())!];
  return p.x + p.width <= q.x + 0.5 || q.x + q.width <= p.x + 0.5 || p.y + p.height <= q.y + 0.5 || q.y + q.height <= p.y + 0.5;
};
const open = async (app: AppUnderTest, name: string, bodies: number, lang: "de" | "en", mode: "light" | "dark", width: number): Promise<Page> => {
  mkdirSync(shots, { recursive: true });
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), fixture(name), bodies, { lang, mode, scale: 1, size: { width, height: width === 1280 ? 760 : 1040 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  return page;
};

for (const [mode, lang, width] of [["light", "de", 1920], ["dark", "en", 1280]] as const) {
  const shot = (page: Page, name: string) => page.screenshot({ path: join(shots, `${name}-${mode}.png`), animations: "disabled" });

  test(`the bar beside each view, and the frame around the new number (${mode}, ${lang}, ${width})`, async ({ app }) => {
    test.setTimeout(240_000);
    const page = await open(app, "bracket", 1, lang, mode, width), bar = page.getByTestId("sheet-bar");
    for (const view of (await sheets(page))[0]!.views) {
      if (view.off) continue;
      const hit = page.getByTestId(`sheet-view-${view.id}`);
      await hit.focus();
      await page.keyboard.press("Enter");
      await expect(bar).toBeVisible();
      expect(await apart(bar, hit), view.kind).toBe(true);
      await shot(page, `bar-${view.kind}`);
      await page.keyboard.press("Escape");
      await expect(bar).toHaveCount(0);
    }
    const first = (await sheets(page))[0]!.dimensions.find((d) => d.kind === "distance")!, hit = page.getByTestId(`sheet-dimension-${first.id}`);
    await hit.focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("tol-kind-even").click();
    const before = (await hit.boundingBox())!;
    const at = (await page.getByTestId("tol-value").boundingBox())!;
    await page.getByTestId("tol-value").fill("0,125");
    await shot(page, "tolerance");
    // The number got longer, and its frame with it. The bar did not move under the hand that types.
    await expect.poll(async () => Math.max((await hit.boundingBox())!.width - before.width, (await hit.boundingBox())!.height - before.height)).toBeGreaterThan(4);
    expect((await page.getByTestId("tol-value").boundingBox())!).toMatchObject({ x: at.x, y: at.y });
    expect(app.errors).toEqual([]);
  });

  test(`only one thing is chosen, and what an exploded view offers (${mode}, ${lang}, ${width})`, async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app, "cabinet-corner", 3, lang, mode, width), drawing = (await documentOf(page)).drawings![0]!;
    const main = drawing.sheets[0]!, corner = { x: 30, y: 30 };
    expect((await run(page, "drawing.shape.add", { id: drawing.id, sheet: main.id, kind: "rectangle", from: corner, to: { x: 60, y: 45 } })).ok).toBe(true);
    await ready(page);
    const balloon = page.getByTestId("sheet-balloon").first(), shape = page.getByTestId("sheet-hand-shape").first();
    const chosen = page.locator('[data-testid="drawing-stage"] [aria-pressed="true"][data-testid^="sheet-"]');
    await balloon.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-balloon-delete")).toBeVisible();
    await shape.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-hand-delete")).toBeVisible();
    await expect(page.getByTestId("sheet-balloon-delete")).toHaveCount(0);
    await shot(page, "hand-chosen");
    await balloon.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-balloon-delete")).toBeVisible();
    await expect(page.getByTestId("sheet-hand-delete")).toHaveCount(0);
    await shot(page, "balloon-chosen");
    const view = page.getByTestId(`sheet-view-${main.views[0]!.id}`);
    await view.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-bar")).toBeVisible();
    await expect(page.getByTestId("sheet-balloon-delete")).toHaveCount(0);
    expect(await chosen.count()).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");

    // On its own sheet: the scale of the view and its lines one by one, in the panel.
    await page.getByTestId("tool-drawingViews").click();
    await page.getByTestId("drawing-views-explosion").click();
    await expect(page.getByTestId("sheet-bar-explode")).toBeVisible({ timeout: 60_000 });
    await ready(page);
    const exploded = async () => (await sheets(page)).flatMap((s) => s.views).find((v) => v.explode)!;
    const { id } = await exploded();
    expect(await apart(page.getByTestId("sheet-bar"), page.getByTestId(`sheet-view-${id}`))).toBe(true);
    await shot(page, "exploded");
    await page.getByTestId("sheet-bar-more").click();
    const lines = page.getByTestId("sheet-bar-guide-list").getByRole("checkbox");
    await expect(lines.first()).toBeVisible();
    await shot(page, "panel");
    const panel = (await page.getByTestId("sheet-bar-more-panel").boundingBox())!, table = (await page.getByTestId("drawing-stage").boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(table.y);
    expect(panel.y + panel.height).toBeLessThanOrEqual(table.y + table.height + 1);
    await page.getByTestId("sheet-bar-guide-0").click();
    await expect.poll(async () => (await exploded()).explode!.noGuide?.length ?? 0).toBeGreaterThan(0);
    await ready(page);
    await expect(page.getByTestId("sheet-bar-guide-0")).not.toBeChecked();
    await shot(page, "panel-without");
    await page.getByTestId("sheet-bar-guide-0").click();
    await expect.poll(async () => (await exploded()).explode!.noGuide).toBeUndefined();
    await ready(page);
    await page.getByTestId("sheet-bar-scale").click();
    await shot(page, "scales");
    await page.getByTestId("sheet-bar-scale-1-50").click();
    await expect.poll(async () => (await exploded()).scale).toEqual({ paper: 1, model: 50 });
    await ready(page);
    await shot(page, "own-scale");
    // The view is small now and its bar stands on another side of it: the panel stays on the table.
    expect((await page.getByTestId("sheet-bar-more-panel").boundingBox())!.y).toBeGreaterThanOrEqual(table.y);
    await page.getByTestId("sheet-bar-scale").click();
    await page.getByTestId("sheet-bar-scale-sheet").click();
    await expect.poll(async () => (await exploded()).scale).toBeUndefined();
    expect(app.errors).toEqual([]);
  });
}
