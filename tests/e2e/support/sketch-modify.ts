// Helpers of the specs (trim, extend, break, fillet, chamfer, blend, offset, move, scale, edit a pattern, the parameter
// dialog): choosing a tool of the group "Modify" the way the user does, reading the open sketch with everything the tools make (arcs, elliptical
// arcs, splines, patterns, constraints, dimensions, areas), a fingerprint of the sketch to prove "one undo step takes it all back" and "a refusal
// changes nothing", points on curves to click, and the words of the refusals. The mouse and the keys work on real pixels; where a test needs a
// position it asks the sketch layer (see sketch-drive.ts).
import type { Locator, Page } from "@playwright/test";
import { curveGeometry, nearestParameter, parameterRange, pointAt, type CurveGeom } from "../../../app/src/model/curve-pieces.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import type { Targets } from "./layout.ts";
import { at, click, openSketch, sessionState } from "./sketch-drive.ts";

export type Lang = "de" | "en";

/** The open sketch as plain data: every list the tools read or make. */
export interface Sk {
  points: { id: string; x: number; y: number; state?: string }[];
  lines: { id: string; p1: string; p2: string; construction: boolean; role?: string; state?: string }[];
  circles: { id: string; center: string; radius: number; construction: boolean; state?: string }[];
  arcs: { id: string; center: string; start: string; end: string; construction: boolean; state?: string }[];
  ellipses: { id: string; center: string; majorEnd: string; minorEnd: string; construction: boolean; state?: string }[];
  ellipseArcs: { id: string; center: string; majorEnd: string; minorEnd: string; start: string; end: string; construction: boolean; state?: string }[];
  splines: { id: string; degree: number; poles: string[]; fit?: { point: string; knot: number }[]; construction: boolean; startTangent?: string; endTangent?: string; state?: string }[];
  conics: { id: string; start: string; apex: string; end: string; construction: boolean }[];
  texts: { id: string; text: string; height: { value: number }; anchor: string; contours: unknown[]; construction: boolean }[];
  patterns: { id: string; kind: string; sources: string[]; count1: number; count2?: number; spacing1?: { value: number; unit: string; expression?: string }; instances: { index: number[]; copies: string[]; suppressed?: boolean }[] }[];
  constraints: { id: string; kind: string; refs: string[] }[];
  dimensions: { id: string; kind: string; refs: string[]; number?: number; value: { value: number; unit: string; expression?: string }; driving: boolean; measured?: number }[];
  profiles: { key: string; area: number; determined: boolean; holes: number }[];
  dof: number;
  status: string;
}

type Hooked = { __halfcube?: { editor: { getView(): unknown } | null } };

/** The open sketch (throws when none is open). */
export const readSketch = (page: Page): Promise<Sk> =>
  page.evaluate(() => {
    const v = (window as unknown as Hooked).__halfcube?.editor?.getView() as Record<string, unknown[]> | undefined;
    if (!v) throw new Error("no open sketch");
    const list = (name: string): unknown[] => JSON.parse(JSON.stringify(v[name] ?? [])) as unknown[];
    return {
      points: list("points"),
      lines: list("lines"),
      circles: list("circles"),
      arcs: list("arcs"),
      ellipses: list("ellipses"),
      ellipseArcs: list("ellipseArcs"),
      splines: list("splines"),
      conics: list("conics"),
      texts: list("texts"),
      patterns: list("patterns"),
      constraints: list("constraints"),
      dimensions: list("dimensions"),
      profiles: (v["profiles"] as { key: string; area: number; determined: boolean; holes: unknown[] }[]).map((p) => ({ key: p.key, area: p.area, determined: p.determined, holes: p.holes.length })),
      dof: v["dof"] as unknown as number,
      status: v["status"] as unknown as string,
    };
  }) as Promise<Sk>;

const round = (n: number): number => Math.round(n * 1e6) / 1e6 + 0;

