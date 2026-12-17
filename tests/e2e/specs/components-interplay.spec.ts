// Components together with the rest of the window, with real clicks and the real engine: the timeline of one component while steps of another one stand
// between its own (playback, moving a step, a failure that is not in the row), what a hidden component takes along (sketches and construction geometry), the
// see-through key, orbiting and picking while other components are pale, a group of steps that becomes a component, a new analysis while a component is active,
// and the box "As a new component" in the dialogs that turn, repeat, mirror and split. The rules themselves are in tests/unit; the window on its own (making,
// moving, deleting a component) is in components.spec.ts.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { bodyShown, box as makeBox, clickWorld, frameRow, must, openFromMenu, type V3 } from "../support/block4.ts";
import { openModify, scanFor } from "../support/block5.ts";
import {
  activate, activeComponentOf, BRACKET, builtBodies, computed, drawnSteps, LID, markerOfPage, mixedDocument, orderOf, pickedAt, pointOf, selectionOf, shownSteps, troubledSteps,
} from "../support/components.ts";
import { addAnalysis, entries } from "../support/inspect.ts";
import { restImageDone } from "../support/manual-shots.ts";
import { documentOf, undoDepth } from "../support/materials.ts";
import { colourDistance, differenceOf, meanColour, type Rgb } from "../support/png.ts";
import { GROUPS_ON, openWithDocument } from "../support/timeline-document.ts";
import { shootHost, type HostShot } from "../support/viewport.ts";

const press = (page: Page, id: "first" | "back" | "forward" | "last" | "toggle" | "speed") => page.getByTestId(`timeline-play-${id}`).click();
const status = (page: Page) => page.getByTestId("status-message");
const step = (page: Page, id: string) => page.getByTestId(`timeline-step-${id}`);
const others = (page: Page) => page.getByTestId("timeline-others-count");
const sketches = async (page: Page) => (await drawnSteps(page)).sketches;
const construction = async (page: Page) => (await drawnSteps(page)).construction;
const transport = (page: Page) => page.getByTestId("timeline-transport");

/** The mixed document in the window, everything built, the camera so that all of it is in the picture. */
async function open(app: AppUnderTest, doc: HalfCubeDocument = mixedDocument(), built = 4, settings: Record<string, string> = {}): Promise<Page> {
  const page = await openWithDocument(app, doc, "?screen=main&lang=en", built, settings);
  await page.evaluate(() => {
    const v = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(p: object, animate: boolean): void } } }).__halfcube.viewport;
    v.setCameraPose({ ...v.getCameraPose(), target: [40, 25, 10], eye: [150, -260, 260], up: [0, 0, 1], orthoHeight: 190 }, false);
  });
  return page;
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

// ---- the timeline while a component is active ---------------------------------------------------------------------------------------------------

test("playback with a component active: the marker goes from one of its steps to the next, the others run along, only its own sketches appear", async ({ app }) => {
  const page = await open(app);
  await activate(page, "c1");
  await expect.poll(() => shownSteps(page)).toEqual([...BRACKET]);
  await expect(others(page)).toHaveText("+3 in others");

  await press(page, "first");
  await expect.poll(() => markerOfPage(page)).toBe("f1");
  await expect(others(page)).toHaveText("+3 in others, 3 rolled back");
  // Sketch1 is passed, and with it the lid's Sketch2 that stands behind it: only the bracket's own is shown for the moment.
  await press(page, "forward");
  await expect.poll(() => markerOfPage(page)).toBe("f3");
  await expect.poll(() => sketches(page)).toEqual(["f1"]);
  await expect(others(page)).toHaveText("+3 in others, 2 rolled back");
  // Extrusion1 is passed, the lid's Extrusion2 and Plane1 with it: both bodies are built, the plane (its eye is open) is drawn.
  await press(page, "forward");
  await expect.poll(() => markerOfPage(page)).toBe("f6");
  await expect.poll(() => builtBodies(page)).toEqual(["b1", "b2"]);
  await expect.poll(() => sketches(page)).toEqual([]);
  await expect.poll(() => construction(page)).toEqual(["f5"]);
  await expect(others(page)).toHaveText("+3 in others");
  await press(page, "forward");
  await expect.poll(() => markerOfPage(page)).toBe("f7");
  await expect.poll(() => sketches(page)).toEqual(["f6"]);
  await press(page, "back");
  await expect.poll(() => markerOfPage(page)).toBe("f6");
  await press(page, "back");
  await expect.poll(() => markerOfPage(page)).toBe("f3");
  await press(page, "last");
  await expect.poll(() => markerOfPage(page)).toBeNull();
  await expect.poll(() => builtBodies(page)).toEqual(["b1", "b2", "b3", "b4"]);
  await expect.poll(() => sketches(page)).toEqual([]);
});

