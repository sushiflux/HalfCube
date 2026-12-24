// Shared building blocks of the specs of the group "Modify" (press/pull, fillet, chamfer, shell, draft, scale, combine, offset and replace face, the
// three splits, move, align, remove, delete, recompute, copy and paste): opening a tool the way the toolbar offers it, what the shown model and the
// document say about bodies and steps, the camera, undo, and the texts the program shows in both languages. Everything builds on block4.ts.
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { cameraSettled, clientNow } from "./faces.ts";
import { idle, openFromMenu, shown, snapshot, type V3 } from "./block4.ts";
import type { Lang } from "./paths.ts";
import { openTool } from "./tools.ts";

/** The tools of the group that have a button of their own where the window is wide enough; every other tool is an entry of the group's menu. */
const BUTTONS = new Set(["pressPull", "fillet", "chamfer", "shell"]);

/** Starts a tool of the group "Modify" the way the user does: its button while the row shows it, otherwise its entry in the group's menu. */
export async function openModify(page: Page, id: string): Promise<void> {
  if (BUTTONS.has(id)) await openTool(page, "modify", id);
  else await openFromMenu(page, "modify", id);
}

export interface BodyFacts {
  id: string;
  volume: number;
  faces: number;
  bbox: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
}

/** The committed bodies of the shown model (no preview), sorted by id. */
export async function bodies(page: Page): Promise<BodyFacts[]> {
  const all = await page.evaluate(() =>
    (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; preview: boolean; volume: number; faces: unknown[]; bbox: BodyFacts["bbox"] }[] } } } }).__halfcube.model
      .getModelView()
      .bodies.filter((b) => !b.preview)
      .map((b) => ({ id: b.id, volume: b.volume, faces: b.faces.length, bbox: b.bbox })),
  );
  return all.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The bodies and previews drawn now (ids with the preview flag), in the order the model view has them. */
export const drawn = (page: Page) => shown(page);

/** The ids of the steps of the timeline, in order. */
export async function stepIds(page: Page): Promise<string[]> {
  return (await snapshot(page)).timeline.map((f) => f.id as string);
}

/** The types of the steps of the timeline, in order. */
export async function stepTypes(page: Page): Promise<string[]> {
  return (await snapshot(page)).timeline.map((f) => f.type as string);
}

/**
 * The part of the document a cancelled dialog must leave alone: every step, every component with its bodies. The counter for new ids is not part of
 * it (a draft takes its id from it, the document is the same).
 */
export async function documentFacts(page: Page): Promise<string> {
  const doc = await snapshot(page);
  return JSON.stringify({ timeline: doc.timeline, components: doc.components, settings: doc.settings });
}

/**
 * The camera on `target` from `from` (a direction, not normalised), `distance` mm away; waits until it stood still. In the orthographic view the distance
 * alone changes nothing on the screen: there the visible height goes with it, in the program's own proportion, so both projections show the same size.
 */
export async function lookFrom(page: Page, target: V3, from: V3, distance = 100): Promise<void> {
  await page.evaluate(
    ([t, f, d]) => {
      const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): { target: V3; eye: V3; orthoHeight: number }; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
      const pose = vp.getCameraPose();
      const n = Math.hypot(f[0], f[1], f[2]);
      const eye = [t[0] + (f[0] / n) * d, t[1] + (f[1] / n) * d, t[2] + (f[2] / n) * d];
      const orthoHeight = (pose.orthoHeight * d) / Math.hypot(...pose.eye.map((v, i) => v - pose.target[i]!));
      vp.setCameraPose({ ...pose, target: t, eye, orthoHeight }, false);
    },
    [target, from, distance] as const,
  );
  await cameraSettled(page);
}

/** The start view's direction: right, front and above. */
export const FRONT_RIGHT: V3 = [0.36, -0.72, 0.6];

/** Undo through the window's key (Ctrl+Z belongs to the window unless a text field has the focus). */
export async function undoKey(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+z");
}

