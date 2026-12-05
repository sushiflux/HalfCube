// Helpers of the specs: choosing a constraint tool the way the user does (its button, or its entry in the menu of the
// group), the symbols the sketch shows at the geometry (their test ids, kinds, states and real sizes), picking elements with the real mouse at a place
// that no symbol covers, the constraints of the open sketch, and small geometry checks (angle, distance, curvature) that say "the geometry follows".
// The mouse works on real pixels; where a test needs a position it asks the sketch layer (see sketch-drive.ts).
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { at, sessionState } from "./sketch-drive.ts";
import { curveEnds, derivativesAt, parameterRange } from "../../../app/src/model/curve-pieces.ts";
import { clickUV, geometryOf, hoverAt, lineEnds, onCurve, place, readSketch, type Lang, type Sk } from "./sketch-modify.ts";

export type { Lang };

/** The tools of the group "Constraints" that have a button of their own, in the order of the buttons, then the families of the menu (each family one list). */
export const BUTTON_TOOLS = ["coincident", "horizontal", "vertical", "fix", "tangent", "parallel", "perpendicular", "equal"] as const;
export const MENU_FAMILIES = [["pointOnCurve", "midpoint"], ["concentric", "collinear", "symmetric", "curvature"], ["auto"]] as const;
export const MENU_TOOLS = MENU_FAMILIES.flat();

/** A constraint of the open sketch with the state the engine gave it (ok, partiallyRedundant, redundant, conflicting, lost). */
export type Con = Sk["constraints"][number] & { state?: string };
export const constraintsOf = (s: Sk): Con[] => s.constraints;
export const ofKind = (s: Sk, kind: string): Con[] => constraintsOf(s).filter((c) => c.kind === kind);

/** Chooses a tool of the group "Constraints" the way the user does: its button, or its entry in the menu "more tools". A tool that is on is left on. */
export async function chooseConstraint(page: Page, id: string): Promise<void> {
  if ((await sessionState(page)).tool === id) return;
  const button = page.getByTestId(`tool-${id}`);
  if (await button.count()) {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  } else {
    await page.getByTestId("toolgroup-constraints-menu").click();
    await page.getByTestId(`toolmenu-${id}`).click();
    await expect(page.getByTestId("toolgroup-constraints-list")).toHaveCount(0);
  }
  // "auto" ends itself at once and is back in selecting; every other tool stays on.
  if (id !== "auto") await expect.poll(async () => (await sessionState(page)).tool).toBe(id);
}

/** The symbol of a constraint at the geometry: `second` the one at the second element (a constraint on two elements has two). */
export const symbol = (page: Page, constraintId: string, second = false): Locator => page.getByTestId(`constraint-${constraintId}${second ? "#2" : ""}`);

/** All symbols that are on the screen now, with kind, state and the real size of the box. */
export async function symbolList(page: Page): Promise<{ testId: string; kind: string; state: string; label: string; w: number; h: number; x: number; y: number }[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("button[data-testid^='constraint-']")].map((b) => {
      const r = b.getBoundingClientRect();
      return { testId: b.dataset.testid ?? "", kind: b.dataset.kind ?? "", state: b.dataset.state ?? "", label: b.getAttribute("aria-label") ?? "", w: r.width, h: r.height, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
}

/** Waits until the sketch holds exactly `count` constraints of the kind. */
export async function expectCount(page: Page, kind: string, count: number): Promise<Sk> {
  await expect.poll(async () => ofKind(await readSketch(page), kind).length, { message: `constraints of the kind ${kind}` }).toBe(count);
  return readSketch(page);
}

/** Whether a page point lies on a symbol (a click there would select the symbol, not pick what is under it). */
async function coveredBySymbol(page: Page, p: { x: number; y: number }): Promise<boolean> {
  return page.evaluate(([x, y]) => document.elementsFromPoint(x, y).some((e) => e.closest("button[data-testid^='constraint-']") !== null), [p.x, p.y] as const);
}

/** A sketch place on the curve (a fraction of its length, tried one after the other) that no symbol covers. */
export async function freeSpot(page: Page, s: Sk, id: string, prefer = 0.5): Promise<[number, number]> {
  const tries = [prefer, 0.5, 0.35, 0.65, 0.2, 0.8, 0.12, 0.88, 0.05, 0.95];
  for (const f of tries) {
    const line = s.lines.find((l) => l.id === id);
    const uv = line ? lerp(lineEnds(s, id), f) : onCurve(s, id, f);
    if (!(await coveredBySymbol(page, await at(page, uv[0], uv[1])))) return uv;
  }
  throw new Error(`no place of ${id} is free of symbols`);
}

const lerp = ([a, b]: [[number, number], [number, number]], f: number): [number, number] => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

/** Clicks a curve of the sketch (a place no symbol covers). */
export async function pickCurve(page: Page, id: string, prefer = 0.5): Promise<void> {
  const s = await readSketch(page);
  const [u, v] = await freeSpot(page, s, id, prefer);
  await clickUV(page, u, v);
}

/** Clicks a point of the sketch. */
export async function pickPoint(page: Page, id: string): Promise<void> {
  const [u, v] = place(await readSketch(page), id);
  await clickUV(page, u, v);
}

/** Moves the pointer to a place of a curve that no symbol covers. */
export async function hoverCurve(page: Page, id: string, prefer = 0.5): Promise<void> {
  const s = await readSketch(page);
  const [u, v] = await freeSpot(page, s, id, prefer);
  await hoverAt(page, u, v);
}

// ---------------------------------------------------------------------------------------------------------------- geometry checks

export const sub = (a: [number, number], b: [number, number]): [number, number] => [a[0] - b[0], a[1] - b[1]];
export const dot = (a: [number, number], b: [number, number]): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: [number, number], b: [number, number]): number => a[0] * b[1] - a[1] * b[0];
export const norm = (a: [number, number]): number => Math.hypot(a[0], a[1]);

/** The direction vector of a line (from its first to its second end). */
export function direction(s: Sk, id: string): [number, number] {
  const [a, b] = lineEnds(s, id);
  return sub(b, a);
}

/** The angle between two lines in degrees, 0 to 180 (0: the same direction, 90: perpendicular, 180: opposite directions). */
export function angleBetween(s: Sk, a: string, b: string): number {
  const da = direction(s, a);
  const db = direction(s, b);
  return (Math.acos(Math.max(-1, Math.min(1, dot(da, db) / (norm(da) * norm(db))))) * 180) / Math.PI;
}

/** The length of a line. */
export const lengthOf = (s: Sk, id: string): number => norm(direction(s, id));

/** The distance of a point from the infinite line through the line `id`. */
export function distanceToLine(s: Sk, pointId: string, lineId: string): number {
  const [a, b] = lineEnds(s, lineId);
  const d = sub(b, a);
  return Math.abs(cross(d, sub(place(s, pointId), a))) / norm(d);
}

/** The radius of a circle of the sketch. */
export function radiusOf(s: Sk, id: string): number {
  const c = s.circles.find((x) => x.id === id);
  if (!c) throw new Error(`the sketch has no circle "${id}"`);
  return c.radius;
}

/** Whether a number is zero within `tolerance`. */
export const near = (a: number, b = 0, tolerance = 1e-4): boolean => Math.abs(a - b) <= tolerance;

/** The mouse wheel notches (positive: in) at a page point, so the sketch is zoomed with the pointer there. */
export async function zoomAt(page: Page, p: { x: number; y: number }, notches: number): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 2 });
  for (let i = 0; i < Math.abs(notches); i += 1) await page.mouse.wheel(0, notches > 0 ? -120 : 120);
}

