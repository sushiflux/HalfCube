// The named views in the browser tree (node "Ansichten" / "Views"), in the real program with the real
// engine: the plus saves the camera as a view on the next free digit key, Ctrl + digit saves on a key, the digit alone and a click on
// a row jump to the view, the key of a view is a small badge next to its name, rename inline with live validation, update, assign or take away the key, delete with our own question, every change is one
// undo step, a reload keeps the views and what is open on them, and nothing moves when messages, pickers and menus appear (German
// and English at the narrowest window width).
import type { Locator, Page } from "@playwright/test";
import { expect, makeSketchWithRectangle, openMain, readDocument, test } from "../support/files.ts";
import { expectNoHorizontalOverflow, expectNotTruncated, expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

type Vec = [number, number, number];
interface Pose {
  target: Vec;
  eye: Vec;
  up: Vec;
  projection: string;
  orthoHeight: number;
}
interface StoredView {
  id: string;
  name: string;
  key: string | null;
  pose: { target: { x: number; y: number; z: number }; eye: { x: number; y: number; z: number } };
}
interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): Pose; orbitBy(dx: number, dy: number): void; zoomBy(factor: number): void; whenIdle(): Promise<void> };
    model: { document: { getSnapshot(): { views?: StoredView[] }; canUndo: boolean; canRedo: boolean } };
  };
}

const idle = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
const poseOf = (page: Page): Promise<Pose> => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getCameraPose());
const storedViews = (page: Page): Promise<StoredView[]> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().views ?? []);
const summary = async (page: Page): Promise<[string, string | null][]> => (await storedViews(page)).map((v) => [v.name, v.key]);

async function orbit(page: Page, dx = 160, dy = 70): Promise<void> {
  await page.evaluate(([x, y]) => (window as unknown as Hooks).__halfcube.viewport.orbitBy(x as number, y as number), [dx, dy]);
  await idle(page);
}

const distance = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function expectSamePose(actual: Pose, wanted: Pose): void {
  expect(distance(actual.eye, wanted.eye)).toBeLessThan(1e-3);
  expect(distance(actual.target, wanted.target)).toBeLessThan(1e-3);
}
function expectOtherPose(actual: Pose, other: Pose): void {
  expect(distance(actual.eye, other.eye)).toBeGreaterThan(1);
}
const eyeOf = (v: StoredView): Vec => [v.pose.eye.x, v.pose.eye.y, v.pose.eye.z];

const message = (page: Page) => page.getByTestId("status-message");
const row = (page: Page, id: string): Locator => page.getByTestId(`tree-row-view:${id}`);
const badge = (page: Page, id: string): Locator => row(page, id).getByTestId("view-key-badge");
const rowNames = async (page: Page): Promise<string[]> => (await page.locator("[data-testid^='tree-row-view:'] [data-testid='view-name']").allInnerTexts()).map((t) => t.trim());

/** The plus: adds a view from the camera (it opens its name for typing, Esc keeps the default name). */
async function plus(page: Page): Promise<void> {
  const before = (await storedViews(page)).length;
  await page.getByTestId("views-add").click();
  await expect(page.getByTestId("view-rename")).toBeFocused();
  await page.getByTestId("view-rename").press("Escape");
  await expect(page.getByTestId("view-rename")).toHaveCount(0);
  await expect.poll(async () => (await storedViews(page)).length).toBe(before + 1);
  // The row of the new view gets the focus back one frame later; what a test focuses before that would lose it again.
  await expect(row(page, (await storedViews(page)).at(-1)!.id)).toBeFocused();
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
}