/** The shown model has settled: no preview is pending, the frames are drawn. */
export async function modelSettled(page: Page): Promise<void> {
  await idle(page);
  await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length, { message: "a preview body is still shown" }).toBe(0);
}

/** The text of the first matching tree row of a body ("Body1 used up by Combine1"), by the body's id. */
export const bodyRow = (page: Page, id: string): Locator => page.getByTestId(`tree-row-body:${id}`);

/** One word of the program in a language; a missing key fails the test loudly instead of passing `undefined` on. */
export function word(lang: Lang, key: string): string {
  const value = words[lang][key];
  if (value === undefined) throw new Error(`No word "${key}" for language ${lang}`);
  return value;
}

/** The words of the program a spec asserts on, in both languages. */
export const words: Record<Lang, Record<string, string>> = {
  en: {
    detailsShow: "Show details",
    detailsHide: "Hide details",
    noPreview: "No preview possible",
    removedBy: "removed by",
    usedUpBy: "used up by",
    combineJoin: "Join",
    combineCut: "Cut",
    combineIntersect: "Intersect",
    removeButton: "Remove",
  },
  de: {
    detailsShow: "Details anzeigen",
    detailsHide: "Details ausblenden",
    noPreview: "Vorschau nicht möglich",
    removedBy: "entfernt von",
    usedUpBy: "verbraucht von",
    combineJoin: "Verbinden",
    combineCut: "Abziehen",
    combineIntersect: "Schneiden",
    removeButton: "Entfernen",
  },
};

/** The page point of a world point as the view shows it now. */
export const pagePoint = (page: Page, p: V3) => clientNow(page, p);

/**
 * The first world point of `points` where the view's pick finds `kind` (a construction plane has no point a test can name without looking: its
 * drawn rectangle is scanned). Throws when none does, so a wrong precondition fails here and not in the product.
 */
export async function scanFor(page: Page, kind: string, points: readonly V3[]): Promise<V3> {
  for (const p of points) {
    const at = await clientNow(page, p);
    const hit = await page.evaluate(
      ({ x, y }) => (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: { kind: string } } | null } } }).__halfcube.viewport.pick(x, y)?.ref.kind ?? null,
      at,
    );
    if (hit === kind) return p;
  }
  throw new Error(`no point of ${points.length} candidates is a "${kind}" pick`);
}

/** Candidate points on the plane x = `x`, behind the body and above the ground, where its drawn rectangle shows past the body. */
export function planeCandidates(x: number): V3[] {
  const out: V3[] = [];
  for (let y = 12; y <= 18; y += 2) for (let z = 8; z <= 16; z += 2) out.push([x, y, z]);
  return out;
}

/** Sets the six selection filters through the menu of the navigation bar: exactly the kinds in `on` are switched on. */
export async function setFilters(page: Page, on: readonly string[]): Promise<void> {
  await page.getByTestId("nav-filter").click();
  await expect(page.getByTestId("nav-filter-menu")).toBeVisible();
  for (const key of ["component", "body", "face", "edge", "vertex", "sketch"]) {
    const item = page.getByTestId(`nav-filter-${key}`);
    const checked = (await item.getAttribute("aria-checked")) === "true";
    if (checked !== on.includes(key)) await item.click();
    await expect(item).toHaveAttribute("aria-checked", String(on.includes(key)));
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nav-filter-menu")).toHaveCount(0);
}

/** The top face's centre of a committed body, from its bounding box (a point a click in the view finds the body at). */
export async function topCentreOf(page: Page, id: string): Promise<V3> {
  const b = (await bodies(page)).find((x) => x.id === id);
  if (!b) throw new Error(`no committed body ${id}`);
  return [(b.bbox.min.x + b.bbox.max.x) / 2 + 1, (b.bbox.min.y + b.bbox.max.y) / 2 + 1, b.bbox.max.z];
}
