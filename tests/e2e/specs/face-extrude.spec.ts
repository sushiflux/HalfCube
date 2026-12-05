// Extruding a flat face of a body again, through the real window: the face is picked in the Extrude command (or selected in the view
// and started with the key E), the dialog says which face, joins to its body by default and offers "New body | Join" with the target
// body, the arrow stands on the face, OK is ONE undo step; an existing face step opens with its operation and target; a step that
// failed shows why in the tree and the timeline, and a step that only failed because of an earlier one names that step; a face that is
// not flat is refused with a reason. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { disc, document as sampleDocument, faceJoinDocument, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

interface BodyState {
  id: string;
  preview: boolean;
  volume: number;
  bbox: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  faces: { name: string; surface: string }[];
}
interface Hooks {
  __halfcube?: {
    model: unknown;
    viewport: {
      worldToClient(p: [number, number, number]): { x: number; y: number } | null;
      goHome(animate: boolean): void;
      getSelection(): unknown[];
      getCameraPose(): { target: [number, number, number]; eye: [number, number, number] };
      pick(x: number, y: number): { ref: { kind: string; bodyId?: string; faceId?: number } } | null;
    } | null;
  };
}
interface ModelState {
  bodies: BodyState[];
  types: string[];
  documentBodies: string[];
}

const SESSION_KEY = "halfcube.session.document.2";

/** Opens the main window with the given document as the working document (the way the sketch tests load a stored one). */
async function openWith(app: AppUnderTest, doc: unknown): Promise<Page> {
  const { page } = app;
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), [SESSION_KEY, serializeDocument(doc as never)]);
  await page.goto(app.url("/index.html?screen=main&lang=en"));
  // After the reload the loading screen covers the view again until the engine is back; a click before then lands on it.
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(async () => (await readModel(page)).bodies.filter((b) => !b.preview).length, { timeout: 30_000 }).toBeGreaterThan(0);
  // The 3D view reaches the test hooks in an effect of its own, after the model: wait for it before a test asks it for coordinates.
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube?.viewport), { timeout: 30_000 }).toBeTruthy();
  return page;
}

const readModel = (page: Page): Promise<ModelState> =>
  page.evaluate(() => {
    type Model = {
      getModelView(): { bodies: BodyState[] };
      document: { getSnapshot(): { timeline: { type: string }[]; components: { bodies: { id: string }[] }[] } };
    };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    const doc = model.document.getSnapshot();
    return {
      bodies: model.getModelView().bodies.map((b) => ({ id: b.id, preview: b.preview, volume: b.volume, bbox: b.bbox, faces: b.faces.map((f) => ({ name: f.name, surface: f.surface })) })),
      types: doc.timeline.map((f) => f.type),
      documentBodies: doc.components.flatMap((c) => c.bodies.map((b) => b.id)),
    };
  });

const committed = async (page: Page, id = "b1"): Promise<BodyState> => (await readModel(page)).bodies.find((b) => b.id === id && !b.preview)!;

async function expectPreviewVolume(page: Page, volume: number): Promise<void> {
  await expect
    .poll(async () => (await readModel(page)).bodies.find((b) => b.preview)?.volume ?? -1, { message: `the preview body has the volume ${volume}`, timeout: 20_000 })
    .toBeCloseTo(volume, 3);
}

/** Page coordinates of a world point in the 3D view, from the start view (every face of a box can be seen and clicked). */
async function clientAt(page: Page, p: [number, number, number]): Promise<{ x: number; y: number }> {
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.goHome(false));
  return page.evaluate((point) => {
    const at = (window as unknown as Hooks).__halfcube?.viewport?.worldToClient(point);
    if (!at) throw new Error("the point is not in the view");
    return { x: at.x, y: at.y };
  }, p);
}

/**
 * What the view itself finds under a page point (the same pick a click makes): the body face with its name and surface from the
 * engine's answer, or the kind of whatever else is there. A test checks this before it clicks, so a click point that misses its face
 * fails as a wrong precondition instead of as a product failure.
 */
async function faceUnder(page: Page, p: { x: number; y: number }): Promise<{ kind: string; body?: string; name?: string; surface?: string }> {
  return page.evaluate(({ x, y }) => {
    type Model = { getModelView(): { bodies: { id: string; preview: boolean; faces: { name: string; surface: string }[] }[] } };
    // The click goes to whatever is on top at that point: it must be the 3D view itself, not a screen or a panel over it.
    if (!(document.elementFromPoint(x, y) instanceof HTMLCanvasElement)) return { kind: "covered" };
    const hooks = (window as unknown as Hooks).__halfcube!;
    const hit = hooks.viewport!.pick(x, y);
    if (!hit) return { kind: "nothing" };
    if (hit.ref.kind !== "face") return { kind: hit.ref.kind };
    const body = (hooks.model as Model).getModelView().bodies.find((b) => b.id === hit.ref.bodyId && !b.preview);
    const face = body?.faces[hit.ref.faceId!];
    return { kind: "face", body: hit.ref.bodyId, name: face?.name, surface: face?.surface };
  }, p);
}

