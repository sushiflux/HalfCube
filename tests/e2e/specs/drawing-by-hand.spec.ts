// What is added to a sheet by hand in the program: a rendered picture of the model (made by the stand-in picture program of the tests), dimensions as a chain
// and from one point, and a centre line between two edges. The chain, the baseline and the centre line are made with the keyboard only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { pointAhead } from "../../../app/src/screens/main/drawing/by-hand/geometry.ts";
import { readPages } from "../../unit/drawing/pdf/read.ts";
import { expect, readDocument, test } from "../support/files.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";
import { projectEntryBytes } from "../support/project-file.ts";

const fixture = (name: string): HalfCubeDocument => (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", `${name}.json`), "utf8")) as { document: HalfCubeDocument }).document;

interface Hooks {
  __halfcube: {
    model: {
      document: { getSnapshot(): HalfCubeDocument };
      commands: { run(id: string, params?: object): Promise<{ ok: boolean; error?: { message: string } }> };
      render: { getState(): { phase: string; job: unknown; failure: unknown }; open(): void };
    };
  };
}
const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const sheetOf = async (page: Page): Promise<DrawingSheet> => (await documentOf(page)).drawings![0]!.sheets[0]!;
const run = async (page: Page, id: string, params: object = {}): Promise<void> => {
  const answer = await page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values), [id, params] as const);
  expect(answer.ok, `${id}: ${answer.error?.message}`).toBe(true);
};
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
};
const open = async (app: Parameters<typeof openScene>[0], name: string): Promise<void> => {
  await openScene(app, await app.page.context().newCDPSession(app.page), fixture(name), 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await app.page.getByTestId("drawing-button").click();
  await ready(app.page);
};

test("a rendered picture of the model goes onto the sheet, into the output and into the project file", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), fixture("bracket"), 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  // The picture first, as the rendering workspace would make it; the picture program of the tests is quick.
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.open());
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().phase), { timeout: 30_000 }).toBe("idle");
  await run(page, "render.start", { quality: "draft", size: "small" });
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().job), { timeout: 90_000 }).toBeNull();
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().failure)).toBeNull();

  await page.getByTestId("drawing-button").click();
  await ready(page);
  const images = page.getByTestId("drawing-stage").getByTestId("sheet-svg").locator("image");
  await expect(images).toHaveCount(0);
  await page.getByTestId("tool-drawingByHand").click();
  await page.getByTestId("drawing-hand-picture").click();
  const dialog = page.getByTestId("sheet-picture-dialog");
  await expect(dialog.getByTestId("sheet-picture-rendered")).toHaveCount(1);
  await dialog.getByTestId("sheet-picture-rendered").click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await sheetOf(page)).pictures?.length).toBe(1);
  await expect(images).toHaveCount(1);
  const picture = (await sheetOf(page)).pictures![0]!;
  // The day it was rendered stands in the document and, written out, under the picture.
  const today = await page.evaluate(() => {
    const d = new Date(), two = (n: number) => String(n).padStart(2, "0");
    return { iso: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, year: String(d.getFullYear()) };
  });
  expect(picture.made).toBe(today.iso);
  const note = page.getByTestId("drawing-stage").getByTestId("sheet-svg").locator("text", { hasText: "folgt dem Modell nicht" }).filter({ hasText: today.year });
  await expect(note.first()).toBeAttached();

  // Chosen at once: the width is typed, a width below the least one is refused, the arrows move it.
  const width = page.getByTestId("sheet-hand-width");
  await width.fill("2");
  await width.press("Enter");
  await expect(page.getByTestId("sheet-hand-bar")).toContainText("5");
  await expect(width).toHaveAttribute("aria-invalid", "true");
  expect((await sheetOf(page)).pictures![0]!.width).toBe(picture.width);
  await width.fill("80");
  await width.press("Enter");
  await expect.poll(async () => (await sheetOf(page)).pictures![0]!.width).toBe(80);
  await ready(page);
  // The field keeps the focus: undo is that of the sheet now, and what is typed next lands in it.
  await expect(width).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(width).toHaveValue(String(picture.width).replace(".", ","));
  await expect(width).toBeFocused();
  await width.selectText();
  await page.keyboard.type("80");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await sheetOf(page)).pictures![0]!.width).toBe(80);
  await ready(page);
  const at = (await sheetOf(page)).pictures![0]!.at;
  await page.getByTestId("sheet-hand-picture").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await sheetOf(page)).pictures![0]!.at.x).toBeCloseTo(at.x + 1, 6);
  await ready(page);
  const placed = (await sheetOf(page)).pictures![0]!;

  await page.getByTestId("output-button").click();
  const save = async (format: string, name: string): Promise<Buffer> => {
    await page.getByTestId(`output-format-${format}`).click();
    await expect(page.getByTestId("output-preview")).toBeVisible();
    const path = files.path(name);
    await files.answerSave(path);
    await page.getByTestId("output-save").click();
    await expect(page.getByTestId("output-saved")).toContainText(name, { timeout: 90_000 });
    await expect(page.getByTestId("output-saved")).not.toContainText("Ein Bild fehlt");
    return readFileSync(path);
  };
  const pdf = readPages(new Uint8Array(await save("pdf", "blatt.pdf")));
  expect(pdf[0]!.images).toHaveLength(1);
  expect((await save("svg", "blatt.svg")).toString("utf8")).toContain("<image ");
  await page.getByTestId("output-done").click();

  // Saved and opened again, the picture is still in the project and on the sheet.
  const target = files.path("mit-bild.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
  expect(projectEntryBytes(target, `textures/${placed.picture.checksum}.${placed.picture.type === "jpeg" ? "jpg" : "png"}`).byteLength).toBeGreaterThan(100);
  await run(page, "document.new");
  await files.answerOpen(target);
  await run(page, "document.open");
  await expect.poll(async () => (await documentOf(page)).drawings?.[0]?.sheets[0]!.pictures).toEqual([placed]);
  if ((await page.getByTestId("drawing-stage").count()) === 0) await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(images).toHaveCount(1);
  expect(app.errors).toEqual([]);
});

