// Editing the timeline through the real window and the real engine: the menu of a step (tree and timeline), deleting with the list of what goes
// along and ONE undo step to bring it back, switching a step off (the steps that build on it, and the body, follow), the rollback marker
// (dragged, with Esc to take a drag back, with the arrow keys, and a new step going to it), renaming with live checks in the row, and saving
// and opening keeping the switch and the marker. Needs an engine that knows suppressing and the marker.
import type { Page } from "@playwright/test";
import { expect, fileMenu, saveAs, test } from "../support/files.ts";
import { lostFaceDocument, openWithDocument, timelineDocument } from "../support/timeline-document.ts";

interface Hooks {
  __halfcube?: {
    model: unknown;
  };
}

interface Facts {
  ids: string[];
  names: string[];
  suppressed: string[];
  rollbackBefore: string | null;
  bodies: { id: string; name: string }[];
  /** The bodies the engine built (committed, not previews). */
  built: string[];
  canUndo: boolean;
}

const facts = (page: Page): Promise<Facts> =>
  page.evaluate(() => {
    type Model = {
      getModelView(): { bodies: { id: string; preview: boolean }[] };
      document: { getSnapshot(): { timeline: { id: string; name: string; suppressed?: true }[]; rollbackBefore?: string; components: { bodies: { id: string; name: string }[] }[] }; canUndo: boolean };
    };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    const doc = model.document.getSnapshot();
    return {
      ids: doc.timeline.map((f) => f.id),
      names: doc.timeline.map((f) => f.name),
      suppressed: doc.timeline.filter((f) => f.suppressed).map((f) => f.id),
      rollbackBefore: doc.rollbackBefore ?? null,
      bodies: doc.components.flatMap((c) => c.bodies.map((b) => ({ id: b.id, name: b.name }))),
      built: model.getModelView().bodies.filter((b) => !b.preview).map((b) => b.id),
      canUndo: model.document.canUndo,
    };
  });

/** One undo step: the key combination of the program (the focus is on a button or the page, never in a field). */
async function undo(page: Page): Promise<void> {
  await page.keyboard.press("Control+z");
}

const step = (page: Page, id: string) => page.getByTestId(`timeline-step-${id}`);
const row = (page: Page, id: string) => page.getByTestId(`tree-row-${id}`);

/** A separator line lies between two entries of a menu: below the first one and above the second one, drawn (it has height and width). */
async function expectLineBetween(page: Page, aboveId: string, lineId: string, belowId: string): Promise<void> {
  const above = await page.getByTestId(aboveId).boundingBox();
  const line = await page.getByTestId(lineId).boundingBox();
  const below = await page.getByTestId(belowId).boundingBox();
  if (!above || !line || !below) throw new Error(`The menu has no ${aboveId}, ${lineId} or ${belowId}.`);
  expect(line.width, `${lineId}: the line has a width`).toBeGreaterThan(100);
  expect(line.height, `${lineId}: the line has a height`).toBeGreaterThan(0);
  expect(line.y, `${lineId}: below ${aboveId}`).toBeGreaterThanOrEqual(above.y + above.height - 0.5);
  expect(line.y + line.height, `${lineId}: above ${belowId}`).toBeLessThanOrEqual(below.y + 0.5);
}

// ---- deleting -----------------------------------------------------------------------------------------------------------------

