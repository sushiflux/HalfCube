// The see-through value of bodies (roadmap 1.2, decision E97), in the real program: the context menu of a body or component row of the browser
// tree and of a right-click in the 3D view, the slider with its keys, the quick steps, the live preview without an undo step, one undo step
// when the menu closes, Esc, "mixed" for several bodies, a component writing into all its bodies, the sign in the tree, a body that stays
// pickable at 90 %, every view of a multi-view, and the value in the saved file.
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, openMain, test } from "../support/files.ts";
import { expectNothingMoved, expectTipInsideWindow, snapshot, tipBoxOf, type Targets } from "../support/layout.ts";

type P = { x: number; y: number };

interface Pane {
  getBodyOpacity(id: string): number | null;
  worldToClient(p: number[]): P | null;
  pick(x: number, y: number): { ref: { kind: string; bodyId?: string } } | null;
  getSelection(): { kind: string; bodyId?: string }[];
  setSelectFilter(filter: Record<string, boolean>): void;
  setView(view: unknown, animate?: boolean): void;
  fitAll(animate?: boolean): void;
  whenIdle(): Promise<void>;
  paneViewport(slot: number): Pane | null;
  paneCount(): number;
}
interface Hooks {
  __halfcube: {
    viewport: Pane;
    editor: { addRectangle(a: P, b: P): { ok: boolean } };
    model: {
      document: { getSnapshot(): { components: { id: string; name: string; bodies: Record<string, unknown>[] }[] }; changeCount: number; isDirty: boolean; undo(): boolean; redo(): boolean };
      commands: { run(id: string, params: Record<string, unknown>): Promise<{ ok: boolean }> };
    };
  };
}

interface BodyFact {
  id: string;
  name: string;
  /** The value in percent (0 when the body has none). */
  value: number;
  /** The body has the field at all (a body at 0 % must not). */
  stored: boolean;
}
interface DocFacts {
  bodies: BodyFact[];
  changes: number;
  dirty: boolean;
}

const facts = (page: Page): Promise<DocFacts> =>
  page.evaluate(() => {
    const m = (window as unknown as Hooks).__halfcube.model.document;
    return {
      bodies: m
        .getSnapshot()
        .components.flatMap((c) => c.bodies)
        .map((b) => ({ id: b.id as string, name: b.name as string, value: (b.transparency as number | undefined) ?? 0, stored: "transparency" in b })),
      changes: m.changeCount,
      dirty: m.isDirty,
    };
  });
const valuesOf = async (page: Page): Promise<number[]> => (await facts(page)).bodies.map((b) => b.value);
const opacityOf = (page: Page, id: string): Promise<number | null> => page.evaluate((i) => (window as unknown as Hooks).__halfcube.viewport.getBodyOpacity(i), id);
const paneOpacity = (page: Page, slot: number, id: string): Promise<number | null> => page.evaluate(([s, i]) => (window as unknown as Hooks).__halfcube.viewport.paneViewport(s)!.getBodyOpacity(i), [slot, id] as const);
const undo = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const redo = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.redo());
const setValueByCommand = (page: Page, ids: string[], value: number): Promise<{ ok: boolean }> =>
  page.evaluate(([list, v]) => (window as unknown as Hooks).__halfcube.model.commands.run("body.setTransparency", { value: v, bodies: list }), [ids, value] as const);

/** A sketch on the top plane with a rectangle from x0 to x1 (25 mm deep), extruded by `distance`; returns the id of the new body. */
async function makeBody(page: Page, x0: number, x1: number, distance = "12.5"): Promise<string> {
  const before = new Set((await facts(page)).bodies.map((b) => b.id));
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  const drawn = await page.evaluate(([a, b]) => (window as unknown as Hooks).__halfcube.editor.addRectangle({ x: a, y: 0 }, { x: b, y: 25 }), [x0, x1] as const);
  expect(drawn.ok).toBe(true);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await extrudeWithDialog(page, distance);
  await expect.poll(async () => (await facts(page)).bodies.filter((b) => !before.has(b.id)).length, { timeout: 30_000 }).toBe(1);
  const id = (await facts(page)).bodies.find((b) => !before.has(b.id))!.id;
  // The view has the body once the engine's mesh has arrived.
  await expect.poll(() => opacityOf(page, id), { timeout: 30_000 }).toBe(1);
  return id;
}

