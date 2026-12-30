// The context badge at the top left of the view (ContextBar.tsx) and what opens at the top of the view (sketch prompt, plane hint, profile hint, the extrude
// dialog with its value field, the sketch palette, the Home button and the axis navigator): in a narrow single view the badge wraps to two or three rows, and
// nothing of it may lie over any of them ("Mehr Höhe für die Arbeitsfläche", point b). The clearance follows the badge's real height, and the
// badge leaves room on its right for the Home button and the larger navigator of a single view. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { command, openMain, settled } from "../support/sketch-drive.ts";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What opens under the badge keeps this far from its lower edge (BADGE_GAP in ContextBar.tsx). */
const GAP = 8;

/** True when the two boxes share no area (touching edges do not count). */
function apart(a: Rect, b: Rect): boolean {
  return a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;
}

const boxOf = async (page: Page, id: string): Promise<Rect> => {
  const box = await page.getByTestId(id).first().boundingBox();
  if (!box) throw new Error(`${id} has no box`);
  return box;
};

/** The badge does not touch any of these (boxes measured now), and a name says which one does when it fails. */
async function expectClear(page: Page, ids: string[], label: string): Promise<void> {
  const badge = await boxOf(page, "context-bar");
  const touching: string[] = [];
  for (const id of ids) {
    if (await page.getByTestId(id).count()) {
      const other = await boxOf(page, id);
      if (!apart(badge, other)) touching.push(`${id} (${other.x.toFixed(1)},${other.y.toFixed(1)} ${other.width.toFixed(1)}x${other.height.toFixed(1)}) touches the badge (${badge.x.toFixed(1)},${badge.y.toFixed(1)} ${badge.width.toFixed(1)}x${badge.height.toFixed(1)})`);
    }
  }
  expect(touching, label).toEqual([]);
}

/** What a view has at its right edge: the Home button, the button for the opposite side and the axis navigator. */
const VIEW_CONTROLS = ["nav-home-group", "nav-opposite-group", "axis-navigator"];

