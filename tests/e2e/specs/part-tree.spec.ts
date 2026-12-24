// Parts that are put in several times, outside the 3D view, in the real program: one row for equal parts in the browser tree, its rows, eyes and keys, the menu,
// copy and paste, the badge over the view, and the question before parts are moved that are built together.
import type { Page } from "@playwright/test";
import { join } from "node:path";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { OpenInspect } from "../support/inspect.ts";
import { openParts as open } from "../support/parts.ts";
import { expect, test } from "../support/files.ts";

const SHOTS = process.env.HALFCUBE_PART_SHOTS;
interface Hooks {
  __halfcube: {
    prepareMove(component: string): Promise<{ occurrence: string; component: string } | null>;
    moveAnswer?: unknown;
    model: { document: { getSnapshot(): HalfCubeDocument; undo(): boolean; activeComponent: string; activePlace: string }; commands: { run(id: string, params: object): Promise<{ ok: boolean }> } };
  };
}

const GROUP = "places:h1";
const row = (page: Page, id: string) => page.getByTestId(`tree-row-${id}`);
const eye = (page: Page, id: string) => page.getByTestId(`tree-eye-${id}`);
const doc = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const places = async (page: Page) => (await doc(page)).occurrences!.filter((o) => o.component === "h1").length;
const undo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const menu = async (page: Page, id: string, action?: string) => {
  await row(page, id).click({ button: "right" });
  await expect(page.getByTestId("component-menu-rename")).toBeVisible();
  if (action) await page.getByTestId(`component-menu-${action}`).click();
};

test("equal parts are one row that opens with the keys; its eye is half while some are hidden and shows all again", async ({ app }) => {
  const page = await open(app);
  await expect(row(page, GROUP)).toContainText("Halter×3");
  await expect(row(page, "component:h1@i1")).toHaveCount(0);
  await row(page, GROUP).click();
  await page.keyboard.press("ArrowRight");
  for (const n of [1, 2, 3]) await expect(row(page, `component:h1@i${n}`)).toContainText(`Halter:${n}`);
  await eye(page, "component:h1@i2").click();
  await expect(eye(page, GROUP)).toHaveAttribute("data-shown", "mixed");
  await eye(page, GROUP).click();
  await expect(eye(page, GROUP)).toHaveAttribute("data-shown", "true");
  expect((await doc(page)).occurrences!.some((o) => o.hidden)).toBe(false);
  // The rows that are open stay open after a reload.
  await page.reload();
  await expect(row(page, "component:h1@i3")).toBeVisible({ timeout: 60_000 });
});

test("a place is activated on its own row: the band and the badge say what a change reaches, and the document does not change", async ({ app }) => {
  const page = await open(app);
  const before = JSON.stringify(await doc(page));
  await row(page, GROUP).dblclick();
  await row(page, "component:h1@i2").dblclick();
  await expect(page.getByTestId("context-also")).toHaveText("Änderungen gelten auch für 2 weitere");
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.activePlace)).toBe("i2");
  await expect(row(page, "body:b1@i2")).toBeVisible();
  expect(JSON.stringify(await doc(page))).toBe(before);
  await page.getByTestId("context-to-assembly").click();
  await expect(page.getByTestId("context-also")).toHaveCount(0);
});

test("Ctrl+C and Ctrl+V on a row put the same part in again, with one undo step; the folded row says which one it is", async ({ app }) => {
  const page = await open(app);
  await row(page, GROUP).click();
  await page.keyboard.press("Control+c");
  await expect(page.getByTestId("status-bar")).toContainText("„Halter“ kopiert");
  await page.keyboard.press("Control+v");
  await expect(row(page, GROUP)).toContainText("Halter×4");
  await expect(page.getByTestId("clipboard-notice")).toHaveText("Halter:4 · Änderungen gelten für alle 4");
  await expect(page.getByTestId("tree-chosen-number")).toHaveText("Nr. 4");
  await expect(row(page, GROUP)).toBeFocused();
  expect((await doc(page)).timeline).toHaveLength(3);
  await undo(page);
  await expect(row(page, GROUP)).toContainText("Halter×3");
  // Over the view the pointer says where.
  const area = (await page.locator("[data-view-area]").boundingBox())!;
  await page.mouse.click(area.x + area.width * 0.3, area.y + area.height * 0.75);
  await page.keyboard.press("Control+v");
  await expect(row(page, GROUP)).toContainText("Halter×4");
});