test("a run with a component active counts its own steps, reaches the end, and leaves no undo step; Esc puts the marker back", async ({ app }) => {
  const page = await open(app);
  await activate(page, "c1");
  const before = await undoDepth(page);
  await page.evaluate(() => {
    const w = window as unknown as { __halfcube: { drawn?: { sketches: string[] }; model: { document: { getSnapshot(): { rollbackBefore?: string } } } }; __seen: { markers: (string | null)[]; sketches: string[] } };
    w.__seen = { markers: [], sketches: [] };
    setInterval(() => {
      const marker = w.__halfcube.model.document.getSnapshot().rollbackBefore ?? null;
      if (w.__seen.markers.at(-1) !== marker) w.__seen.markers.push(marker);
      for (const s of w.__halfcube.drawn?.sketches ?? []) if (!w.__seen.sketches.includes(s)) w.__seen.sketches.push(s);
    }, 15);
  });
  await press(page, "speed");
  await press(page, "toggle");
  await expect(transport(page)).toHaveAttribute("data-playing", "true");
  await expect(transport(page)).not.toHaveAttribute("data-playing", "true", { timeout: 60_000 });
  await expect(status(page)).toContainText("Playback finished: all 5 steps computed");
  const seen = await page.evaluate(() => (window as unknown as { __seen: { markers: (string | null)[]; sketches: string[] } }).__seen);
  expect(seen.markers.filter((m) => m !== null), "the marker only stops at the component's own steps").toEqual(["f1", "f3", "f6", "f7", "f8"]);
  expect(seen.sketches, "the sketch of the other component never appears").toEqual(["f1", "f6"]);
  expect(await undoDepth(page)).toBe(before);

  // Again, and left with Esc on the way.
  await press(page, "toggle");
  await expect.poll(() => markerOfPage(page), { intervals: [20] }).not.toBeNull();
  await page.keyboard.press("Escape");
  await expect.poll(() => markerOfPage(page)).toBeNull();
  await expect(status(page)).toContainText("Cancelled: the marker is back at the end");
  expect(await undoDepth(page)).toBe(before);
  expect(await activeComponentOf(page)).toBe("c1");
});