/** The window shows what there is: every body fitted, the camera still. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    v.fitAll(false);
    await v.whenIdle();
  });
}
const topOf = (page: Page, x: number, y = 12.5, z = 12.5): Promise<P> =>
  page.evaluate(([a, b, c]) => (window as unknown as Hooks).__halfcube.viewport.worldToClient([a, b, c])!, [x, y, z] as const);

const menu = (page: Page) => page.getByTestId("transparency-menu");
const sub = (page: Page) => page.getByTestId("transparency-submenu");
const slider = (page: Page) => page.getByTestId("transparency-slider");
const row = (page: Page, id: string) => page.getByTestId(`tree-row-${id}`);

async function openTreeMenu(page: Page, rowId: string): Promise<void> {
  await row(page, rowId).click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await expect(sub(page)).toBeVisible();
  await expect(slider(page)).toBeFocused();
}
const press = async (page: Page, key: string, times: number): Promise<void> => {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
};
/** A press on something outside the menu that does nothing by itself (the status bar). */
const clickOutside = (page: Page) => page.getByTestId("status-bar").click({ position: { x: 20, y: 8 } });

function layoutTargets(page: Page): Targets {
  return {
    titlebar: page.getByTestId("titlebar"),
    toolbar: page.getByTestId("toolbar"),
    tree: page.getByTestId("browser-tree"),
    contextBar: page.getByTestId("context-bar"),
    viewport: page.getByTestId("viewport"),
    navbar: page.getByTestId("navbar"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
  };
}

test.describe("the menu entry Durchsichtigkeit in the browser tree", () => {
  test("a right-click on a body row opens the slider; the arrow keys step by 5 %, the view follows live, nothing is stored until the menu closes, then it is one undo step", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveCount(0);
    const base = await facts(page);
    expect(base.bodies[0]).toMatchObject({ value: 0, stored: false });
    expect(await opacityOf(page, body)).toBe(1);

    await openTreeMenu(page, `body:${body}`);
    await expect(page.getByTestId("transparency-entry")).toHaveAttribute("aria-haspopup", "menu");
    await expect(page.getByTestId("transparency-entry-value")).toHaveText("0 %");
    await expect(slider(page)).toHaveAttribute("aria-valuemin", "0");
    await expect(slider(page)).toHaveAttribute("aria-valuemax", "90");
    await expect(slider(page)).toHaveAttribute("aria-label", "Transparency");
    await expect(page.getByTestId("transparency-note")).toHaveAttribute("data-note", "rest");
    const closed = await sub(page).boundingBox();
    const targets = layoutTargets(page);
    const before = await snapshot(page, targets);

    await press(page, "ArrowRight", 4);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "20");
    await expect(slider(page)).toHaveAttribute("aria-valuetext", "20 percent");
    await expect(page.getByTestId("transparency-value")).toHaveText("20 %");
    await expect(page.getByTestId("transparency-entry-value")).toHaveText("20 %");
    await expect(page.getByTestId("transparency-note")).toHaveAttribute("data-note", "pending");
    // Live in the view, nothing in the document: no undo step, no change counted, the tree still shows 0 %.
    expect(await opacityOf(page, body)).toBeCloseTo(0.8, 6);
    expect(await facts(page)).toEqual(base);
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveCount(0);
    // Rigid: the block keeps its place and size while the value and the note change, and nothing else moves.
    const changed = await sub(page).boundingBox();
    expect(changed).toEqual(closed);
    expectNothingMoved(before, await snapshot(page, targets), "changing the value in the open menu");

    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    await expect(sub(page)).toHaveCount(0);
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveText("20 %");
    await expect(row(page, `body:${body}`)).toHaveAttribute("data-transparency", "20");
    const after = await facts(page);
    expect(after.bodies[0]).toMatchObject({ value: 20, stored: true });
    expect(after.changes, "exactly one change").toBe(base.changes + 1);
    expect(after.dirty).toBe(true);
    expect(await opacityOf(page, body)).toBeCloseTo(0.8, 6);
    // The focus is back on the row the menu was opened on.
    await expect(row(page, `body:${body}`)).toBeFocused();
    expectNothingMoved(before, await snapshot(page, targets), "taking the value (the sign in the tree takes no room from anything else)");

    // One undo brings back everything: the value, the sign and the view.
    expect(await undo(page)).toBe(true);
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 0, stored: false });
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveCount(0);
    expect(await opacityOf(page, body)).toBe(1);
    expect(await redo(page)).toBe(true);
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 20 });
    expect(await opacityOf(page, body)).toBeCloseTo(0.8, 6);
    expect(app.errors).toEqual([]);
  });

  test("the slider works with Home, End, Page keys and the pointer, stays inside 0 to 90 in steps of 5, and the menu key opens the menu from the keyboard", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    await row(page, `body:${body}`).click();
    await page.keyboard.press("ContextMenu");
    await expect(menu(page)).toBeVisible();
    await expect(slider(page)).toBeFocused();
    await page.keyboard.press("End");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "90");
    await page.keyboard.press("ArrowRight");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "90");
    expect(await opacityOf(page, body)).toBeCloseTo(0.1, 6);
    await page.keyboard.press("PageDown");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "80");
    await page.keyboard.press("ArrowDown");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "75");
    await page.keyboard.press("Home");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "0");
    await page.keyboard.press("ArrowLeft");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "0");
    // The pointer: a press and a drag along the track, snapped to steps of 5.
    const box = (await slider(page).boundingBox())!;
    const at = (f: number) => ({ x: box.x + box.width * f, y: box.y + 11 });
    await page.mouse.move(at(0.5).x, at(0.5).y);
    await page.mouse.down();
    const mid = Number(await slider(page).getAttribute("aria-valuenow"));
    expect(mid).toBe(45);
    for (const f of [0.6, 0.8, 1.2]) {
      await page.mouse.move(at(f).x, at(f).y);
      const now = Number(await slider(page).getAttribute("aria-valuenow"));
      expect(now % 5).toBe(0);
      expect(now).toBeLessThanOrEqual(90);
    }
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "90");
    expect(await opacityOf(page, body)).toBeCloseTo(0.1, 6);
    // Still open while the pointer is down, and still nothing in the document.
    await expect(menu(page)).toBeVisible();
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 0 });
    await page.mouse.move(at(0.2).x, at(0.2).y);
    await page.mouse.up();
    await expect(menu(page)).toBeVisible();
    // 0.2 of the track is 18 %, which snaps to 20.
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "20");
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("Esc brings the old value back in the view and changes nothing in the document; an unchanged value makes no undo step", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    const base = await facts(page);
    await openTreeMenu(page, `body:${body}`);
    await press(page, "ArrowRight", 3);
    expect(await opacityOf(page, body)).toBeCloseTo(0.85, 6);
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    expect(await opacityOf(page, body)).toBe(1);
    expect(await facts(page)).toEqual(base);

    // Away and back to the old value, then Enter: the same value is no change, no undo step, the document is not marked.
    await openTreeMenu(page, `body:${body}`);
    await press(page, "ArrowRight", 2);
    await press(page, "ArrowLeft", 2);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "0");
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    expect(await facts(page)).toEqual(base);
    // The quick step 0 on a body that is at 0 does nothing either.
    await openTreeMenu(page, `body:${body}`);
    await page.getByTestId("transparency-quick-0").click();
    await expect(menu(page)).toHaveCount(0);
    expect(await facts(page)).toEqual(base);
    expect(app.errors).toEqual([]);
  });

  test("a quick step takes the value and closes the menu at once; a press outside takes the value too", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    const base = await facts(page);
    await openTreeMenu(page, `body:${body}`);
    for (const q of [0, 25, 50, 75]) await expect(page.getByTestId(`transparency-quick-${q}`)).toHaveText(`${q} %`);
    await page.getByTestId("transparency-quick-75").click();
    await expect(menu(page)).toHaveCount(0);
    let now = await facts(page);
    expect(now.bodies[0]).toMatchObject({ value: 75, stored: true });
    expect(now.changes).toBe(base.changes + 1);
    expect(await opacityOf(page, body)).toBeCloseTo(0.25, 6);
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveText("75 %");

    // The quick step that is on is marked, and a value between the steps marks none.
    await openTreeMenu(page, `body:${body}`);
    await expect(page.getByTestId("transparency-quick-75")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("transparency-quick-50")).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("transparency-quick-75")).toHaveAttribute("aria-pressed", "false");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "70");
    // A press outside takes the value (35 here), exactly one more change.
    await press(page, "ArrowLeft", 7);
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "35");
    await clickOutside(page);
    await expect(menu(page)).toHaveCount(0);
    now = await facts(page);
    expect(now.bodies[0]).toMatchObject({ value: 35 });
    expect(now.changes).toBe(base.changes + 2);
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveText("35 %");
    // Back to 0 takes the field out of the body again (one stored form).
    await openTreeMenu(page, `body:${body}`);
    await page.getByTestId("transparency-quick-0").click();
    await expect(menu(page)).toHaveCount(0);
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 0, stored: false });
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("a row that has no value has no menu: planes, sketches and folders", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeBody(page, 0, 40);
    for (const id of ["origin", "folder:bodies", "folder:sketches"]) {
      await row(page, id).click({ button: "right" });
      await expect(menu(page)).toHaveCount(0);
    }
    expect(app.errors).toEqual([]);
  });
});

