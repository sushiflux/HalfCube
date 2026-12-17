// The timeline's playback bar, moving steps and groups through the real window and the real engine: the buttons and the run of the
// playback with its undo semantics (one step for a whole run, none after Esc), a step dragged to another place (the engine builds in the new order, a
// refused place says why and changes nothing, one undo step), Alt + arrow, the marker that is not at the end, and groups: Shift and Ctrl + click, Ctrl + G,
// the name field, folding, the failed step shown on a folded group, the menu, taking a group apart. Needs an engine that knows groups (the protocol's stepGroups).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { GROUPS_ON, lostFaceDocument, openWithDocument, timelineDocument } from "../support/timeline-document.ts";

interface Facts {
  ids: string[];
  names: string[];
  rollbackBefore: string | null;
  groups: { id: string; name: string; steps: string[] }[];
  built: string[];
  canUndo: boolean;
}

const facts = (page: Page): Promise<Facts> =>
  page.evaluate(() => {
    type Model = {
      getModelView(): { bodies: { id: string; preview: boolean }[] };
      document: {
        getSnapshot(): { timeline: { id: string; name: string }[]; rollbackBefore?: string; stepGroups?: { id: string; name: string; steps: string[] }[] };
        canUndo: boolean;
      };
    };
    const model = (window as unknown as { __halfcube?: { model: Model } }).__halfcube?.model;
    if (!model) throw new Error("no model");
    const doc = model.document.getSnapshot();
    return {
      ids: doc.timeline.map((f) => f.id),
      names: doc.timeline.map((f) => f.name),
      rollbackBefore: doc.rollbackBefore ?? null,
      groups: doc.stepGroups ?? [],
      built: model.getModelView().bodies.filter((b) => !b.preview).map((b) => b.id),
      canUndo: model.document.canUndo,
    };
  });

const undo = (page: Page): Promise<void> => page.keyboard.press("Control+z");
const step = (page: Page, id: string) => page.getByTestId(`timeline-step-${id}`);
const marker = (page: Page) => page.getByTestId("timeline-marker");
const status = (page: Page) => page.getByTestId("status-message");
const ORIGINAL = ["f1", "f2", "f5", "f6", "f7", "f8"];

/** Presses on the centre of a step, moves to x (window coordinates) and returns with the button still down. */
async function dragStepTo(page: Page, id: string, x: number): Promise<number> {
  const box = await step(page, id).boundingBox();
  if (!box) throw new Error(`step ${id} has no box`);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + (x < box.x ? -8 : 8), y, { steps: 3 });
  await page.mouse.move(x, y, { steps: 10 });
  return y;
}

/** The x of the gap in front of a step: its left edge (the strip of a sketch begins a pixel before its button). */
async function gapBefore(page: Page, id: string): Promise<number> {
  const box = await step(page, id).boundingBox();
  if (!box) throw new Error(`step ${id} has no box`);
  return box.x - 1;
}

// ---- playback -------------------------------------------------------------------------------------------------------------------