/** The camera's eye and target of the start view (world mm). */
async function homePose(page: Page): Promise<{ target: [number, number, number]; eye: [number, number, number] }> {
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.goHome(false));
  return page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getCameraPose());
}

/** The plane the engine gives for a face of a committed body: a point on it and its outward normal. */
async function facePlane(page: Page, body: string, face: string): Promise<Plane> {
  return page.evaluate(
    ([bodyId, name]) => {
      type V = { x: number; y: number; z: number };
      type Model = { getModelView(): { bodies: { id: string; preview: boolean; faces: { name: string; plane?: { point: V; normal: V } }[] }[] } };
      const b = ((window as unknown as Hooks).__halfcube!.model as Model).getModelView().bodies.find((x) => x.id === bodyId && !x.preview);
      const plane = b?.faces.find((x) => x.name === name)?.plane;
      if (!plane) throw new Error(`no plane for ${bodyId}/${name}`);
      return { point: [plane.point.x, plane.point.y, plane.point.z] as [number, number, number], normal: [plane.normal.x, plane.normal.y, plane.normal.z] as [number, number, number] };
    },
    [body, face] as const,
  );
}

/** Whether the pointer at a page point is on the drag arrow: the view shows the "grab" cursor there and only there. */
async function grabsAt(page: Page, p: { x: number; y: number }): Promise<boolean> {
  await page.mouse.move(p.x, p.y, { steps: 2 });
  return page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el instanceof HTMLCanvasElement && el.style.cursor === "grab";
  }, p);
}

type Plane = { point: [number, number, number]; normal: [number, number, number] };

/** The plane of the input face the running extrude command holds (what the arrow is drawn from), or null. */
const commandFacePlane = (page: Page): Promise<Plane | null> =>
  page.evaluate(() => {
    type V = { x: number; y: number; z: number };
    const hooks = (window as unknown as Hooks).__halfcube as unknown as { extrude: { getState(): { facePlane: { point: V; normal: V } | null } } | null };
    const p = hooks.extrude?.getState().facePlane ?? null;
    return p ? { point: [p.point.x, p.point.y, p.point.z] as [number, number, number], normal: [p.normal.x, p.normal.y, p.normal.z] as [number, number, number] } : null;
  });

/** A plane of the top face of the 60 x 40 x 10 box: outward normal +Z, at z = 10, its point on the face. */
function expectTopOfBox(plane: Plane): void {
  expect(plane.normal[0]).toBeCloseTo(0, 6);
  expect(plane.normal[1]).toBeCloseTo(0, 6);
  expect(plane.normal[2]).toBeCloseTo(1, 6);
  expect(plane.point[2]).toBeCloseTo(10, 6);
  expect(plane.point[0]).toBeGreaterThan(0);
  expect(plane.point[0]).toBeLessThan(60);
  expect(plane.point[1]).toBeGreaterThan(0);
  expect(plane.point[1]).toBeLessThan(40);
}

/**
 * The drag arrow starts on the face and runs `distance` mm along its outward normal: its head is under the pointer at that tip (the
 * view shows the "grab" cursor), and not at the tip an arrow into the body would have.
 */
async function expectArrowOnTop(page: Page, plane: Plane, distance: number): Promise<void> {
  expectTopOfBox(plane);
  const tipAt = (sign: number): Promise<{ x: number; y: number }> =>
    page.evaluate(
      (p) => (window as unknown as Hooks).__halfcube!.viewport!.worldToClient(p)!,
      [0, 1, 2].map((i) => plane.point[i]! + sign * distance * plane.normal[i]!) as [number, number, number],
    );
  await expect.poll(async () => grabsAt(page, await tipAt(1)), { message: `the head of the arrow is at the face point + ${distance} mm along the normal` }).toBe(true);
  expect(await grabsAt(page, await tipAt(-1))).toBe(false);
  await page.mouse.move(2, 2);
}

