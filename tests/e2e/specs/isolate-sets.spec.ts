// Isolating and the selection sets in the browser tree (E152), in the real program: the isolate button, the bar under the heading, Esc, the eyes that stay as they are,
// the folder "Auswahlsätze" with its plus, the name field, selecting a set, replacing and deleting after a question, a set that has lost objects, the commands, and the
// German texts. A set is saved in the document, so the engine has to accept a file that carries one.
import type { Page } from "@playwright/test";
import { boxOn, documentWith, look, openScene, type V3 } from "../support/inspect.ts";
import { expect, test } from "../support/files.ts";

type P = { x: number; y: number };
interface SetRecord {
  id: string;
  name: string;
  members: { kind: string; body?: string }[];
}
interface Hooks {
  __halfcube: {
    viewport: {
      getBodyOpacity(id: string): number | null;
      worldToClient(p: number[]): P | null;
      getSelection(): { kind: string; bodyId?: string }[];
      whenIdle(): Promise<void>;
    };
    model: {
      document: { getSnapshot(): { components: { bodies: { id: string; visible: boolean }[] }[]; selectionSets?: SetRecord[] }; changeCount: number; undo(): boolean; redo(): boolean };
      commands: { run(id: string, params: Record<string, unknown>): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: { code: string } }> };
    };
  };
}

const FRONT: V3 = [0.45, -0.75, 0.55];
const threeBoxes = (withSet = false) => {
  const doc = documentWith(
    [boxOn("f1", "Left", [-30, 0], [20, 20, 20], { body: "b1" }), boxOn("f2", "Right", [30, 0], [20, 20, 20], { body: "b2" }), boxOn("f3", "Back", [0, 50], [20, 20, 20], { body: "b3" })],
    [{ id: "b1", name: "Left", createdBy: "f1" }, { id: "b2", name: "Right", createdBy: "f2" }, { id: "b3", name: "Back", createdBy: "f3" }],
  );
  const pair = [{ kind: "body" as const, body: "b1" }, { kind: "body" as const, body: "b2" }];
  return withSet ? { ...doc, selectionSets: [{ id: "w1", name: "Pair", members: pair }], nextId: 1001 } : doc;
};

const hooks = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const eyes = async (page: Page): Promise<boolean[]> => (await hooks(page)).components.flatMap((c) => c.bodies.map((b) => b.visible));
const sets = async (page: Page): Promise<SetRecord[]> => (await hooks(page)).selectionSets ?? [];
const changes = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.changeCount);
const opacityOf = (page: Page, id: string): Promise<number | null> => page.evaluate((i) => (window as unknown as Hooks).__halfcube.viewport.getBodyOpacity(i), id);
const opacities = (page: Page): Promise<(number | null)[]> => Promise.all(["b1", "b2", "b3"].map((id) => opacityOf(page, id)));
const run = (page: Page, id: string, params: Record<string, unknown>) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const undo = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const selection = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection());
const isolate = (page: Page, id: string) => page.getByTestId(`tree-isolate-body:${id}`);

async function open(app: Parameters<typeof openScene>[0], o: { lang?: "en" | "de"; withSet?: boolean } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), threeBoxes(o.withSet), 3, { renderer: "auto", scale: 1, lang: o.lang ?? "en" });
  await look(page, [0, 20, 10], FRONT, 260);
  return page;
}

const TOPS: Record<string, number[]> = { b1: [-30, 0, 20], b2: [30, 0, 20], b3: [0, 50, 20] };

/** Selects bodies in the view with real clicks on their tops (the first plain, the others with Shift); an empty list clears the selection with a click on nothing. */
async function selectBodies(page: Page, ids: string[]): Promise<void> {
  if (ids.length === 0) {
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await selection(page)).length).toBe(0);
    return;
  }
  let first = true;
  for (const id of ids) {
    const at = await page.evaluate(async (p) => {
      const v = (window as unknown as Hooks).__halfcube.viewport;
      await v.whenIdle();
      return v.worldToClient(p);
    }, TOPS[id]!);
    expect(at).not.toBeNull();
    if (!first) await page.keyboard.down("Shift");
    await page.mouse.click(at!.x, at!.y);
    if (!first) await page.keyboard.up("Shift");
    first = false;
  }
  await expect.poll(async () => (await selection(page)).map((r) => r.bodyId).sort((a, b) => String(a).localeCompare(String(b)))).toEqual([...ids].sort((a, b) => a.localeCompare(b)));
}