test("playback: the buttons move the marker, one step each; to the start and to the end are off where the marker is", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  const bar = page.getByTestId("timeline-transport");
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAccessibleName("Playback");
  // The marker is at the end: one step on and to the end do nothing and are off.
  await expect(page.getByTestId("timeline-play-forward")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("timeline-play-last")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("timeline-play-back")).not.toHaveAttribute("aria-disabled", "true");

  await page.getByTestId("timeline-play-back").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f8");
  await page.getByTestId("timeline-play-first").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f1");
  await expect(marker(page)).toHaveAttribute("data-position", "0");
  await expect(page.getByTestId("timeline-play-first")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("timeline-play-back")).toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("timeline-play-forward").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f2");
  await page.getByTestId("timeline-play-last").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBeNull();
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);

  // Each button was one undo step: four of them take everything back.
  for (let i = 0; i < 4; i++) await undo(page);
  await expect.poll(async () => (await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("playback: the tempo button cycles 1, 2, 0.5 and says how long a step takes", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  const speed = page.getByTestId("timeline-play-speed");
  await expect(speed).toHaveText("1×");
  await speed.click();
  await expect(speed).toHaveText("2×");
  await speed.click();
  await expect(speed).toHaveText("0.5×");
  await speed.click();
  await expect(speed).toHaveText("1×");
  await expect(speed).toHaveAccessibleName("Speed 1×");
  // The tempo is not part of the document: nothing was changed.
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("playback: a run from the start builds the steps one after another, ends at the end, and is ONE undo step", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await page.getByTestId("timeline-play-speed").click(); // 2x: 0.4 s a step
  await page.getByTestId("timeline-play-first").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f1");
  await page.getByTestId("timeline-play-toggle").click();
  await expect(page.getByTestId("timeline-play-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("timeline-transport")).toHaveAttribute("data-playing", "true");
  // While it runs the marker is in the middle at some time, and the body grows.
  await expect.poll(async () => (await facts(page)).rollbackBefore, { timeout: 30_000 }).not.toBe("f1");
  await expect.poll(async () => (await facts(page)).rollbackBefore, { timeout: 60_000 }).toBeNull();
  await expect(page.getByTestId("timeline-transport")).not.toHaveAttribute("data-playing", "true");
  await expect(status(page)).toContainText("Playback finished: all 6 steps computed");
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);

  // One undo step for the whole run: the marker is back where the run began (before the first step), a second one is the button "to the start".
  await undo(page);
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f1");
  await undo(page);
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBeNull();
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("playback: Esc cancels a run and puts the marker back where it was, with no undo step; the toggle pauses and keeps the way", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await page.getByTestId("timeline-play-first").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f1");
  await page.getByTestId("timeline-play-speed").click();
  await page.getByTestId("timeline-play-speed").click(); // 0.5x: 1.6 s a step

  await page.getByTestId("timeline-play-toggle").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore, { timeout: 30_000 }).not.toBe("f1");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("timeline-transport")).not.toHaveAttribute("data-playing", "true");
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f1");
  await expect(status(page)).toContainText("Cancelled: the marker is back before “Skizze1”");
  // The only undo step left is the button "to the start".
  await undo(page);
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBeNull();
  expect((await facts(page)).canUndo).toBe(false);

  // Pause: the marker stays where the run was.
  await page.getByTestId("timeline-play-first").click();
  await page.getByTestId("timeline-play-toggle").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore, { timeout: 30_000 }).not.toBe("f1");
  await page.getByTestId("timeline-play-toggle").click();
  await expect(page.getByTestId("timeline-transport")).not.toHaveAttribute("data-playing", "true");
  const paused = (await facts(page)).rollbackBefore;
  expect(paused).not.toBeNull();
  await expect(status(page)).toContainText("Paused before");
  await page.waitForTimeout(2500);
  expect((await facts(page)).rollbackBefore).toBe(paused);
  expect(app.errors).toEqual([]);
});

// ---- moving steps -----------------------------------------------------------------------------------------------------------------

test("moving: a step dragged to the front is built there, in one undo step, and the status line says from where it was recomputed", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await dragStepTo(page, "f7", await gapBefore(page, "f1"));
  // While it is dragged: the hole, the ghost, the insert mark in the accent colour and the line of the status bar.
  await expect(page.getByTestId("timeline-drag-ghost")).toBeVisible();
  await expect(page.getByTestId("timeline-insert-mark")).toBeVisible();
  await expect(page.getByTestId("timeline-insert-mark")).not.toHaveAttribute("data-refused", /.*/);
  await expect(page.getByTestId("timeline-move-refusal")).toHaveCount(0);
  await expect(status(page)).toContainText("Releasing puts “Skizze3” at the start.");
  await page.mouse.up();
  await expect(page.getByTestId("timeline-drag-ghost")).toHaveCount(0);
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f7", "f1", "f2", "f5", "f6", "f8"]);
  await expect(status(page)).toContainText("“Skizze3” moved · recomputed from “Skizze3”");
  // The engine built the new order: both bodies are there.
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);
  await expect(step(page, "f8")).not.toHaveAttribute("data-state", "error");

  await undo(page);
  await expect.poll(async () => (await facts(page)).ids).toEqual(ORIGINAL);
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("moving: a place in front of what the step builds on is refused with the whole sentence, the step blinks, nothing changes and no undo step is made", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  // Extrusion4 (f8) builds on Skizze3 (f7): it cannot stand before it.
  await dragStepTo(page, "f8", await gapBefore(page, "f7"));
  const sentence = "“Extrusion4” builds on “Skizze3” and cannot stand before it.";
  await expect(page.getByTestId("timeline-move-refusal")).toHaveText(sentence);
  await expect(page.getByTestId("timeline-insert-mark")).toHaveAttribute("data-refused", "true");
  await expect(status(page)).toContainText(sentence);
  await page.mouse.up();
  await expect(page.getByTestId("timeline-move-refusal")).toHaveCount(0);
  await expect(status(page)).toContainText(sentence);
  expect((await facts(page)).ids).toEqual(ORIGINAL);
  expect((await facts(page)).canUndo).toBe(false);

  // And the other way round: Skizze3 behind its extrusion.
  const end = await step(page, "f8").boundingBox();
  await dragStepTo(page, "f7", (end?.x ?? 0) + (end?.width ?? 0) + 6);
  await expect(page.getByTestId("timeline-move-refusal")).toHaveText("“Extrusion4” builds on “Skizze3”, so “Skizze3” cannot stand after it.");
  await page.mouse.up();
  expect((await facts(page)).ids).toEqual(ORIGINAL);
  expect(app.errors).toEqual([]);
});