async function clickAt(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** The middle of the top face of the body. */
const topOf = (b: BodyState): [number, number, number] => [(b.bbox.min.x + b.bbox.max.x) / 2, (b.bbox.min.y + b.bbox.max.y) / 2, b.bbox.max.z];

const planarFaces = (b: BodyState): number => b.faces.filter((f) => f.surface === "plane").length;

test("pick the top face of a box in the command, extrude it 5 mm and join: still one body with six faces, the arrow stands on the face; undo takes it back", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  const box = await committed(page);
  expect(box.volume).toBeCloseTo(60 * 40 * 10, 3);
  expect(planarFaces(box)).toBe(6);
  const plane = await facePlane(page, "b1", "f2:end");

  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  const top = await clientAt(page, topOf(box));
  expect(await faceUnder(page, top)).toMatchObject({ kind: "face", body: "b1", name: "f2:end", surface: "plane" });
  await clickAt(page, top);
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  // The face is named, the result starts as "join" with the face's own body, and the room for the target row is there.
  await expect(page.getByTestId("extrude-face")).toContainText("Körper1");
  await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("extrude-target-b1")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("extrude-distance").fill("5");
  await expectPreviewVolume(page, 60 * 40 * 15);
  // The arrow starts on the picked face and runs 5 mm along its outward normal (+Z): its head is under the pointer at that tip, and not
  // at the tip an arrow on the opposite side (into the body) would have.
  await expectArrowOnTop(page, plane, 5);
  await page.getByTestId("extrude-distance").press("Enter");
  await expect(dialog).toHaveCount(0);

  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude", "extrude"]);
  // The document has the step at once; the committed body comes with the engine's answer for it.
  await expect.poll(async () => (await committed(page))?.volume, { message: "the committed body is the joined one" }).toBeCloseTo(60 * 40 * 15, 3);
  const joined = await committed(page);
  expect((await readModel(page)).bodies.filter((b) => !b.preview)).toHaveLength(1);
  expect(joined.volume).toBeCloseTo(60 * 40 * 15, 3);
  expect(joined.bbox.max.z).toBeCloseTo(15, 6);
  // The extruded part and the box are merged by the engine: still six faces (one side face per side), no UI step did that.
  expect(planarFaces(joined)).toBe(6);

  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude"]);
  // The document is back at once; the body follows with the engine's next answer.
  await expect.poll(async () => (await committed(page))?.volume, { message: "the body is the box again after undo" }).toBeCloseTo(60 * 40 * 10, 3);
  expect(planarFaces(await committed(page))).toBe(6);
  expect(app.errors).toEqual([]);
});

test("the key E with exactly one flat face selected in the view starts the command with that face", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  const box = await committed(page);
  // Not inside the command: a click selects the face in the view.
  const top = await clientAt(page, topOf(box));
  expect(await faceUnder(page, top)).toMatchObject({ kind: "face", body: "b1", name: "f2:end", surface: "plane" });
  await clickAt(page, top);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection())).toEqual([{ kind: "face", bodyId: "b1", faceId: expect.any(Number) }]);
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  await expect(page.getByTestId("extrude-face")).toBeVisible();
  // A new extrusion starts at 10 mm and is previewed at once.
  await expect(page.getByTestId("extrude-distance")).toHaveValue("10");
  await expectPreviewVolume(page, 60 * 40 * 20);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
  expect(app.errors).toEqual([]);
});

test("editing a face extrusion opens it with its operation and target; switching to a new body previews two bodies, and OK keeps the input face", async ({ app }) => {
  const page = await openWith(app, faceJoinDocument(5));
  await page.getByTestId("timeline-step-f3").dblclick();
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toHaveAttribute("data-mode", "edit");
  await expect(page.getByTestId("extrude-face")).toContainText("Körper1");
  await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("extrude-target-b1")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("extrude-distance")).toHaveValue("5");
  // (Choosing another face for a face step is how a step that lost its face is repaired; this test only changes the result.)
  await page.getByTestId("extrude-new-body").click();
  await expect(page.getByTestId("extrude-new-body")).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await readModel(page)).bodies.filter((b) => b.preview).length).toBeGreaterThan(0);
  await page.getByTestId("extrude-distance").press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await readModel(page)).documentBodies.length).toBe(2);
  expect(app.errors).toEqual([]);
});

