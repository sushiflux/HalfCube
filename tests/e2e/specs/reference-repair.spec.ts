// A step whose face an earlier step removed ("reference lost") or cut into pieces ("ambiguous"), repaired through the real window: the
// timeline shows the step red, a double click opens the extrude dialog with the field in its own state ("Bezug verloren" / "Mehrdeutig:
// n Stücke") and "Neu wählen", which empties the field and waits for a click in the view; OK writes the new face as ONE undo step, Cancel
// changes nothing, and nothing is ever chosen for the user (not even a piece of a cut face). Also: nothing moves when the state changes,
// the German texts fit, and the contrast of the state in all seven themes, light and dark. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { cutFaceDocument } from "../support/timeline-document.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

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
    extrude: { getState(): { featureId: string | null; face: { body: string; face: string } | null; repicking: boolean; failure: { kind: string } | null } } | null;
    viewport: {
      worldToClient(p: [number, number, number]): { x: number; y: number } | null;
      goHome(animate: boolean): void;
      getSelection(): { kind: string; bodyId?: string; faceId?: number }[];
      pick(x: number, y: number): { ref: { kind: string; bodyId?: string; faceId?: number } } | null;
    } | null;
  };
}

const SESSION_KEY = "halfcube.session.document.2";

/** Opens the main window with the given document as the working document (the way the sketch tests load a stored one). */
async function openWith(app: AppUnderTest, doc: unknown, query = "lang=en"): Promise<Page> {
  const { page } = app;
  await app.open(`?screen=main&${query}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), [SESSION_KEY, serializeDocument(doc as never)]);
  await page.goto(app.url(`/index.html?screen=main&${query}`));
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(async () => (await readBodies(page)).filter((b) => !b.preview).length, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube?.viewport), { timeout: 30_000 }).toBeTruthy();
  return page;
}

const readBodies = (page: Page): Promise<BodyState[]> =>
  page.evaluate(() => {
    type Model = { getModelView(): { bodies: BodyState[] } };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    return model.getModelView().bodies.map((b) => ({ id: b.id, preview: b.preview, volume: b.volume, bbox: b.bbox, faces: b.faces.map((f) => ({ name: f.name, surface: f.surface })) }));
  });

const committedVolume = async (page: Page): Promise<number> => (await readBodies(page)).find((b) => b.id === "b1" && !b.preview)?.volume ?? -1;

/** The document as stored now: the step's stored face, and the whole thing as text for "nothing changed". */
const documentText = (page: Page): Promise<string> =>
  page.evaluate(() => {
    type Model = { document: { getSnapshot(): unknown } };
    return JSON.stringify(((window as unknown as Hooks).__halfcube!.model as Model).document.getSnapshot());
  });
const storedFace = (page: Page, id: string): Promise<string | null> =>
  page.evaluate((featureId) => {
    type Model = { document: { getSnapshot(): { timeline: { id: string; face?: { face: string } }[] } } };
    return ((window as unknown as Hooks).__halfcube!.model as Model).document.getSnapshot().timeline.find((f) => f.id === featureId)?.face?.face ?? null;
  }, id);

async function expectPreviewVolume(page: Page, volume: number): Promise<void> {
  await expect
    .poll(async () => (await readBodies(page)).find((b) => b.preview)?.volume ?? -1, { message: `the preview body has the volume ${volume}`, timeout: 20_000 })
    .toBeCloseTo(volume, 3);
}

/** Page coordinates of a world point, from the start view. */
async function clientAt(page: Page, p: [number, number, number]): Promise<{ x: number; y: number }> {
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.goHome(false));
  return page.evaluate((point) => {
    const at = (window as unknown as Hooks).__halfcube?.viewport?.worldToClient(point);
    if (!at) throw new Error("the point is not in the view");
    return { x: at.x, y: at.y };
  }, p);
}

/** What the view finds under a page point: the body face with its name, or the kind of whatever else is there ("covered": not the 3D view itself, e.g. the dialog). */
async function faceUnder(page: Page, p: { x: number; y: number }): Promise<{ kind: string; name?: string }> {
  return page.evaluate(({ x, y }) => {
    type Model = { getModelView(): { bodies: { id: string; preview: boolean; faces: { name: string }[] }[] } };
    if (!(document.elementFromPoint(x, y) instanceof HTMLCanvasElement)) return { kind: "covered" };
    const hooks = (window as unknown as Hooks).__halfcube!;
    const hit = hooks.viewport!.pick(x, y);
    if (!hit) return { kind: "nothing" };
    if (hit.ref.kind !== "face") return { kind: hit.ref.kind };
    const body = (hooks.model as Model).getModelView().bodies.find((b) => b.id === hit.ref.bodyId && !b.preview);
    return { kind: "face", name: body?.faces[hit.ref.faceId!]?.name ?? "" };
  }, p);
}

/**
 * A page point on a face of the top of the box whose name satisfies `want`, found by looking at what the view really picks there (the
 * dialog stands over a part of the view, so not every point of the face can be clicked).
 */
async function pointOnTop(page: Page, xs: number[], want: (name: string) => boolean): Promise<{ x: number; y: number; name: string }> {
  for (const x of xs) {
    for (const y of [8, 20, 32]) {
      const at = await clientAt(page, [x, y, 10]);
      const hit = await faceUnder(page, at);
      if (hit.kind === "face" && hit.name !== undefined && want(hit.name)) return { ...at, name: hit.name };
    }
  }
  throw new Error("no clickable point on the wanted face of the top");
}

async function clickAt(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** The box (f1, f2) whose top face f2:end is extruded again by step f3, with f3 pointing at a face that does not exist. */
function lostDocument(): unknown {
  const doc = faceJoinDocument(5) as unknown as { timeline: { id: string; face?: { face: string } }[] };
  doc.timeline.find((f) => f.id === "f3")!.face!.face = "f2:gone";
  return doc;
}

/** The same chain with a bar across the top of the box that cuts its top face in two pieces (tests/e2e/support/timeline-document.ts). */
const cutDocument = (): unknown => cutFaceDocument();

const dialog = (page: Page) => page.getByTestId("extrude-dialog");
const field = (page: Page) => page.getByTestId("extrude-face");

/** The boxes of what must not move when the state of the input field changes. */
async function layout(page: Page): Promise<Record<string, { x: number; y: number; w: number; h: number }>> {
  return page.evaluate(() => {
    const rect = (id: string) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) throw new Error(`missing ${id}`);
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    };
    return Object.fromEntries(["extrude-dialog", "extrude-hint", "extrude-distance", "extrude-one-side", "extrude-join", "extrude-cancel", "extrude-ok"].map((id) => [id, rect(id)]));
  });
}

test("a step whose face is gone: the timeline says so, the dialog opens in the repair state, 'Choose again' empties the field and a click on the top face repairs it in one undo step", async ({ app }) => {
  const page = await openWith(app, lostDocument());
  const step = page.getByTestId("timeline-step-f3");
  await expect(step).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  // The reason is in words and says how to repair: the problem list and the label of the step.
  await expect(step).toHaveAttribute("aria-label", /no longer exists at this point of the timeline/);
  await expect(step).toHaveAttribute("aria-label", /context menu of the step, or by double-clicking the step and using “Choose again”/);
  const box = await committedVolume(page);
  expect(box).toBeCloseTo(60 * 40 * 10, 3);
  const before = await documentText(page);

  await step.dblclick();
  await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
  await expect(dialog(page)).toHaveAttribute("data-mode", "edit");
  // The field is in its own state: red, "Reference lost", the way to choose again; the line under the distance says what to do; OK waits.
  await expect(field(page)).toHaveAttribute("data-lost", "true", { timeout: 20_000 });
  await expect(field(page)).toHaveAttribute("data-lost-kind", "lost");
  await expect(field(page)).toHaveText("Reference lost");
  await expect(page.getByTestId("extrude-face-repick")).toHaveText("Choose again");
  await expect(page.getByTestId("extrude-hint")).toHaveAttribute("data-invalid", "true");
  await expect(page.getByTestId("extrude-hint")).toHaveText("An earlier step removed this face. Click a new face in the view.");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  // The notice under the window is only the headline and the code (the sentence stands once, in the line above); no stored name shows in the visible texts.
  const notice = page.getByTestId("extrude-failure");
  await expect(notice).toHaveAttribute("data-code", "HC-EXTRUDE-REFERENCE_LOST");
  await expect(notice).toContainText("No preview possible");
  await expect(notice).not.toContainText("f2:gone");
  await expect(page.getByTestId("extrude-hint")).not.toContainText("f2:gone");
  const lost = await layout(page);
  // Nothing was chosen for the user: the command still holds the old, lost face.
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube!.extrude!.getState().face?.face)).toBe("f2:gone");

  // "Choose again": the field is empty and waits; the old failure does not turn it red again; OK stays off; nothing else moves.
  await page.getByTestId("extrude-face-repick").click();
  await expect(field(page)).not.toHaveAttribute("data-lost", /.*/);
  await expect(field(page)).toHaveText("Choose in the view");
  await expect(page.getByTestId("extrude-hint")).toHaveText("Click the new face in the view.");
  await expect(page.getByTestId("extrude-hint")).not.toHaveAttribute("data-invalid", /.*/);
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  const empty = await layout(page);
  expect(empty).toEqual(lost);
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube!.extrude!.getState().repicking)).toBe(true);

  // Cancel changes nothing: same document, nothing to undo, the step is still red.
  await page.getByTestId("extrude-cancel").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await documentText(page)).toBe(before);
  await expect(page.getByTestId("undo")).toBeDisabled();
  await expect(step).toHaveAttribute("data-state", "error");

  // Again: choose again, then click the top face of the box (a point the dialog does not cover).
  await step.dblclick();
  await expect(field(page)).toHaveAttribute("data-lost", "true", { timeout: 20_000 });
  await page.getByTestId("extrude-face-repick").click();
  const top = await pointOnTop(page, [50, 40, 30, 20], (name) => name === "f2:end");
  await clickAt(page, top);
  await expect(field(page)).toHaveAttribute("data-chosen", "true");
  await expect(field(page)).not.toHaveAttribute("data-lost", /.*/);
  await expect(field(page)).toContainText("Körper1");
  await expect(page.getByTestId("extrude-hint")).not.toHaveAttribute("data-invalid", /.*/);
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 15_000 });
  await expectPreviewVolume(page, 60 * 40 * 15);
  // The window has the same size and rows as before, with the hint where it was.
  const chosen = await layout(page);
  for (const id of Object.keys(lost)) expect(chosen[id], id).toEqual(lost[id]);
  await page.getByTestId("extrude-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(step).toHaveAttribute("data-state", "ok", { timeout: 20_000 });
  await expect.poll(() => committedVolume(page), { message: "the body is back with the extruded part" }).toBeCloseTo(60 * 40 * 15, 3);
  expect(await storedFace(page, "f3")).toBe("f2:end");

  // ONE undo step: the document is back to the lost face with a single click.
  await page.getByTestId("undo").click();
  await expect.poll(() => storedFace(page, "f3")).toBe("f2:gone");
  expect(await documentText(page)).toBe(before);
  await expect(step).toHaveAttribute("data-state", "error", { timeout: 20_000 });
  await expect(page.getByTestId("undo")).toBeDisabled();
  expect(app.errors).toEqual([]);
});

test("the browser tree shows the same failure at the body, and a double click on it opens the failed step in the repair state", async ({ app }) => {
  const page = await openWith(app, lostDocument());
  const row = page.getByTestId("tree-row-body:b1");
  await expect(row).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  await expect(page.getByTestId("step-failed-mark").first()).toHaveAttribute("aria-label", /no longer exists at this point of the timeline/);
  await row.dblclick();
  await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
  // The step that failed (the face extrusion f3), not the one that made the body.
  await expect(page.getByTestId("extrude-face")).toHaveAttribute("data-lost", "true", { timeout: 20_000 });
  await page.getByTestId("extrude-cancel").click();
  expect(app.errors).toEqual([]);
});

test("the menu entry “Choose again” of a red step opens its dialog already waiting for the new face, and a click on the top face repairs it in one undo step", async ({ app }) => {
  const page = await openWith(app, lostDocument());
  const step = page.getByTestId("timeline-step-f3");
  await expect(step).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  const before = await documentText(page);
  const state = () => page.evaluate(() => (window as unknown as Hooks).__halfcube!.extrude!.getState());

  await step.click({ button: "right" });
  await expect(page.getByTestId("edit-menu-repick")).toHaveText("Choose again");
  await page.getByTestId("edit-menu-repick").click();
  await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
  await expect(dialog(page)).toHaveAttribute("data-mode", "edit");
  // At once, without the button of the dialog: the field is empty and waits for a click, OK is off, the stored face is still the old one.
  await expect(field(page)).toHaveText("Choose in the view");
  await expect(page.getByTestId("extrude-hint")).toHaveText("Click the new face in the view.");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  expect(await state()).toMatchObject({ featureId: "f3", repicking: true, face: { face: "f2:gone" } });
  // The answer of the engine for the old face comes as the notice under the window; it does not turn the waiting field red again.
  await expect(page.getByTestId("extrude-failure")).toHaveAttribute("data-code", "HC-EXTRUDE-REFERENCE_LOST", { timeout: 20_000 });
  await expect(field(page)).toHaveText("Choose in the view");
  await expect(field(page)).not.toHaveAttribute("data-lost", /.*/);
  await expect(page.getByTestId("extrude-hint")).not.toHaveAttribute("data-invalid", /.*/);
  const waiting = await layout(page);

  // Cancel changes nothing: same document, nothing to undo, the step is still red.
  await page.getByTestId("extrude-cancel").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await documentText(page)).toBe(before);
  await expect(page.getByTestId("undo")).toBeDisabled();
  await expect(step).toHaveAttribute("data-state", "error");

  // Again from the menu, then the top face of the box: nothing moves, OK writes the face as one undo step.
  await step.click({ button: "right" });
  await page.getByTestId("edit-menu-repick").click();
  await expect(field(page)).toHaveText("Choose in the view", { timeout: 15_000 });
  const top = await pointOnTop(page, [50, 40, 30, 20], (name) => name === "f2:end");
  await clickAt(page, top);
  await expect(field(page)).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 15_000 });
  await expectPreviewVolume(page, 60 * 40 * 15);
  const chosen = await layout(page);
  for (const id of Object.keys(waiting)) expect(chosen[id], id).toEqual(waiting[id]);
  await page.getByTestId("extrude-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(step).toHaveAttribute("data-state", "ok", { timeout: 20_000 });
  expect(await storedFace(page, "f3")).toBe("f2:end");
  await page.getByTestId("undo").click();
  await expect.poll(() => storedFace(page, "f3")).toBe("f2:gone");
  expect(await documentText(page)).toBe(before);
  await expect(page.getByTestId("undo")).toBeDisabled();
  expect(app.errors).toEqual([]);
});

test("from the red body row in the tree the entry “Neu wählen” opens the step that failed on it; the pieces of a cut face are marked and a click on one repairs it", async ({ app }) => {
  const page = await openWith(app, cutDocument(), "lang=de");
  const row = page.getByTestId("tree-row-body:b1");
  await expect(row).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  const before = await committedVolume(page);
  const text = await documentText(page);

  await row.click({ button: "right" });
  await expect(page.getByTestId("edit-menu-repick")).toHaveText("Neu wählen");
  await page.getByTestId("edit-menu-repick").click();
  await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
  // The step that failed on the body (the face extrusion f3), not the one that made it (f2); the choice is started.
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube!.extrude!.getState())).toMatchObject({ featureId: "f3", repicking: true, face: { face: "f2:end" } });
  await expect(field(page)).toHaveText("In der Ansicht wählen");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  await expect(page.getByTestId("extrude-failure")).toHaveAttribute("data-code", "HC-EXTRUDE-REFERENCE_AMBIGUOUS", { timeout: 20_000 });
  // The two pieces are only marked as a help; nothing is chosen and nothing changed.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().filter((x) => x.kind === "face").length), { message: "the two pieces are marked" })
    .toBe(2);
  expect(await documentText(page)).toBe(text);

  const piece = await pointOnTop(page, [4, 8, 12, 16], (name) => name.startsWith("f2:end#"));
  await clickAt(page, piece);
  await expect(field(page)).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("extrude-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByTestId("timeline-step-f3")).toHaveAttribute("data-state", "ok", { timeout: 20_000 });
  await expect.poll(() => committedVolume(page)).toBeCloseTo(before + 22 * 40 * 5, 3);
  await page.getByTestId("undo").click();
  await expect.poll(() => storedFace(page, "f3")).toBe("f2:end");
  expect(app.errors).toEqual([]);
});

test("a face cut into pieces: 'Ambiguous: 2 pieces', the pieces are marked in the view, none is chosen, a click on one of them repairs it", async ({ app }) => {
  const page = await openWith(app, cutDocument());
  const step = page.getByTestId("timeline-step-f3");
  await expect(step).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  await expect(step).toHaveAttribute("aria-label", /cut the chosen face, edge or corner into several pieces/);
  const before = await committedVolume(page);
  const text = await documentText(page);

  await step.dblclick();
  await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
  await expect(field(page)).toHaveAttribute("data-lost-kind", "ambiguous", { timeout: 20_000 });
  await expect(field(page)).toHaveText("Ambiguous: 2 pieces");
  await expect(page.getByTestId("extrude-face-repick")).toBeVisible();
  await expect(page.getByTestId("extrude-hint")).toHaveText("An earlier step cut this face into pieces. Click the piece you mean in the view.");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  await expect(page.getByTestId("extrude-failure")).toHaveAttribute("data-code", "HC-EXTRUDE-REFERENCE_AMBIGUOUS");
  await expect(page.getByTestId("extrude-failure")).toContainText("No preview possible");
  await expect(page.getByTestId("extrude-failure")).not.toContainText("f2:end");
  await expect(page.getByTestId("extrude-hint")).not.toContainText("f2:end");
  // Only a help: the two pieces are marked in the view; the command still holds the old face and has chosen nothing.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().filter((s) => s.kind === "face").length), { message: "the two pieces are marked" })
    .toBe(2);
  const state = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.extrude!.getState());
  expect(state.face?.face).toBe("f2:end");
  expect(await documentText(page)).toBe(text);

  await page.getByTestId("extrude-face-repick").click();
  await expect(field(page)).toHaveText("Choose in the view");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  // The left piece of the top (left of the bar at x 22 to 32).
  const piece = await pointOnTop(page, [4, 8, 12, 16], (name) => name.startsWith("f2:end#"));
  await clickAt(page, piece);
  await expect(field(page)).toHaveAttribute("data-chosen", "true");
  await expect(field(page)).not.toHaveAttribute("data-lost", /.*/);
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("extrude-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(step).toHaveAttribute("data-state", "ok", { timeout: 20_000 });
  // The piece chosen is 22 x 40 mm and was pulled 5 mm: the body grew by exactly that, nothing else.
  await expect.poll(() => committedVolume(page)).toBeCloseTo(before + 22 * 40 * 5, 3);
  expect(await storedFace(page, "f3")).toMatch(/^f2:end#\d/);
  await page.getByTestId("undo").click();
  await expect.poll(() => storedFace(page, "f3")).toBe("f2:end");
  expect(app.errors).toEqual([]);
});

test("the German texts of the repair state fit: the hint keeps its two lines and the field with its button stays inside the window", async ({ app }) => {
  const heights: number[] = [];
  for (const [name, doc] of [
    ["lost", lostDocument()],
    ["cut", cutDocument()],
  ] as const) {
    const page = await openWith(app, doc, "lang=de");
    await page.getByTestId("timeline-step-f3").dblclick();
    await expect(dialog(page)).toBeVisible({ timeout: 15_000 });
    await expect(field(page)).toHaveAttribute("data-lost", "true", { timeout: 20_000 });
    await expect(field(page)).toHaveText(name === "lost" ? "Bezug verloren" : /^Mehrdeutig: 2 Stücke$/);
    const sizes = await page.evaluate(() => {
      const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      const d = box("extrude-dialog");
      const hint = box("extrude-hint");
      const repick = box("extrude-face-repick");
      // The lines the sentence itself needs (its text), apart from the room the line keeps for the longest message it can ever show.
      const text = document.createRange();
      text.selectNodeContents(document.querySelector('[data-testid="extrude-hint"]')!);
      const lines = Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(document.querySelector('[data-testid="extrude-hint"]')!).lineHeight));
      return { dialogRight: d.right, repickRight: repick.right, hintHeight: hint.height, lines };
    });
    expect(sizes.repickRight, `${name}: the button ends inside the window`).toBeLessThan(sizes.dialogRight - 12);
    heights.push(sizes.hintHeight);
    expect(sizes.lines, `${name}: the sentence needs at most two lines`).toBeLessThanOrEqual(2);
    // The notice under the window is complete: its headline is not cut.
    const headline = await page.getByTestId("extrude-failure").evaluate((el) => {
      const h = el.querySelector("div.font-semibold") as HTMLElement;
      return { scroll: h.scrollWidth, client: h.clientWidth };
    });
    expect(headline.scroll).toBeLessThanOrEqual(headline.client);
    await page.getByTestId("extrude-cancel").click();
  }
  // The room of the message line is the same in the lost and in the cut state: the dialog does not grow when the message changes.
  expect(heights).toHaveLength(2);
  expect(heights[1]).toBe(heights[0]);
  expect(app.errors).toEqual([]);
});

interface Pair {
  name: string;
  kind: "text" | "ui";
  foreground: string;
  background: string;
  ratio: number;
}

/** The rendered colours of the elements (composited over their real backgrounds), as the other contrast specs measure them. Runs in the page. */
function measure(page: Page, targets: readonly { name: string; kind: "text" | "border"; selector: string; surface?: boolean }[]): Promise<Pair[]> {
  return page.evaluate((list) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d canvas");
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    const backgroundOf = (el: Element): Rgba => {
      let acc: Rgba = [0, 0, 0, 0];
      for (let node: Element | null = el; node; node = node.parentElement) {
        acc = over(acc, parse(getComputedStyle(node).backgroundColor));
        if (acc[3] >= 0.999) return acc;
      }
      return over(acc, [255, 255, 255, 1]);
    };
    const lum = (c: Rgba): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    return list.map((target): Pair => {
      const el = document.querySelector(target.selector);
      if (!el) throw new Error(`contrast target missing: ${target.name} (${target.selector})`);
      // The window paints its own surface as an SVG outline: what is behind its fields is the surface token, not what the DOM says.
      const surface = parse(getComputedStyle(document.documentElement).getPropertyValue("--c-surface").trim());
      const bg = target.surface ? surface : backgroundOf(el);
      const fg = over(parse(target.kind === "text" ? getComputedStyle(el).color : getComputedStyle(el).borderTopColor), bg);
      const la = lum(fg);
      const lb = lum(bg);
      return { name: target.name, kind: target.kind === "text" ? "text" : "ui", foreground: hex(fg), background: hex(bg), ratio: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05) };
    });
  }, targets);
}

for (const mode of MODES) {
  for (const theme of THEMES) {
    test(`contrast of the repair state of the extrude dialog: theme ${theme}, ${mode}`, async ({ app }, testInfo) => {
      const page = await openWith(app, lostDocument(), `lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
      await page.getByTestId("timeline-step-f3").dblclick();
      await expect(field(page)).toHaveAttribute("data-lost", "true", { timeout: 30_000 });
      await expect(page.getByTestId("extrude-failure")).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      });
      const need = theme === "kontrast" ? { text: 7, ui: 4.5 } : { text: 4.5, ui: 3 };
      const pairs = [
        ...(await measure(page, [
          { name: "field, reference lost: text", kind: "text", selector: '[data-testid="extrude-face"]', surface: true },
          { name: "field, reference lost: border", kind: "border", selector: '[data-testid="extrude-face"]', surface: true },
          { name: "choose again button", kind: "text", selector: '[data-testid="extrude-face-repick"]', surface: true },
          { name: "hint, what to do", kind: "text", selector: '[data-testid="extrude-hint"]', surface: true },
          { name: "row name", kind: "text", selector: '[data-testid="extrude-dialog"] .grid > span', surface: true },
          { name: "notice headline", kind: "text", selector: '[data-testid="extrude-failure"] div.font-semibold' },
        ])),
      ];
      // After "Choose again": the empty field waiting for the click, and the calm hint.
      await page.getByTestId("extrude-face-repick").click();
      await expect(field(page)).toHaveText("Choose in the view");
      pairs.push(
        ...(await measure(page, [
          { name: "field, waiting: text", kind: "text", selector: '[data-testid="extrude-face"]', surface: true },
          { name: "field, waiting: border", kind: "border", selector: '[data-testid="extrude-face"]', surface: true },
          { name: "hint, waiting", kind: "text", selector: '[data-testid="extrude-hint"]', surface: true },
        ])),
      );
      const table = pairs.map((p) => `${p.name}: ${p.foreground} on ${p.background} = ${p.ratio.toFixed(2)}:1 (needs ${need[p.kind]}:1)`);
      testInfo.annotations.push({ type: "contrast", description: `${theme} ${mode}: lowest ${Math.min(...pairs.map((p) => p.ratio)).toFixed(2)}:1 of ${pairs.length} pairs` });
      await testInfo.attach("contrast-pairs.txt", { body: table.join("\n"), contentType: "text/plain" });
      const failing = pairs.filter((p) => p.ratio < need[p.kind]).map((p) => `${p.name}: ${p.foreground} on ${p.background} = ${p.ratio.toFixed(2)}:1, needs ${need[p.kind]}:1`);
      expect(failing, `pairs below the target in ${theme} ${mode}`).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