test("the plus saves the camera on the next free key, a badge shows the key, the digit jumps and Ctrl + digit saves", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);

  await expect(page.getByTestId("tree-row-views")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("tree-row-views")).toContainText("Views");
  await expect(page.getByTestId("views-count")).toHaveText("0");
  // The row of ten key caps and its hint line are gone; an empty node has nothing under its header.
  await expect(page.getByTestId("view-strip")).toHaveCount(0);
  await expect(page.getByTestId("view-strip-caption")).toHaveCount(0);
  await expect(page.getByTestId("view-key-badge")).toHaveCount(0);
  expect((await readDocument(page)).dirty).toBe(false);

  // Ctrl + 3 on a free key saves the current camera there with a default name, and the row shows the key as a badge.
  const home = await poseOf(page);
  await page.keyboard.press("Control+3");
  await expect(message(page)).toHaveText("“View 1” saved on key 3 · press 3 to jump back");
  await expect(page.getByTestId("views-count")).toHaveText("1");
  const views = await storedViews(page);
  expect(views).toHaveLength(1);
  expect(views[0]).toMatchObject({ name: "View 1", key: "3" });
  expect(distance(eyeOf(views[0]!), home.eye)).toBeLessThan(1e-9);
  expect((await readDocument(page)).dirty).toBe(true);
  const first = row(page, views[0]!.id);
  await expect(first.getByTestId("view-name")).toHaveText("View 1");
  await expect(badge(page, views[0]!.id)).toHaveText("3");
  // The camera stands on the view: its row says so (and not by colour alone).
  await expect(first).toHaveAttribute("data-current", "true");
  await expect(first).toHaveAttribute("aria-current", "true");
  await expect(first).toHaveAccessibleName("View 1, key 3");

  // Away: the mark goes. The digit alone jumps back, animated, and the mark comes back; the document is not touched.
  await orbit(page);
  expectOtherPose(await poseOf(page), home);
  await expect(first).toHaveAttribute("data-current", "false");
  await page.keyboard.press("3");
  await idle(page);
  expectSamePose(await poseOf(page), home);
  await expect(first).toHaveAttribute("data-current", "true");
  expect(await storedViews(page)).toEqual(views);

  // A click on the row jumps as well.
  await orbit(page, -90, 40);
  await first.click();
  await idle(page);
  expectSamePose(await poseOf(page), home);

  // Ctrl + 3 on the taken key updates that view from the current camera and keeps its name.
  await orbit(page, 40, 20);
  const moved = await poseOf(page);
  await page.keyboard.press("Control+3");
  await expect.poll(async () => distance(eyeOf((await storedViews(page))[0]!), moved.eye)).toBeLessThan(1e-9);
  expect((await summary(page))[0]).toEqual(["View 1", "3"]);
  expect((await storedViews(page)).length).toBe(1);

  // The plus saves the camera on the next free key (1, as 3 is taken), with the default name counting on, and opens its name.
  await orbit(page, 60, -30);
  const turned = await poseOf(page);
  await page.getByTestId("views-add").click();
  const field = page.getByTestId("view-rename");
  await expect(field).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("View 2");
  expect(page.url()).toContain("viewop=rename");
  await field.fill("Overview");
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  expect(page.url()).not.toContain("viewop=");
  await expect(message(page)).toHaveText("View renamed to “Overview”");
  expect(await summary(page)).toEqual([
    ["View 1", "3"],
    ["Overview", "1"],
  ]);
  await expect(page.getByTestId("views-count")).toHaveText("2");
  expect(await rowNames(page)).toEqual(["View 1", "Overview"]);
  const added = (await storedViews(page))[1]!;
  expect(distance(eyeOf(added), turned.eye)).toBeLessThan(1e-9);
  await expect(badge(page, added.id)).toHaveText("1");
  // The badge names what the key does, in our own tooltip, never the browser's title.
  await expect(badge(page, added.id).locator("..")).toHaveAttribute("data-tip", "Key 1: pressing 1 jumps to this view, Ctrl + 1 saves the current view here");
  await expect(badge(page, added.id)).not.toHaveAttribute("title", /.+/);
  // After the rename the keyboard is back on the row.
  await expect(row(page, added.id)).toBeFocused();
  // The digit reaches the new view, too.
  await orbit(page);
  await page.keyboard.press("1");
  await idle(page);
  expectSamePose(await poseOf(page), turned);
  expect(app.errors).toEqual([]);
});

test("the plus takes the next free key, a view without a key shows no badge, names stay unique, two views on one camera are both marked", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);

  // Ten plus clicks fill 1 to 9 and then 0, in the order of the digit row.
  for (let i = 0; i < 10; i++) await plus(page);
  expect((await summary(page)).map(([, key]) => key)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);
  await expect(page.getByTestId("view-key-badge")).toHaveText(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);
  // All ten are taken: the eleventh view is still created, without a key and without a badge.
  await plus(page);
  expect((await summary(page))[10]).toEqual(["View 11", null]);
  await expect(page.getByTestId("view-key-badge")).toHaveCount(10);
  const eleventh = (await storedViews(page))[10]!;
  await expect(badge(page, eleventh.id)).toHaveCount(0);
  await expect(row(page, eleventh.id)).toHaveAccessibleName("View 11");
  await expect(page.getByTestId("views-count")).toHaveText("11");
  // Every default name is different, although all 11 were saved from one camera.
  const names = (await storedViews(page)).map((v) => v.name);
  expect(new Set(names).size).toBe(11);
  // Identical cameras: every view the camera stands on is marked, so all 11 rows are, and that is correct.
  await expect(page.locator("[data-testid^='tree-row-view:'][data-current='true']")).toHaveCount(11);

  // Deleting the view on key 3 frees it: the next plus takes key 3 (the first free one), not a key after the last.
  const third = (await storedViews(page))[2]!;
  await row(page, third.id).click({ button: "right" });
  await page.getByTestId("view-menu-delete").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, third.id)).toHaveCount(0);
  await expect(page.getByTestId("view-key-badge")).toHaveCount(9);
  await plus(page);
  expect((await summary(page)).at(-1)![1]).toBe("3");
  await expect(page.getByTestId("view-key-badge")).toHaveCount(10);
  expect(app.errors).toEqual([]);
});