test("moving: Esc drops a drag, a click that wobbles is no drag, and a drag with the marker not at the end says how to go on", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await dragStepTo(page, "f7", await gapBefore(page, "f1"));
  await expect(page.getByTestId("timeline-drag-ghost")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("timeline-drag-ghost")).toHaveCount(0);
  await page.mouse.up();
  expect((await facts(page)).ids).toEqual(ORIGINAL);

  // A press that moves two pixels is a click: the step is selected, nothing moves.
  const box = await step(page, "f7").boundingBox();
  await page.mouse.move((box?.x ?? 0) + 8, (box?.y ?? 0) + 10);
  await page.mouse.down();
  await page.mouse.move((box?.x ?? 0) + 10, (box?.y ?? 0) + 10);
  await page.mouse.up();
  await expect(page.getByTestId("timeline-drag-ghost")).toHaveCount(0);
  expect((await facts(page)).ids).toEqual(ORIGINAL);

  // With the marker before Skizze2 no drag starts: the status line tells what to do.
  await step(page, "f5").click({ button: "right" });
  await page.getByTestId("edit-menu-rollBefore").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f5");
  await dragStepTo(page, "f2", await gapBefore(page, "f1"));
  await expect(page.getByTestId("timeline-drag-ghost")).toHaveCount(0);
  await page.mouse.up();
  await expect(status(page)).toContainText("Move the marker to the end (menu: “Marker to the end”), then steps can be reordered.");
  expect((await facts(page)).ids).toEqual(ORIGINAL);
  expect(app.errors).toEqual([]);
});