test("delete: the question lists what goes along, Cancel has the focus, and one undo step brings everything back", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await row(page, "sketch:f1").click({ button: "right" });
  await expect(page.getByTestId("sketch-plane-menu")).toBeVisible();
  // The sketch menu keeps its own entry and has the editing entries below it.
  await expect(page.getByTestId("sketch-plane-menu-repick")).toBeVisible();
  for (const action of ["rename", "suppress", "rollBefore", "rollEnd", "delete"]) await expect(page.getByTestId(`edit-menu-${action}`)).toBeVisible();
  await page.getByTestId("edit-menu-delete").click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Delete “Skizze1” and 3 steps that depend on it?");
  await expect(page.getByTestId("delete-dependents").locator("li")).toHaveText(["Extrusion1", "Skizze2", "Extrusion3"]);
  await expect(page.getByTestId("delete-bodies-gone").locator("li")).toHaveText(["Körper1"]);
  await expect(page.getByTestId("delete-bodies-changed")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Delete" })).toBeVisible();

  // Esc leaves everything as it was.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect((await facts(page)).ids).toEqual(["f1", "f2", "f5", "f6", "f7", "f8"]);

  await row(page, "sketch:f1").click({ button: "right" });
  await page.getByTestId("edit-menu-delete").click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f7", "f8"]);
  await expect.poll(async () => (await facts(page)).built).toEqual(["b2"]);
  expect((await facts(page)).bodies.map((b) => b.id)).toEqual(["b2"]);
  await expect(row(page, "body:b1")).toHaveCount(0);
  await expect(row(page, "sketch:f1")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toContainText("Deleted: Skizze1 and 3 steps that depend on it");

  // One undo step: the four steps, their body and the engine's result are all back.
  await undo(page);
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f6", "f7", "f8"]);
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("delete: a join step takes nothing along and the dialog says which body changes; the Delete key asks the same", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await step(page, "f6").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete “Extrusion3”?");
  await expect(page.getByTestId("delete-dependents")).toHaveCount(0);
  await expect(page.getByTestId("delete-bodies-gone")).toHaveCount(0);
  await expect(page.getByTestId("delete-bodies-changed").locator("li")).toHaveText(["Körper1"]);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f7", "f8"]);
  // The body stays, only without the join: its volume is the box again.
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);
  expect(app.errors).toEqual([]);
});

test("delete: a body row deletes the step that made it, with what depends on it", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await row(page, "body:b2").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete the body “Körper2”?");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f6", "f7"]);
  await expect.poll(async () => (await facts(page)).built).toEqual(["b1"]);
  expect(app.errors).toEqual([]);
});

test("exactly one dependent step reads in the singular: the line after switching off, the delete question and the line after deleting", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  // Skizze3 (f7) has exactly one step that builds on it: Extrusion4 (f8).
  await step(page, "f7").click({ button: "right" });
  await page.getByTestId("edit-menu-suppress").click();
  await expect.poll(async () => (await facts(page)).suppressed).toEqual(["f7"]);
  await expect(page.getByTestId("status-message")).toHaveText("“Skizze3” is suppressed, and so is 1 step that builds on it");
  await undo(page);
  await expect.poll(async () => (await facts(page)).suppressed).toEqual([]);

  await step(page, "f7").focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete “Skizze3” and 1 step that depends on it?");
  await expect(page.getByTestId("delete-dependents").locator("li")).toHaveText(["Extrusion4"]);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect.poll(async () => (await facts(page)).ids).toEqual(["f1", "f2", "f5", "f6"]);
  await expect(page.getByTestId("status-message")).toHaveText("Deleted: Skizze3 and 1 step that depends on it");
  expect(app.errors).toEqual([]);
});

// ---- suppressing --------------------------------------------------------------------------------------------------------------