test("regression: a key saved after the plus and after taking a key away never repeats a default name", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  // The plus on an empty node: "View 1" on key 1.
  await plus(page);
  expect(await summary(page)).toEqual([["View 1", "1"]]);
  const first = (await storedViews(page))[0]!;
  // Take its key away, then save the camera on key 1 again: that is a new view and must not be called "View 1" a second time.
  await row(page, first.id).click({ button: "right" });
  await page.getByTestId("view-menu-removeKey").click();
  await expect(badge(page, first.id)).toHaveCount(0);
  await page.keyboard.press("Control+1");
  await expect.poll(async () => (await storedViews(page)).length).toBe(2);
  expect(await summary(page)).toEqual([
    ["View 1", null],
    ["View 2", "1"],
  ]);
  // Ctrl + digit on a free key with other keys taken: still unique.
  await page.keyboard.press("Control+5");
  await expect.poll(async () => (await storedViews(page)).length).toBe(3);
  const names = (await storedViews(page)).map((v) => v.name);
  expect(new Set(names).size).toBe(3);
  // All three were saved from one camera, so all three rows are marked "the camera is here" (that is correct, not a duplicate).
  await expect(page.locator("[data-testid^='tree-row-view:'][data-current='true']")).toHaveCount(3);
  // After an orbit none is marked; the digit brings the camera back and marks the views on that very place again.
  await orbit(page);
  await expect(page.locator("[data-testid^='tree-row-view:'][data-current='true']")).toHaveCount(0);
  await page.keyboard.press("1");
  await idle(page);
  await expect(page.locator("[data-testid^='tree-row-view:'][data-current='true']")).toHaveCount(3);
  expect(app.errors).toEqual([]);
});