test("moving a step with a component active: it passes the hidden steps, and a hidden step in the way is named with its component", async ({ app }) => {
  const page = await open(app);
  await activate(page, "c1");
  const before = await undoDepth(page);
  // Alt + Left: one place of the row each. The block goes over Extrusion3, then over Sketch3 (staying behind the lid's steps), then over Extrusion1.
  await step(page, "f8").click();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => orderOf(page)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f8", "f7"]);
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => orderOf(page)).toEqual(["f1", "f2", "f3", "f4", "f5", "f8", "f6", "f7"]);
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => orderOf(page)).toEqual(["f1", "f2", "f8", "f3", "f4", "f5", "f6", "f7"]);
  await expect.poll(() => shownSteps(page)).toEqual(["f1", "f8", "f3", "f6", "f7"]);
  await computed(page);
  expect(await troubledSteps(page)).toEqual([]);
  expect(await undoDepth(page)).toBe(before + 3);
  await expect.poll(() => builtBodies(page)).toEqual(["b1", "b2", "b3", "b4"]);

  // With the mouse: Sketch3 in front of Extrusion1 would stand before the lid's plane it lies on. The plane is not in the row, so it is named with "Lid".
  const from = (await step(page, "f6").boundingBox())!;
  const to = (await step(page, "f3").boundingBox())!;
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 8, y, { steps: 3 });
  await page.mouse.move(to.x - 1, y, { steps: 10 });
  await expect(page.getByTestId("timeline-move-refusal")).toHaveText("“Sketch3” builds on “Plane1 (Lid)” and cannot stand before it.");
  await page.mouse.up();
  await expect(page.getByTestId("timeline-move-refusal")).toHaveCount(0);
  expect(await orderOf(page)).toEqual(["f1", "f2", "f8", "f3", "f4", "f5", "f6", "f7"]);
  expect(await undoDepth(page)).toBe(before + 3);

  // And a drag that is allowed: the block to the end of the row is the end of the document.
  const block = (await step(page, "f8").boundingBox())!;
  const last = (await step(page, "f7").boundingBox())!;
  await page.mouse.move(block.x + block.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(block.x + block.width / 2 + 8, y, { steps: 3 });
  await page.mouse.move(last.x + last.width + 12, y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => orderOf(page)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"]);
});

test("a failed step of another component: the note at the end of the row goes there, and a run stops at it with its name and component", async ({ app }) => {
  const page = await open(app, mixedDocument({ lidFails: true }), 3);
  await activate(page, "c1");
  await expect.poll(() => shownSteps(page)).toEqual([...BRACKET]);
  const note = page.getByTestId("timeline-other-error");
  await expect(note).toContainText("1 error in “Lid”");

  await press(page, "speed");
  await press(page, "toggle");
  await expect(transport(page)).toHaveAttribute("data-playing", "true");
  await expect(transport(page)).not.toHaveAttribute("data-playing", "true", { timeout: 60_000 });
  await expect(status(page)).toContainText("Playback paused: “Extrusion2 (Lid)” has failed");
  // It ran along with Extrusion1: the marker stands in front of the next step of the row.
  expect(await markerOfPage(page)).toBe("f6");
  await press(page, "last");
  await expect.poll(() => markerOfPage(page)).toBeNull();

  await note.click();
  await expect.poll(() => activeComponentOf(page)).toBe("c2");
  await expect.poll(() => shownSteps(page)).toEqual([...LID]);
  await expect(step(page, "f4")).toHaveAttribute("data-state", "error");
  await expect(step(page, "f4")).toHaveAttribute("aria-current", "step");
  await expect(note).toHaveCount(0);
});

// ---- hiding -------------------------------------------------------------------------------------------------------------------------------------