test("suppress: the step, the steps that build on it and their body drop out, a suppressed step does not open, and switching on brings it back", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await step(page, "f2").click({ button: "right" });
  await expect(page.getByTestId("step-menu")).toBeVisible();
  await expect(page.getByTestId("edit-menu-suppress")).toHaveText("Suppress");
  await page.getByTestId("edit-menu-suppress").click();
  await expect(page.getByTestId("step-menu")).toHaveCount(0);

  await expect.poll(async () => (await facts(page)).built).toEqual(["b2"]);
  expect((await facts(page)).suppressed).toEqual(["f2"]);
  for (const id of ["f2", "f5", "f6"]) await expect(step(page, id)).toHaveAttribute("data-look", "suppressed");
  await expect(step(page, "f1")).not.toHaveAttribute("data-look", /.*/);
  await expect(step(page, "f7")).not.toHaveAttribute("data-look", /.*/);
  // The one switched off says so; the ones that only follow name the step that causes it.
  await expect(step(page, "f2")).toHaveAccessibleName("Extrusion1, suppressed");
  await expect(step(page, "f5")).toHaveAccessibleName("Skizze2, suppressed because Extrusion1 is suppressed");
  await expect(step(page, "f6")).toHaveAccessibleName("Extrusion3, suppressed because Extrusion1 is suppressed");
  // The tree: the body that is not built is not listed, the sketch row has the sign.
  await expect(row(page, "body:b1")).toHaveCount(0);
  await expect(row(page, "body:b2")).toBeVisible();
  await expect(row(page, "sketch:f5")).toHaveAttribute("data-look", "suppressed");
  await expect(row(page, "sketch:f5").getByTestId("step-look-mark")).toBeVisible();
  await expect(page.getByTestId("status-message")).toContainText("“Extrusion1” is suppressed, and so are 2 steps that build on it");

  // A step that is not built is not opened: the status line says why, no dialog opens.
  await step(page, "f2").dblclick();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toContainText("“Extrusion1” is suppressed");
  await row(page, "sketch:f5").dblclick();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toContainText("is not computed because Extrusion1 is suppressed");

  // One undo step for the switch; the menu entry turns into its opposite.
  await step(page, "f2").click({ button: "right" });
  await expect(page.getByTestId("edit-menu-unsuppress")).toHaveText("Stop suppressing");
  await page.getByTestId("edit-menu-unsuppress").click();
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);
  expect((await facts(page)).suppressed).toEqual([]);
  await expect(step(page, "f5")).not.toHaveAttribute("data-look", /.*/);
  await expect(row(page, "body:b1")).toBeVisible();
  await undo(page);
  await expect.poll(async () => (await facts(page)).suppressed).toEqual(["f2"]);
  await undo(page);
  await expect.poll(async () => (await facts(page)).suppressed).toEqual([]);
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

// ---- the rollback marker -------------------------------------------------------------------------------------------------------

async function dragMarker(page: Page, toStep: string, finish: "release" | "escape"): Promise<void> {
  const marker = await page.getByTestId("timeline-marker").boundingBox();
  const target = await step(page, toStep).boundingBox();
  if (!marker || !target) throw new Error("the marker or the step has no box");
  const y = marker.y + marker.height / 2;
  await page.mouse.move(marker.x + marker.width / 2, y);
  await page.mouse.down();
  // A little left of the middle of the step: the gap before it is the nearest one.
  await page.mouse.move(target.x + target.width / 2 - 4, y, { steps: 8 });
  await expect(page.getByTestId("timeline-marker-ghost")).toBeVisible();
  if (finish === "escape") {
    await page.keyboard.press("Escape");
    await page.mouse.up();
  } else {
    await page.mouse.up();
  }
}