test("the inline rename checks the name on every keystroke, never sends a bad one, and nothing moves while the message comes and goes", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  await page.keyboard.press("Control+1");
  await page.keyboard.press("Control+2");
  await expect.poll(async () => (await storedViews(page)).length).toBe(2);
  const [one, two] = await storedViews(page);
  const targets: Targets = {
    tree: page.getByTestId("browser-tree"),
    viewport: page.getByTestId("viewport"),
    views: page.getByTestId("tree-row-views"),
    rowOne: row(page, one!.id),
    rowTwo: row(page, two!.id),
    statusBar: page.getByTestId("status-bar"),
    timeline: page.getByTestId("timeline"),
  };
  const before = await snapshot(page, targets);

  // A double-click on the row opens the field with the name selected.
  await row(page, one!.id).dblclick();
  const field = page.getByTestId("view-rename");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("View 1");
  await expect(page.getByTestId("view-rename-message")).toHaveCount(0);
  expect(page.url()).toContain(`view=${one!.id}&viewop=rename`);
  const open = await snapshot(page, targets);
  expectNothingMoved(before, open, "the rename field opens");

  // Emptied: the message is there before any blur or click, the field is marked invalid (text and aria, not colour alone).
  await field.fill("");
  await expect(page.getByTestId("view-rename-message")).toHaveText("Required: please enter a value.");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expectNothingMoved(open, await snapshot(page, targets), "the message about the empty name appears");
  // Enter with a bad name sends nothing and keeps the field open.
  await field.press("Enter");
  await expect(field).toBeVisible();
  expect((await summary(page))[0]).toEqual(["View 1", "1"]);

  // Too long: the message states the rule with the current state, and it goes the moment the name is fine.
  await field.fill("x".repeat(84));
  await expect(page.getByTestId("view-rename-message")).toHaveText("Too long: 84 of at most 80 characters.");
  expectNothingMoved(open, await snapshot(page, targets), "the message about the long name appears");
  await expectNotTruncated(page.getByTestId("view-rename-message"), "the message about the long name");
  await field.fill("Front");
  await expect(page.getByTestId("view-rename-message")).toHaveCount(0);
  await expect(field).toHaveAttribute("aria-invalid", "false");
  expectNothingMoved(open, await snapshot(page, targets), "the message goes");

  // Esc drops the change.
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  expect(page.url()).not.toContain("viewop=");
  expect((await summary(page))[0]).toEqual(["View 1", "1"]);
  await expect(row(page, one!.id)).toBeFocused();
  expectNothingMoved(before, await snapshot(page, targets), "the rename is closed again");

  // F2 on the focused row opens it; Enter keeps the name as one undo step with its own line in the status bar.
  await row(page, one!.id).focus();
  await page.keyboard.press("F2");
  await expect(field).toBeFocused();
  await field.fill("  Front  ");
  await field.press("Enter");
  await expect(message(page)).toHaveText("View renamed to “Front”");
  expect(await summary(page)).toEqual([
    ["Front", "1"],
    ["View 2", "2"],
  ]);
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

  // Leaving the field with a good name keeps it; leaving with a bad one drops it.
  await row(page, two!.id).dblclick();
  await field.fill("Side");
  await page.getByTestId("tool-sketch").hover();
  await page.mouse.click(2, 2);
  await expect(field).toHaveCount(0);
  expect((await summary(page))[1]).toEqual(["Side", "2"]);
  await row(page, two!.id).dblclick();
  await field.fill("");
  await page.mouse.click(2, 2);
  await expect(field).toHaveCount(0);
  expect((await summary(page))[1]).toEqual(["Side", "2"]);

  // Undo takes the renames back one by one, redo brings them again.
  await page.keyboard.press("Control+z");
  await expect.poll(() => summary(page)).toEqual([["Front", "1"], ["View 2", "2"]]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => summary(page)).toEqual([["View 1", "1"], ["View 2", "2"]]);
  await page.keyboard.press("Control+y");
  await expect.poll(() => summary(page)).toEqual([["Front", "1"], ["View 2", "2"]]);
  expect(app.errors).toEqual([]);
});

test("a reload keeps the views and brings back an open rename", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  await page.keyboard.press("Control+5");
  await expect.poll(async () => (await storedViews(page)).length).toBe(1);
  const id = (await storedViews(page))[0]!.id;
  await row(page, id).dblclick();
  await page.getByTestId("view-rename").fill("Halter");
  expect(page.url()).toContain(`view=${id}&viewop=rename`);

  await reload(page);
  // The document, the view and the open field are back; the field starts from the stored name.
  expect(await summary(page)).toEqual([["View 1", "5"]]);
  await expect(page.getByTestId("view-rename")).toBeVisible();
  await expect(page.getByTestId("view-rename")).toHaveValue("View 1");
  await expect(page.getByTestId("view-rename")).toBeFocused();
  await page.getByTestId("view-rename").fill("Halter");
  await page.getByTestId("view-rename").press("Enter");
  expect(await summary(page)).toEqual([["Halter", "5"]]);
  await expect(badge(page, id)).toHaveText("5");

  // The digit still jumps after the reload.
  await idle(page);
  const saved = (await storedViews(page))[0]!;
  await orbit(page);
  await page.keyboard.press("5");
  await idle(page);
  expect(distance(eyeOf(saved), (await poseOf(page)).eye)).toBeLessThan(1e-3);
  expect(page.url()).not.toContain("viewop=");
  expect(app.errors).toEqual([]);
});

