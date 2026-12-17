// A document for the specs of timeline editing: two chains of steps that do not depend on each other, and the way to open it in the window.
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { faceDisc, faceJoinDocument, faceSketchDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { dialogSettings } from "./settings.ts";

/** The setting "Show groups in the timeline" switched on: the specs of the group strips start with it (the program's default is off). */
export const GROUPS_ON = dialogSettings({ timelineGroups: "on" });

const SESSION_KEY = "halfcube.session.document.2";

/** A rectangle sketch with its own ids (the ids of a document are unique over all sketches): region key "<p>l1,<p>l2,<p>l3,<p>l4". */
function rectangleOf(p: string, width: number, height: number): SketchData {
  const point = (n: number, x: number, y: number) => ({ id: `${p}p${n}`, x, y });
  const line = (n: number, a: number, b: number) => ({ id: `${p}l${n}`, p1: `${p}p${a}`, p2: `${p}p${b}`, construction: false });
  const k = (n: number, kind: "horizontal" | "vertical" | "fix", refs: string[]) => ({ id: `${p}k${n}`, kind, refs });
  return {
    points: [point(1, 0, 0), point(2, width, 0), point(3, width, height), point(4, 0, height)],
    lines: [line(1, 1, 2), line(2, 2, 3), line(3, 3, 4), line(4, 4, 1)],
    circles: [],
    constraints: [
      k(1, "horizontal", [`${p}l1`]),
      k(2, "horizontal", [`${p}l3`]),
      k(3, "vertical", [`${p}l2`]),
      k(4, "vertical", [`${p}l4`]),
      { id: `${p}d1`, kind: "distance", refs: [`${p}l1`], value: mmQ(width), driving: true, label: { x: 0, y: 0 } },
      { id: `${p}d2`, kind: "distance", refs: [`${p}l2`], value: mmQ(height), driving: true, label: { x: 0, y: 0 } },
      k(5, "fix", [`${p}p1`]),
    ],
  };
}

/**
 * f1 Skizze1 -> f2 Extrusion1 (body b1, 60 x 40 x 10) -> f5 Skizze2 (a disc on its top face) -> f6 Extrusion3 (joined to b1);
 * f7 Skizze3 -> f8 Extrusion4 (an own body b2). Two chains that do not depend on each other.
 */
export function timelineDocument(): HalfCubeDocument {
  const base = faceSketchDocument(faceDisc(), { region: "c5" });
  return {
    ...base,
    nextId: 200,
    components: [
      {
        id: "root",
        name: "Teil",
        bodies: [
          { id: "b1", name: "Körper1", createdBy: "f2", visible: true },
          { id: "b2", name: "Körper2", createdBy: "f8", visible: true },
        ],
      },
    ],
    timeline: [
      ...base.timeline,
      { id: "f7", type: "sketch", name: "Skizze3", component: "root", visible: true, plane: { kind: "originPlane", plane: "xz" }, sketch: rectangleOf("m", 30, 20) },
      { id: "f8", type: "extrude", name: "Extrusion4", component: "root", profile: { sketch: "f7", region: "ml1,ml2,ml3,ml4" }, extent: "oneSide", distance: mmQ(8), operation: "newBody", body: "b2" },
    ],
  };
}

/** Opens the main window with the document as the working document and waits until the engine has built it. */
export async function openWithDocument(app: AppUnderTest, doc: HalfCubeDocument, search = "?screen=main&lang=en", built = 2, settings: Record<string, string> = {}): Promise<Page> {
  const { page } = app;
  await app.open(search, settings);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), [SESSION_KEY, serializeDocument(doc)]);
  await page.goto(app.url(`/index.html${search}`));
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).length), { timeout: 30_000 }).toBe(built);
  return page;
}

/**
 * f1 Skizze1 -> f2 Extrusion1 (body b1, a 60 x 40 x 10 box) -> f3 Extrusion2, which extrudes a face of b1 that does not exist (its stored name
 * "f2:gone"), so the engine fails it with reference_lost and the body keeps the box. One body is built.
 */
export function lostFaceDocument(): HalfCubeDocument {
  const doc = faceJoinDocument(5);
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === "f3" && f.type === "extrude" ? { ...f, face: { body: "b1", face: "f2:gone" } } : f)) };
}

/**
 * The same chain with a bar across the top of the box inserted before f3: the bar cuts the top face f2:end in two pieces (left and right of it),
 * so f3's stored face "f2:end" is no single face any more (the engine fails the step with reference_ambiguous). The box is 60 x 40 x 10 mm.
 */
export function cutFaceDocument(): HalfCubeDocument {
  const doc = faceJoinDocument(5) as unknown as { timeline: Record<string, unknown>[] };
  const bar = { points: [] as unknown[], lines: [] as unknown[], circles: [], constraints: [] };
  const corners: [number, number][] = [
    [22, -5],
    [32, -5],
    [32, 45],
    [22, 45],
  ];
  corners.forEach(([x, y], i) => bar.points.push({ id: `p6${i + 1}`, x, y }));
  for (let i = 1; i <= 4; i += 1) bar.lines.push({ id: `l6${i}`, p1: `p6${i}`, p2: `p6${(i % 4) + 1}`, construction: false });
  const steps: Record<string, unknown>[] = [
    { id: "f6", type: "sketch", name: "Skizze2", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: bar },
    {
      id: "f7",
      type: "extrude",
      name: "Extrusion3",
      component: "root",
      profile: { sketch: "f6", region: "l61,l62,l63,l64" },
      extent: "oneSide",
      distance: mmQ(13),
      operation: "join",
      body: "b1",
    },
  ];
  doc.timeline.splice(2, 0, ...steps);
  return doc as unknown as HalfCubeDocument;
}

/**
 * f1 Skizze1 -> f2 Extrusion1 (the box b1) -> f3 Extrusion2 (pulls the box's top face f2:end 5 mm and joins, so that top face is gone) ->
 * f4 Extrusion3, which still extrudes "f2:end" of b1: the engine fails it with reference_lost, and the program names the face in words
 * ("End face of Extrusion1"). One body is built.
 */
export function lostExtrudeFaceDocument(): HalfCubeDocument {
  const doc = faceJoinDocument(5);
  return {
    ...doc,
    nextId: 100,
    timeline: [
      ...doc.timeline,
      { id: "f4", type: "extrude", name: "Extrusion3", component: "root", face: { body: "b1", face: "f2:end" }, extent: "oneSide", distance: mmQ(3), operation: "join", body: "b1" },
    ],
  };
}