/** The ring around the corner the keyboard stands on, or null. */
const ringAt = async (page: Page): Promise<string | null> => {
  const ring = page.getByTestId("sheet-hand-snap");
  return (await ring.count()) === 0 ? null : `${await ring.getAttribute("cx")} ${await ring.getAttribute("cy")}`;
};
const pickedAt = (page: Page): Promise<string[]> => page.getByTestId("sheet-hand-picked").evaluateAll((all) => all.map((c) => `${c.getAttribute("cx")} ${c.getAttribute("cy")}`));

/** Switches a tool of the list on with the keyboard alone. */
const startTool = async (page: Page, tool: string, down: number): Promise<void> => {
  await page.getByTestId("tool-drawingByHand").focus();
  await page.keyboard.press("Enter");
  // The sketch is the first entry of the list, the line the second.
  await expect(page.getByTestId("drawing-hand-sketch")).toBeFocused();
  for (let i = 0; i <= down; i++) await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId(`drawing-hand-${tool}`)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-hand")).toBeFocused();
};

for (const [tool, down, title] of [["chain", 5, "a chain of dimensions"], ["baseline", 6, "dimensions from one point"]] as const) {
  test(`${title} is made with the keyboard: corners with Enter, then the place, one undo step`, async ({ app }) => {
    test.setTimeout(240_000);
    await open(app, "worktop");
    const { page } = app;
    const before = await sheetOf(page);
    await startTool(page, tool, down);
    // The arrows go from corner to corner; three different ones are taken.
    for (let tries = 0; (await pickedAt(page)).length < 3 && tries < 40; tries++) {
      await page.keyboard.press(["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"][tries % 7 % 4]!);
      const ring = await ringAt(page);
      if (ring === null || (await pickedAt(page)).includes(ring)) continue;
      const count = (await pickedAt(page)).length;
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-hand-picked")).toHaveCount(count + 1);
    }
    await expect(page.getByTestId("sheet-hand-picked")).toHaveCount(3);
    await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
    // With Shift the pointer moves freely; beside the view the dimensions hang on it.
    const preview = page.getByTestId("sheet-hand-preview");
    for (const way of ["Shift+ArrowDown", "Shift+ArrowRight", "Shift+ArrowUp", "Shift+ArrowLeft"]) {
      for (let i = 0; i < 12 && ((await preview.count()) === 0 || (await ringAt(page)) !== null); i++) await page.keyboard.press(way);
      if ((await preview.count()) > 0 && (await ringAt(page)) === null) break;
    }
    const shown = await preview.locator("text").allTextContents();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThanOrEqual(2);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(before.dimensions.length + shown.length);
    await ready(page);
    const added = (await sheetOf(page)).dimensions.filter((d) => !before.dimensions.some((o) => o.id === d.id));
    // What the preview said is what was made.
    const said = (values: readonly number[]) => [...values].sort((a, b) => a - b).map((v) => Math.round(v * 100) / 100);
    expect(said(added.map((d) => d.was))).toEqual(said(shown.map((s) => Number(s.replace(",", ".")))));
    for (const d of added) await expect(page.getByTestId(`sheet-dimension-${d.id}`)).toBeAttached();
    await expect(page.getByTestId("sheet-hand-picked")).toHaveCount(0);
    // Esc ends the tool; the whole set goes with one undo.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drawing-hand-hint")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => await sheetOf(page)).toEqual(before);
    expect(app.errors).toEqual([]);
  });
}