test("update, key picker and context menu: each edit is one undo step, a key is never on two views", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  await plus(page);
  await plus(page);
  await page.getByTestId("views-add").click();
  await page.getByTestId("view-rename").fill("Loose");
  await page.getByTestId("view-rename").press("Enter");
  await expect.poll(() => summary(page)).toEqual([["View 1", "1"], ["View 2", "2"], ["Loose", "3"]]);
  const [v1, v2, v3] = await storedViews(page);

  // Update from the hover button: the view gets the current camera, name and key stay.
  await orbit(page);
  const turned = await poseOf(page);
  await row(page, v3!.id).hover();
  await row(page, v3!.id).getByTestId("view-action-update").click();
  await expect.poll(async () => distance(eyeOf((await storedViews(page))[2]!), turned.eye)).toBeLessThan(1e-9);
  await expect(message(page)).toHaveText("View “Loose” updated");
  expect((await summary(page))[2]).toEqual(["Loose", "3"]);

  // The context menu (right click): the entries, the key picker.
  await row(page, v3!.id).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "View “Loose”" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText(["Jump to view", "Update from current camera", "RenameF2", "Assign key…", "Remove key", "Delete…Del"]);
  await expect(page.getByTestId("view-menu-removeKey")).not.toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("view-menu-assignKey").click();
  await expect(menu).toHaveCount(0);
  const picker = page.getByRole("dialog", { name: "Key for “Loose”" });
  await expect(picker).toBeVisible();
  expect(page.url()).toContain(`view=${v3!.id}&viewop=key`);
  // The note says what a key is before it is chosen; the longest note has its room from the start.
  const note = page.getByTestId("view-picker-note");
  const noteBox = await note.boundingBox();
  await page.getByTestId("view-picker-key-2").hover();
  await expect(note).toHaveText("Key 2 belongs to “View 2”. It moves to “Loose”, and “View 2” is kept without a key.");
  await page.getByTestId("view-picker-key-7").hover();
  await expect(note).toHaveText("Key 7 is free.");
  expect(await note.boundingBox()).toEqual(noteBox);
  // Taking key 2: View 2 loses it and stays in the list; one undo step.
  await page.getByTestId("view-picker-key-2").click();
  await expect(picker).toHaveCount(0);
  await expect(message(page)).toHaveText("“Loose” is now on key 2 · “View 2” has no key any more");
  expect(await summary(page)).toEqual([["View 1", "1"], ["View 2", null], ["Loose", "2"]]);
  await expect(badge(page, v3!.id)).toHaveText("2");
  await expect(badge(page, v2!.id)).toHaveCount(0);
  await expect(row(page, v3!.id)).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect.poll(() => summary(page)).toEqual([["View 1", "1"], ["View 2", "2"], ["Loose", "3"]]);
  await page.keyboard.press("Control+y");
  await expect.poll(() => summary(page)).toEqual([["View 1", "1"], ["View 2", null], ["Loose", "2"]]);

  // The keyboard: Shift + F10 opens the menu at the focused row, the arrows move, Enter picks, Esc closes and gives the focus back.
  await row(page, v1!.id).focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByTestId("view-menu-jump")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("view-menu-update")).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByTestId("view-menu-delete")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(row(page, v1!.id)).toBeFocused();

  // "Assign key…" from the keyboard; a digit in the picker chooses that key straight away; "Remove key" takes it away again.
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("view-menu-assignKey")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Key for “View 1”" })).toBeVisible();
  await expect(page.getByTestId("view-picker-key-1")).toBeFocused();
  await expect(page.getByTestId("view-picker-note")).toHaveText("Key 1 is already this view’s key.");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("view-picker-key-2")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("view-picker-key-7")).toBeFocused();
  await page.keyboard.press("9");
  await expect(page.getByRole("dialog", { name: "Key for “View 1”" })).toHaveCount(0);
  expect(await summary(page)).toEqual([["View 1", "9"], ["View 2", null], ["Loose", "2"]]);
  await expect(badge(page, v1!.id)).toHaveText("9");
  await row(page, v1!.id).click({ button: "right" });
  await page.getByTestId("view-menu-removeKey").click();
  await expect(message(page)).toHaveText("“View 1” has no key any more");
  expect(await summary(page)).toEqual([["View 1", null], ["View 2", null], ["Loose", "2"]]);
  await expect(badge(page, v1!.id)).toHaveCount(0);
  // Esc closes the picker without a change.
  await row(page, v2!.id).click({ button: "right" });
  await page.getByTestId("view-menu-assignKey").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("view-key-picker")).toHaveCount(0);
  expect(page.url()).not.toContain("viewop=");
  expect(await summary(page)).toEqual([["View 1", null], ["View 2", null], ["Loose", "2"]]);
  expect(app.errors).toEqual([]);
});