test.describe("several bodies and components", () => {
  test("a right-click in a selection of several bodies is for all of them: different values read \"mixed\" with a mark each, one value goes to all, one undo step", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const a = await makeBody(page, 0, 40);
    const b = await makeBody(page, 60, 100);
    const c = await makeBody(page, 120, 160);
    await settle(page);
    expect((await setValueByCommand(page, [b], 25)).ok).toBe(true);
    expect((await setValueByCommand(page, [c], 50)).ok).toBe(true);
    expect(await valuesOf(page)).toEqual([0, 25, 50]);
    const base = await facts(page);

    // Select the three bodies with the mouse: one click, two with Shift.
    const pa = await topOf(page, 20);
    const pb = await topOf(page, 80);
    const pc = await topOf(page, 140);
    await page.mouse.click(pa.x, pa.y);
    await page.keyboard.down("Shift");
    await page.mouse.click(pb.x, pb.y);
    await page.mouse.click(pc.x, pc.y);
    await page.keyboard.up("Shift");
    await expect.poll(() => page.evaluate(() => new Set((window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.bodyId)).size)).toBe(3);

    await page.mouse.click(pb.x, pb.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await expect(slider(page)).toBeFocused();
    await expect(page.getByTestId("transparency-target")).toHaveText("3 bodies");
    await expect(page.getByTestId("transparency-entry-value")).toHaveText("mixed");
    await expect(page.getByTestId("transparency-value")).toHaveText("mixed");
    await expect(slider(page)).toHaveAttribute("aria-valuetext", "mixed");
    await expect(slider(page)).not.toHaveAttribute("aria-valuenow", /.+/);
    for (const v of [0, 25, 50]) await expect(page.getByTestId(`transparency-slider-mark-${v}`)).toBeVisible();
    const note = page.getByTestId("transparency-note");
    await expect(note).toHaveAttribute("data-note", "mixed");
    for (const text of ["0 %", "25 %", "50 %", "One value for all 3 bodies"]) await expect(note).toContainText(text);
    // The selection was not changed by the right-click (the click was part of it).
    expect(await page.evaluate(() => new Set((window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.bodyId)).size)).toBe(3);
    // Nothing changes until a key or the pointer sets a value; the first arrow key leaves "mixed" next to the highest value.
    expect(await facts(page)).toEqual(base);
    await page.keyboard.press("ArrowRight");
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "55");
    await expect(page.getByTestId("transparency-slider-mark-25")).toHaveCount(0);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    const after = await facts(page);
    expect(after.bodies.map((x) => x.value)).toEqual([90, 90, 90]);
    expect(after.changes, "three bodies, one change").toBe(base.changes + 1);
    for (const id of [a, b, c]) expect(await opacityOf(page, id)).toBeCloseTo(0.1, 6);
    expect(await undo(page)).toBe(true);
    expect(await valuesOf(page)).toEqual([0, 25, 50]);
    for (const [id, v] of [[a, 1], [b, 0.75], [c, 0.5]] as const) expect(await opacityOf(page, id)).toBeCloseTo(v, 6);
    expect(app.errors).toEqual([]);
  });

  test("a right-click on a body that is not selected selects it alone, and the menu is for it alone", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const a = await makeBody(page, 0, 40);
    const b = await makeBody(page, 60, 100);
    await settle(page);
    const pa = await topOf(page, 20);
    const pb = await topOf(page, 80);
    await page.mouse.click(pa.x, pa.y);
    await page.mouse.click(pb.x, pb.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await expect(page.getByTestId("transparency-target")).toHaveText(/Body|Körper/);
    expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.bodyId))).toEqual(expect.arrayContaining([b]));
    expect(await page.evaluate(() => new Set((window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.bodyId)).size)).toBe(1);
    await page.getByTestId("transparency-quick-50").click();
    await expect(menu(page)).toHaveCount(0);
    expect((await facts(page)).bodies.map((x) => [x.id, x.value])).toEqual([[a, 0], [b, 50]]);
    // Nothing under the pointer: no menu, and not the browser's either.
    const empty = await page.getByTestId("viewport").boundingBox();
    await page.mouse.click(empty!.x + 40, empty!.y + empty!.height - 140, { button: "right" });
    await expect(menu(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("a component writes its value into all its bodies; a body added later starts at 0; a collapsed row shows only the drop", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const a = await makeBody(page, 0, 40);
    const b = await makeBody(page, 60, 100);
    const base = await facts(page);
    await openTreeMenu(page, "component:root");
    await expect(page.getByTestId("transparency-target")).toContainText("all occurrences");
    await expect(page.getByTestId("transparency-note")).toHaveAttribute("data-note", "component");
    await expect(page.getByTestId("transparency-note")).toContainText("every body");
    await page.getByTestId("transparency-quick-50").click();
    await expect(menu(page)).toHaveCount(0);
    const after = await facts(page);
    expect(after.bodies.map((x) => x.value)).toEqual([50, 50]);
    expect(after.changes, "two bodies, one change").toBe(base.changes + 1);
    for (const id of [a, b]) {
      expect(await opacityOf(page, id)).toBeCloseTo(0.5, 6);
      await expect(page.getByTestId(`tree-transparency-body:${id}`)).toHaveText("50 %");
    }
    // The component itself shows nothing while it is open; collapsed, it and the folder show only the drop.
    await expect(page.getByTestId("tree-transparency-component:root")).toHaveCount(0);
    await row(page, "folder:bodies").getByRole("button", { name: "Collapse" }).click();
    await expect(page.getByTestId("tree-transparency-folder:bodies")).toHaveAttribute("data-percent", "below");
    await expect(page.getByTestId("tree-transparency-folder:bodies")).toHaveText("");
    await row(page, "component:root").getByRole("button", { name: "Collapse" }).click();
    await expect(page.getByTestId("tree-transparency-component:root")).toHaveAttribute("data-percent", "below");
    await expect(page.getByTestId("tree-transparency-component:root")).toHaveAttribute("aria-label", "Contains transparent bodies");
    await row(page, "component:root").getByRole("button", { name: "Expand" }).click();
    await row(page, "folder:bodies").getByRole("button", { name: "Expand" }).click();
    // The component does not pass anything on: a body made afterwards is opaque.
    const c = await makeBody(page, 120, 160);
    const last = await facts(page);
    expect(last.bodies.find((x) => x.id === c)).toMatchObject({ value: 0, stored: false });
    expect(last.bodies.filter((x) => x.id !== c).map((x) => x.value)).toEqual([50, 50]);
    expect(await opacityOf(page, c)).toBe(1);
    expect(app.errors).toEqual([]);
  });

  test("a right-click on a body in the view with only the filter Komponente is the menu of the component", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const a = await makeBody(page, 0, 40);
    const b = await makeBody(page, 60, 100);
    await settle(page);
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setSelectFilter({ component: true, body: false, face: false, edge: false, sketch: false }));
    const p = await topOf(page, 80);
    await page.mouse.click(p.x, p.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await expect(page.getByTestId("transparency-target")).toContainText("all occurrences");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    expect((await facts(page)).bodies.map((x) => [x.id, x.value])).toEqual([[a, 90], [b, 90]]);
    expect(app.errors).toEqual([]);
  });
});