test("marker: dragged before a step, Esc takes a drag back, one undo step, and what is behind it is not built", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  const marker = page.getByTestId("timeline-marker");
  await expect(marker).toHaveAttribute("data-position", "6");
  await expect(marker).toHaveAttribute("aria-valuemax", "6");
  await expect(marker).toHaveAccessibleName("Rollback marker");

  await dragMarker(page, "f5", "escape");
  await expect(page.getByTestId("timeline-marker-ghost")).toHaveCount(0);
  await expect(marker).toHaveAttribute("data-position", "6");
  expect((await facts(page)).rollbackBefore).toBeNull();
  expect((await facts(page)).canUndo).toBe(false);

  await dragMarker(page, "f5", "release");
  await expect(page.getByTestId("timeline-marker-ghost")).toHaveCount(0);
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f5");
  await expect(marker).toHaveAttribute("data-position", "2");
  await expect(marker).toHaveAttribute("aria-valuetext", "Before Skizze2: 2 of 6 steps are computed");
  await expect(page.getByTestId("timeline-position")).toContainText("step 2 of 6");
  for (const id of ["f5", "f6", "f7", "f8"]) await expect(step(page, id)).toHaveAttribute("data-look", "rolledBack");
  for (const id of ["f1", "f2"]) await expect(step(page, id)).not.toHaveAttribute("data-look", /.*/);
  await expect.poll(async () => (await facts(page)).built).toEqual(["b1"]);
  await expect(row(page, "body:b2")).toHaveCount(0);
  await expect(row(page, "sketch:f5")).toHaveAttribute("data-look", "rolledBack");
  // A step behind the marker does not open.
  await step(page, "f8").dblclick();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("status-message")).toContainText("behind the rollback marker");

  // One undo step moves it back to the end.
  await undo(page);
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBeNull();
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("marker: the arrow keys move it one step each and it keeps the focus; a menu entry moves it to the end", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  const marker = page.getByTestId("timeline-marker");
  await marker.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f8");
  await expect(marker).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f7");
  await expect(marker).toHaveAttribute("data-position", "4");
  await expect(marker).toBeFocused();
  await page.keyboard.press("Home");
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f1");
  await expect.poll(async () => (await facts(page)).built).toEqual([]);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f2");
  await expect.poll(async () => (await facts(page)).built).toEqual([]);

  // The menu of a step: the marker before it, and to the end.
  await step(page, "f6").click({ button: "right" });
  await page.getByTestId("edit-menu-rollBefore").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f6");
  await step(page, "f6").click({ button: "right" });
  await expect(page.getByTestId("edit-menu-rollBefore")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("edit-menu-rollBefore")).toHaveAttribute("data-tip", "The marker is already before this step.");
  await page.getByTestId("edit-menu-rollEnd").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBeNull();
  await expect.poll(async () => (await facts(page)).built.sort()).toEqual(["b1", "b2"]);
  expect(app.errors).toEqual([]);
});

test("marker: a new sketch goes to the marker and the marker stays before the step it stood before", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await step(page, "f5").click({ button: "right" });
  await page.getByTestId("edit-menu-rollBefore").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f5");
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  const after = await facts(page);
  expect(after.ids).toHaveLength(7);
  expect(after.ids.slice(0, 2)).toEqual(["f1", "f2"]);
  expect(after.ids.slice(3)).toEqual(["f5", "f6", "f7", "f8"]);
  expect(after.rollbackBefore).toBe("f5");
  // The new step is built (it is before the marker), the old ones after it are not.
  await expect(step(page, after.ids[2]!)).not.toHaveAttribute("data-look", /.*/);
  await expect(step(page, "f5")).toHaveAttribute("data-look", "rolledBack");
  expect(app.errors).toEqual([]);
});

// ---- refused up front -----------------------------------------------------------------------------------------------------------

/** No question and no failure dialog is open: whatever was tried was refused before anything was asked or run. */
async function expectNoDialog(page: Page): Promise<void> {
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
}