test("delete asks in our own dialog with the focus on Cancel, says what goes and what stays, and one undo step brings the view back", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  await plus(page);
  await plus(page);
  await expect.poll(async () => (await storedViews(page)).length).toBe(2);
  const [four, six] = await storedViews(page);

  // The Delete key on a row: the question names the view and its key and says it can be undone.
  await row(page, four!.id).focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Delete view “View 1”?");
  await expect(dialog).toContainText("The saved camera position is deleted and key 1 becomes free. The model and the other views stay as they are.");
  await expect(dialog).toContainText("Ctrl + Z brings the view back.");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Delete" })).toBeVisible();
  expect(page.url()).toContain(`view=${four!.id}&viewop=delete`);

  // Esc cancels: nothing changes and the focus is back on the row.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(page.url()).not.toContain("viewop=");
  expect(await summary(page)).toEqual([["View 1", "1"], ["View 2", "2"]]);
  await expect(row(page, four!.id)).toBeFocused();

  // A reload while the question is open asks it again.
  await row(page, four!.id).hover();
  await row(page, four!.id).getByTestId("view-action-delete").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await reload(page);
  await expect(page.getByRole("alertdialog")).toContainText("Delete view “View 1”?");
  expect(await summary(page)).toEqual([["View 1", "1"], ["View 2", "2"]]);

  // Delete: the view and its row are gone, the key is free, the status bar says how to get it back; one undo step does.
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(await summary(page)).toEqual([["View 2", "2"]]);
  await expect(row(page, four!.id)).toHaveCount(0);
  await expect(page.getByTestId("views-count")).toHaveText("1");
  await expect(message(page)).toHaveText("View “View 1” deleted · Ctrl + Z brings it back");
  await page.keyboard.press("1");
  await expect(message(page)).toHaveText("No view is saved on key 1 · Ctrl + 1 saves the current one");
  await page.keyboard.press("Control+z");
  await expect.poll(() => summary(page)).toEqual([["View 1", "1"], ["View 2", "2"]]);
  await expect(row(page, four!.id)).toBeVisible();
  await page.keyboard.press("Control+y");
  await expect.poll(() => summary(page)).toEqual([["View 2", "2"]]);

  // The last view of the list goes the same way; the node then shows 0.
  await row(page, six!.id).click({ button: "right" });
  await page.getByTestId("view-menu-delete").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("views-count")).toHaveText("0");
  expect(await storedViews(page)).toEqual([]);
  expect(app.errors).toEqual([]);
});

test("the node closes and opens, keeps its views, and is used with the arrow keys of the tree", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 40, 25);
  await idle(page);
  await plus(page);
  await plus(page);
  const [a, b] = await storedViews(page);
  // The node stands below the component rows and outside the band of the component.
  const lastRows = page.locator("[data-testid^='tree-row-sketch:']");
  await expect(lastRows).toHaveCount(1);
  const nodeBox = (await page.getByTestId("tree-row-views").boundingBox())!;
  const lastBox = (await lastRows.first().boundingBox())!;
  expect(nodeBox.y).toBeGreaterThan(lastBox.y + lastBox.height - 1);
  // The component band (its rows are tinted) ends above the node: the node itself has no tint.
  await page.mouse.move(2, 2);
  expect(await page.getByTestId("tree-row-views").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");

  // Down from the last row of the component reaches the node, then the views; Left closes, Right opens.
  await page.getByTestId("tree-row-views").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("tree-row-views")).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, a!.id)).toHaveCount(0);
  await expect(page.getByTestId("views-count")).toHaveText("2");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("tree-row-views")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, a!.id)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, b!.id)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(row(page, a!.id)).toBeFocused();
  // Enter jumps to the focused view.
  await orbit(page);
  await page.keyboard.press("Enter");
  await idle(page);
  expect(distance(eyeOf(a!), (await poseOf(page)).eye)).toBeLessThan(1e-3);

  // A free key is taken by Ctrl + digit from the keyboard; the badge shows at once.
  await page.keyboard.press("Control+4");
  await expect(message(page)).toHaveText("“View 3” saved on key 4 · press 4 to jump back");
  await expect(page.getByTestId("view-key-badge")).toHaveText(["1", "2", "4"]);
  expect(app.errors).toEqual([]);
});