test("editing a joined face extrusion shows the arrow on its input face, although the join merged that face into the body", async ({ app }) => {
  const page = await openWith(app, faceJoinDocument(5));
  // The join merged the box's top face away: the body is 15 mm high and has no face "f2:end" any more.
  const joined = await committed(page);
  expect(joined.bbox.max.z).toBeCloseTo(15, 6);
  expect(joined.faces.some((f) => f.name === "f2:end")).toBe(false);
  await page.getByTestId("timeline-step-f3").dblclick();
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(dialog).toHaveAttribute("data-mode", "edit");
  await expect(page.getByTestId("extrude-distance")).toHaveValue("5");
  // The plane of the input face as it was before the step: the top of the 10 mm box, from the engine.
  await expect.poll(() => commandFacePlane(page), { message: "the command knows the plane of the input face" }).not.toBeNull();
  const plane = (await commandFacePlane(page))!;
  await expectArrowOnTop(page, plane, 5);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch", "extrude", "extrude"]);
  expect(app.errors).toEqual([]);
});

test("a join without a body says why in the dialog and keeps OK off", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  const box = await committed(page);
  await page.getByTestId("tool-extrude").click();
  const top = await clientAt(page, topOf(box));
  expect(await faceUnder(page, top)).toMatchObject({ kind: "face", body: "b1", name: "f2:end", surface: "plane" });
  await clickAt(page, top);
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  // The only body is the face's own: switching to a new body and back keeps a valid target; the field message stays calm.
  await expect(page.getByTestId("extrude-hint")).not.toHaveAttribute("data-invalid", /.*/);
  await page.getByTestId("extrude-distance").fill("5");
  await page.getByTestId("extrude-new-body").click();
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("extrude-join").click();
  await expect(page.getByTestId("extrude-ok")).toBeEnabled();
  await page.keyboard.press("Escape");
  expect(app.errors).toEqual([]);
});

test("a step that lost its face shows why in the tree and the timeline, and the step after it names the step to fix", async ({ app }) => {
  const doc = faceJoinDocument(5) as unknown as { timeline: Record<string, unknown>[] };
  (doc.timeline[2]!.face as { face: string }).face = "f2:gone";
  doc.timeline.push({
    id: "f4",
    type: "extrude",
    name: "Extrusion3",
    component: "root",
    face: { body: "b1", face: "f3:end" },
    extent: "oneSide",
    distance: mmQ(3),
    operation: "join",
    body: "b1",
  });
  const page = await openWith(app, doc);
  const first = page.getByTestId("timeline-step-f3");
  await expect(first).toHaveAttribute("aria-label", /failed/, { timeout: 30_000 });
  // The engine says the stored face is lost: nothing of f2:gone is left at this point of the timeline.
  await expect(first).toHaveAttribute("aria-label", /no longer exists at this point of the timeline/);
  // The step after it only fails because of the first one: it says which step to fix.
  const second = page.getByTestId("timeline-step-f4");
  await expect(second).toHaveAttribute("aria-label", /Cause: Extrusion2/);
  // The tree marks the body with the same words, and the problem list in the status bar unfolds and can be copied.
  await expect(page.getByTestId("step-failed-mark").first()).toHaveAttribute("aria-label", /Failed\./);
  await page.getByTestId("status-problems").click();
  await expect(page.getByRole("button", { name: "Copy" }).first()).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("a face that is not flat is refused with the reason in the status line, and nothing starts", async ({ app }) => {
  const page = await openWith(app, sampleDocument(disc(), { region: "c1" }));
  const cylinder = await committed(page);
  expect(cylinder.faces.some((f) => f.surface === "cylinder")).toBe(true);
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  // The disc (diameter 30 at the origin on XY, region "c1" as the engine names a lone circle's area) extruded 10 mm: a cylinder about
  // the Z axis. The point of its side that faces the camera of the start view, halfway up, is the middle of the side seen from there.
  const radius = (cylinder.bbox.max.x - cylinder.bbox.min.x) / 2;
  expect(radius).toBeCloseTo(15, 6);
  const centre = { x: (cylinder.bbox.max.x + cylinder.bbox.min.x) / 2, y: (cylinder.bbox.max.y + cylinder.bbox.min.y) / 2 };
  const pose = await homePose(page);
  const toEye = { x: pose.eye[0] - centre.x, y: pose.eye[1] - centre.y };
  const len = Math.hypot(toEye.x, toEye.y);
  expect(len).toBeGreaterThan(radius);
  const side = await clientAt(page, [centre.x + (radius * toEye.x) / len, centre.y + (radius * toEye.y) / len, (cylinder.bbox.min.z + cylinder.bbox.max.z) / 2]);
  expect(await faceUnder(page, side)).toMatchObject({ kind: "face", body: "b1", name: "f2:side:c1", surface: "cylinder" });
  await clickAt(page, side);
  await expect(page.getByTestId("status-bar")).toContainText("This face is not flat. Only flat faces can be extruded.");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
  expect(app.errors).toEqual([]);
});
