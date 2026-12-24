// The change between the design and the animation workspace in the real program: the button at the start of the toolbar and its menu, what
// the animation workspace shows and what it keeps locked (toolbar, keys, browser tree, context menu, paste), that Esc never leaves it, that
// a new document starts in the design workspace, and that the row stays one line in the narrowest window in every language.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../support/fixtures.ts";
import { boxOn, documentWith, look, openScene, type V3 } from "../support/inspect.ts";
import { client } from "../support/connected-cabinet.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

const SHOTS = process.env.HALFCUBE_ANIMATION_SHOTS;
const LOCKED = "Geht in der Konstruktion";

interface Hooks {
  __halfcube: {
    model: { getModelView(): { revision: number }; document: { getSnapshot(): unknown }; commands: { run(id: string, params: object): Promise<{ ok: boolean }> } };
    viewport: { getCameraPose(): unknown };
  };
}

const boxes = () =>
  documentWith(
    [boxOn("f1", "Sockel", [0, 0], [120, 80, 30], { body: "b1" }), boxOn("f2", "Deckel", [0, 0], [120, 80, 10], { body: "b2" })],
    [
      { id: "b1", name: "Sockel", createdBy: "f1" },
      { id: "b2", name: "Deckel", createdBy: "f2" },
    ],
  );

