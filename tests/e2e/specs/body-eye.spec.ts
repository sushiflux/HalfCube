// The eye of a body in the browser tree (roadmap 3.7), in the real program: a click or the V key hides the body (not drawn, not pickable, dropped
// from the selection), one undo step, redo, the other bodies and the see-through value stay as they are, the state is saved in the file and
// comes back with Open, the texts are German in the German interface, and a hidden body stays in the model (the list of the export dialog still
// names it, marked).
import type { Page } from "@playwright/test";
import { boxOn, documentWith, look, openScene, type V3 } from "../support/inspect.ts";
import { expect, test } from "../support/files.ts";

type P = { x: number; y: number };
interface Hooks {
  __halfcube: {
    viewport: {
      getBodyOpacity(id: string): number | null;
      worldToClient(p: number[]): P | null;
      pick(x: number, y: number): { ref: { kind: string; bodyId?: string } } | null;
      getSelection(): { kind: string; bodyId?: string }[];
      whenIdle(): Promise<void>;
    };
    model: {
      document: { getSnapshot(): { components: { bodies: { id: string; visible: boolean; transparency?: number }[] }[] }; changeCount: number; undo(): boolean; redo(): boolean };
      commands: { run(id: string, params: Record<string, unknown>): Promise<{ ok: boolean; error?: { code: string } }> };
    };
  };
}

const FRONT: V3 = [0.45, -0.75, 0.55];
/** Two separate boxes of 20 mm, side by side: b1 around x = -30, b2 around x = +30. */
const twoBoxes = () =>
  documentWith(
    [boxOn("f1", "Left", [-30, 0], [20, 20, 20], { body: "b1" }), boxOn("f2", "Right", [30, 0], [20, 20, 20], { body: "b2" })],
    [{ id: "b1", name: "Left", createdBy: "f1" }, { id: "b2", name: "Right", createdBy: "f2" }],
  );

const eyes = (page: Page): Promise<boolean[]> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().components.flatMap((c) => c.bodies.map((b) => b.visible)));
const changes = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.changeCount);
const opacityOf = (page: Page, id: string): Promise<number | null> => page.evaluate((i) => (window as unknown as Hooks).__halfcube.viewport.getBodyOpacity(i), id);
const run = (page: Page, id: string, params: Record<string, unknown>) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const undo = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const redo = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.redo());
const selection = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection());
const eye = (page: Page, id: string) => page.getByTestId(`tree-eye-body:${id}`);

/** What a click in the view at the top of the body finds (the id of the body, or null for nothing). */
async function pickTopOf(page: Page, x: number): Promise<string | null> {
  return page.evaluate(async (wx) => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    await v.whenIdle();
    const at = v.worldToClient([wx, 0, 20]);
    const hit = at ? v.pick(at.x, at.y) : null;
    return hit?.ref.bodyId ?? null;
  }, x);
}

async function open(app: Parameters<typeof openScene>[0], lang: "en" | "de" = "en"): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), twoBoxes(), 2, { renderer: "auto", scale: 1, lang });
  await look(page, [0, 0, 10], FRONT, 220);
  return page;
}