test("a hidden component takes its sketches and its construction geometry along, also while the marker is played", async ({ app }) => {
  const page = await open(app, mixedDocument({ eyes: true }));
  await expect.poll(() => sketches(page)).toEqual(["f1", "f2", "f6"]);
  await expect.poll(() => construction(page)).toEqual(["f5"]);
  // The corner of the lid's sketch, outside its body's silhouette at the front: the sketch's line can be picked there.
  const corner = await pointOf(page, [95, 0, 0]);
  expect(await pickedAt(page, corner)).not.toBeNull();

  const eye = page.getByTestId("tree-eye-component:c2");
  await eye.click();
  await expect.poll(() => sketches(page)).toEqual(["f1", "f6"]);
  await expect.poll(() => construction(page)).toEqual([]);
  await expect.poll(() => pickedAt(page, corner)).toBeNull();
  expect((await documentOf(page)).timeline.filter((f) => f.component === "c2" && "visible" in f).map((f) => (f as { visible?: boolean }).visible), "their own eyes stay open").toEqual([true, true]);

  // The hidden component is the active one: its steps are played, nothing of it is drawn, and the others are neither.
  await activate(page, "c2");
  await press(page, "first");
  await press(page, "forward");
  await expect.poll(() => markerOfPage(page)).toBe("f4");
  expect(await sketches(page)).not.toContain("f2");
  await press(page, "last");
  await expect.poll(() => markerOfPage(page)).toBeNull();

  await eye.click();
  await expect.poll(() => sketches(page)).toEqual(["f1", "f2", "f6"]);
  await expect.poll(() => construction(page)).toEqual(["f5"]);

  // "Press/Pull" waits for an area or a face: with the body out of the way the sketch offers its area, and not any more once its component is hidden.
  const area = await pointOf(page, [95, 15, 0]);
  const waiting = page.getByText("Choose a face or a sketch area");
  await must(page, "body.setVisible", { bodies: ["b2"], visible: false });
  await page.getByTestId("tool-pressPull").click();
  await expect(waiting).toBeVisible();
  await expect.poll(() => pickedAt(page, area)).toMatchObject({ kind: "profile", sketchId: "f2" });
  await page.keyboard.press("Escape");
  await expect(waiting).toHaveCount(0);
  await eye.click();
  await expect.poll(() => sketches(page)).toEqual(["f1", "f6"]);
  await page.getByTestId("tool-pressPull").click();
  await expect(waiting).toBeVisible();
  expect(await pickedAt(page, area)).toBeNull();
});

// ---- the view with pale components ----------------------------------------------------------------------------------------------------------------

/**
 * The points of the scene the pictures are read at: the lid (pale while the bracket is active) and the foot, on the faces towards the viewer. Not on their tops: those
 * face the light and are nearly as bright as the background of a light theme, so a solid top and one that the background shines through have almost the same colour.
 */
const LID_FRONT = [95, 0, 10] as [number, number, number];
const FOOT_FRONT = [20, 0, 5] as [number, number, number];
/** A point on the lid to put the pointer on. */
const LID_TOP = [95, 15, 20] as [number, number, number];
async function colourAt(page: Page, shot: HostShot, p: [number, number, number]): Promise<Rgb> {
  const at = shot.at(await pointOf(page, p));
  return meanColour(shot.image, at.x, at.y, 3);
}
/** The finished picture of the view, the pointer away from it. */
async function picture(page: Page): Promise<HostShot> {
  await page.mouse.move(2, 2);
  await restImageDone(page);
  return shootHost(page);
}

test("AltGr over pale bodies: the active component gets see-through, the pale ones stay as they are, and the release brings the picture back", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await open(app);
  const seeThrough = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getSeeThrough(): boolean } } }).__halfcube.viewport.getSeeThrough());
  const plain = await picture(page);
  await page.keyboard.down("AltRight");
  await expect.poll(seeThrough).toBe(true);
  const heldPlain = await picture(page);
  await page.keyboard.up("AltRight");
  await expect.poll(seeThrough).toBe(false);
  await activate(page, "c1");
  const pale = await picture(page);
  expect(colourDistance(await colourAt(page, plain, LID_FRONT), await colourAt(page, pale, LID_FRONT)), "the lid is pale").toBeGreaterThan(15);
  expect(colourDistance(await colourAt(page, plain, FOOT_FRONT), await colourAt(page, pale, FOOT_FRONT)), "the foot is not").toBeLessThanOrEqual(4);

  await page.keyboard.down("AltRight");
  await expect.poll(seeThrough).toBe(true);
  const held = await picture(page);
  expect(colourDistance(await colourAt(page, pale, FOOT_FRONT), await colourAt(page, held, FOOT_FRONT)), "the foot is see-through").toBeGreaterThan(15);
  // The more transparent of the two counts: the solid foot looks as it does with the key alone, and the lid stays as pale as it was, never stronger.
  expect(colourDistance(await colourAt(page, heldPlain, FOOT_FRONT), await colourAt(page, held, FOOT_FRONT)), "the foot with the key held").toBeLessThanOrEqual(4);
  expect(colourDistance(await colourAt(page, pale, LID_FRONT), await colourAt(page, held, LID_FRONT)), "the pale lid with the key held").toBeLessThanOrEqual(4);
  expect(await activeComponentOf(page)).toBe("c1");
  await page.keyboard.up("AltRight");
  await expect.poll(seeThrough).toBe(false);
  const after = await picture(page);
  expect(differenceOf(pale.image, after.image).pixels, "the pale picture is back").toBeLessThanOrEqual(20);

  // Activating another component while the key is held: the release shows the new pale bodies, not the old ones.
  await page.keyboard.down("AltRight");
  await expect.poll(seeThrough).toBe(true);
  await activate(page, "c2");
  await page.keyboard.up("AltRight");
  await expect.poll(seeThrough).toBe(false);
  const swapped = await picture(page);
  expect(colourDistance(await colourAt(page, plain, LID_FRONT), await colourAt(page, swapped, LID_FRONT)), "the lid is solid now").toBeLessThanOrEqual(4);
  expect(colourDistance(await colourAt(page, plain, FOOT_FRONT), await colourAt(page, swapped, FOOT_FRONT)), "the foot is pale now").toBeGreaterThan(15);
});