// ---------------------------------------------------------------------------------------------------------------- dimensions and the dialog of a refusal

/**
 * Puts a dimension on a line with the dimension tool the way the user does: the key D, a click on the line, a click for the place of the label (`dx`,
 * `dy` pixels from the line's middle) and the value typed into the value box. Resolves once the box is closed (accepted) or the dialog of a refusal is
 * up; the caller says which one it expects.
 */
export async function dimensionLine(page: Page, lineId: string, dx: number, dy: number, value: string): Promise<void> {
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  const s = await readSketch(page);
  const [a, b] = lineEnds(s, lineId);
  const middle = await at(page, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  await page.mouse.move(middle.x, middle.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(middle.x + dx, middle.y + dy, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
  const input = page.getByTestId("dim-input");
  await expect(input).toBeVisible();
  await input.fill(value);
  await input.press("Enter");
}

/** The dialog of a refused change, its text in one string. */
export const refusalText = async (page: Page): Promise<string> => {
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  return dialog.innerText();
};

// ---------------------------------------------------------------------------------------------------------------- curvature at a joint

/** The unit tangent and the curvature vector (towards the centre of the osculating circle, length 1/radius) of a curve at its end that lies at `joint`. */
export function endBehaviour(s: Sk, curveId: string, joint: [number, number]): { tangent: [number, number]; kappa: [number, number] } {
  const g = geometryOf(s, curveId);
  const range = parameterRange(g);
  const ends = curveEnds(g);
  if (!ends) throw new Error(`the curve ${curveId} has no ends`);
  const t = Math.hypot(ends[0][0] - joint[0], ends[0][1] - joint[1]) <= Math.hypot(ends[1][0] - joint[0], ends[1][1] - joint[1]) ? range.lo : range.hi;
  const [, d1, d2] = derivativesAt(g, t);
  const speed = Math.hypot(d1[0], d1[1]);
  const tangent: [number, number] = [d1[0] / speed, d1[1] / speed];
  const along = d2[0] * tangent[0] + d2[1] * tangent[1];
  return { tangent, kappa: [(d2[0] - along * tangent[0]) / (speed * speed), (d2[1] - along * tangent[1]) / (speed * speed)] };
}

/**
 * How well two curves that meet at `joint` run on into each other: the angle between their tangent lines in degrees (0: tangent), and the length of the
 * difference of their curvature vectors in 1/mm (0: the same curvature, on the same side), next to each curvature itself.
 */
export function joint(s: Sk, a: string, b: string, at: [number, number]): { angle: number; kappaDiff: number; kappaA: number; kappaB: number } {
  const x = endBehaviour(s, a, at);
  const y = endBehaviour(s, b, at);
  const cos = Math.abs(x.tangent[0] * y.tangent[0] + x.tangent[1] * y.tangent[1]);
  return {
    angle: (Math.acos(Math.min(1, cos)) * 180) / Math.PI,
    kappaDiff: Math.hypot(x.kappa[0] - y.kappa[0], x.kappa[1] - y.kappa[1]),
    kappaA: Math.hypot(...x.kappa),
    kappaB: Math.hypot(...y.kappa),
  };
}