test("a sketch is open: the Delete key and the marker refuse up front with the reason of the menu, no question and no error dialog; afterwards both work", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await row(page, "sketch:f7").dblclick();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  const reason = "Finish the open sketch first.";
  const message = page.getByTestId("status-message");
  const before = await facts(page);
  const marker = page.getByTestId("timeline-marker");

  // The menu says it with its off entries (the same words) ...
  await step(page, "f8").click({ button: "right" });
  await expect(page.getByTestId("edit-menu-delete")).toHaveAttribute("data-tip", reason);
  await page.keyboard.press("Escape");

  // ... the Delete key says it in the status line and asks nothing.
  await step(page, "f8").focus();
  await page.keyboard.press("Delete");
  await expect(message).toHaveText(reason);
  await expectNoDialog(page);
  // The tree's rows too.
  await row(page, "sketch:f1").focus();
  await page.keyboard.press("Delete");
  await expectNoDialog(page);
  expect(await facts(page)).toEqual(before);

  // The marker is drawn as off, with the reason as its tooltip and its description.
  await expect(marker).toHaveAttribute("aria-disabled", "true");
  await expect(marker).toHaveAttribute("aria-description", reason);
  await expect(page.locator(".hc-tip", { has: marker })).toHaveAttribute("data-tip", reason);
  await expect(message).toHaveText("", { timeout: 15_000 });

  // A drag does not start: no ghost bar, the marker stays, the reason is said, no error dialog.
  const box = (await marker.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x - 120, y, { steps: 6 });
  await expect(page.getByTestId("timeline-marker-ghost")).toHaveCount(0);
  await expect(marker).not.toHaveAttribute("data-dragging", /.*/);
  await page.mouse.up();
  await expect(message).toHaveText(reason);
  await expectNoDialog(page);
  expect((await facts(page)).rollbackBefore).toBeNull();

  // The arrow keys of the marker refuse the same way and do not take the focus along.
  await marker.focus();
  await page.keyboard.press("ArrowLeft");
  await expectNoDialog(page);
  expect(await facts(page)).toEqual(before);
  await expect(marker).toBeFocused();
  await expect(marker).toHaveAttribute("data-position", "6");

  // Finished, the same things work again: the marker moves one step, the Delete key asks its question.
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(marker).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(marker).not.toHaveAttribute("aria-description", /.*/);
  await expect(page.locator(".hc-tip", { has: marker })).toHaveAttribute("data-tip", "");
  await marker.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f8");
  await expectNoDialog(page);
  await step(page, "f8").focus();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("alertdialog")).toContainText("Delete “Extrusion4”?");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("a step is running: the Delete key, F2 and the marker refuse up front with the reason of the menu", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await step(page, "f6").dblclick();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  const reason = "Confirm or cancel the running step first.";
  const before = await facts(page);
  await step(page, "f8").focus();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("status-message")).toHaveText(reason);
  await expectNoDialog(page);
  // F2 refuses the same way, before a name field opens: in the timeline and in the tree.
  await step(page, "f8").focus();
  await page.keyboard.press("F2");
  await expect(page.getByTestId("status-message")).toHaveText(reason);
  await expect(page.getByTestId("timeline-rename")).toHaveCount(0);
  await row(page, "sketch:f1").focus();
  await page.keyboard.press("F2");
  await expect(page.getByTestId("status-message")).toHaveText(reason);
  await expect(page.getByTestId("tree-rename")).toHaveCount(0);
  const marker = page.getByTestId("timeline-marker");
  await expect(marker).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator(".hc-tip", { has: marker })).toHaveAttribute("data-tip", reason);
  await marker.focus();
  await page.keyboard.press("ArrowLeft");
  await expectNoDialog(page);
  expect(await facts(page)).toEqual(before);
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(marker).not.toHaveAttribute("aria-disabled", /.*/);
  expect(app.errors).toEqual([]);
});

// ---- names ---------------------------------------------------------------------------------------------------------------------

test("rename in the timeline: the problem shows on every keystroke, Enter keeps a valid name, Esc drops it, one undo step", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await step(page, "f2").click({ button: "right" });
  await page.getByTestId("edit-menu-rename").click();
  const field = page.getByTestId("timeline-rename");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Extrusion1");
  await field.fill("skizze2");
  // Before any blur or Enter: the field is marked and says why, in words.
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("timeline-rename-message")).toHaveText("This name is taken. Choose another one.");
  await field.press("Enter");
  expect((await facts(page)).names[1]).toBe("Extrusion1");
  await field.fill("");
  await expect(page.getByTestId("timeline-rename-message")).toContainText("Required");
  await field.fill("Platte");
  await expect(field).toHaveAttribute("aria-invalid", "false");
  await expect(page.getByTestId("timeline-rename-message")).toHaveCount(0);
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  expect((await facts(page)).names[1]).toBe("Platte");
  await expect(step(page, "f2")).toHaveAccessibleName("Platte");
  await expect(step(page, "f2")).toBeFocused();

  // Esc drops what was typed.
  await step(page, "f2").focus();
  await page.keyboard.press("F2");
  await expect(field).toBeFocused();
  await field.fill("Anderes");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  expect((await facts(page)).names[1]).toBe("Platte");

  await undo(page);
  await expect.poll(async () => (await facts(page)).names[1]).toBe("Extrusion1");
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

