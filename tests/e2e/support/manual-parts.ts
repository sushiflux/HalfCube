// The made-up demo parts of the manual figures, built through the real window (the toolbar, the tree, the extrude dialog) and the dev test
// hooks of the sketch editor, so every name in the document (Teil, Körper1, Skizze1, Extrusion1 / Part, Body1 ...) is the program's own in the
// language of the window. Also the document of a face sketch whose face was lost, with its names translated for the English manual.
//
//   Part A "Platte":               sketch on "Oben (XY)", rectangle 60 x 40 mm with a corner on the origin, both dimensions, fully constrained;
//                                  extrusion 10 mm as a new body.
//   Part B "Platte mit Zapfen":    part A plus a sketch on its top face with a circle of 24 mm at (30, 20), dimensioned to the origin, fully
//                                  constrained; extrusion 15 mm, result "Join". Four timeline steps.
//   Part C "Platte mit kleinem Zapfen": like B with a circle of 6 mm (for the figure of the display accuracy only).
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { document as sampleDocument, faceDisc, faceSketchDocument, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { expect } from "./fixtures.ts";
import { cameraSettled, clientAt, clientNow, clickAt, committedBodies, readSketch, sketchSettled, topOf } from "./faces.ts";
import type { AppHooks, Lang } from "./manual-shots.ts";
import { programTexts } from "./program-texts.ts";

const hooks = "__halfcube";
type Win = { [hooks]: AppHooks };

/** The first committed body of the document (the part's plate). */
export async function firstBody(page: Page): Promise<Awaited<ReturnType<typeof committedBodies>>[number] | undefined> {
  return (await committedBodies(page))[0];
}

/** "Sketch", then a click on an origin plane in the browser tree: the sketch is open and its view stopped moving. */
export async function openSketchOnPlane(page: Page, plane: "xy" | "xz" | "yz" = "xy"): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId(`tree-row-plane:${plane}`).click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await sketchSettled(page);
}

/** The rectangle 60 x 40 mm with a corner on the origin and its two dimensions (fully constrained); the sketch stays open. */
export async function drawPlate(page: Page, options: { width?: boolean; height?: boolean } = {}): Promise<void> {
  const withWidth = options.width ?? true;
  const withHeight = options.height ?? true;
  const ok = await page.evaluate(async ({ withWidth, withHeight }) => {
    const editor = (window as unknown as Win).__halfcube.editor!;
    if (!(await editor.addRectangle({ snap: "@origin" }, { x: 60, y: 40 })).ok) return false;
    const view = editor.getView();
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const bottom = view.lines.find((l) => at(l.p1).y === 0 && at(l.p2).y === 0)!;
    const left = view.lines.find((l) => at(l.p1).x === 0 && at(l.p2).x === 0)!;
    if (withWidth && !(await editor.addDimension("distance", [bottom.id], { value: 60, unit: "mm" }, { x: 30, y: -8 })).ok) return false;
    return !withHeight || (await editor.addDimension("distance", [left.id], { value: 40, unit: "mm" }, { x: -8, y: 20 })).ok;
  }, { withWidth, withHeight });
  expect(ok).toBe(true);
  if (withWidth && withHeight) await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
}

/** The dialog "Extrude" is open (toolbar button or key E); the distance is typed as a user would and the result chosen. */
export async function extrudeDialogFill(page: Page, distance: string, result: "newBody" | "join" = "newBody"): Promise<void> {
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-distance").fill(distance);
  if (result === "join") await page.getByTestId("extrude-join").click();
}

/** OK of the dialog; waits until the step is made. */
export async function extrudeConfirm(page: Page): Promise<void> {
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0, { timeout: 30_000 });
}

/** Part A, sketch and extrusion made (the sketch is finished, the start view is shown). */
export async function buildPartA(page: Page): Promise<void> {
  await openSketchOnPlane(page, "xy");
  await drawPlate(page);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("tool-extrude").click();
  await extrudeDialogFill(page, "10");
  await extrudeConfirm(page);
  await expect.poll(async () => (await firstBody(page))?.volume ?? 0, { timeout: 30_000 }).toBeCloseTo(60 * 40 * 10, 3);
}

/** On part A: a sketch on the top face (a click on the face while "Sketch" asks for a plane); the sketch stays open. */
export async function openSketchOnTop(page: Page): Promise<void> {
  const body = (await firstBody(page))!;
  const top = await clientAt(page, topOf(body));
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await clickAt(page, top);
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await sketchSettled(page);
}

