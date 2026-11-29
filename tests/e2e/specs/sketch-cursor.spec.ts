// The pointer over the sketch while a drawing tool is active: the system pointer is hidden and a small empty square (8 px between the
// stroke centres, 1 px stroke) takes its place; its centre sits exactly on the snapped point, there is no coordinates text, the normal
// pointer stays for the select tool and over the palette and the navigator. The right mouse button cancels what is open but not
// confirmed (a line after its first click, a rectangle or circle in progress, an open length entry, a dimension value being edited),
// like Esc, and changes nothing when nothing is open. Runs in the Electron program (native engine). Positions are asked from the
// sketch layer (the dev channel exposes it as window.__halfcube.layer).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";

interface SessionState {
  tool: string;
  inProgress: boolean;
  selection: string[];
  typed: { typing: boolean } | null;
  dimEdit: unknown;
  cursor: { at: [number, number]; snapped: boolean } | null;
}

interface Hooks {
  __halfcube?: {
    layer: { toScreen(u: number, v: number): { x: number; y: number }; toSketch(x: number, y: number): { u: number; v: number } | null; pxPerMm(): number } | null;
    session: { getState(): SessionState } | null;
    editor: { getView(): { lines: { id: string }[]; points: { id: string }[]; dimensions: unknown[] }; addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> } | null;
    model: { document: { getSnapshot(): { timeline: unknown[] } } };
  };
}