for (const lang of ["en", "de"] as const) {
  const german = lang === "de";
  const label = german ? "German" : "English";

  test(`nothing moves when a message, a tooltip, the picker, the menu or a question appears, and all ten keys fit (${label}, narrowest window)`, async ({ app }) => {
    const { page } = app;
    await openMain(app, lang);
    await idle(page);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });

    const targets = (): Targets => ({
      titlebar: page.getByTestId("titlebar"),
      toolbar: page.getByTestId("toolbar"),
      tree: page.getByTestId("browser-tree"),
      viewport: page.getByTestId("viewport"),
      timeline: page.getByTestId("timeline"),
      statusBar: page.getByTestId("status-bar"),
      views: page.getByTestId("tree-row-views"),
      count: page.getByTestId("views-count"),
      status: page.getByTestId("status-message"),
      unit: page.getByTestId("status-unit"),
    });

    const empty = await snapshot(page, targets());
    expect(empty.boxes.tree!.width).toBeLessThanOrEqual(260);
    await expectNoHorizontalOverflow(page, "main window with the views node");
    // Nothing sits under the node header while there are no views: no key row, no hint line.
    await expect(page.getByTestId("view-strip")).toHaveCount(0);

    // The plus saves a view on key 1: the header stays where it is, the list only grows (the status bar has its room from the start).
    await page.getByTestId("views-add").click();
    await expect(page.getByTestId("view-rename")).toBeFocused();
    await page.getByTestId("view-rename").press("Escape");
    await expect(page.getByTestId("view-key-badge")).toHaveText("1");
    const one = await snapshot(page, targets());
    expectNothingMoved(empty, one, "a view is added with the plus", { all: ["count", "status"] });

    // A tooltip over the badge takes no room and says what the key does.
    await page.getByTestId("view-key-badge").hover();
    await expect(page.getByTestId("view-key-badge").locator("..")).toHaveAttribute(
      "data-tip",
      german ? "Taste 1: 1 drücken springt zu dieser Ansicht, Strg + 1 speichert die aktuelle Ansicht hier" : "Key 1: pressing 1 jumps to this view, Ctrl + 1 saves the current view here",
    );
    expectNothingMoved(one, await snapshot(page, targets()), "a tooltip over a key badge", { all: ["status"] });
    await page.mouse.move(2, 2);

    // All ten keys in use: ten badges, each fully inside the tree and never cut.
    for (const key of ["2", "3", "4", "5", "6", "7", "8", "9", "0"]) await page.keyboard.press(`Control+${key}`);
    await expect.poll(async () => (await storedViews(page)).length).toBe(10);
    await expect(page.getByTestId("view-key-badge")).toHaveText(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);
    expect(await page.getByTestId("view-key-badge").evaluateAll((els) => els.map((e) => e.scrollWidth <= e.clientWidth))).toEqual(Array(10).fill(true));
    await expectNoHorizontalOverflow(page, "main window with ten views");

    // The longest name (80 characters) does not push the badge out of the tree or cut it.
    const tree = (await snapshot(page, { tree: page.getByTestId("browser-tree") })).boxes.tree!;
    const longOne = (await storedViews(page))[9]!;
    await row(page, longOne.id).dblclick();
    await page.getByTestId("view-rename").fill("W".repeat(80));
    await page.getByTestId("view-rename").press("Enter");
    await expect(page.getByTestId("view-rename")).toHaveCount(0);
    const badgeBox = (await badge(page, longOne.id).boundingBox())!;
    expect(badgeBox.x).toBeGreaterThanOrEqual(tree.x);
    expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(tree.x + tree.width);
    expect(badgeBox.width, "the badge keeps its size").toBeGreaterThanOrEqual(16);
    await expectNotTruncated(badge(page, longOne.id), "the key badge next to the longest name");

    // The rename message of a view in the middle of the list does not move any row.
    const views = await storedViews(page);
    const rowsOf = (): Targets => Object.fromEntries(views.map((v) => [`row-${v.id}`, row(page, v.id)]));
    const rowsBefore = await snapshot(page, { ...targets(), ...rowsOf() });
    await row(page, views[4]!.id).dblclick();
    await page.getByTestId("view-rename").fill("");
    await expect(page.getByTestId("view-rename-message")).toHaveText(german ? "Pflichtfeld: bitte einen Wert eingeben." : "Required: please enter a value.");
    expectNothingMoved(rowsBefore, await snapshot(page, { ...targets(), ...rowsOf() }), "the message of the rename appears", { all: ["status"] });
    await page.getByTestId("view-rename").fill("y".repeat(85));
    await expect(page.getByTestId("view-rename-message")).toHaveText(german ? "Zu lang: 85 von höchstens 80 Zeichen." : "Too long: 85 of at most 80 characters.");
    expectNothingMoved(rowsBefore, await snapshot(page, { ...targets(), ...rowsOf() }), "the long message of the rename appears", { all: ["status"] });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("view-rename")).toHaveCount(0);

    // The context menu, the picker and the question are laid over the window and stay inside it.
    await row(page, views[4]!.id).click({ button: "right" });
    const menu = page.getByTestId("view-menu");
    await expect(menu).toBeVisible();
    expectNothingMoved(rowsBefore, await snapshot(page, { ...targets(), ...rowsOf() }), "the context menu is open", { all: ["status"] });
    await expectInside(page, menu, "the context menu");
    await page.getByTestId("view-menu-assignKey").click();
    const picker = page.getByTestId("view-key-picker");
    await expect(picker).toBeVisible();
    expectNothingMoved(rowsBefore, await snapshot(page, { ...targets(), ...rowsOf() }), "the key picker is open", { all: ["status"] });
    await expectInside(page, picker, "the key picker");
    await page.getByTestId("view-picker-key-1").hover();
    const noteBox = await page.getByTestId("view-picker-note").boundingBox();
    await expect(page.getByTestId("view-picker-note")).toContainText(german ? "gehört zu" : "belongs to");
    expect(await page.getByTestId("view-picker-note").boundingBox()).toEqual(noteBox);
    await expectNotTruncated(page.getByTestId("view-picker-note"), "the note of the picker");
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);

    await row(page, views[4]!.id).focus();
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(german ? "löschen?" : "Delete view");
    expectNothingMoved(rowsBefore, await snapshot(page, { ...targets(), ...rowsOf() }), "the delete question is open", { all: ["status"] });
    await expectInside(page, dialog, "the delete question");
    await expectNoHorizontalOverflow(page, "the delete question");
    for (const paragraph of await dialog.locator("p").all()) await expectNotTruncated(paragraph, "a paragraph of the delete question");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expectNothingMoved(rowsBefore, await snapshot(page, { ...targets(), ...rowsOf() }), "the delete question is closed", { all: ["status"] });
    await expectNoHorizontalOverflow(page, "main window with ten views");
    expect(app.errors).toEqual([]);
  });
}