test("rename in the tree: a sketch row with F2, a body row through the menu of the body (next to its see-through value)", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await row(page, "sketch:f1").focus();
  await page.keyboard.press("F2");
  const field = page.getByTestId("tree-rename");
  await expect(field).toBeFocused();
  await field.fill("Skizze2");
  await expect(page.getByTestId("tree-rename-message")).toBeVisible();
  await field.fill("Grundriss");
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  expect((await facts(page)).names[0]).toBe("Grundriss");
  await expect(row(page, "sketch:f1")).toContainText("Grundriss");
  await expect(row(page, "sketch:f1")).toBeFocused();

  // A body row: the menu is the see-through menu, with the editing entries below its entry.
  await row(page, "body:b1").click({ button: "right" });
  await expect(page.getByTestId("transparency-menu")).toBeVisible();
  await expect(page.getByTestId("transparency-entry")).toBeVisible();
  await expect(page.getByTestId("edit-menu-suppress")).toHaveText("Suppress the step that makes it");
  await expect(page.getByTestId("edit-menu-rollBefore")).toHaveCount(0);
  await page.getByTestId("edit-menu-rename").click();
  await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
  await expect(field).toBeFocused();
  await field.fill("Körper2");
  await expect(page.getByTestId("tree-rename-message")).toBeVisible();
  await field.fill("Block");
  await field.press("Enter");
  await expect.poll(async () => (await facts(page)).bodies.map((b) => b.name)).toEqual(["Block", "Körper2"]);
  await expect(row(page, "body:b1")).toContainText("Block");
  // Opening and closing the see-through menu without a change made no step of its own.
  expect((await facts(page)).canUndo).toBe(true);
  await undo(page);
  await expect.poll(async () => (await facts(page)).bodies.map((b) => b.name)).toEqual(["Körper1", "Körper2"]);
  await undo(page);
  await expect.poll(async () => (await facts(page)).names[0]).toBe("Skizze1");
  expect((await facts(page)).canUndo).toBe(false);
  expect(app.errors).toEqual([]);
});

// ---- repairing a lost reference ------------------------------------------------------------------------------------------------