test("the menu holds, names, makes independent and deletes one place; the last one asks for the whole part", async ({ app }) => {
  const page = await open(app);
  await row(page, GROUP).dblclick();
  await menu(page, "component:h1@i1", "hold");
  await expect(row(page, "component:h1@i1").getByTestId("tree-held-mark")).toBeVisible();
  await row(page, "component:h1@i1").click();
  await page.keyboard.press("F2");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Links");
  await page.keyboard.press("Enter");
  await expect(row(page, "component:h1@i1")).toContainText("Links");
  await menu(page, "component:h1@i3", "makeIndependent");
  await expect(row(page, GROUP)).toContainText("Halter×2");
  await expect(row(page, "component:h1@i3")).toHaveCount(0);
  expect((await doc(page)).components.map((c) => c.name)).toContain("Halter Kopie");
  await menu(page, "component:h1@i2", "delete");
  await expect(row(page, GROUP)).toHaveCount(0);
  expect(await places(page)).toBe(1);
  await row(page, "component:h1").click();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("delete-component-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await places(page)).toBe(1);
});

test("an independent copy has its own steps, and a part tied to another one says why it cannot be copied", async ({ app }) => {
  const page = await open(app);
  await menu(page, GROUP, "copyIndependent");
  await expect(page.getByTestId("clipboard-notice")).toContainText("Halter Kopie · Eigene Kopie");
  expect((await doc(page)).timeline).toHaveLength(4);
  await menu(page, "component:h3", "copyIndependent");
  await expect(page.getByTestId("clipboard-notice")).toContainText("„Stift“ ist über „Zapfen“ mit anderen Teilen zusammen gebaut");
});

test("before parts are moved that are built together the program asks, and after a yes they are one part", async ({ app }) => {
  const page = await open(app);
  const ask = () =>
    page.evaluate(() => {
      const hooks = (window as unknown as Hooks).__halfcube;
      hooks.moveAnswer = undefined;
      void hooks.prepareMove("h3").then((answer) => (hooks.moveAnswer = answer));
    });
  const answer = () => page.evaluate(() => (window as unknown as Hooks).__halfcube.moveAnswer);
  await ask();
  const dialog = page.getByTestId("move-together-dialog");
  await expect(dialog).toContainText("„Hakenleiste“ und „Stift“ sind zusammen gebaut");
  await expect(page.getByTestId("move-together-steps")).toHaveText("Zapfen verbindet sich mit „Hakenleiste“");
  await page.keyboard.press("Escape");
  await expect.poll(answer).toBeNull();
  expect((await doc(page)).components).toHaveLength(4);
  await ask();
  await page.getByRole("button", { name: "Zusammen bewegen", exact: true }).click();
  await expect.poll(answer).toMatchObject({ occurrence: expect.any(String) });
  const now = await doc(page);
  expect(now.components.filter((c) => c.name === "Hakenleiste und Stift")).toHaveLength(1);
  expect(now.occurrences).toHaveLength(4);
});

test("the rows, the menu, the badge and the question fit at 960 pixels, light and dark", async ({ app }) => {
  const looks: [string, OpenInspect][] = [
    ["de-light", { lang: "de", size: { width: 1280, height: 800 } }],
    ["de-dark", { lang: "de", mode: "dark", size: { width: 1280, height: 800 } }],
    ["ru-960", { lang: "ru", size: { width: 960, height: 640 } }],
    ["fr-960-dark", { lang: "fr", mode: "dark", size: { width: 960, height: 640 } }],
  ];
  for (const [name, look] of looks) {
    const page = await open(app, look);
    const shot = async (what: string) => {
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${what}.png`) });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    };
    const run = (id: string, params: object) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
    await run("occurrence.setFixed", { occurrence: "i1", fixed: true });
    await row(page, GROUP).click();
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Control+v");
    await expect(page.getByTestId("tree-chosen-number")).toBeVisible();
    await shot("folded");
    await run("occurrence.setVisible", { occurrences: ["i2"], visible: false });
    await page.keyboard.press("ArrowRight");
    await row(page, "component:h1@i3").dblclick();
    await expect(page.getByTestId("context-bar")).toContainText("3");
    await shot("open");
    await menu(page, "component:h1@i1");
    await shot("menu");
    await page.keyboard.press("Escape");
    await page.evaluate(() => void (window as unknown as Hooks).__halfcube.prepareMove("h3"));
    await expect(page.getByTestId("move-together-dialog")).toBeVisible();
    // Drawn without its way in.
    await page.waitForTimeout(400);
    await shot("question");
    await page.keyboard.press("Escape");
  }
});