test.describe("the eye of a body row", () => {
  test("every body row has an eye, on at first; a click hides the body: not drawn, not pickable, one undo step, and undo and redo bring it back and away", async ({ app }) => {
    const page = await open(app);
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "true");
    await expect(eye(page, "b2")).toHaveAttribute("data-shown", "true");
    expect(await opacityOf(page, "b1")).toBe(1);
    expect(await pickTopOf(page, -30)).toBe("b1");
    const before = await changes(page);

    await eye(page, "b1").click();
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "false");
    await expect(eye(page, "b1")).toHaveAttribute("aria-label", "Show Left");
    expect(await eyes(page)).toEqual([false, true]);
    await expect.poll(() => opacityOf(page, "b1"), { message: "the view no longer has the hidden body" }).toBeNull();
    expect(await opacityOf(page, "b2"), "the other body stays").toBe(1);
    expect(await pickTopOf(page, -30), "nothing to pick where the hidden body was").toBeNull();
    expect(await pickTopOf(page, 30)).toBe("b2");
    expect(await changes(page), "one change for one click").toBe(before + 1);

    expect(await undo(page)).toBe(true);
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "true");
    await expect.poll(() => opacityOf(page, "b1")).toBe(1);
    expect(await pickTopOf(page, -30)).toBe("b1");
    expect(await redo(page)).toBe(true);
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "false");
    await expect.poll(() => opacityOf(page, "b1")).toBeNull();

    await eye(page, "b1").click();
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "true");
    await expect.poll(() => opacityOf(page, "b1")).toBe(1);
    expect(app.errors).toEqual([]);
  });

  test("the V key switches the eye of the selected row; a hidden body that was selected is no longer selected", async ({ app }) => {
    const page = await open(app);
    // Select the body in the view (a click on its top), then the row in the tree: the tree row takes the V key, the view keeps its selection until the body is hidden.
    const at = await page.evaluate(async () => {
      const v = (window as unknown as Hooks).__halfcube.viewport;
      await v.whenIdle();
      return v.worldToClient([-30, 0, 20]);
    });
    expect(at).not.toBeNull();
    await page.mouse.click(at!.x, at!.y);
    await expect.poll(async () => (await selection(page)).map((r) => r.bodyId)).toEqual(["b1"]);
    await page.getByTestId("tree-row-body:b1").click();
    await expect.poll(async () => (await selection(page)).map((r) => r.bodyId)).toEqual(["b1"]);
    await page.keyboard.press("v");
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "false");
    await expect.poll(async () => (await selection(page)).length, { message: "a body that is not in the view cannot stay selected" }).toBe(0);
    await page.getByTestId("tree-row-body:b1").click();
    await page.keyboard.press("v");
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "true");
    await expect.poll(() => opacityOf(page, "b1")).toBe(1);
    expect(app.errors).toEqual([]);
  });

  test("the see-through value stays with a hidden body and is there again when it is shown", async ({ app }) => {
    const page = await open(app);
    expect((await run(page, "body.setTransparency", { value: 50, bodies: ["b1"] })).ok).toBe(true);
    await expect.poll(() => opacityOf(page, "b1")).toBeCloseTo(0.5, 6);
    await eye(page, "b1").click();
    await expect.poll(() => opacityOf(page, "b1")).toBeNull();
    // The value can be changed while the body is hidden; the sign in the tree still names it.
    await expect(page.getByTestId("tree-transparency-body:b1")).toHaveText("50 %");
    await eye(page, "b1").click();
    await expect.poll(() => opacityOf(page, "b1")).toBeCloseTo(0.5, 6);
    expect(app.errors).toEqual([]);
  });

  test("the command answers what it did, refuses an unknown body, and hides a whole component", async ({ app }) => {
    const page = await open(app);
    expect(await run(page, "body.setVisible", { visible: false, bodies: ["b2"] })).toMatchObject({ ok: true, result: { changed: true, bodies: ["b2"], visible: false } });
    expect(await run(page, "body.setVisible", { visible: false, bodies: ["b2"] })).toMatchObject({ ok: true, result: { changed: false } });
    expect(await run(page, "body.setVisible", { visible: false, bodies: ["nope"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await run(page, "body.setVisible", { visible: false, components: ["root"] })).toMatchObject({ ok: true, result: { bodies: ["b1", "b2"] } });
    await expect.poll(async () => [await opacityOf(page, "b1"), await opacityOf(page, "b2")]).toEqual([null, null]);
    expect(await run(page, "body.setVisible", { visible: true, components: ["root"] })).toMatchObject({ ok: true });
    await expect.poll(async () => [await opacityOf(page, "b1"), await opacityOf(page, "b2")]).toEqual([1, 1]);
    expect(app.errors).toEqual([]);
  });

  test("a hidden body is still in the model: the export dialog lists it, marked, and offers it like every other body", async ({ app }) => {
    const page = await open(app);
    await eye(page, "b1").click();
    await expect.poll(() => opacityOf(page, "b1")).toBeNull();
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-export").click();
    const dialog = page.getByTestId("export-dialog");
    // The row carries the name and the mark (hidden only on the hidden body), and its box is there like for every other body.
    const row = dialog.locator("label", { has: page.getByTestId("export-body-b1") });
    await expect(row).toContainText("Left");
    await expect(row).toContainText("hidden");
    await expect(dialog.locator("label", { has: page.getByTestId("export-body-b2") })).not.toContainText("hidden");
    await expect(dialog.getByText("hidden", { exact: true })).toHaveCount(1);
    expect(app.errors).toEqual([]);
  });
});

test.describe("in the file", () => {
  test("the eye is saved with the document: Save, New and Open bring it back in the tree and in the view", async ({ app, files }) => {
    const page = await open(app);
    await eye(page, "b1").click();
    await expect.poll(() => opacityOf(page, "b1")).toBeNull();
    const target = files.path("eye.hcube");
    await files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText("eye.hcube");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");

    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-new").click();
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    expect(await eyes(page)).toEqual([]);
    await files.answerOpen(target);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("eye.hcube");
    await expect.poll(() => eyes(page)).toEqual([false, true]);
    await expect(eye(page, "b1")).toHaveAttribute("data-shown", "false");
    await expect(eye(page, "b2")).toHaveAttribute("data-shown", "true");
    await expect.poll(async () => [await opacityOf(page, "b1"), await opacityOf(page, "b2")]).toEqual([null, 1]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect(app.errors).toEqual([]);
  });
});

test("the texts of the eye are German in the German interface", async ({ app }) => {
  const page = await open(app, "de");
  await expect(eye(page, "b1")).toHaveAttribute("aria-label", "Left ausblenden");
  await eye(page, "b1").click();
  await expect(eye(page, "b1")).toHaveAttribute("aria-label", "Left einblenden");
  expect(app.errors).toEqual([]);
});