test.describe("in the 3D view", () => {
  test("a right-click on a body in the view opens the same menu, selects the body, and the preview follows the slider", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    await settle(page);
    const base = await facts(page);
    const p = await topOf(page, 20);
    await page.mouse.click(p.x, p.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await expect(slider(page)).toBeFocused();
    await expect(page.getByTestId("transparency-entry-value")).toHaveText("0 %");
    await press(page, "ArrowRight", 10);
    expect(await opacityOf(page, body)).toBeCloseTo(0.5, 6);
    expect(await facts(page)).toEqual(base);
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    const after = await facts(page);
    expect(after.bodies[0]).toMatchObject({ value: 50 });
    expect(after.changes).toBe(base.changes + 1);
    await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveText("50 %");
    expect(await opacityOf(page, body)).toBeCloseTo(0.5, 6);
    expect(app.errors).toEqual([]);
  });

  test("a body at 90 % is picked exactly like an opaque one, and it still hides what lies behind it", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    // Two bodies on the same ground: the second is taller, so seen from above it is in front.
    await makeBody(page, 0, 40, "12.5");
    const high = await makeBody(page, 0, 40, "30");
    await page.evaluate(async () => {
      const v = (window as unknown as Hooks).__halfcube.viewport;
      v.setView({ target: [20, 12.5, 10], azimuth: 0, elevation: 1.5, distance: 220 }, false);
      await v.whenIdle();
    });
    const at = await topOf(page, 20, 12.5, 30);
    const pickBody = () => page.evaluate(([x, y]) => (window as unknown as Hooks).__halfcube.viewport.pick(x, y)?.ref ?? null, [at.x, at.y] as const);
    expect(await pickBody()).toMatchObject({ kind: "face", bodyId: high });
    expect((await setValueByCommand(page, [high], 90)).ok).toBe(true);
    expect(await opacityOf(page, high)).toBeCloseTo(0.1, 6);
    // Nothing about the pick changed: the see-through body is still the one in front, no click goes through it to the body behind.
    expect(await pickBody()).toMatchObject({ kind: "face", bodyId: high });
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.bodyId))).toEqual([high]);
    expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().some((r) => r.bodyId === undefined))).toBe(false);
    expect(app.errors).toEqual([]);
  });
});