/** A text that is the same for two states of the sketch exactly when they hold the same geometry, constraints and dimensions (positions to a millionth of a millimetre). */
export function fingerprint(s: Sk): string {
  const byId = <T extends { id: string }>(items: T[]): T[] => [...items].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({
    points: byId(s.points).map((p) => [p.id, round(p.x), round(p.y)]),
    lines: byId(s.lines).map((l) => [l.id, l.p1, l.p2, l.construction]),
    circles: byId(s.circles).map((c) => [c.id, c.center, round(c.radius), c.construction]),
    arcs: byId(s.arcs).map((a) => [a.id, a.center, a.start, a.end]),
    ellipses: byId(s.ellipses).map((e) => [e.id, e.center, e.majorEnd, e.minorEnd]),
    ellipseArcs: byId(s.ellipseArcs).map((e) => [e.id, e.center, e.majorEnd, e.minorEnd, e.start, e.end]),
    splines: byId(s.splines).map((n) => [n.id, n.degree, n.poles, n.startTangent ?? "", n.endTangent ?? ""]),
    conics: byId(s.conics).map((c) => [c.id, c.start, c.apex, c.end]),
    texts: byId(s.texts).map((t) => [t.id, t.text, round(t.height.value), t.anchor]),
    patterns: byId(s.patterns).map((p) => [p.id, p.count1, p.count2 ?? 1, p.instances.map((i) => [i.index, i.copies, i.suppressed === true])]),
    constraints: byId(s.constraints).map((c) => [c.id, c.kind, c.refs]),
    dimensions: byId(s.dimensions).map((d) => [d.id, d.kind, d.refs, round(d.value.value), d.value.expression ?? "", d.driving]),
  });
}

export const place = (s: Sk, id: string): [number, number] => {
  const p = s.points.find((q) => q.id === id);
  if (!p) throw new Error(`the sketch has no point "${id}"`);
  return [round(p.x), round(p.y)];
};

/** The two ends of a line as coordinates. */
export function lineEnds(s: Sk, id: string): [[number, number], [number, number]] {
  const l = s.lines.find((x) => x.id === id);
  if (!l) throw new Error(`the sketch has no line "${id}"`);
  return [place(s, l.p1), place(s, l.p2)];
}

/** The lines that are not construction lines. */
export const normalLines = (s: Sk): Sk["lines"] => s.lines.filter((l) => !l.construction);

/** Whether two coordinates are the same point within `tolerance` mm. */
export const samePlace = (a: [number, number], b: [number, number], tolerance = 1e-4): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance;

/** The geometry of a curve of the sketch (the model's own reading of it), for sampling. */
export function geometryOf(s: Sk, id: string): CurveGeom {
  const g = curveGeometry(s as never, id);
  if (!g) throw new Error(`the sketch has no curve "${id}" with geometry`);
  return g;
}

/** A point on a curve at the fraction `f` of its parameter range (0 start, 1 end): somewhere a click is sure to hit it. */
export function onCurve(s: Sk, id: string, f: number): [number, number] {
  const g = geometryOf(s, id);
  const r = parameterRange(g);
  const p = pointAt(g, r.lo + (r.hi - r.lo) * f);
  return [p[0], p[1]];
}

/** The largest distance of the points of the curve `after` (sampled along it) from the curve `before`: 0 for a piece that lies on it. */
export function deviation(before: CurveGeom, after: CurveGeom): number {
  const r = parameterRange(after);
  let worst = 0;
  for (let i = 0; i <= 200; i += 1) {
    const q = pointAt(after, r.lo + ((r.hi - r.lo) * i) / 200);
    worst = Math.max(worst, nearestParameter(before, q).distance);
  }
  return worst;
}

