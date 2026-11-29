// A rectangle whose corner is put on the origin is bound to it, however it is drawn: two clicks, press-drag-release, typed width and
// height, and the second corner on the origin. With the origin held, width and height are all that is left: typed with the rectangle
// the sketch is fully defined at once, by two clicks they are still free (2 degrees of freedom) and two dimensions complete it.
// Runs in the Electron program (native engine); the mouse works on real pixels.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";

interface Hooks {
  __halfcube?: {
    editor: {
      getView(): { points: { id: string; x: number; y: number }[]; lines: { id: string }[]; constraints: { kind: string; refs: string[] }[]; dimensions: unknown[]; dof: number };
      addDimension(kind: string, refs: string[], value: unknown, label: unknown): Promise<{ ok: boolean }>;
    } | null;
    layer: { toScreen(u: number, v: number): { x: number; y: number } } | null;
  };
}

async function openSketch(app: AppUnderTest): Promise<Page> {
  const { page } = app;
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  // The view turns to the sketch plane with a short animation; the pixels are only reliable once it has stopped.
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
  return page;
}

const readView = (page: Page) =>
  page.evaluate(() => {
    const v = (window as unknown as Hooks).__halfcube!.editor!.getView();
    return {
      points: v.points.map((p) => ({ id: p.id, x: p.x, y: p.y })),
      lines: v.lines.map((l) => l.id),
      onOrigin: v.constraints.filter((c) => c.kind === "coincident" && c.refs.includes("@origin")).map((c) => c.refs.find((r) => r !== "@origin")!),
      dimensions: v.dimensions.length,
      dof: v.dof,
    };
  });

/** Page coordinates of a sketch point (plus an offset in pixels), asked from the sketch layer. */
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

async function click(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
}

const statusOf = (page: Page) => page.getByTestId("sketch-status");

/** One point of the rectangle lies on the origin and is bound to it by a coincidence (not merely placed there). */
async function expectBoundToOrigin(page: Page): Promise<void> {
  const v = await readView(page);
  expect(v.points).toHaveLength(4);
  expect(v.onOrigin).toHaveLength(1);
  const corner = v.points.find((p) => p.id === v.onOrigin[0])!;
  expect(Math.hypot(corner.x, corner.y)).toBeLessThan(1e-9);
}

test("two clicks, the first corner on the origin: bound to it; width and height are still free, two dimensions make it fully defined", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-rectangle").click();
  const o = await at(page, 0, 0);
  await click(page, o);
  await page.mouse.move(o.x - 120, o.y - 70, { steps: 4 });
  await click(page, { x: o.x - 240, y: o.y - 150 });
  await expect.poll(async () => (await readView(page)).lines.length).toBe(4);
  await expectBoundToOrigin(page);
  // Position held, size not: the sketch says so (2 degrees of freedom).
  await expect(statusOf(page)).toHaveAttribute("data-status", "under");
  await expect(statusOf(page)).toContainText("2 degrees of freedom");
  expect((await readView(page)).dimensions).toBe(0);
  // Width and height: fully defined.
  for (const [index, value] of [[0, 60], [1, 40]] as const) {
    const added = await page.evaluate(
      ([i, val]) => {
        const editor = (window as unknown as Hooks).__halfcube!.editor!;
        return editor.addDimension("distance", [editor.getView().lines[i]!.id], { value: val, unit: "mm" }, { x: -20, y: -6 });
      },
      [index, value] as const,
    );
    expect(added.ok).toBe(true);
  }
  await expect(statusOf(page)).toHaveAttribute("data-status", "full", { timeout: 15_000 });
  expect((await readView(page)).dof).toBe(0);
  expect(app.errors).toEqual([]);
});

test("the first corner a few pixels beside the origin still snaps to it (within the pick distance)", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-rectangle").click();
  const o = await at(page, 0, 0, 4, 4);
  await click(page, o);
  await page.mouse.move(o.x - 120, o.y - 70, { steps: 4 });
  await click(page, { x: o.x - 240, y: o.y - 150 });
  await expect.poll(async () => (await readView(page)).lines.length).toBe(4);
  await expectBoundToOrigin(page);
  expect(app.errors).toEqual([]);
});

test("press-drag-release from the origin: bound to it", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-rectangle").click();
  const o = await at(page, 0, 0);
  await page.mouse.move(o.x, o.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(o.x - 120, o.y - 70, { steps: 6 });
  await page.mouse.move(o.x - 240, o.y - 150, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await readView(page)).lines.length).toBe(4);
  await expectBoundToOrigin(page);
  await expect(statusOf(page)).toHaveAttribute("data-status", "under");
  expect(app.errors).toEqual([]);
});

test("typed width and height from the origin: the rectangle is fully defined at once", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-rectangle").click();
  const o = await at(page, 0, 0);
  await click(page, o);
  await page.mouse.move(o.x - 120, o.y - 70, { steps: 4 });
  await page.keyboard.press("6");
  await page.keyboard.type("0");
  await page.keyboard.press("Tab");
  await page.keyboard.type("40");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).lines.length).toBe(4);
  await expectBoundToOrigin(page);
  await expect(statusOf(page)).toHaveAttribute("data-status", "full", { timeout: 15_000 });
  const v = await readView(page);
  expect(v.dimensions).toBe(2);
  expect(v.dof).toBe(0);
  expect(app.errors).toEqual([]);
});

test("the second corner on the origin binds that corner to it", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-rectangle").click();
  const o = await at(page, 0, 0);
  await click(page, { x: o.x - 240, y: o.y - 150 });
  await page.mouse.move(o.x - 100, o.y - 50, { steps: 4 });
  await click(page, o);
  await expect.poll(async () => (await readView(page)).lines.length).toBe(4);
  await expectBoundToOrigin(page);
  await expect(statusOf(page)).toHaveAttribute("data-status", "under");
  expect(app.errors).toEqual([]);
});