test("Shift + middle button orbits with a component active: from a pale body too, nothing is chosen or activated, and the others stay pale", async ({ app }) => {
  const page = await open(app);
  await activate(page, "c1");
  const view = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getView(): { azimuth: number; elevation: number } } } }).__halfcube.viewport.getView());
  const before = await view();
  const from = await pointOf(page, LID_TOP);
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down("Shift");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(from.x - 90, from.y + 20, { steps: 15 });
  await expect(page.getByTestId("orbit-pivot")).toBeVisible();
  await page.mouse.up({ button: "middle" });
  await page.keyboard.up("Shift");
  const after = await view();
  expect(after.azimuth - before.azimuth, "90 px turn the view by 0.585 rad").toBeCloseTo(0.585, 1);
  expect(await selectionOf(page)).toEqual([]);
  expect(await activeComponentOf(page)).toBe("c1");
  await expect(page.getByTestId("pale-hint")).toHaveCount(0);
  const turned = await picture(page);
  const pale = await colourAt(page, turned, LID_FRONT);
  await page.getByTestId("context-to-assembly").click();
  await expect.poll(() => activeComponentOf(page)).toBe("root");
  expect(colourDistance(pale, await colourAt(page, await picture(page), LID_FRONT)), "the lid was pale after the turn").toBeGreaterThan(15);
});

test("a pale body is a reference like any other: a sketch on its face belongs to the active component", async ({ app }) => {
  const page = await open(app);
  await activate(page, "c1");
  await page.getByTestId("tool-sketch").click();
  const at = await pointOf(page, LID_TOP);
  await expect.poll(async () => (await pickedAt(page, at))?.["bodyId"]).toBe("b2");
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pale-hint")).toHaveCount(0);
  await must(page, "sketch.circle.add", { center: { x: 95, y: 15 }, diameter: "10 mm" });
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  const made = (await documentOf(page)).timeline.at(-1)! as unknown as { id: string; type: string; component: string; plane: { kind: string; face: { body: string } } };
  expect(made).toMatchObject({ type: "sketch", component: "c1", plane: { kind: "bodyFace", face: { body: "b2" } } });
  expect(await activeComponentOf(page)).toBe("c1");
  await computed(page);
  expect(await troubledSteps(page)).toEqual([]);
  // The lid's own steps it stands on are still not in the row.
  await expect.poll(() => shownSteps(page)).toEqual([...BRACKET, made.id]);
});

// ---- a group becomes a component ----------------------------------------------------------------------------------------------------------------