/** The middle point of an arc of the sketch (counter-clockwise from its start to its end). */
export function arcMiddle(s: Sk, id: string): [number, number] {
  const a = s.arcs.find((x) => x.id === id);
  if (!a) throw new Error(`the sketch has no arc "${id}"`);
  const c = place(s, a.center);
  const p = place(s, a.start);
  const q = place(s, a.end);
  const r = Math.hypot(p[0] - c[0], p[1] - c[1]);
  const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]);
  const sweep = (((Math.atan2(q[1] - c[1], q[0] - c[0]) - a1) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return [c[0] + r * Math.cos(a1 + sweep / 2), c[1] + r * Math.sin(a1 + sweep / 2)];
}

/** The radius of an arc of the sketch. */
export function arcRadius(s: Sk, id: string): number {
  const a = s.arcs.find((x) => x.id === id);
  if (!a) throw new Error(`the sketch has no arc "${id}"`);
  const c = place(s, a.center);
  const p = place(s, a.start);
  return Math.hypot(p[0] - c[0], p[1] - c[1]);
}

/** The id of the point at a place (the first within `tolerance` mm). */
export function pointIdAt(s: Sk, u: number, v: number, tolerance = 1e-4): string {
  const found = s.points.find((p) => Math.hypot(p.x - u, p.y - v) <= tolerance);
  if (!found) throw new Error(`the sketch has no point at (${u}, ${v})`);
  return found.id;
}

// ---------------------------------------------------------------------------------------------------------------- tools and pointer

/** Chooses a tool of the group "Modify" the way the user does: its button, or its entry in the group's menu. A tool that is on is left on. */
export async function chooseModify(page: Page, id: string): Promise<void> {
  if ((await sessionState(page)).tool === id) return;
  const button = page.getByTestId(`tool-${id}`);
  if (await button.count()) {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  } else {
    await page.getByTestId("toolgroup-modify-menu").click();
    await page.getByTestId(`toolmenu-${id}`).click();
    await expect(page.getByTestId("toolgroup-modify-list")).toHaveCount(0);
  }
  await expect.poll(async () => (await sessionState(page)).tool).toBe(id);
}

export const toolOf = async (page: Page): Promise<string> => (await sessionState(page)).tool;

/** The pointer to a sketch point in a few steps (the view needs the moves to see the pointer). */
export async function hoverAt(page: Page, u: number, v: number): Promise<void> {
  const p = await at(page, u, v);
  await page.mouse.move(p.x, p.y, { steps: 4 });
}

/** A click with the left button at a sketch point. */
export async function clickUV(page: Page, u: number, v: number): Promise<void> {
  await click(page, await at(page, u, v));
}

/** A click with the right button at a sketch point, the pointer travelling there first. */
export async function rightClickUV(page: Page, u: number, v: number): Promise<void> {
  const p = await at(page, u, v);
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.click(p.x, p.y, { button: "right" });
}

/** The pointer leaves the sketch (to the title bar), so nothing is under it. */
export async function pointerAway(page: Page): Promise<void> {
  await page.mouse.move(2, 2);
}

/** The hint line: its id (the prompt or the notice shown now) and its text. */
export const hintId = (page: Page): Promise<string | null> => page.getByTestId("sketch-prompt").getAttribute("data-prompt");
export const hintText = (page: Page): Locator => page.getByTestId("sketch-prompt");

/** The status line of the window (a note after a step may stand here as well, see the specs that name it). */
export const statusMessage = (page: Page): Locator => page.getByTestId("status-message");

/** The red message of the value field that is open. */
export const fieldAlert = (page: Page): Locator => page.locator("#typed-error");
export const valueField = (page: Page, id: string): Locator => page.getByTestId(`typed-${id}`);

/** Opens the main window with a sketch on the top plane in the language. */
export const openModifySketch = (app: AppUnderTest, lang: Lang): Promise<Page> => openSketch(app, `lang=${lang}`);

// ---------------------------------------------------------------------------------------------------------------- undo and refusals

/** One click on Undo takes the sketch back to the state with the fingerprint `before` (and no further). */
export async function undoRestores(page: Page, before: string): Promise<void> {
  await page.getByTestId("undo").click();
  await expect.poll(async () => fingerprint(await readSketch(page)), { message: "one undo step did not bring the sketch back" }).toBe(before);
}

/** The sketch now has the state with the fingerprint `before` (nothing was changed, for example by a refusal). */
export async function expectUnchanged(page: Page, before: string, what: string): Promise<void> {
  expect(fingerprint(await readSketch(page)), `${what}: the sketch changed`).toBe(before);
}

/** The dialog of a refused change. */
export const refusalDialog = (page: Page): Locator => page.getByTestId("sketch-reject-dialog");

/** Waits for the dialog of a refused change, checks that it says `text`, and closes it with its button. */
export async function expectRefusal(page: Page, lang: Lang, text: string | RegExp): Promise<void> {
  const dialog = refusalDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(text);
  await page.getByRole("button", { name: lang === "de" ? "Schließen" : "Close" }).click();
  await expect(dialog).toHaveCount(0);
}

/** Closes the dialog of a refused change without checking its text. */
export async function closeRefusal(page: Page, lang: Lang): Promise<void> {
  await page.getByRole("button", { name: lang === "de" ? "Schließen" : "Close" }).click();
  await expect(refusalDialog(page)).toHaveCount(0);
}

/** Space with the focus on the page: the tool that was started last starts again. */
export async function repeatKey(page: Page): Promise<void> {
  await page.keyboard.press("Space");
}

/** The area of a profile of the sketch that is closed (the biggest one), or 0 without one. */
export const biggestArea = (s: Sk): number => Math.max(0, ...s.profiles.map((p) => p.area));

// ---------------------------------------------------------------------------------------------------------------- "nothing moves"

/**
 * The named boxes around a value field that must stay where they are while a message of the field comes and goes: the toolbar, the palette with
 * its status and its button, the hint line, the overlay and the row of tools, plus the value fields named in `fieldIds` (the fields that are NOT
 * the one typed into: a field that stands on its own value moves with every right number, the others and everything around them must not).
 */
export function neighbours(page: Page, fieldIds: readonly string[] = []): Targets {
  const targets: Targets = {
    toolbar: page.getByTestId("toolbar"),
    palette: page.getByTestId("sketch-palette"),
    paletteStatus: page.getByTestId("sketch-status"),
    finish: page.getByTestId("finish-sketch-palette"),
    prompt: page.getByTestId("sketch-prompt"),
    overlay: page.getByTestId("sketch-overlay"),
    tools: page.getByTestId("tool-row"),
  };
  for (const id of fieldIds) targets[`field ${id}`] = page.getByTestId(`typed-${id}`).locator("..");
  return targets;
}

/** The dimensions of the sketch with a kind, in the order of their numbers. */
export const dimensionsOfKind = (s: Sk, kind: string): Sk["dimensions"] => s.dimensions.filter((d) => d.kind === kind).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

/** The volume of the one committed body of the document, or -1. */
export async function bodyVolume(page: Page): Promise<number> {
  const volumes = await page.evaluate(() => {
    type Model = { getModelView(): { bodies: { preview: boolean; volume: number }[] } };
    const model = (window as unknown as { __halfcube?: { model: unknown } }).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    return model.getModelView().bodies.filter((b) => !b.preview).map((b) => b.volume);
  });
  return volumes.length === 1 ? volumes[0]! : -1;
}

/** The id of the line of the sketch with these two ends (either way round); the id of the line a command made. */
export function lineBetween(s: Sk, a: [number, number], b: [number, number]): string {
  const found = s.lines.find((l) => {
    const [p, q] = lineEnds(s, l.id);
    return (samePlace(p, a) && samePlace(q, b)) || (samePlace(p, b) && samePlace(q, a));
  });
  if (!found) throw new Error(`the sketch has no line between (${a.join(", ")}) and (${b.join(", ")})`);
  return found.id;
}

/** The smallest and the largest distance of sample points of the curve `of` from the curve `from` (a copy at a constant distance has both equal). */
export function distanceBand(from: CurveGeom, of: CurveGeom): { min: number; max: number } {
  const r = parameterRange(of);
  let min = Infinity;
  let max = 0;
  for (let i = 0; i <= 200; i += 1) {
    const d = nearestParameter(from, pointAt(of, r.lo + ((r.hi - r.lo) * i) / 200)).distance;
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return { min, max };
}

/** The bounding box of the points of the lines `ids`. */
export function boxOfLines(s: Sk, ids: readonly string[]): { x0: number; y0: number; x1: number; y1: number } {
  const pts = ids.flatMap((id) => lineEnds(s, id));
  return { x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) };
}