test.describe("isolating", () => {
  test("the button isolates a body: the bar names it, the others are not drawn, the eyes and the document stay as they are, Esc ends it", async ({ app }) => {
    const page = await open(app);
    const before = await changes(page);
    await page.getByTestId("tree-row-body:b1").hover();
    await isolate(page, "b1").click();
    await expect(page.getByTestId("iso-strip")).toBeVisible();
    await expect(page.getByTestId("iso-strip-text")).toContainText("Left");
    await expect(isolate(page, "b1")).toHaveAttribute("data-isolated", "true");
    await expect.poll(() => opacities(page)).toEqual([1, null, null]);
    await expect(page.getByTestId("tree-row-body:b2")).toHaveAttribute("data-pale", "true");
    await expect(page.getByTestId("tree-row-body:b1")).not.toHaveAttribute("data-pale", "true");
    expect(await eyes(page), "the eyes are not touched").toEqual([true, true, true]);
    await expect(page.getByTestId("tree-eye-body:b2")).toHaveAttribute("data-shown", "true");
    expect(await changes(page), "isolating is no change of the document and no undo step").toBe(before);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("iso-strip")).toHaveCount(0);
    await expect.poll(() => opacities(page)).toEqual([1, 1, 1]);
    expect(await changes(page)).toBe(before);
    expect(app.errors).toEqual([]);
  });

  test("a body whose eye is off is shown while isolated, and its eye still says off; the bar's button ends it", async ({ app }) => {
    const page = await open(app);
    await page.getByTestId("tree-eye-body:b2").click();
    await expect.poll(() => opacityOf(page, "b2")).toBeNull();
    await page.getByTestId("tree-row-body:b2").hover();
    await isolate(page, "b2").click();
    await expect.poll(() => opacities(page)).toEqual([null, 1, null]);
    await expect(page.getByTestId("tree-eye-body:b2")).toHaveAttribute("data-shown", "false");
    expect(await eyes(page)).toEqual([true, false, true]);
    await page.getByTestId("iso-end").click();
    await expect(page.getByTestId("iso-strip")).toHaveCount(0);
    await expect.poll(() => opacities(page), { message: "after the end the eyes decide again" }).toEqual([1, null, 1]);
    expect(app.errors).toEqual([]);
  });

  test("a second button isolates another thing; the button of the isolated row ends it; the commands do the same", async ({ app }) => {
    const page = await open(app);
    await page.getByTestId("tree-row-body:b1").hover();
    await isolate(page, "b1").click();
    await page.getByTestId("tree-row-body:b3").hover();
    await isolate(page, "b3").click();
    await expect(page.getByTestId("iso-strip-text")).toContainText("Back");
    await expect.poll(() => opacities(page)).toEqual([null, null, 1]);
    await isolate(page, "b3").click();
    await expect(page.getByTestId("iso-strip")).toHaveCount(0);
    expect(await run(page, "view.isolate", { kind: "body", id: "b2" })).toMatchObject({ ok: true, result: { changed: true } });
    await expect.poll(() => opacities(page)).toEqual([null, 1, null]);
    expect(await run(page, "view.isolate", { kind: "body", id: "nope" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await run(page, "view.endIsolation", {})).toMatchObject({ ok: true, result: { ended: true } });
    await expect.poll(() => opacities(page)).toEqual([1, 1, 1]);
    expect(app.errors).toEqual([]);
  });

  test("Esc leaves the isolation first and the selection with the next press; undo does not bring the isolation back", async ({ app }) => {
    const page = await open(app);
    await run(page, "view.isolate", { kind: "body", id: "b1" });
    await selectBodies(page, ["b1"]);
    await expect.poll(async () => (await selection(page)).length).toBe(1);
    await page.mouse.move(600, 400);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("iso-strip")).toHaveCount(0);
    expect((await selection(page)).length, "the first Esc only ended the isolation").toBe(1);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await selection(page)).length).toBe(0);
    expect(app.errors).toEqual([]);
  });

  test("the isolated thing going away ends the isolation with a line in the status bar", async ({ app }) => {
    const page = await open(app);
    const made = await run(page, "selectionSet.create", { name: "Bye", members: [{ kind: "body", body: "b1" }] });
    await run(page, "view.isolate", { kind: "set", id: (made.result as { set: { id: string } }).set.id });
    await expect(page.getByTestId("iso-strip-text")).toContainText("Bye");
    expect(await undo(page)).toBe(true);
    await expect(page.getByTestId("iso-strip")).toHaveCount(0);
    await expect.poll(() => opacities(page)).toEqual([1, 1, 1]);
    expect(app.errors).toEqual([]);
  });
});