test("moving: Alt + arrow moves the focused step one place with the same rules, each move one undo step", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await step(page, "f7").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f7", "f6", "f8"]);
  await expect(step(page, "f7")).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f7", "f5", "f6", "f8"]);
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f7", "f6", "f8"]);

  // The same refusal as the drag: Extrusion4 cannot go in front of Skizze3 (they are neighbours now? f6 stands between, so move twice).
  await step(page, "f8").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f7", "f8", "f6"]);
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(status(page)).toContainText("“Extrusion4” builds on “Skizze3” and cannot stand before it.");
  expect((await facts(page)).ids).toEqual(["f1", "f2", "f5", "f7", "f8", "f6"]);

  // Four moves, four undo steps.
  for (let i = 0; i < 4; i++) await undo(page);
  await expect.poll(async () => (await facts(page)).ids).toEqual(ORIGINAL);
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

// ---- groups -------------------------------------------------------------------------------------------------------------------------

test("groups: Shift + click chooses neighbours, Ctrl + G makes a framed strip with name and count, the name field is open, folding and taking apart", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await step(page, "f5").click();
  await step(page, "f6").click({ modifiers: ["Shift"] });
  await expect(step(page, "f5")).toHaveAttribute("data-picked", "true");
  await expect(step(page, "f6")).toHaveAttribute("data-picked", "true");
  await page.keyboard.press("Control+g");

  // The new group starts unfolded with the name field open and its name selected.
  const field = page.getByTestId("timeline-group-rename");
  await expect(field).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Group1");
  await field.fill("Hals");
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  await expect.poll(async () => (await facts(page)).groups.map((g) => [g.name, g.steps])).toEqual([["Hals", ["f5", "f6"]]]);
  const groupId = (await facts(page)).groups[0]!.id;
  const strip = page.getByTestId(`timeline-group-strip-${groupId}`);
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId(`timeline-group-${groupId}`)).toHaveAccessibleName("Group Hals, 2 steps");
  await expect(page.getByTestId(`timeline-group-count-${groupId}`)).toHaveText("2");
  // Its steps are inside the strip; the others stay outside.
  await expect(strip.getByTestId("timeline-step-f5")).toBeVisible();
  await expect(strip.getByTestId("timeline-step-f6")).toBeVisible();
  await expect(strip.getByTestId("timeline-step-f2")).toHaveCount(0);

  // Fold it: the steps are hidden, name and count stay.
  await page.getByTestId(`timeline-group-expand-${groupId}`).click();
  await expect(strip).not.toHaveAttribute("data-open", /.*/);
  await expect(step(page, "f5")).toHaveCount(0);
  await expect(page.getByTestId(`timeline-group-${groupId}`)).toContainText("Hals");
  // A double click on the name unfolds it again.
  await page.getByTestId(`timeline-group-${groupId}`).dblclick();
  await expect(step(page, "f5")).toBeVisible();

  // The groups are not rebuilt: grouping changes the order of nothing and the bodies stay.
  expect((await facts(page)).ids).toEqual(ORIGINAL);
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);

  // Take it apart with the menu of the group: the steps stay as they are.
  await page.getByTestId(`timeline-group-${groupId}`).click({ button: "right" });
  await expect(page.getByTestId("group-menu")).toBeVisible();
  await page.getByTestId("group-menu-ungroup").click();
  await expect.poll(async () => (await facts(page)).groups).toEqual([]);
  expect((await facts(page)).ids).toEqual(ORIGINAL);
  await expect(page.getByTestId(`timeline-group-strip-${groupId}`)).toHaveCount(0);
  // Naming, grouping and taking apart: three undo steps; the first undo brings the strip back.
  await undo(page);
  await expect.poll(async () => (await facts(page)).groups.map((g) => g.name)).toEqual(["Hals"]);
  expect(app.errors).toEqual([]);
});

test("groups: steps that do not stand together are refused with the step in between; F2 renames a group with the checks of a step name", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await step(page, "f1").click();
  await step(page, "f5").click({ modifiers: ["Control"] });
  await page.keyboard.press("Control+g");
  await expect(status(page)).toContainText("Grouping only works with steps that stand next to each other in the timeline: between “Skizze1” and “Skizze2” stands “Extrusion1”.");
  expect((await facts(page)).groups).toEqual([]);
  expect((await facts(page)).canUndo).toBe(false);

  // The menu entry says the same, as its reason.
  await step(page, "f5").click({ button: "right" });
  await expect(page.getByTestId("edit-menu-group")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("edit-menu-group")).toHaveAttribute("data-tip", /between “Skizze1” and “Skizze2” stands “Extrusion1”/);
  await page.keyboard.press("Escape");

  // Two neighbours through the menu.
  await step(page, "f7").click();
  await step(page, "f8").click({ modifiers: ["Shift"] });
  await step(page, "f8").click({ button: "right" });
  await page.getByTestId("edit-menu-group").click();
  const field = page.getByTestId("timeline-group-rename");
  await expect(field).toHaveValue("Group1");
  // A name that a step has is refused while typing, with the words, in a box.
  await field.fill("skizze3");
  await expect(page.getByTestId("timeline-group-rename-message")).toBeVisible();
  await field.fill("Blech");
  await field.press("Enter");
  await expect.poll(async () => (await facts(page)).groups.map((g) => g.name)).toEqual(["Blech"]);
  const id = (await facts(page)).groups[0]!.id;

  // F2 on the strip renames again; Esc keeps the name.
  // (The focus goes back to the strip after the name was taken; wait for it, then press the key.)
  await expect(page.getByTestId(`timeline-group-${id}`)).toBeFocused();
  await page.keyboard.press("F2");
  await expect(field).toBeFocused();
  await field.fill("Anderes");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  expect((await facts(page)).groups[0]!.name).toBe("Blech");
  await expect(page.getByTestId(`timeline-group-${id}`)).toBeFocused();
  await page.keyboard.press("F2");
  await field.fill("Rohr");
  await field.press("Enter");
  await expect.poll(async () => (await facts(page)).groups[0]!.name).toBe("Rohr");
  expect(app.errors).toEqual([]);
});