test.describe("every view of a multi-view", () => {
  test("the value is seen in every view while the slider moves, after it is taken, and in views that are made later", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    const allReady = async (count: number) => {
      await expect
        .poll(() => page.evaluate((n) => {
          const g = (window as unknown as Hooks).__halfcube.viewport;
          return g.paneCount() === n && Array.from({ length: n }, (_, i) => g.paneViewport(i)).every((p) => p !== null);
        }, count), { timeout: 30_000 })
        .toBe(true);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
    };
    const chooseLayout = async (kind: string, count: number) => {
      await page.getByTestId("nav-views").click();
      await expect(page.getByTestId("nav-views-card")).toBeVisible();
      await page.getByTestId(`nav-layout-${kind}`).click();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", kind);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("nav-views-card")).toHaveCount(0);
      await allReady(count);
    };
    await chooseLayout("twoH", 2);
    for (const slot of [0, 1]) expect(await paneOpacity(page, slot, body)).toBe(1);

    await openTreeMenu(page, `body:${body}`);
    await press(page, "ArrowRight", 6);
    for (const slot of [0, 1]) expect(await paneOpacity(page, slot, body), `live in view ${slot}`).toBeCloseTo(0.7, 6);
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    for (const slot of [0, 1]) expect(await paneOpacity(page, slot, body), `back in view ${slot}`).toBe(1);

    await openTreeMenu(page, `body:${body}`);
    await press(page, "ArrowRight", 6);
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 30 });
    for (const slot of [0, 1]) expect(await paneOpacity(page, slot, body), `taken in view ${slot}`).toBeCloseTo(0.7, 6);
    // Views that are made later start with the value too.
    await chooseLayout("four", 4);
    for (const slot of [0, 1, 2, 3]) expect(await paneOpacity(page, slot, body), `view ${slot} of four`).toBeCloseTo(0.7, 6);
    // A right-click in a side view opens the menu there as well.
    await page.evaluate(async () => {
      const g = (window as unknown as Hooks).__halfcube.viewport;
      for (let i = 0; i < 4; i++) g.paneViewport(i)!.fitAll(false);
      await g.whenIdle();
    });
    const inPane = await page.evaluate(([s]) => (window as unknown as Hooks).__halfcube.viewport.paneViewport(s)!.worldToClient([20, 12.5, 12.5]), [3] as const);
    expect(inPane).not.toBeNull();
    await page.mouse.click(inPane!.x, inPane!.y, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await page.getByTestId("transparency-quick-0").click();
    await expect(menu(page)).toHaveCount(0);
    for (const slot of [0, 1, 2, 3]) expect(await paneOpacity(page, slot, body), `reset in view ${slot}`).toBe(1);
    expect(app.errors).toEqual([]);
  });
});