async function scene(page: Page, app: Parameters<typeof openScene>[0], o: { mode?: "light" | "dark"; width?: number; lang?: "de" | "en" } = {}): Promise<void> {
  await openScene(app, await page.context().newCDPSession(page), boxes(), 2, { lang: o.lang ?? "de", scale: 1, mode: o.mode ?? "light", size: { width: o.width ?? 1440, height: 900 } });
  await look(page, [0, 0, 20], [0.55, -1, 0.6] as V3, 600);
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const button = (page: Page) => page.getByTestId("workspace-button");
const workspaceOf = (page: Page) => button(page).getAttribute("data-workspace");
const documentOf = (page: Page) => page.evaluate(() => JSON.stringify((window as unknown as Hooks).__halfcube.model.document.getSnapshot()));
const camera = (page: Page) => page.evaluate(() => JSON.stringify((window as unknown as Hooks).__halfcube.viewport.getCameraPose()));
const message = (page: Page) => page.getByTestId("status-message");

async function choose(page: Page, id: "design" | "animation"): Promise<void> {
  await button(page).click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(button(page)).toHaveAttribute("data-workspace", id);
}

/** The workspace button's tooltip: drawn by CSS from the attribute of the box around it. */
async function expectTip(page: Page, text: string): Promise<void> {
  const box = button(page).locator("xpath=..");
  await button(page).hover();
  await expect(box).toHaveAttribute("data-tip", new RegExp(text));
  await expect.poll(() => box.evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
}
/** The help card of the button, whose title says which workspace this is. */
async function expectNameCard(page: Page): Promise<void> {
  const card = page.getByTestId("tool-help-card");
  await expect(card).toHaveAttribute("data-tool", "body:workspace", { timeout: 2_000 });
  await expect(card.locator("b")).toHaveText(/.+: .+/);
  await expect(card).toBeInViewport({ ratio: 1 });
}

/** Moves the keyboard focus onto the button with a key, the way a reader reaches it. */
async function focusByKey(page: Page): Promise<void> {
  await button(page).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(button(page)).toBeFocused();
}

const rowHeight = (page: Page) => page.getByTestId("tool-row").evaluate((el) => (el as HTMLElement).offsetHeight);

test.describe("the animation workspace", () => {
  for (const mode of ["light", "dark"] as const) {
    test(`the button, its menu and what the workspace shows (${mode})`, async ({ app }) => {
      test.setTimeout(180_000);
      const { page } = app;
      await scene(page, app, { mode });
      expect(await workspaceOf(page)).toBe("design");
      // The button is the first thing of the tool row.
      expect(await page.getByTestId("tool-row").evaluate((row) => row.firstElementChild!.querySelector("[data-testid='workspace-button']") !== null)).toBe(true);
      await expect(page.getByTestId("timeline")).toBeVisible();
      await shot(page, `${mode}-design`);

      await button(page).click();
      await expect(page.getByTestId("workspace-menu")).toBeVisible();
      await expect(page.getByTestId("workspace-design")).toHaveAttribute("aria-checked", "true");
      await shot(page, `${mode}-menu`);
      // Esc closes the menu and changes nothing.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("workspace-menu")).toHaveCount(0);
      expect(await workspaceOf(page)).toBe("design");

      await page.getByTestId("nav-explode").click();
      await expect(page.getByTestId("explode-panel")).toBeVisible();
      const before = { document: await documentOf(page), camera: await camera(page), button: (await button(page).boundingBox())! };
      await choose(page, "animation");
      await expect(page.getByTestId("explode-panel")).toHaveCount(0);
      await expect(page.getByTestId("animation-timeline")).toBeVisible();
      await expect(page.getByTestId("context-bar")).toHaveCount(0);
      await expect(page.getByTestId("animation-timeline-empty")).toHaveText("Klick ein Teil an und bewege es, oder nimm eine Vorlage.");
      await expect(page.getByTestId("timeline")).toBeHidden();
      await expect(page.getByTestId("tab-animation")).toHaveText("Bewegen");
      await expect(page.getByTestId("tab-body")).toHaveCount(0);
      await expect(page.getByTestId("tool-sketch")).toHaveCount(0);
      // The explosion button is gone and leaves no gap.
      await expect(page.getByTestId("nav-explode")).toHaveCount(0);
      // Nothing moved: the button keeps its size and place; the camera and the document are what they were.
      expect((await button(page).boundingBox())!).toEqual(before.button);
      expect(await camera(page)).toBe(before.camera);
      expect(await documentOf(page)).toBe(before.document);
      expect((await page.getByTestId("animation-timeline").boundingBox())!.height).toBe(214);
      await shot(page, `${mode}-animation`);

      await choose(page, "design");
      await expect(page.getByTestId("timeline")).toBeVisible();
      await expect(page.getByTestId("animation-timeline")).toHaveCount(0);
      await expect(page.getByTestId("tool-sketch")).toBeVisible();
      await expect(page.getByTestId("nav-explode")).toBeVisible();
    });
  }

  test("nothing changes the model there: keys, tree, context menu, paste and the units; Esc stays in the workspace", async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await scene(page, app);
    // A part copied in the design workspace can not be pasted in the other one.
    await page.getByTestId("tree-row-body:b1").click();
    await page.keyboard.press("Control+c");
    await choose(page, "animation");
    const before = await documentOf(page);

    for (const key of ["e", "s", "m", "f", "h", "q", "Delete", "F2", "v", "Control+v", " "]) {
      await page.keyboard.press(key);
      // The command search opens with S and is closed again.
      await page.keyboard.press("Escape");
    }
    await expect(page.getByTestId("feature-dialog")).toHaveCount(0);

    const row = page.getByTestId("tree-row-body:b1");
    await expect(row).toBeVisible();
    await row.click();
    await page.keyboard.press("Delete");
    await expect(message(page)).toContainText(LOCKED);
    await page.keyboard.press("F2");
    await expect(page.locator("[data-testid='browser-tree'] input")).toHaveCount(0);
    await row.dblclick();
    await expect(page.locator("[data-testid='browser-tree'] input")).toHaveCount(0);
    await row.click({ button: "right" });
    await expect(page.getByRole("menu")).toHaveCount(0);
    const eye = page.getByTestId("tree-eye-body:b1");
    await expect(eye).toHaveAttribute("aria-disabled", "true");
    await eye.click({ force: true });
    // Dragging a row moves nothing.
    const from = (await row.boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y - 60, { steps: 8 });
    await page.mouse.up();
    // A right click in the view opens nothing that could change the model.
    const on = await client(page, [0, -40, 20]);
    await page.mouse.click(on.x, on.y, { button: "right" });
    await expect(page.getByTestId("ring-menu")).toHaveCount(0);
    await page.keyboard.press("Control+v");
    await expect(message(page)).toContainText(LOCKED);
    expect(await documentOf(page)).toBe(before);

    // Esc: the selection is cleared, the workspace stays.
    await row.click();
    await expect(row).toHaveAttribute("aria-selected", "true");
    await page.mouse.move(on.x, on.y);
    for (let i = 0; i < 4; i++) await page.keyboard.press("Escape");
    expect(await workspaceOf(page)).toBe("animation");
  });

  test("the button is locked with a reason while a sketch is open or a command runs", async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await scene(page, app);
    await page.getByTestId("tool-extrude").click();
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    await expectTip(page, "Befehl");
    await button(page).click({ force: true });
    await expect(page.getByTestId("workspace-menu")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(button(page)).not.toHaveAttribute("aria-disabled", "true");

    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("sketch.create", { plane: "xy" }));
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    await button(page).click({ force: true });
    await expect(page.getByTestId("workspace-menu")).toHaveCount(0);
  });

  test("a new document starts in the design workspace", async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await scene(page, app);
    await choose(page, "animation");
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-new").click();
    // The stored document of the test counts as unsaved work.
    const discard = page.getByTestId("save-discard");
    if (await discard.isVisible().catch(() => false)) await discard.click();
    await expect(button(page)).toHaveAttribute("data-workspace", "design");
    await expect(page.getByTestId("timeline")).toBeVisible();
    await expect(page.getByTestId("tool-sketch")).toBeVisible();
  });

  test("with the help cards off the narrow button keeps its name in the tooltip", async ({ app }) => {
    const { page } = app;
    await app.open("?screen=main&lang=de", { "settings.helpCards": "off" });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await app.setWidth(NARROWEST_WIDTH);
    await expectTip(page, ".+: .+");
    await page.mouse.move(600, 400);
    await focusByKey(page);
    await expect.poll(() => button(page).locator("xpath=..").evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
    await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
  });

  for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
    test(`one row in the narrowest window, the button as its icon that says its name (${lang})`, async ({ app }) => {
      const { page } = app;
      await app.open(`?screen=main&lang=${lang}`);
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await app.setWidth(NARROWEST_WIDTH);
      await expect.poll(() => rowHeight(page)).toBe(64);
      const narrow = (await button(page).boundingBox())!;
      expect(narrow.width).toBeLessThan(70);
      // The name is read on hover and on keyboard focus (in the help card) and is the accessible name.
      await expect(button(page)).toHaveAccessibleName(/.+: .+/);
      await button(page).hover();
      await expectNameCard(page);
      await shot(page, `narrow-${lang}-design`);
      await page.mouse.move(600, 400);
      await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
      await focusByKey(page);
      await expectNameCard(page);
      await button(page).click();
      await expect(page.getByTestId("workspace-menu")).toBeInViewport({ ratio: 1 });
      await shot(page, `narrow-${lang}-menu`);
      await page.getByTestId("workspace-animation").click();
      await expect(button(page)).toHaveAttribute("data-workspace", "animation");
      await expect.poll(() => rowHeight(page)).toBe(64);
      expect((await button(page).boundingBox())!).toEqual(narrow);
      await shot(page, `narrow-${lang}-animation`);

      // Wide: the name is shown and the button is as wide for both workspaces.
      await app.setWidth(1440);
      const animation = (await button(page).boundingBox())!;
      expect(animation.width).toBeGreaterThan(100);
      await choose(page, "design");
      expect((await button(page).boundingBox())!).toEqual(animation);
      await expect.poll(() => rowHeight(page)).toBe(64);
      await shot(page, `wide-${lang}-design`);
    });
  }
});

