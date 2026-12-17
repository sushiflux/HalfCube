// Helpers to drive the open sketch of the real program with the mouse and the keyboard, shared by the specs of the sketch creation tools
// (lines, arcs, polygons, slots, curves, text, mirror and pattern). The mouse works on real pixels; where a test needs a position it
// asks the sketch layer (the dev channel exposes it as window.__halfcube.layer) where a sketch point is on the screen, and the open editor
// (window.__halfcube.editor) tells what the engine made of it: points, curves, constraints, dimensions, degrees of freedom, status.
import type { Locator, Page } from "@playwright/test";
import { expect, type AppUnderTest } from "./fixtures.ts";

/** The part of a sketch view the tests read (plain data; the profiles are reduced to what they check). */
export interface DriveView {
  points: { id: string; x: number; y: number; state?: string }[];
  lines: { id: string; p1: string; p2: string; construction: boolean; role?: string }[];
  circles: { id: string; center: string; radius: number; construction: boolean }[];
  arcs: { id: string; center: string; start: string; end: string; construction: boolean }[];
  ellipses: { id: string; center: string; majorEnd: string; minorEnd: string; construction: boolean }[];
  splines: { id: string; degree: number; poles: string[]; fit?: { point: string; knot: number }[]; construction: boolean }[];
  conics: { id: string; start: string; apex: string; end: string; construction: boolean }[];
  texts: { id: string; text: string; font: string; weight: number; height: { value: number }; anchor: string; direction: string; contours: unknown[]; construction: boolean }[];
  patterns: { id: string; kind: string; sources: string[]; count1: number; count2?: number; instances: { index: number[]; copies: string[] }[] }[];
  constraints: { id: string; kind: string; refs: string[] }[];
  dimensions: { id: string; kind: string; refs: string[]; value: { value: number; unit: string; expression?: string }; driving: boolean; measured?: number }[];
  profiles: { key: string; area: number; determined: boolean; holes: number }[];
  steps: { id: string; kind: string; number?: number }[];
  dof: number;
  status: string;
}

export interface Hooks {
  __halfcube?: {
    editor: { getView(): unknown; addShape(id: string, input: unknown): Promise<{ ok: boolean; reason?: string; message?: string }> } | null;
    layer: { toScreen(u: number, v: number): { x: number; y: number }; pxPerMm(): number } | null;
    session: { getState(): { tool: string; inProgress: boolean; selection: string[]; typed: { typing: boolean } | null; cursor: { at: [number, number]; snapped: boolean } | null } } | null;
    model: {
      document: { getSnapshot(): { timeline: unknown[] } };
      commands: { run(id: string, params: unknown): Promise<{ ok: boolean; error?: { code?: string; message?: string } }> };
    };
  };
}

export async function openMain(app: AppUnderTest, search: string, settings: Record<string, string> = {}): Promise<void> {
  const { page } = app;
  await app.open(`?screen=main&${search}`, settings);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
}