test("a group of timeline steps becomes a component: its steps and bodies move, the group is gone, one undo brings all of it back", async ({ app }) => {
  const doc = mixedDocument();
  const root = doc.components[0]!;
  const single = {
    ...doc,
    timeline: doc.timeline.map((f) => ({ ...f, component: "root" })),
    components: [{ ...root, bodies: doc.components.flatMap((c) => c.bodies) }],
    stepGroups: [{ id: "g900", name: "Upper part", steps: ["f6", "f7"] }],
  } as unknown as HalfCubeDocument;
  const page = await open(app, single, 4, GROUPS_ON);
  const before = await documentOf(page);
  const depth = await undoDepth(page);
  await page.getByTestId("timeline-group-g900").click({ button: "right" });
  await page.getByTestId("group-menu-component").click();
  await expect(status(page)).toContainText("The group is now the component “Upper part”, and it is active");
  const after = await documentOf(page);
  const made = after.components.find((c) => c.name === "Upper part")!;
  expect(made.bodies.map((b) => b.id)).toEqual(["b3"]);
  expect(after.timeline.map((f) => f.component)).toEqual(["root", "root", "root", "root", "root", made.id, made.id, "root"]);
  expect(after.stepGroups ?? []).toEqual([]);
  expect(await activeComponentOf(page)).toBe(made.id);
  await expect.poll(() => shownSteps(page)).toEqual(["f6", "f7"]);
  await expect(others(page)).toHaveText("+6 in others");
  expect(await undoDepth(page)).toBe(depth + 1);
  await computed(page);
  expect(await troubledSteps(page)).toEqual([]);

  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await documentOf(page)).components).toEqual(before.components);
  expect((await documentOf(page)).stepGroups).toEqual(before.stepGroups);
  expect(await activeComponentOf(page), "the component is gone, so the top one is active").toBe("root");
  await expect(page.getByTestId("timeline-group-g900")).toBeVisible();
});

// ---- analyses -------------------------------------------------------------------------------------------------------------------------------------

test("a new analysis while a component is active looks at that component, and keeps it when another one is activated", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await open(app);
  await activate(page, "c2");
  const id = await addAnalysis(page, "draft");
  const target = async () => (await entries(page)).find((e) => e.id === id)!["target"];
  expect(await target()).toEqual({ kind: "component", component: "c2" });
  const surfaces = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { analysisInfo(): { surfaces: number } } } }).__halfcube.viewport.analysisInfo().surfaces);
  await expect.poll(surfaces, { message: "only the lid is coloured" }).toBe(1);
  await activate(page, "c1");
  expect(await target()).toEqual({ kind: "component", component: "c2" });
  await expect.poll(surfaces).toBe(1);
  // The one made now looks at the bracket with its three bodies.
  const second = await addAnalysis(page, "draft");
  expect((await entries(page)).find((e) => e.id === second)!["target"]).toEqual({ kind: "component", component: "c1" });
  await expect.poll(surfaces).toBeGreaterThanOrEqual(3);
});

// ---- "As a new component" -------------------------------------------------------------------------------------------------------------------------