test("repair entry: a step whose face is lost has “Choose again” after “Show error” in its menu (timeline and tree), no other step has it, and it waits while a dialog runs", async ({ app }) => {
  const page = await openWithDocument(app, lostFaceDocument(), "?screen=main&lang=en", 1);
  await expect(step(page, "f3")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  await expect(step(page, "f3")).toHaveAttribute("aria-label", /context menu of the step/);
  const repick = page.getByTestId("edit-menu-repick");

  // The timeline: the repair first, apart from the rest by a line, then the usual entries.
  await step(page, "f3").click({ button: "right" });
  const menu = page.getByTestId("step-menu");
  await expect(menu).toBeVisible();
  // The menu of a step of the timeline ends with "Group" (below a line of its own): 7 editing entries and that one.
  await expect(menu.getByRole("menuitem")).toHaveCount(8);
  await expect(menu.getByRole("menuitem").first()).toHaveAttribute("data-testid", "edit-menu-showError");
  await expect(menu.getByRole("menuitem").nth(1)).toHaveAttribute("data-testid", "edit-menu-repick");
  await expect(repick).toHaveText("Choose again");
  await expect(repick).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await expect(menu.getByRole("menuitem").nth(2)).toHaveAttribute("data-testid", "edit-menu-rename");
  await expect(menu.getByRole("separator")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // A step that works, and a sketch (which has its own entry for its plane), have no such entry.
  await step(page, "f2").click({ button: "right" });
  await expect(page.getByTestId("step-menu")).toBeVisible();
  await expect(repick).toHaveCount(0);
  await expect(page.getByTestId("step-menu").getByRole("menuitem")).toHaveCount(6);
  await page.keyboard.press("Escape");
  await row(page, "sketch:f1").click({ button: "right" });
  await expect(page.getByTestId("sketch-plane-menu")).toBeVisible();
  await expect(repick).toHaveCount(0);
  // The menu of a sketch has an entry of its own ("Skizzenebene neu wählen"): a line lies between it and the first editing entry.
  await expectLineBetween(page, "sketch-plane-menu-repick", "edit-menu-line-rename", "edit-menu-rename");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sketch-plane-menu")).toHaveCount(0);

  // The tree: the body the failed step works on is red, and its menu has the entry as the first of the editing entries.
  await expect(row(page, "body:b1")).toHaveAttribute("data-state", "error");
  await row(page, "body:b1").click({ button: "right" });
  await expect(page.getByTestId("transparency-menu")).toBeVisible();
  await expect(page.locator("[data-edit-item]").first()).toHaveAttribute("data-testid", "edit-menu-showError");
  await expect(page.locator("[data-edit-item]").nth(1)).toHaveAttribute("data-testid", "edit-menu-repick");
  await expect(page.locator("[data-edit-item]").nth(2)).toHaveAttribute("data-testid", "component-menu-fromBodies");
  await expect(page.locator("[data-edit-item]").nth(3)).toHaveAttribute("data-testid", "edit-menu-rename");
  await expect(repick).toHaveText("Choose again");
  // The see-through entry comes first: a line lies between it and the error entry, and between the repair and the rest.
  await expectLineBetween(page, "transparency-entry", "edit-menu-line-showError", "edit-menu-showError");
  await expectLineBetween(page, "edit-menu-repick", "edit-menu-line-rename", "edit-menu-rename");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("transparency-menu")).toHaveCount(0);

  // It opens the step in the dialog with the choice started. While that dialog runs the entry stays in the menu and says why it does nothing.
  const before = await facts(page);
  await step(page, "f3").click({ button: "right" });
  await repick.click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-face")).toHaveText("Choose in the view");
  await step(page, "f3").click({ button: "right" });
  await expect(repick).toHaveAttribute("aria-disabled", "true");
  await expect(repick).toHaveAttribute("data-tip", "Confirm or cancel the running step first.");
  // A click on an entry that is off does nothing (it is aria-disabled, so the click is forced): the menu stays.
  await repick.click({ force: true });
  await expect(page.getByTestId("step-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  expect(await facts(page)).toEqual(before);
  expect(app.errors).toEqual([]);
});

// ---- keeping it in the file ----------------------------------------------------------------------------------------------------

test("saving and opening keep the switched-off step and the marker, and the rebuilt model matches", async ({ app, files }) => {
  const page = await openWithDocument(app, timelineDocument());
  await step(page, "f2").click({ button: "right" });
  await page.getByTestId("edit-menu-suppress").click();
  await expect.poll(async () => (await facts(page)).suppressed).toEqual(["f2"]);
  await step(page, "f8").click({ button: "right" });
  await page.getByTestId("edit-menu-rollBefore").click();
  await expect.poll(async () => (await facts(page)).rollbackBefore).toBe("f8");
  await expect.poll(async () => (await facts(page)).built).toEqual([]);
  const before = await facts(page);

  const target = files.path("edited.hcube");
  await saveAs(page, files, target);
  await fileMenu(page, "new");
  await expect.poll(async () => (await facts(page)).ids).toEqual([]);
  await files.answerOpen(target);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText("edited.hcube");
  await expect.poll(async () => (await facts(page)).ids).toEqual(before.ids);
  const after = await facts(page);
  expect(after.suppressed).toEqual(["f2"]);
  expect(after.rollbackBefore).toBe("f8");
  await expect.poll(async () => (await facts(page)).built).toEqual([]);
  await expect(step(page, "f2")).toHaveAttribute("data-look", "suppressed");
  await expect(step(page, "f8")).toHaveAttribute("data-look", "rolledBack");
  await expect(page.getByTestId("timeline-marker")).toHaveAttribute("data-position", "5");
  expect(app.errors).toEqual([]);
});