/** The view turns to the sketch plane with a short animation; positions are only reliable once it has stopped. */
export async function settled(page: Page): Promise<void> {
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

/** Opens the main window and a sketch on the top plane; waits until the tools and the palette are there. */
export async function openSketch(app: AppUnderTest, search = "lang=en", settings: Record<string, string> = {}): Promise<Page> {
  const { page } = app;
  await openMain(app, search, settings);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  await settled(page);
  return page;
}

/** The open sketch as plain data (throws when no sketch is open). */
export const readView = (page: Page): Promise<DriveView> =>
  page.evaluate(() => {
    const v = (window as unknown as Hooks).__halfcube?.editor?.getView() as Record<string, unknown[]> | undefined;
    if (!v) throw new Error("no open sketch");
    const list = (name: string): unknown[] => v[name] ?? [];
    const clean = (name: string) => JSON.parse(JSON.stringify(list(name))) as unknown[];
    return {
      points: clean("points"),
      lines: clean("lines"),
      circles: clean("circles"),
      arcs: clean("arcs"),
      ellipses: clean("ellipses"),
      splines: clean("splines"),
      conics: clean("conics"),
      texts: clean("texts"),
      patterns: clean("patterns"),
      constraints: clean("constraints"),
      dimensions: clean("dimensions"),
      profiles: (list("profiles") as { key: string; area: number; determined: boolean; holes: unknown[] }[]).map((p) => ({ key: p.key, area: p.area, determined: p.determined, holes: p.holes.length })),
      steps: [],
      dof: v.dof as unknown as number,
      status: v.status as unknown as string,
    };
  }) as Promise<DriveView>;

/** Page coordinates of a sketch point (plus an offset in pixels), asked from the sketch layer. */
export async function at(page: Page, u: number, v: number, dx = 0, dy = 0): Promise<{ x: number; y: number }> {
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

export const pxPerMm = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.layer!.pxPerMm());

export async function click(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
}

export async function doubleClick(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.click(p.x, p.y, { clickCount: 2 });
}

/** Clicks at sketch points (u, v) in turn with the mouse; between two clicks the pointer travels there in steps. */
export async function clickAt(page: Page, ...points: [number, number][]): Promise<void> {
  for (const [u, v] of points) await click(page, await at(page, u, v));
}

/** The number in a value field (German comma or English point). */
export async function liveValue(field: Locator): Promise<number> {
  return Number((await field.inputValue()).replace(",", "."));
}

/**
 * Chooses a drawing tool the way the user does: its button in the toolbar, or its entry in the menu under "Create" (the tools that are not
 * among the most used ones). A tool that is already on is left on.
 */
export async function chooseTool(page: Page, id: string): Promise<void> {
  const button = page.getByTestId(`tool-${id}`);
  if (await button.count()) {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  } else {
    await page.getByTestId("toolgroup-create-menu").click();
    await page.getByTestId(`toolmenu-${id}`).click();
    await expect(page.getByTestId("toolgroup-create-list")).toHaveCount(0);
  }
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.session!.getState().tool)).toBe(id);
}

/** Adds one shape through the editor (the same call the tool makes); the test fails when the sketch refused it. */
export async function addShape(page: Page, id: string, input: unknown): Promise<void> {
  const outcome = await page.evaluate(([shape, data]) => (window as unknown as Hooks).__halfcube!.editor!.addShape(shape, data), [id, input] as const);
  expect(outcome, `addShape ${id}: ${JSON.stringify(outcome)}`).toMatchObject({ ok: true });
}

/** Undo with the toolbar button of the window. */
export async function undo(page: Page): Promise<void> {
  await page.getByTestId("undo").click();
}

export const statusOf = (page: Page) => page.getByTestId("sketch-status");

/** The length of the document's timeline (a sketch step, an extrude step ...). */
export const timelineLength = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.model.document.getSnapshot().timeline.length);

/** The ids of the points of the sketch's elements, for the number of what a shape added (a change of the view's size). */
export const sizeOf = (v: DriveView): number =>
  v.points.length + v.lines.length + v.circles.length + v.arcs.length + v.ellipses.length + v.splines.length + v.conics.length + v.texts.length + v.patterns.length;

/** Runs a command of the window (sketch.line.add, sketch.polygon.add ...) like a script would; the test fails when it was refused. */
export async function command(page: Page, id: string, params: unknown): Promise<void> {
  const outcome = await page.evaluate(([name, p]) => (window as unknown as Hooks).__halfcube!.model.commands.run(name, p), [id, params] as const);
  expect(outcome, `command ${id} ${JSON.stringify(params)}: ${JSON.stringify(outcome)}`).toMatchObject({ ok: true });
}

/** The state of the sketch session (tool, prompt, selection, typed fields ...) as plain data. */
export const sessionState = (page: Page): Promise<{ tool: string; prompt: string; inProgress: boolean; selection: string[]; notice: string | null; dragBlocked: boolean; cursor: { at: [number, number]; snapped: boolean } | null }> =>
  page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as Hooks).__halfcube!.session!.getState())));

/** Selects elements through the session (what a click on them does, without hitting them with the pointer). */
export async function selectIds(page: Page, ids: string[]): Promise<void> {
  await page.evaluate((list) => (window as unknown as { __halfcube: { session: { select(ids: string[]): void } } }).__halfcube.session.select(list), ids);
  await expect.poll(async () => (await sessionState(page)).selection).toEqual(ids);
}

/** Right mouse button at a page point, with the pointer travelling there first. */
export async function rightClick(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.click(p.x, p.y, { button: "right" });
}