test("the German texts: node, tooltips, menu, picker and question", async ({ app }) => {
  const { page } = app;
  await openMain(app, "de");
  await idle(page);
  await expect(page.getByTestId("tree-row-views")).toContainText("Ansichten");
  await page.keyboard.press("Control+3");
  await expect(message(page)).toHaveText("„Ansicht 1“ auf Taste 3 gespeichert · 3 drücken springt dorthin");
  const id = (await storedViews(page))[0]!.id;
  await expect(badge(page, id)).toHaveText("3");
  await expect(badge(page, id).locator("..")).toHaveAttribute("data-tip", "Taste 3: 3 drücken springt zu dieser Ansicht, Strg + 3 speichert die aktuelle Ansicht hier");
  await expect(row(page, id)).toHaveAccessibleName("Ansicht 1, Taste 3");
  await expect(row(page, id)).toHaveAttribute("data-tip", "Ansicht 1 · Klick springt dorthin");

  await row(page, id).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Ansicht „Ansicht 1“" }).getByRole("menuitem")).toHaveText(["Zur Ansicht springen", "Mit aktueller Kamera aktualisieren", "UmbenennenF2", "Taste zuweisen…", "Taste entfernen", "Löschen…Entf"]);
  await page.getByTestId("view-menu-assignKey").click();
  await expect(page.getByRole("dialog", { name: "Taste für „Ansicht 1“" })).toBeVisible();
  await expect(page.getByTestId("view-picker-note")).toHaveText("Taste 3 ist schon die Taste dieser Ansicht.");
  await page.keyboard.press("Escape");

  await row(page, id).focus();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Ansicht „Ansicht 1“ löschen?");
  await expect(dialog).toContainText("Die gespeicherte Kameraposition wird gelöscht und die Taste 3 wird frei. Das Modell und die anderen Ansichten bleiben unverändert.");
  await expect(dialog).toContainText("Mit Strg + Z holst du die Ansicht zurück.");
  await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await dialog.getByRole("button", { name: "Löschen" }).click();
  await expect(message(page)).toHaveText("Ansicht „Ansicht 1“ gelöscht · Strg + Z holt sie zurück");
  expect(await storedViews(page)).toEqual([]);
  expect(app.errors).toEqual([]);
});

/** The element lies completely inside the page. */
async function expectInside(page: Page, locator: Locator, what: string): Promise<void> {
  const box = await locator.boundingBox();
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(box, `${what}: has a box`).not.toBeNull();
  expect(box!.x, `${what}: left edge`).toBeGreaterThanOrEqual(0);
  expect(box!.y, `${what}: top edge`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${what}: right edge`).toBeLessThanOrEqual(size.width + 0.5);
  expect(box!.y + box!.height, `${what}: bottom edge`).toBeLessThanOrEqual(size.height + 0.5);
}