test.describe("in the file", () => {
  test("the value is saved with the document: Save, New and Open bring it back in the tree and in the view; a change marks the document and undo cleans it", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const body = await makeBody(page, 0, 40);
    const target = files.path("see-through.hcube");
    await files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText("see-through.hcube");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");

    await openTreeMenu(page, `body:${body}`);
    await press(page, "ArrowRight", 7);
    // The preview alone does not mark the document.
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 0 });
    await page.keyboard.press("Control+y");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    expect((await facts(page)).bodies[0]).toMatchObject({ value: 35 });

    await files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-new").click();
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    expect((await facts(page)).bodies).toEqual([]);
    await files.answerOpen(target);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("see-through.hcube");
    await expect.poll(async () => (await facts(page)).bodies.map((b) => b.value)).toEqual([35]);
    const reopened = (await facts(page)).bodies[0]!;
    expect(reopened.stored).toBe(true);
    await expect(page.getByTestId(`tree-transparency-body:${reopened.id}`)).toHaveText("35 %");
    await expect.poll(() => opacityOf(page, reopened.id)).toBeCloseTo(0.65, 6);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect(app.errors).toEqual([]);
  });
});

test("the texts of the menu are German in the German interface", async ({ app }) => {
  const { page } = app;
  await openMain(app, "de");
  const body = await makeBody(page, 0, 40);
  await openTreeMenu(page, `body:${body}`);
  await expect(page.getByTestId("transparency-entry")).toContainText("Durchsichtigkeit");
  await expect(slider(page)).toHaveAttribute("aria-label", "Durchsichtigkeit");
  await expect(page.getByTestId("transparency-note")).toContainText("Esc stellt den alten Wert wieder her");
  await press(page, "ArrowRight", 2);
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "10 Prozent");
  await expect(page.getByTestId("transparency-note")).toContainText("Vorschau: noch nichts übernommen");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId(`tree-transparency-body:${body}`)).toHaveAttribute("aria-label", "Durchsichtigkeit 10 %");
  expect(app.errors).toEqual([]);
});