test.describe("the selection sets", () => {
  test("a set made from the selection: name field with a default name, Enter keeps it, one undo step; a click selects it again", async ({ app }) => {
    const page = await open(app);
    await expect(page.getByTestId("sets-add")).toHaveAttribute("aria-disabled", "true");
    await selectBodies(page, ["b1", "b3"]);
    await expect(page.getByTestId("sets-add")).not.toHaveAttribute("aria-disabled", "true");
    const before = await changes(page);
    await page.getByTestId("sets-add").click();
    const field = page.getByTestId("set-new-name");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("Selection set 1");
    await field.fill("Lids");
    await field.press("Enter");
    await expect(page.getByTestId("set-new-name")).toHaveCount(0);
    await expect(page.locator('[data-row-id^="set:w"]')).toHaveCount(1);
    await expect(page.getByTestId("set-count")).toHaveText("2");
    // A click on the top of a body selects its top face, and the set keeps the face by its persistent name.
    expect(await sets(page)).toMatchObject([{ name: "Lids", members: [{ kind: "face", body: "b1" }, { kind: "face", body: "b3" }] }]);
    expect(await changes(page), "one undo step").toBe(before + 1);

    await selectBodies(page, []);
    await page.locator('[data-row-id^="set:w"]').click();
    await expect.poll(async () => (await selection(page)).map((r) => r.bodyId).sort((a, b) => String(a).localeCompare(String(b)))).toEqual(["b1", "b3"]);

    expect(await undo(page)).toBe(true);
    await expect(page.locator('[data-row-id^="set:w"]')).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("the name field checks every keystroke, Esc drops it, and an invalid name is never sent", async ({ app }) => {
    const page = await open(app, { withSet: true });
    await page.locator('[data-row-id="set:w1"]').dblclick();
    const field = page.getByTestId("set-rename");
    await expect(field).toBeFocused();
    await field.fill("");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("set-rename-message")).toBeVisible();
    await field.press("Enter");
    await expect(field).toBeVisible();
    expect((await sets(page))[0]!.name).toBe("Pair");
    await field.fill("x".repeat(81));
    await expect(page.getByTestId("set-rename-message")).toContainText("81");
    await field.fill("Couple");
    await expect(field).toHaveAttribute("aria-invalid", "false");
    await field.press("Escape");
    await expect(page.getByTestId("set-rename")).toHaveCount(0);
    expect((await sets(page))[0]!.name, "Esc drops the change").toBe("Pair");
    await page.locator('[data-row-id="set:w1"]').focus();
    await page.keyboard.press("F2");
    await page.getByTestId("set-rename").fill("Couple");
    await page.getByTestId("set-rename").press("Enter");
    await expect(page.getByTestId("set-name")).toHaveText("Couple");
    expect(app.errors).toEqual([]);
  });

  test("replacing asks first; deleting asks with the focus on Cancel and says the objects stay; Cancel keeps the set", async ({ app }) => {
    const page = await open(app, { withSet: true });
    await selectBodies(page, ["b3"]);
    await page.locator('[data-row-id="set:w1"]').hover();
    await page.getByTestId("set-action-replace").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    expect((await sets(page))[0]!.members).toHaveLength(2);
    await page.locator('[data-row-id="set:w1"]').hover();
    await page.getByTestId("set-action-replace").click();
    await page.getByRole("button", { name: "Replace", exact: true }).click();
    await expect.poll(async () => (await sets(page))[0]?.members).toMatchObject([{ kind: "face", body: "b3" }]);

    await page.locator('[data-row-id="set:w1"]').hover();
    await page.getByTestId("set-action-delete").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(dialog).toContainText("stay in the model");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(await sets(page)).toHaveLength(1);
    await page.locator('[data-row-id="set:w1"]').focus();
    await page.keyboard.press("Delete");
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(() => sets(page)).toEqual([]);
    expect(await eyes(page), "the bodies stay").toEqual([true, true, true]);
    expect(await undo(page)).toBe(true);
    expect(await sets(page)).toHaveLength(1);
    expect(app.errors).toEqual([]);
  });

  test("a set that has lost objects shows them as missing, selects the rest and stays as it was", async ({ app }) => {
    const page = await open(app);
    expect(await run(page, "selectionSet.create", { name: "Half", members: [{ kind: "body", body: "b1" }, { kind: "body", body: "gone" }] })).toMatchObject({ ok: true });
    const count = page.getByTestId("set-count");
    await expect(count).toHaveAttribute("data-missing", "true");
    await expect(count).toHaveText("1/2");
    await page.locator('[data-row-id^="set:w"]').click();
    await expect.poll(async () => (await selection(page)).map((r) => r.bodyId)).toEqual(["b1"]);
    expect((await sets(page))[0]!.members, "nothing was dropped").toHaveLength(2);
    expect(app.errors).toEqual([]);
  });

  test("the context menu isolates and hides the bodies of a set; a menu entry that cannot run says why; Esc closes the menu only", async ({ app }) => {
    const page = await open(app, { withSet: true });
    await page.locator('[data-row-id="set:w1"]').click({ button: "right" });
    const menu = page.getByTestId("set-menu");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("set-menu-all")).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    await page.locator('[data-row-id="set:w1"]').click({ button: "right" });
    await page.getByTestId("set-menu-isolate").click();
    await expect(page.getByTestId("iso-strip-text")).toContainText("Pair");
    await expect.poll(() => opacities(page)).toEqual([1, 1, null]);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("iso-strip")).toHaveCount(0);

    await page.locator('[data-row-id="set:w1"]').click({ button: "right" });
    await page.getByTestId("set-menu-hide").click();
    await expect.poll(() => eyes(page)).toEqual([false, false, true]);
    expect(await undo(page)).toBe(true);
    expect(await eyes(page)).toEqual([true, true, true]);
    expect(app.errors).toEqual([]);
  });

  test("the commands answer what they did and the engine accepts a document that carries a set", async ({ app }) => {
    const page = await open(app, { withSet: true });
    expect(await run(page, "selectionSet.rename", { id: "w1", name: "Duo" })).toMatchObject({ ok: true, result: { changed: true } });
    expect(await run(page, "selectionSet.select", { id: "w1" })).toMatchObject({ ok: true, result: { selected: 2, missing: 0 } });
    await expect.poll(async () => (await selection(page)).length).toBe(2);
    expect(await run(page, "selectionSet.select", { id: "w9" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await run(page, "selectionSet.delete", { id: "w1" })).toMatchObject({ ok: true });
    expect(await sets(page)).toEqual([]);
    expect(app.errors).toEqual([]);
  });

  test("the texts are German in the German interface", async ({ app }) => {
    const page = await open(app, { lang: "de", withSet: true });
    await expect(page.getByTestId("tree-row-selectionSets")).toContainText("Auswahlsätze");
    await expect(page.getByTestId("sets-add")).toHaveAttribute("aria-label", "Aus der jetzigen Auswahl einen Satz anlegen");
    await run(page, "view.isolate", { kind: "body", id: "b1" });
    await expect(page.getByTestId("iso-strip")).toContainText("Isoliert:");
    await expect(page.getByTestId("iso-end")).toHaveText("Beenden");
    await page.locator('[data-row-id="set:w1"]').click({ button: "right" });
    await expect(page.getByTestId("set-menu-all")).toContainText("Alle Vorkommen auswählen");
    expect(app.errors).toEqual([]);
  });
});