async function openSketch(app: AppUnderTest, search = "lang=en"): Promise<Page> {
  const { page } = app;
  await app.open(`?screen=main&${search}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  // The view turns to the sketch plane with a short animation; positions are only reliable once it has stopped.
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

/** The pointer the page would show at a page position: the computed cursor of the element under it. */
const cursorAt = (page: Page, p: { x: number; y: number }): Promise<string> =>
  page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y) ?? document.body).cursor, p);

/** The screen box of a part of the pointer, read straight from the DOM (null while it is not there). */
const partBox = (page: Page, id: string): Promise<{ x: number; y: number; width: number; height: number } | null> =>
  page.evaluate((testId) => {
    const el = document.querySelector(`[data-testid='${testId}']`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, id);
/** Waits until the centre of a part of the pointer is at the page position (the pointer moves in steps; the view draws on the next frame). */
async function expectCentreAt(page: Page, id: string, p: { x: number; y: number }): Promise<void> {
  await expect
    .poll(async () => {
      const b = await partBox(page, id);
      return b ? Math.hypot(b.x + b.width / 2 - p.x, b.y + b.height / 2 - p.y) : 999;
    }, { message: `the centre of ${id} reaches the point`, timeout: 10_000 })
    .toBeLessThan(0.75);
}

const square = (page: Page) => page.getByTestId("sketch-cursor");
const state = (page: Page): Promise<SessionState> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.session!.getState());
const timelineLength = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.model.document.getSnapshot().timeline.length);

async function click(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
}

const rightClick = async (page: Page, p: { x: number; y: number }): Promise<void> => {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.click(p.x, p.y, { button: "right" });
};

test("while a drawing tool is active the square with a cross replaces the pointer over the view: 12 px, 1 px stroke, the text colour, no coordinates", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-line").click();
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "true");
  const free = await at(page, 0, 0, 120, -90);
  await page.mouse.move(free.x, free.y, { steps: 4 });
  await expect(square(page)).toHaveCount(1);
  expect(await cursorAt(page, free)).toBe("none");
  expect(await square(page).getAttribute("data-snapped")).toBeNull();

  // The square is 12 px between the stroke centres: the rectangle of the SVG.
  const geometry = await page.getByTestId("sketch-cursor-square").evaluate((el) => {
    const b = (el as unknown as SVGGraphicsElement).getBBox();
    return { w: b.width, h: b.height };
  });
  expect(geometry).toEqual({ w: 12, h: 12 });
  // Measured on the screen the box is the stroke too: 13 px, and its centre is the pointer (to the half pixel).
  await expectCentreAt(page, "sketch-cursor-square", free);
  const box = (await partBox(page, "sketch-cursor-square"))!;
  expect(box.width).toBeGreaterThanOrEqual(12);
  expect(box.width).toBeLessThanOrEqual(14);
  // A fine cross through the centre: arms 9 px from the centre (3 px beyond the square's stroke centres), centred on the same point.
  const cross = await page.getByTestId("sketch-cursor-cross").evaluate((el) => {
    const b = (el as unknown as SVGGraphicsElement).getBBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height, stroke: getComputedStyle(el).stroke, fill: getComputedStyle(el.parentElement!).fill };
  });
  expect(cross).toMatchObject({ x: -9, y: -9, w: 18, h: 18 });
  // The tool symbol of the line tool sits at the lower right, 13 px, clear of the arm tips, and is drawn in the same neutral colour.
  await expect(page.getByTestId("sketch-cursor-tool")).toHaveAttribute("data-glyph", "toolLine");
  const sym = (await partBox(page, "sketch-cursor-tool"))!;
  expect(sym.x).toBeGreaterThanOrEqual(free.x + 9);
  expect(sym.y).toBeGreaterThanOrEqual(free.y + 9);
  expect(sym.width).toBeLessThanOrEqual(15);
  expect(sym.height).toBeLessThanOrEqual(15);
  // Empty inside: the stroke is the outline only, so the point under it shows.
  expect(await page.getByTestId("sketch-cursor-square").evaluate((el) => getComputedStyle(el).fill)).toBe("none");

  // The neutral text colour of the theme.
  const colours = await page.evaluate(() => ({
    stroke: getComputedStyle(document.querySelector("[data-testid='sketch-cursor-square']")!).stroke,
    text: getComputedStyle(document.body).getPropertyValue("--c-text").trim(),
  }));
  const probe = await page.evaluate((c) => {
    const el = document.createElement("span");
    el.style.color = c;
    document.body.append(el);
    const rgb = getComputedStyle(el).color;
    el.remove();
    return rgb;
  }, colours.text);
  expect(colours.stroke).toBe(probe);

  // No coordinates, no text at all with the square.
  expect(await square(page).innerText()).toBe("");
  await expect(page.getByTestId("sketch-cursor-coordinates")).toHaveCount(0);
  await expect(page.getByTestId("sketch-crosshair")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("the tool symbol follows the active tool, is absent for the select tool and nothing shows in a navigation mode", async ({ app }) => {
  const page = await openSketch(app);
  const free = await at(page, 0, 0, 120, -90);
  const tool = page.getByTestId("sketch-cursor-tool");
  for (const [id, glyph] of [
    ["line", "toolLine"],
    ["rectangle", "toolRect"],
    ["circle", "toolCircle"],
  ] as const) {
    await page.getByTestId(`tool-${id}`).click();
    await expect(page.getByTestId(`tool-${id}`)).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(free.x - 30, free.y + 20);
    await page.mouse.move(free.x, free.y, { steps: 4 });
    await expect(tool).toHaveAttribute("data-glyph", glyph);
    await page.keyboard.press("Escape");
    await expect(square(page)).toHaveCount(0);
    await expect(tool).toHaveCount(0);
  }
  // Select tool: no pointer square and therefore no symbol.
  await page.mouse.move(free.x + 5, free.y + 5, { steps: 2 });
  await expect(tool).toHaveCount(0);

  // A navigation mode: neither square nor symbol, the grab hand is the pointer.
  await page.getByTestId("tool-rectangle").click();
  await page.mouse.move(free.x, free.y, { steps: 4 });
  await expect(square(page)).toHaveCount(1);
  await page.getByTestId("nav-pan").click();
  await page.mouse.move(free.x + 4, free.y + 3, { steps: 2 });
  await expect(square(page)).toHaveCount(0);
  await expect(tool).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("snapping puts the centre exactly on the origin", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-line").click();
  // A few pixels beside the origin: inside the snap distance, but not on it.
  const beside = await at(page, 0, 0, 3, -4);
  await page.mouse.move(beside.x - 40, beside.y + 30);
  await page.mouse.move(beside.x, beside.y, { steps: 4 });
  await expect(square(page)).toHaveAttribute("data-snapped", "true");
  const origin = await at(page, 0, 0);
  await expectCentreAt(page, "sketch-cursor-square", origin);
  // The cross and the symbol travel with the square (one transform).
  await expectCentreAt(page, "sketch-cursor-cross", origin);
  const sb = (await partBox(page, "sketch-cursor-tool"))!;
  expect(sb.x).toBeGreaterThanOrEqual(origin.x + 9);
  expect(sb.y).toBeGreaterThanOrEqual(origin.y + 9);
  const host = (await page.getByTestId("viewport").boundingBox())!;
  expect(Number(await square(page).getAttribute("data-x"))).toBeCloseTo(origin.x - host.x, 1);
  expect(Number(await square(page).getAttribute("data-y"))).toBeCloseTo(origin.y - host.y, 1);
  expect(await cursorAt(page, beside)).toBe("none");
});

test("the normal pointer stays with the select tool, over the palette and over the navigator, and no square shows there", async ({ app }) => {
  const page = await openSketch(app);
  const free = await at(page, 0, 0, 120, -90);
  // Select tool: the system pointer, no square.
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(free.x, free.y, { steps: 3 });
  await expect(square(page)).toHaveCount(0);
  expect(await cursorAt(page, free)).not.toBe("none");

  // A drawing tool chosen while the pointer rests over the view shows the square at once; then the palette takes it away again.
  await page.keyboard.press("l");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "true");
  await expect(square(page)).toHaveCount(1);
  const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
  const onPalette = { x: palette.x + palette.width / 2, y: palette.y + 10 };
  await page.mouse.move(onPalette.x, onPalette.y, { steps: 6 });
  await expect(square(page)).toHaveCount(0);
  expect(await cursorAt(page, onPalette)).not.toBe("none");
  const navigator = page.getByTestId("axis-navigator");
  if ((await navigator.count()) > 0) {
    const nb = (await navigator.first().boundingBox())!;
    const onNavigator = { x: nb.x + nb.width / 2, y: nb.y + nb.height / 2 };
    await page.mouse.move(onNavigator.x, onNavigator.y, { steps: 3 });
    await expect(square(page)).toHaveCount(0);
    expect(await cursorAt(page, onNavigator)).not.toBe("none");
  }

  // Back over the bare view: the square is back; Esc ends the tool and with it the square.
  await page.mouse.move(free.x, free.y, { steps: 6 });
  await expect(square(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "false");
  await expect(square(page)).toHaveCount(0);
  expect(await cursorAt(page, free)).not.toBe("none");
});

test("the dimension tool keeps the normal pointer", async ({ app }) => {
  const page = await openSketch(app);
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  const free = await at(page, 0, 0, 120, -90);
  await page.mouse.move(free.x, free.y, { steps: 3 });
  await expect(square(page)).toHaveCount(0);
  expect(await cursorAt(page, free)).not.toBe("none");
});

test("typing a length keeps the square on the pointer and shows no coordinates", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-line").click();
  const origin = await at(page, 0, 0);
  await click(page, { x: origin.x + 4, y: origin.y - 3 });
  await expect(page.getByTestId("typed-fields")).toBeVisible();
  await page.keyboard.press("5");
  await expect(page.getByTestId("typed-length")).toHaveValue("5");
  const spot = await at(page, 0, 0, 150, -60);
  await page.mouse.move(spot.x, spot.y, { steps: 4 });
  await expect(square(page)).toHaveCount(1);
  await expectCentreAt(page, "sketch-cursor-square", spot);
  await expect(page.getByTestId("sketch-cursor-coordinates")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------- the right mouse button

test("the right mouse button cancels a line after its first click, like Esc, and the line tool stays active", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-line").click();
  const first = await at(page, 0, 0, 80, -60);
  await click(page, first);
  await expect.poll(async () => (await state(page)).inProgress).toBe(true);
  const before = await timelineLength(page);
  await rightClick(page, await at(page, 0, 0, 200, -100));
  await expect.poll(async () => (await state(page)).inProgress).toBe(false);
  expect((await state(page)).tool).toBe("line");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lineStart");
  expect(await timelineLength(page)).toBe(before);
  // No menu opened.
  await expect(page.locator("[role='menu']")).toHaveCount(0);
  // The next click starts a new line again.
  await click(page, first);
  await expect.poll(async () => (await state(page)).inProgress).toBe(true);
  expect(app.errors).toEqual([]);
});

for (const [tool, key] of [
  ["rectangle", "r"],
  ["circle", "c"],
] as const) {
  test(`the right mouse button cancels a ${tool} in progress and keeps the tool`, async ({ app }) => {
    const page = await openSketch(app);
    await page.keyboard.press(key);
    await expect(page.getByTestId(`tool-${tool}`)).toHaveAttribute("aria-pressed", "true");
    const first = await at(page, 0, 0, 60, -50);
    await click(page, first);
    await expect.poll(async () => (await state(page)).inProgress).toBe(true);
    await page.mouse.move(first.x + 80, first.y - 40, { steps: 3 });
    await rightClick(page, { x: first.x + 80, y: first.y - 40 });
    await expect.poll(async () => (await state(page)).inProgress).toBe(false);
    expect((await state(page)).tool).toBe(tool);
    await expect(page.getByTestId(`tool-${tool}`)).toHaveAttribute("aria-pressed", "true");
    // Nothing was drawn.
    const lines = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.getView().lines.length);
    expect(lines).toBe(0);
    expect(app.errors).toEqual([]);
  });
}

test("the right mouse button cancels an open length entry first (the line stays in progress), then the line", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("tool-line").click();
  await click(page, await at(page, 0, 0, 40, -40));
  await expect(page.getByTestId("typed-fields")).toBeVisible();
  await page.keyboard.press("5");
  await expect(page.getByTestId("typed-length")).toHaveValue("5");
  const away = await at(page, 0, 0, 220, -90);
  await rightClick(page, away);
  await expect.poll(async () => (await state(page)).typed?.typing ?? false).toBe(false);
  await expect.poll(async () => (await state(page)).inProgress).toBe(true);
  await rightClick(page, away);
  await expect.poll(async () => (await state(page)).inProgress).toBe(false);
  expect((await state(page)).tool).toBe("line");
  expect(app.errors).toEqual([]);
});

test("the right mouse button cancels a dimension value being edited: the typed value is dropped, the tool stays", async ({ app }) => {
  const page = await openSketch(app);
  const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
  expect(drawn.ok).toBe(true);
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  await click(page, await at(page, 20, 0));
  await click(page, await at(page, 20, 0, 0, 40));
  const input = page.getByTestId("dim-input");
  await expect(input).toBeVisible();
  await input.fill("99");
  // On the value field itself: it keeps the focus, so it is the right mouse button that ends the edit and not a focus change.
  const field = (await input.boundingBox())!;
  await rightClick(page, { x: field.x + field.width / 2, y: field.y + field.height / 2 });
  await expect(page.getByTestId("dim-box")).toHaveCount(0);
  expect((await state(page)).dimEdit).toBeNull();
  expect((await state(page)).tool).toBe("dimension");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  // The dimension keeps its measured value, never the typed 99.
  const dims = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.getView().dimensions as { value: { value: number } }[]);
  expect(dims.map((d) => d.value.value)).not.toContain(99);
  expect(app.errors).toEqual([]);
});

test("with nothing open the right mouse button changes nothing: the tool stays active and the selection stays", async ({ app }) => {
  const page = await openSketch(app);
  const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
  expect(drawn.ok).toBe(true);
  const before = await timelineLength(page);
  const empty = await at(page, 0, 0, -160, 90);

  // A drawing tool with nothing begun: the tool stays.
  await page.getByTestId("tool-line").click();
  await rightClick(page, empty);
  expect((await state(page)).tool).toBe("line");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "false");

  // The select tool with a line selected: the selection stays.
  await click(page, await at(page, 20, 0));
  await expect.poll(async () => (await state(page)).selection.length).toBeGreaterThan(0);
  const selected = (await state(page)).selection;
  await rightClick(page, empty);
  await page.waitForTimeout(300);
  expect((await state(page)).selection).toEqual(selected);
  expect((await state(page)).tool).toBe("select");
  expect(await timelineLength(page)).toBe(before);
  await expect(page.locator("[role='menu']")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------- several views

test("in a split view the square is only in the view that is sketched in, the other view keeps the normal pointer", async ({ app }) => {
  const { page } = app;
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  // The layout cannot change while a sketch is open: split first, then sketch in the active view (the first one).
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-twoH").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "twoH");
  await expect(page.getByTestId("view-pane-1")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneCount(): number } | null } }).__halfcube.viewport?.paneCount() ?? 0), { timeout: 30_000 })
    .toBe(2);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("view-pane-0")).toHaveAttribute("data-sketch", "true");
  await expect(page.getByTestId("view-pane-0").getByTestId("sketch-prompt")).toBeVisible();
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  // The view turns to the sketch plane with a short animation; positions are only reliable once it has stopped.
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => {
          const layer = (window as unknown as Hooks).__halfcube?.layer;
          const a = layer?.toScreen(0, 0);
          return a ? `${a.x.toFixed(2)},${a.y.toFixed(2)}` : "";
        });
        still = now !== "" && now === last ? still + 1 : 0;
        last = now;
        return still;
      },
      { intervals: [120], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);

  await page.getByTestId("tool-line").click();
  const pane0 = (await page.getByTestId("view-pane-0").boundingBox())!;
  const pane1 = (await page.getByTestId("view-pane-1").boundingBox())!;
  expect(pane1.x).toBeGreaterThan(pane0.x + pane0.width - 2);

  // A free point in the sketch view, asked from the layer (it measures in that view's cell, the parent of the sketch mode's root).
  const inSketch = await page.evaluate(() => {
    const layer = (window as unknown as Hooks).__halfcube!.layer!;
    const host = document.querySelector("[data-testid='sketch-prompt']")!.parentElement!.parentElement!.getBoundingClientRect();
    const s = layer.toScreen(0, 0);
    return { x: host.left + s.x - 120, y: host.top + s.y - 60 };
  });
  expect(inSketch.x).toBeLessThan(pane0.x + pane0.width);
  await page.mouse.move(inSketch.x - 40, inSketch.y + 30);
  await page.mouse.move(inSketch.x, inSketch.y, { steps: 4 });
  await expect(square(page)).toHaveCount(1);
  expect(await cursorAt(page, inSketch)).toBe("none");
  await expectCentreAt(page, "sketch-cursor-square", inSketch);
  const c0 = (await partBox(page, "sketch-cursor-square"))!;
  expect(c0.x).toBeGreaterThanOrEqual(pane0.x);
  expect(c0.x + c0.width).toBeLessThanOrEqual(pane0.x + pane0.width);

  // Over the other view: no square, the normal pointer.
  const other = { x: pane1.x + pane1.width / 2, y: pane1.y + pane1.height / 2 };
  await page.mouse.move(other.x, other.y, { steps: 8 });
  await expect(square(page)).toHaveCount(0);
  expect(await cursorAt(page, other)).not.toBe("none");
  await expect(page.getByTestId("view-pane-1")).not.toHaveAttribute("data-sketch-cursor", "");

  // Back: the square is back in the sketch view; with the select tool it is gone there as well.
  await page.mouse.move(inSketch.x, inSketch.y, { steps: 8 });
  await expect(square(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "false");
  await expect(square(page)).toHaveCount(0);
  expect(await cursorAt(page, inSketch)).not.toBe("none");
  expect(app.errors).toEqual([]);
});