test.describe("the quick option All opaque in the display menu", () => {
  test("it is off while no body is see-through (with the reason in its tip); with see-through bodies one click makes every body opaque in ONE undo step, and undo brings the values back", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const first = await makeBody(page, 0, 40);
    const second = await makeBody(page, 60, 100);
    await settle(page);

    // Nothing is see-through: the entry is there but off, its reason is the tooltip, and a click or Enter changes nothing and keeps the menu open.
    await page.getByTestId("nav-display").click();
    const entry = page.getByTestId("nav-all-opaque");
    await expect(entry).toBeVisible();
    await expect(entry).toContainText("All opaque");
    await expect(entry).toHaveAttribute("role", "menuitem");
    await expect(entry).toHaveAttribute("aria-disabled", "true");
    const base = await facts(page);
    await entry.hover();
    await expect.poll(async () => (await tipBoxOf(entry)).text, { message: "the reason is the tooltip" }).toBe("No body is see-through");
    // The tooltip is fully inside the window, not clipped by the menu.
    await expectTipInsideWindow(entry, await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), "the reason of the switched-off entry", "No body is see-through");
    // Playwright treats aria-disabled as disabled for its own checks; the click is meant to reach the entry anyway.
    await entry.click({ force: true });
    await expect(page.getByTestId("nav-display-menu")).toBeVisible();
    expect(await facts(page)).toEqual(base);
    // The keyboard reaches it (it stays focusable) and Enter does nothing either.
    await entry.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("nav-display-menu")).toBeVisible();
    expect(await facts(page)).toEqual(base);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("nav-display-menu")).toHaveCount(0);

    // Two different values on two bodies (two undo steps of their own).
    expect((await setValueByCommand(page, [first], 25)).ok).toBe(true);
    expect((await setValueByCommand(page, [second], 50)).ok).toBe(true);
    await expect.poll(() => valuesOf(page)).toEqual([25, 50]);
    expect(await opacityOf(page, first)).toBeCloseTo(0.75, 6);
    const seeThrough = await facts(page);

    await page.getByTestId("nav-display").click();
    await expect(entry).toHaveAttribute("aria-disabled", "false");
    await entry.hover();
    await expect.poll(async () => (await tipBoxOf(entry)).text).toContain("back to 0 %");
    await entry.click();
    await expect(page.getByTestId("nav-display-menu")).toHaveCount(0);
    await expect.poll(() => valuesOf(page)).toEqual([0, 0]);
    const after = await facts(page);
    // The stored form of opaque is no field at all, the view draws both fully, and it is exactly one change (one undo step).
    expect(after.bodies.every((b) => !b.stored)).toBe(true);
    expect(after.changes, "exactly one change").toBe(seeThrough.changes + 1);
    expect(await opacityOf(page, first)).toBe(1);
    expect(await opacityOf(page, second)).toBe(1);
    await expect(page.getByTestId(`tree-transparency-body:${first}`)).toHaveCount(0);
    await expect(page.getByTestId(`tree-transparency-body:${second}`)).toHaveCount(0);

    // The entry is off again, and one undo brings both values back.
    await page.getByTestId("nav-display").click();
    await expect(entry).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    expect(await undo(page)).toBe(true);
    await expect.poll(() => valuesOf(page)).toEqual([25, 50]);
    expect(await opacityOf(page, second)).toBeCloseTo(0.5, 6);
    expect(app.errors).toEqual([]);
  });

  test("the entry is in German in the German interface and the menu still ends with the keyboard on it", async ({ app }) => {
    const { page } = app;
    await openMain(app, "de");
    const body = await makeBody(page, 0, 40);
    await setValueByCommand(page, [body], 40);
    await page.getByTestId("nav-display").focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("nav-display-menu")).toBeVisible();
    // End is the last entry of the menu: the quick option, after the two radio groups.
    await page.keyboard.press("End");
    const entry = page.getByTestId("nav-all-opaque");
    await expect(entry).toBeFocused();
    await expect(entry).toContainText("Alle undurchsichtig");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("nav-display-menu")).toHaveCount(0);
    await expect.poll(() => valuesOf(page)).toEqual([0]);
    // The focus goes back to the button of the menu.
    await expect(page.getByTestId("nav-display")).toBeFocused();
    expect(app.errors).toEqual([]);
  });
});