interface Point {
  readonly x: number;
  readonly y: number;
}

test("a centre line between two edges is made with the keyboard, and chosen and deleted with it", async ({ app }) => {
  test.setTimeout(240_000);
  await open(app, "worktop");
  const { page } = app;
  const before = await sheetOf(page);
  const top = before.views.find((v) => v.kind === "top")!;
  await startTool(page, "centre", 3);
  await expect(page.getByTestId("sheet-hand-edge").first()).toBeAttached();
  // The middle of every edge, as the keyboard goes to it, and the two long level edges of the view from above.
  const { middles, wanted, size } = await page.evaluate((view) => {
    const paths = [...document.querySelectorAll<SVGPathElement>('[data-testid="sheet-hand-edge"]')];
    const boxes = paths.map((p) => p.getBBox());
    const middles = paths.map((p, i) => {
      const b = boxes[i]!;
      if (b.width < 1e-6 || b.height < 1e-6) return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      const start = p.getPointAtLength(0);
      return { x: start.x, y: start.y };
    });
    const area = document.querySelector<SVGGraphicsElement>(`[data-testid="sheet-view-${view}"]`)!.getBoundingClientRect();
    const level = paths
      .map((p, i) => ({ i, at: p.getBoundingClientRect(), box: boxes[i]! }))
      .filter(({ at, box }) => box.height < 1e-6 && at.y >= area.y - 2 && at.bottom <= area.bottom + 2 && at.x >= area.x - 2 && at.right <= area.right + 2)
      .sort((a, b) => b.box.width - a.box.width || a.box.y - b.box.y);
    const longest = level[0]!;
    const other = level.find((e) => Math.abs(e.box.width - longest.box.width) < 1e-3 && Math.abs(e.box.y - longest.box.y) > 1)!;
    const view0 = paths[0]!.ownerSVGElement!.viewBox.baseVal;
    return { middles, wanted: [longest.i, other.i], size: { width: view0.width, height: view0.height } };
  }, top.id);

  const cursor = async (): Promise<Point> => {
    const [, x, y] = /translate\(([-\d.e]+) ([-\d.e]+)\)/.exec((await page.getByTestId("sheet-hand-cursor").getAttribute("transform"))!)!;
    return { x: Number(x), y: Number(y) };
  };
  const ways = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } } as const;
  const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  /** The shortest run of arrow keys from here to the middle of an edge: an arrow goes to the next one in its direction. */
  const walk = async (target: Point): Promise<void> => {
    const from = await cursor();
    const queue: { at: Point; keys: string[] }[] = [{ at: from, keys: [] }];
    const seen = new Set<string>();
    while (queue.length > 0) {
      const { at, keys } = queue.shift()!;
      if (near(at, target)) {
        for (const key of keys) await page.keyboard.press(key);
        await expect.poll(async () => near(await cursor(), target)).toBe(true);
        return;
      }
      for (const [key, way] of Object.entries(ways)) {
        const next = pointAhead(middles, at, way) ?? { x: Math.max(0, Math.min(size.width, at.x + way.x)), y: Math.max(0, Math.min(size.height, at.y + way.y)) };
        const id = `${next.x.toFixed(2)} ${next.y.toFixed(2)}`;
        if (seen.has(id) || keys.length >= 30) continue;
        seen.add(id);
        queue.push({ at: next, keys: [...keys, key] });
      }
    }
    throw new Error(`No run of arrow keys reaches ${JSON.stringify(target)}`);
  };

  const hint = page.getByTestId("drawing-hand-hint");
  const first = await hint.innerText();
  await walk(middles[wanted[0]!]!);
  await page.keyboard.press("Enter");
  await expect(hint).not.toHaveText(first, { useInnerText: true });
  await walk(middles[wanted[1]!]!);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await sheetOf(page)).centres?.length).toBe(1);
  await expect(hint).toHaveText(first, { useInnerText: true });
  const centre = (await sheetOf(page)).centres![0]!;
  expect(centre.view).toBe(top.id);
  expect(centre.b).toBeDefined();

  // Without the tool the line is a thing of its own: chosen with Enter, taken away with Delete.
  await ready(page);
  await page.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);
  const line = page.getByTestId("sheet-hand-centre");
  await line.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-hand-bar")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await sheetOf(page)).centres?.length ?? 0).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await sheetOf(page)).centres).toEqual([centre]);
  expect(app.errors).toEqual([]);
});