for (const lang of ["en", "de"] as const) {
  test(`context badge: a long sketch name wraps it to two and more rows at the narrowest width; the prompt, the palette, Home and the navigator stay clear (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    const stepId = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline[0]!.id);

    const area = await boxOf(page, "viewport");
    let rows = 0;
    let lastHeight = 0;
    for (const name of ["Sketch1", "Halterung vorn links, Variante 2", "Halterung der vorderen Linearführung mit sehr langem Namen V7b"]) {
      await command(page, "timeline.rename", { step: stepId, name });
      await expect(page.getByTestId("context-bar")).toContainText(name);
      // The prompt follows the height of the badge once it is measured; both are read after that has been painted.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const badge = await boxOf(page, "context-bar");
      // The badge really wraps in the longer cases (without this the test would prove nothing), and each longer name needs more rows than the one before.
      if (name !== "Sketch1") {
        expect(badge.height, `the badge wraps for "${name}"`).toBeGreaterThan(lastHeight);
        expect(badge.height).toBeGreaterThan(30);
        rows += 1;
      }
      lastHeight = badge.height;
      await expectClear(page, ["sketch-prompt", "sketch-palette", ...VIEW_CONTROLS], `badge of ${badge.height.toFixed(0)} px for "${name}"`);
      // The prompt starts 8 px under the real lower edge of the badge (40 px under the top of the view while the badge is one row).
      const prompt = await boxOf(page, "sketch-prompt");
      expect(prompt.y).toBeCloseTo(Math.max(area.y + 40, badge.y + badge.height + GAP), 0);
      // Its right edge stays left of the Home button, which the badge's width gave no room for before.
      const home = await boxOf(page, "nav-home-group");
      expect(badge.x + badge.width).toBeLessThanOrEqual(home.x);
    }
    expect(rows).toBe(2);
    expect(app.errors).toEqual([]);
  });

  test(`context badge: when it wraps (a very narrow view), the plane hint, the profile hint and the extrude dialog with its value field stay under it (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    // A sketch with a rectangle, finished: the extrude tool is ready.
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    const drawn = await page.evaluate(() => (window as unknown as { __halfcube: { editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
    expect(drawn.ok).toBe(true);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });

    const area = await boxOf(page, "viewport");
    const badge = await boxOf(page, "context-bar");
    expect(badge.height, "an ordinary badge is one row").toBeCloseTo(24, 0);

    // One row: what opens at the top starts 40 px under the top of the view, as before (the clearance follows the badge only when it needs more).
    await page.getByTestId("tool-sketch").click();
    await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
    expect((await boxOf(page, "pick-plane-hint")).y).toBeCloseTo(area.y + 40, 0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);

    // A view too narrow for the badge's words is made by taking the room the badge leaves on its right (the same variable the window sets): it wraps to several rows.
    await page.evaluate(() => (document.querySelector("[data-view-area]") as HTMLElement).style.setProperty("--badge-reserve", "480px"));
    await expect.poll(async () => (await boxOf(page, "context-bar")).height, { message: "the badge wraps" }).toBeGreaterThan(40);
    const wrapped = await boxOf(page, "context-bar");
    expect(wrapped.x).toBeCloseTo(badge.x, 0);
    expect(wrapped.y).toBeCloseTo(badge.y, 0);

    await page.getByTestId("tool-sketch").click();
    await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
    await expectClear(page, ["pick-plane-hint", ...VIEW_CONTROLS], "plane hint");
    expect((await boxOf(page, "pick-plane-hint")).y).toBeGreaterThanOrEqual(wrapped.y + wrapped.height + GAP - 0.5);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);

    await page.getByTestId("tool-extrude").click();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    await expectClear(page, ["extrude-dialog", "extrude-distance", ...VIEW_CONTROLS], "extrude dialog");
    expect((await boxOf(page, "extrude-dialog")).y).toBeGreaterThanOrEqual(wrapped.y + wrapped.height + GAP - 0.5);
    const field = (await boxOf(page, "extrude-distance")).y;
    expect(field).toBeGreaterThan(wrapped.y + wrapped.height);
    expect(app.errors).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The multi-view ("Mehr Höhe für die Arbeitsfläche", point a; owner's answer 2026-12-12: "Ja, umbrechen"): in the narrow cells of the layouts with
// 2, 3 and 4 views the badge wraps (the full text, never shortened with an ellipsis and never cut off) and lies over nothing: no header, no navigator, no Home
// or opposite-side button, no hint, no extrude dialog or value field, no solo label, no list of the layouts, not the navigation bar.
// ---------------------------------------------------------------------------------------------------------------------------------------

/** The layouts with several views (list "Aufteilung" at the navigation bar) and the number of views each has. */
const MULTI_LAYOUTS = [
  { kind: "twoH", views: 2 },
  { kind: "twoV", views: 2 },
  { kind: "three", views: 3 },
  { kind: "four", views: 4 },
] as const;

/** A short, a longer and a very long sketch name; the number keeps the names of the steps unique (every layout leaves its own sketch in the timeline). */
const sketchNames = (n: number): string[] => [`Sketch${10 + n}`, `Halterung vorn links, Variante ${n}`, `Halterung der vorderen Linearführung mit sehr langem Namen V${n}b`];

interface ViewportHooks {
  __halfcube: { viewport: { paneCount(): number; activate(slot: number): void; whenIdle(): Promise<void>; paneViewport(slot: number): unknown } };
}

/** Chooses a layout in the list "Aufteilung" and waits until every view runs. */
async function chooseLayout(page: Page, kind: string, count: number): Promise<void> {
  await page.getByTestId("nav-views").click();
  await expect(page.getByTestId("nav-views-card")).toBeVisible();
  await page.getByTestId(`nav-layout-${kind}`).click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", kind);
  await expect(page.getByTestId("nav-views-card")).toHaveCount(0);
  await expect.poll(() => page.evaluate((n) => {
    const g = (window as unknown as ViewportHooks).__halfcube.viewport;
    return g.paneCount() === n && Array.from({ length: n }, (_, i) => g.paneViewport(i)).every((p) => p !== null);
  }, count), { timeout: 30_000 }).toBe(true);
  await page.evaluate(() => (window as unknown as ViewportHooks).__halfcube.viewport.whenIdle());
}

/** Boxes of every element with this test id (a view of the multi-view has one of each). */
async function boxesOf(page: Page, id: string): Promise<{ id: string; index: number; box: Rect }[]> {
  const found = await page.getByTestId(id).all();
  const out: { id: string; index: number; box: Rect }[] = [];
  for (const [index, el] of found.entries()) {
    const box = await el.boundingBox();
    if (box) out.push({ id, index, box });
  }
  return out;
}

/** The badge touches none of these elements, whichever view they belong to, and none of the views' own edges is crossed (boxes measured now). */
async function expectApartFromAll(page: Page, ids: string[], label: string): Promise<void> {
  const badge = await boxOf(page, "context-bar");
  const touching: string[] = [];
  for (const id of ids) {
    for (const { index, box } of await boxesOf(page, id)) {
      if (!apart(badge, box)) touching.push(`${id}[${index}] (${box.x.toFixed(1)},${box.y.toFixed(1)} ${box.width.toFixed(1)}x${box.height.toFixed(1)}) touches the badge (${badge.x.toFixed(1)},${badge.y.toFixed(1)} ${badge.width.toFixed(1)}x${badge.height.toFixed(1)})`);
    }
  }
  expect(touching, label).toEqual([]);
}

/** What every view has at its top and edges, and the bars of the window: nothing of it may lie under the badge. */
const MULTI_CONTROLS = ["view-header-0", "view-header-1", "view-header-2", "view-header-3", "view-controls-0", "view-controls-1", "view-controls-2", "view-controls-3", ...VIEW_CONTROLS, "navbar", "status-bar", "timeline"];

/**
 * The full text of the badge is there and nothing of it is cut off: every line of text lies inside the badge's frame, the badge does not scroll, and no
 * ellipsis or line limit is set anywhere in it.
 */
async function expectNotClipped(page: Page, label: string): Promise<void> {
  const state = await page.getByTestId("context-bar").evaluate((bar) => {
    const frame = bar.getBoundingClientRect();
    const outside: string[] = [];
    const walker = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if ((node.textContent ?? "").trim() !== "") {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of Array.from(range.getClientRects())) {
          if (r.left < frame.left - 0.5 || r.right > frame.right + 0.5 || r.top < frame.top - 0.5 || r.bottom > frame.bottom + 0.5) outside.push(`"${(node.textContent ?? "").trim().slice(0, 40)}" ${r.left.toFixed(1)}..${r.right.toFixed(1)} x ${r.top.toFixed(1)}..${r.bottom.toFixed(1)} outside ${frame.left.toFixed(1)}..${frame.right.toFixed(1)} x ${frame.top.toFixed(1)}..${frame.bottom.toFixed(1)}`);
        }
      }
      node = walker.nextNode();
    }
    const cut: string[] = [];
    for (const el of [bar, ...Array.from(bar.querySelectorAll("*"))] as HTMLElement[]) {
      const style = getComputedStyle(el);
      if (style.textOverflow !== "clip" || style.webkitLineClamp !== "none") cut.push(`${el.tagName.toLowerCase()} has ${style.textOverflow} / line clamp ${style.webkitLineClamp}`);
      if (el !== bar && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && style.display !== "inline") cut.push(`${el.tagName.toLowerCase()} scrolls sideways (${el.scrollWidth} > ${el.clientWidth})`);
    }
    return { outside, cut, scrollX: bar.scrollWidth - bar.clientWidth, scrollY: bar.scrollHeight - bar.clientHeight, text: bar.textContent ?? "" };
  });
  expect(state.outside, `${label}: text outside the frame of the badge`).toEqual([]);
  expect(state.cut, `${label}: ellipsis, line limit or sideways scrolling`).toEqual([]);
  expect(state.scrollX, `${label}: the badge scrolls sideways`).toBeLessThanOrEqual(1);
  expect(state.scrollY, `${label}: the badge scrolls up and down`).toBeLessThanOrEqual(1);
}

for (const lang of ["en", "de"] as const) {
  test(`context badge in the multi-view: with a long sketch name it wraps in every layout at the narrowest width, shows its full text and touches no header, navigator, Home or opposite button, prompt, palette or bar (${lang})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    for (const [layoutIndex, layout] of MULTI_LAYOUTS.entries()) {
      await test.step(`layout ${layout.kind}`, async () => {
        await chooseLayout(page, layout.kind, layout.views);
        // The list of the layouts lies over the view at the navigation bar: opened, it does not touch the badge (it opens upwards from the bar).
        await page.getByTestId("nav-views").click();
        await expect(page.getByTestId("nav-views-card")).toBeVisible();
        await expectApartFromAll(page, ["nav-views-card"], `${layout.kind}: list of the layouts`);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("nav-views-card")).toHaveCount(0);

        // The sketch opens in the top-left view (the one the badge floats in): its prompt and palette are the neighbours that matter most.
        await page.evaluate(() => (window as unknown as ViewportHooks).__halfcube.viewport.activate(0));
        await page.getByTestId("tool-sketch").click();
        await page.getByTestId("tree-row-plane:xy").click();
        await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
        await settled(page);
        // The step of the sketch just opened is the last one of the timeline (the sketch of a layout before it stays there).
        const stepId = await page.evaluate(() => {
          const timeline = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline;
          return timeline[timeline.length - 1]!.id;
        });

        const pane = await boxOf(page, "view-pane-0");
        let lastHeight = 0;
        for (const name of sketchNames(layoutIndex + 1)) {
          await command(page, "timeline.rename", { step: stepId, name });
          await expect(page.getByTestId("context-bar")).toContainText(name);
          // The badge reports its size and the window moves what opens under it a moment later: wait until the prompt has left room under the badge.
          await expect
            .poll(async () => (await boxOf(page, "sketch-prompt")).y - ((await boxOf(page, "context-bar")).y + (await boxOf(page, "context-bar")).height + GAP), { message: `the prompt makes room for "${name}"` })
            .toBeGreaterThanOrEqual(-0.5);
          const badge = await boxOf(page, "context-bar");
          const label = `${layout.kind}, "${name}": badge ${badge.x.toFixed(1)},${badge.y.toFixed(1)} ${badge.width.toFixed(1)}x${badge.height.toFixed(1)} in view ${pane.x.toFixed(1)},${pane.y.toFixed(1)} ${pane.width.toFixed(1)}x${pane.height.toFixed(1)}`;
          // The cell of a layout with several views is narrow: the badge wraps (even the shortest name needs two rows), and a longer name needs no fewer rows.
          // Only the full-width cells of "Two stacked" have room for the short name in one row.
          if (layout.kind === "twoV" && name === sketchNames(layoutIndex + 1)[0]) expect(badge.height, `one row: ${label}`).toBeCloseTo(24, 0);
          else expect(badge.height, `wraps: ${label}`).toBeGreaterThan(30);
          expect(badge.height, `a longer name needs no fewer rows: ${label}`).toBeGreaterThanOrEqual(lastHeight);
          lastHeight = badge.height;
          // It stays inside its own view, 12 px from the left and 8 px under its header, and the view's controls on its right stay free.
          expect(badge.x, label).toBeCloseTo(pane.x + 12, 0);
          expect(badge.y, label).toBeCloseTo(pane.y + 30 + 8, 0);
          expect(badge.x + badge.width, label).toBeLessThanOrEqual(pane.x + pane.width + 0.5);
          expect(badge.y + badge.height, label).toBeLessThanOrEqual(pane.y + pane.height + 0.5);
          const controls = await boxOf(page, "view-controls-0");
          expect(badge.x + badge.width, `Home and navigator: ${label}`).toBeLessThanOrEqual(controls.x + 0.5);
          await expectNotClipped(page, label);
          await expectApartFromAll(page, ["sketch-prompt", "sketch-palette", ...MULTI_CONTROLS], label);
          // What opens under the badge starts 8 px under its real lower edge.
          const prompt = await boxOf(page, "sketch-prompt");
          expect(prompt.y, label).toBeCloseTo(Math.max(pane.y + 30 + 56, badge.y + badge.height + GAP), 0);
        }
        // The layouts cannot be changed while a sketch is open: finish it (with a rectangle, so it is a sketch worth keeping) before the next layout.
        const drawn = await page.evaluate(() => (window as unknown as { __halfcube: { editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
        expect(drawn.ok).toBe(true);
        await page.getByTestId("finish-sketch").click();
        await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
        await expectNotClipped(page, `${layout.kind}, no sketch`);
        await expectApartFromAll(page, MULTI_CONTROLS, `${layout.kind}, no sketch`);
        const plain = await boxOf(page, "context-bar");
        if (layout.kind === "twoV") expect(plain.height, `${layout.kind}, no sketch: one row`).toBeCloseTo(24, 0);
        else expect(plain.height, `${layout.kind}, no sketch: the badge wraps`).toBeGreaterThan(30);
      });
    }
    expect(app.errors).toEqual([]);
  });
}

for (const lang of ["en", "de"] as const) {
  test(`context badge in the multi-view: the plane hint, the extrude dialog with its value field and the label of a view shown alone stay under the wrapped badge, and in a wide window it needs fewer rows again (${lang})`, async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await chooseLayout(page, "four", 4);
    await page.evaluate(() => (window as unknown as ViewportHooks).__halfcube.viewport.activate(0));
    // A sketch with a rectangle, finished: the extrude tool is ready.
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    const drawn = await page.evaluate(() => (window as unknown as { __halfcube: { editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
    expect(drawn.ok).toBe(true);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });

    // The view of the badge is a quarter of the area: "Active component ... Single component" wraps, and it keeps its words whole.
    const badge = await boxOf(page, "context-bar");
    expect(badge.height, "the badge wraps in a cell of four views").toBeGreaterThan(40);
    await expectNotClipped(page, "four views, narrowest width");
    const below = badge.y + badge.height + GAP - 0.5;

    await page.getByTestId("tool-sketch").click();
    await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
    await expectApartFromAll(page, ["pick-plane-hint", ...MULTI_CONTROLS], "plane hint");
    expect((await boxOf(page, "pick-plane-hint")).y).toBeGreaterThanOrEqual(below);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);

    await page.getByTestId("tool-extrude").click();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    await expectApartFromAll(page, ["extrude-dialog", "extrude-distance", "extrude-pick-hint", ...MULTI_CONTROLS], "extrude dialog");
    expect((await boxOf(page, "extrude-dialog")).y).toBeGreaterThanOrEqual(below);
    expect((await boxOf(page, "extrude-distance")).y).toBeGreaterThan(badge.y + badge.height);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);

    // One view shown alone: the label in the middle of its top stays under the badge (the badge is in the view that is shown, with a header over it).
    await page.getByTestId("view-solo-0").click();
    await expect(page.getByTestId("view-solo-tag")).toBeVisible();
    await expect(page.getByTestId("viewport")).toHaveAttribute("data-solo", "four");
    const alone = await boxOf(page, "context-bar");
    await expectNotClipped(page, "one view shown alone");
    await expect.poll(async () => (await boxOf(page, "view-solo-tag")).y, { message: "the label of the view shown alone makes room" }).toBeGreaterThanOrEqual(alone.y + alone.height + GAP - 0.5);
    await expectApartFromAll(page, ["view-solo-tag", ...MULTI_CONTROLS], "view shown alone");
    await page.getByTestId("view-solo-back").click();
    await expect(page.getByTestId("view-solo-tag")).toHaveCount(0);
    await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");

    // In a wide window the cell has room again: the English badge is one row (as before), the German one needs at most two; either way nothing is cut off or touched.
    await app.setWidth(1440);
    await expect.poll(async () => (await boxOf(page, "context-bar")).height, { message: "the badge needs fewer rows in a wide window" }).toBeLessThanOrEqual(lang === "en" ? 25 : badge.height - 1);
    await expectNotClipped(page, "four views, wide window");
    // A badge of one row may reach over the empty corner of the controls (the buttons beside the navigator start 26 px lower), so the buttons and the navigator themselves are what it must not touch.
    await expectApartFromAll(page, MULTI_CONTROLS.filter((id) => !id.startsWith("view-controls-")), "four views, wide window");
    expect(app.errors).toEqual([]);
  });
}