test("groups: a group moves as a block, a step cannot leave it or enter another", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  const run = (id: string, params: object) =>
    page.evaluate(([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: object): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(c, p), [id, params] as const);
  expect((await run("timeline.group", { steps: ["f7", "f8"], name: "Blech" })).ok).toBe(true);
  const id = (await facts(page)).groups[0]!.id;
  // A group made by a command starts folded: it is one item of the timeline.
  await expect(page.getByTestId(`timeline-group-strip-${id}`)).not.toHaveAttribute("data-open", /.*/);
  await expect(step(page, "f7")).toHaveCount(0);

  // The group as a block: Alt + arrow on its strip moves it over one neighbour at a time.
  await page.getByTestId(`timeline-group-${id}`).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f7", "f8", "f6"]);
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f7", "f8", "f5", "f6"]);
  expect((await facts(page)).groups[0]!.steps).toEqual(["f7", "f8"]);

  // Unfolded, a step dragged between the group's steps is refused, and so is a member dragged out.
  await page.getByTestId(`timeline-group-expand-${id}`).click();
  await dragStepTo(page, "f5", await gapBefore(page, "f8"));
  await expect(page.getByTestId("timeline-move-refusal")).toContainText("“Skizze2” cannot go between the steps of the group “Blech”");
  await page.mouse.up();
  expect((await facts(page)).ids).toEqual(["f1", "f2", "f7", "f8", "f5", "f6"]);
  const last = await step(page, "f6").boundingBox();
  await dragStepTo(page, "f8", (last?.x ?? 0) + (last?.width ?? 0) + 6);
  await expect(page.getByTestId("timeline-move-refusal")).toContainText("“Extrusion4” belongs to the group “Blech” and cannot leave it");
  await page.mouse.up();
  expect((await facts(page)).ids).toEqual(["f1", "f2", "f7", "f8", "f5", "f6"]);
  expect(app.errors).toEqual([]);
});

test("groups: a failed step shows on the folded group, and the marker inside a folded group counts built of all", async ({ app }) => {
  const page = await openWithDocument(app, lostFaceDocument(), "?screen=main&lang=en", 1, GROUPS_ON);
  await expect(step(page, "f3")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  const run = (id: string, params: object) =>
    page.evaluate(([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: object): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(c, p), [id, params] as const);
  expect((await run("timeline.group", { steps: ["f2", "f3"], name: "Kasten" })).ok).toBe(true);
  const id = (await facts(page)).groups[0]!.id;
  const strip = page.getByTestId(`timeline-group-strip-${id}`);
  const head = page.getByTestId(`timeline-group-${id}`);
  // Folded, the group shows the failed step: a red frame, and the words in the tooltip.
  await expect(strip).toHaveAttribute("data-state", "error");
  await expect(head).toHaveAccessibleName("Group Kasten, 2 steps");
  await head.hover();
  await expect(page.locator(".hc-tip[data-tip*='Group “Kasten”: 1 step has failed.']")).toHaveCount(1);
  // Unfolded, the frame is quiet and the step itself is red.
  await page.getByTestId(`timeline-group-expand-${id}`).click();
  await expect(strip).not.toHaveAttribute("data-state", "error");
  await expect(step(page, "f3")).toHaveAttribute("data-state", "error");
  await page.getByTestId(`timeline-group-expand-${id}`).click();

  // The marker between the two steps of the folded group is drawn after the strip and the strip counts "1 of 2".
  await page.getByTestId("timeline-play-back").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f3");
  await expect(page.getByTestId(`timeline-group-count-${id}`)).toHaveText("1 of 2");
  await expect(strip).not.toHaveAttribute("data-state", "error");
  expect(app.errors).toEqual([]);
});