/** In the open sketch on the top face: a circle with the diameter at (30, 20), dimensioned to the origin; fully constrained. */
export async function drawBoss(page: Page, diameter: number): Promise<void> {
  const ok = await page.evaluate(async (d) => {
    const editor = (window as unknown as Win).__halfcube.editor!;
    if (!(await editor.addCircle({ x: 30, y: 20 }, { value: d, unit: "mm" })).ok) return false;
    const centre = editor.getView().circles[0]!.center;
    if (!(await editor.addDimension("distanceX", ["@origin", centre], { value: 30, unit: "mm" }, { x: 15, y: -6 })).ok) return false;
    return (await editor.addDimension("distanceY", ["@origin", centre], { value: 20, unit: "mm" }, { x: -6, y: 10 })).ok;
  }, diameter);
  expect(ok).toBe(true);
  await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
}

/** Part B or C: part A plus the boss (a circle of `diameter` on the top face, extruded 15 mm and joined to the plate). */
export async function buildBoss(page: Page, diameter: number): Promise<void> {
  await buildPartA(page);
  await openSketchOnTop(page);
  await drawBoss(page, diameter);
  // The key E ends the sketch and starts the extrusion; the sketch holds two areas (the disc and the face around it), so the disc is picked.
  await page.keyboard.press("e");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await cameraSettled(page);
  const disc = await clientNow(page, [30, 20, 10]);
  await expect.poll(() => page.evaluate(({ x, y }) => (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: { kind: string } } | null } } }).__halfcube.viewport.pick(x, y)?.ref.kind ?? "nothing", disc)).toBe("profile");
  await clickAt(page, disc);
  await extrudeDialogFill(page, "15", "join");
  await extrudeConfirm(page);
  await expect.poll(async () => (await firstBody(page))?.volume ?? 0, { timeout: 30_000 }).toBeCloseTo(60 * 40 * 10 + Math.PI * (diameter / 2) ** 2 * 15, 0);
  await cameraSettled(page);
}

export const buildPartB = (page: Page): Promise<void> => buildBoss(page, 24);
export const buildPartC = (page: Page): Promise<void> => buildBoss(page, 6);

/** The open sketch of the window as the editor reports it. */
export const sketchNow = readSketch;

// ---- a face sketch whose face was lost (names in the language of the program) -------------------------------------------------------

/**
 * A document of the fixtures (German names: Teil, Körper1, Skizze1, Extrusion1) with its component, body and step names put into the
 * language of the window; the English words are the program's own (model.names in translations/en/model.json). German stays as it is.
 */
export function localizeNames(doc: HalfCubeDocument, lang: Lang): HalfCubeDocument {
  if (lang === "de") return doc;
  const names = programTexts.en.model.names;
  const number = (template: string, n: string): string => template.replace("{n}", n);
  const rename = (name: string): string => {
    if (name === "Teil") return names.root;
    const m = /^(Skizze|Extrusion|Körper)(\d+)$/.exec(name);
    if (!m) return name;
    return number(m[1] === "Skizze" ? names.sketch : m[1] === "Extrusion" ? names.extrude : names.body, m[2]!);
  };
  return {
    ...doc,
    components: doc.components.map((c) => ({ ...c, name: rename(c.name), bodies: c.bodies.map((b) => ({ ...b, name: rename(b.name) })) })),
    timeline: doc.timeline.map((f) => ({ ...f, name: rename(f.name) })),
  };
}

export { faceSketchDocument };

/**
 * The box (b1), a face extrusion of its top face that makes its own body (f3, b2), and a sketch f5 on the box's top face. Joining f3 to the
 * box afterwards (extrude.edit) merges that top face away, so the sketch loses its face. Names are the fixtures' German ones; put them into
 * the window's language with localizeNames.
 */
export function lostFaceDocument(): HalfCubeDocument {
  const doc = faceSketchDocument(faceDisc());
  const timeline = [...doc.timeline];
  const sketch = timeline.pop()!;
  timeline.push(
    {
      id: "f3",
      type: "extrude",
      name: "Extrusion2",
      component: "root",
      face: { body: "b1", face: "f2:end" },
      extent: "oneSide",
      distance: mmQ(5),
      operation: "newBody",
      body: "b2",
    },
    sketch,
  );
  return { ...doc, components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] }], timeline, nextId: 100 };
}

/** The plate (rectangle 60 x 40 mm, extruded 10 mm) whose sketch also holds a second length for its bottom side (70 mm): the sketch is over-defined. */
export function overConstrainedDocument(): HalfCubeDocument {
  const doc = sampleDocument(rectangle(3));
  const feature = doc.timeline[0] as unknown as { sketch: { constraints: unknown[] } };
  feature.sketch.constraints.push({ id: "d9", kind: "distance", refs: ["l1"], value: mmQ(70), driving: true, label: { x: 30, y: -8 } });
  return doc;
}