interface DialogCase {
  name: string;
  dialog: string;
  /** Builds what the function works on, opens its dialog and fills it. */
  fill(page: Page): Promise<void>;
  /** The bodies that go to the new component. */
  bodies: number;
}
async function block(page: Page): Promise<void> {
  const b = await makeBox(page, { w: 20, d: 20, h: 10, x: 40, y: 30 });
  await bodyShown(page, b.body);
  await frameRow(page, [0, 0, 0], [60, 0, 0]);
}
/** Points of the plane x = `x` around the block, where it can be clicked when nothing else lies in front of it. */
const planeCandidates = (x: number): V3[] => [45, 50, 55, 10, 5].flatMap((y) => [12, 16, 20, 8, 4].map((z): V3 => [x, y, z]));
const DIALOGS: readonly DialogCase[] = [
  {
    name: "revolve", dialog: "revolve", bodies: 1,
    async fill(page) {
      await must(page, "sketch.create", { plane: "xy" });
      await must(page, "sketch.circle.add", { center: { x: 30, y: 10 }, diameter: "8 mm" });
      await must(page, "sketch.finish", {});
      await page.getByTestId("tool-revolve").click();
      await expect(page.getByTestId("revolve-dialog")).toBeVisible();
      await frameRow(page, [0, 0, 0], [60, 0, 0]);
      await clickWorld(page, [30, 10, 0], "profile");
      await clickWorld(page, [20, 0, 0], "construction");
    },
  },
  {
    name: "pattern", dialog: "pattern", bodies: 2,
    async fill(page) {
      await block(page);
      await openFromMenu(page, "create", "pattern");
      await expect(page.getByTestId("pattern-dialog")).toBeVisible();
      await clickWorld(page, [40, 30, 10], "face");
      await page.getByTestId("pattern-direction1").click();
      await clickWorld(page, [20, 0, 0], "construction");
      await page.getByTestId("pattern-count1").fill("3");
      await page.getByTestId("pattern-spacing1").fill("30");
    },
  },
  {
    name: "mirror", dialog: "mirror", bodies: 1,
    async fill(page) {
      await block(page);
      await openFromMenu(page, "create", "mirror");
      await expect(page.getByTestId("mirror-dialog")).toBeVisible();
      await clickWorld(page, [40, 30, 10], "face");
      await expect(page.getByTestId("mirror-objects")).toHaveAttribute("data-chosen", "true");
      await clickWorld(page, [2, 2, 0], "plane");
    },
  },
  {
    name: "split", dialog: "splitBody", bodies: 1,
    async fill(page) {
      await block(page);
      await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: { value: 40, unit: "mm" } });
      await openModify(page, "splitBody");
      await expect(page.getByTestId("splitBody-dialog")).toBeVisible();
      await clickWorld(page, [35, 25, 10], "face");
      await page.getByTestId("splitBody-tools").click();
      await clickWorld(page, await scanFor(page, "construction", planeCandidates(40)), "construction");
    },
  },
];

for (const c of DIALOGS) {
  test(`“As a new component” in the dialog of ${c.name}: the new bodies get a component below the active one, in one undo step`, async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openWithDocument(app, { ...mixedDocument(), timeline: [], components: mixedDocument().components.map((x) => ({ ...x, bodies: [] })) }, "?screen=main&lang=en", 0, { "settings.startProjection": "perspective" });
    await activate(page, "c1");
    await c.fill(page);
    const ok = page.getByTestId(`${c.dialog}-ok`);
    await expect(ok).toBeEnabled({ timeout: 30_000 });
    const before = await documentOf(page);
    const depth = await undoDepth(page);
    const tick = page.getByTestId(`${c.dialog}-new-component`);
    await expect(tick).toBeEnabled();
    await expect(tick).not.toBeChecked();
    await tick.click();
    await page.getByTestId(`${c.dialog}-new-component-name`).fill("Part of it");
    await expect(ok).toBeEnabled({ timeout: 30_000 });
    await ok.click();
    await expect(page.getByTestId(`${c.dialog}-dialog`)).toHaveCount(0, { timeout: 30_000 });
    const after = await documentOf(page);
    const made = after.components.find((x) => x.name === "Part of it");
    expect(made, "the component is there").toBeDefined();
    expect(made!.parent, "below the active one").toBe("c1");
    expect(made!.bodies).toHaveLength(c.bodies);
    const step = after.timeline.at(-1)!;
    expect(made!.bodies.every((b) => b.createdBy === step.id)).toBe(true);
    expect(await activeComponentOf(page), "the active component stays").toBe("c1");
    expect(await undoDepth(page)).toBe(depth + 1);
    await computed(page);
    expect(await troubledSteps(page)).toEqual([]);
    const all = after.components.flatMap((x) => x.bodies.map((b) => b.id)).sort();
    await expect.poll(() => builtBodies(page)).toEqual(all);

    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await documentOf(page)).components).toEqual(before.components);
    await page.keyboard.press("Control+y");
    await expect.poll(async () => (await documentOf(page)).components).toEqual(after.components);
  });
}
