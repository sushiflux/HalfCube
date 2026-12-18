// The help cards of the tools that stand only in the menu under a group's name, and the card of the button "3D drucken":
//   - the card stands beside the menu at the entry's height and covers no entry (in the smallest window it covers as few as possible, never the hovered one, and has no arrow); the menu stays open and works with the mouse and the keyboard;
//   - Esc closes the menu in one press (the card never takes an extra Esc);
//   - the card's link opens the manual at the tool's section (inside the panel, the cross references of the page work);
//   - nothing in the layout moves.
import type { Page } from "@playwright/test";
import { sizeWindow } from "../support/electron-app.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { makeSketchWithRectangle, openMain } from "../support/files.ts";
import { stepShot } from "../support/hand-build.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import "../support/manual-folder.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";

const card = (page: Page) => page.getByTestId("tool-help-card");

async function centreOf(page: Page, testId: string): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId(testId).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The card and the menu do not overlap (the card stands beside the menu). */
async function expectBesideMenu(page: Page, menuId: string): Promise<void> {
  const c = (await card(page).boundingBox())!;
  const m = (await page.getByTestId(menuId).boundingBox())!;
  const apart = c.x >= m.x + m.width || c.x + c.width <= m.x;
  expect(apart, `card ${JSON.stringify(c)} beside menu ${JSON.stringify(m)}`).toBe(true);
}

for (const [width, height] of [[1440, 900], [960, 640]] as const) {
  test.describe(`a card at a menu entry (${width} x ${height})`, () => {
    /** The main window at this size (the program's own window: Playwright's viewport option does not reach it). */
    const open = async (app: AppUnderTest): Promise<void> => {
      await openMain(app, "en");
      const inner = await sizeWindow(app.electron, app.page, width, height);
      expect(inner).toBeLessThanOrEqual(width);
      expect(inner).toBeGreaterThan(width - 40);
    };
    /** The card and the menu lie inside the window. */
    const expectInWindow = async (page: Page, ...ids: string[]): Promise<void> => {
      const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
      for (const id of ids) {
        const b = (await page.getByTestId(id).boundingBox())!;
        expect(b.x, id).toBeGreaterThanOrEqual(0);
        expect(b.y, id).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, id).toBeLessThanOrEqual(size.width);
        expect(b.y + b.height, id).toBeLessThanOrEqual(size.height);
      }
    };

    test("body tab: hovering an entry shows the card beside the menu, the menu stays open, nothing moves, one Esc closes both", async ({ app }) => {
      const { page } = app;
      await open(app);
      const targets: Targets = { titlebar: page.getByTestId("titlebar"), toolRow: page.getByTestId("tool-row"), sketch: page.getByTestId("tool-sketch") };
      await page.getByTestId("toolgroup-create-menu").click();
      const menu = page.getByTestId("toolgroup-create-list");
      await expect(menu).toBeVisible();
      const before = await snapshot(page, targets);

      const at = await centreOf(page, "toolmenu-box");
      await page.mouse.move(at.x, at.y);
      await expect(card(page)).toBeVisible({ timeout: 5_000 });
      await expect(card(page)).toHaveAttribute("data-tool", "body:box");
      await expect(card(page).getByTestId("tool-help-text")).not.toHaveText("");
      await expect(card(page).getByTestId("tool-help-more")).toBeVisible();
      // No clip exists for this tool: the card stays at the text and the link.
      await page.waitForTimeout(2_000);
      await expect(card(page).getByTestId("tool-help-clip-area")).toHaveCount(0);
      await expectBesideMenu(page, "toolgroup-create-list");
      await expectInWindow(page, "tool-help-card", "toolgroup-create-list");
      await stepShot(page, width, "menu-card-body");
      await expect(menu).toBeVisible();
      expectNothingMoved(before, await snapshot(page, targets), "the card at a menu entry");

      // One Esc: the menu closes and the card goes with it.
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(card(page)).toHaveCount(0);
    });

    test("keyboard: the arrow keys move through the menu and show the cards, Enter still takes an entry, one Esc closes", async ({ app }) => {
      const { page } = app;
      await open(app);
      await page.getByTestId("toolgroup-create-menu").focus();
      await page.keyboard.press("Enter");
      const menu = page.getByTestId("toolgroup-create-list");
      await expect(menu).toBeVisible();
      // A tool that cannot be used yet (Sweep, Loft: there is no area) says why in its entry and has no card; the first one that can be used is the box.
      for (let i = 0; i < 10 && !(await page.getByTestId("toolmenu-box").evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("toolmenu-box")).toBeFocused();
      await expect(card(page)).toBeVisible({ timeout: 5_000 });
      await expect(card(page)).toHaveAttribute("data-tool", "body:box");
      await expectBesideMenu(page, "toolgroup-create-list");
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(card(page)).toHaveCount(0);
      // The focus is back on the name of the group.
      await expect(page.getByTestId("toolgroup-create-menu")).toBeFocused();
    });

    test("sketch tab: an entry of the sketch menus has its card, and its link opens the manual at the section", async ({ app }) => {
      const { page } = app;
      await open(app);
      await openSketchOnPlane(page, "xy");
      await page.getByTestId("toolgroup-create-menu").click();
      const at = await centreOf(page, "toolmenu-circle2p");
      await page.mouse.move(at.x, at.y);
      await expect(card(page)).toHaveAttribute("data-tool", "sketch:circle2p", { timeout: 5_000 });
      // The menu of the sketch tools has three columns in the smallest window and leaves no room around it: the card then covers the fewest entries it can, never the hovered
      // one, and has no arrow (help/card-place.ts), so it can never point at another tool. Where there is room it clears the menu and its arrow is on the entry.
      if (width >= 1440) {
        await expectBesideMenu(page, "toolgroup-create-list");
        await expect(card(page)).not.toHaveAttribute("data-side", "free");
      } else {
        const c = (await card(page).boundingBox())!;
        const entry = (await page.getByTestId("toolmenu-circle2p").boundingBox())!;
        const apart = c.x >= entry.x + entry.width || c.x + c.width <= entry.x || c.y >= entry.y + entry.height || c.y + c.height <= entry.y;
        expect(apart, "the card leaves the hovered entry free").toBe(true);
        await expect(card(page)).toHaveAttribute("data-side", "free");
      }
      await stepShot(page, width, "menu-card-sketch");
      await expectInWindow(page, "tool-help-card", "toolgroup-create-list");
      // The pointer crosses to the card and takes its link: the menu closes (a press outside) and the panel opens at the section "Circles".
      const more = card(page).getByTestId("tool-help-more");
      const target = (await more.boundingBox())!;
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
      await more.click();
      await expect(page.getByTestId("help-panel")).toBeVisible();
      await expect.poll(async () => {
        const handle = await page.getByTestId("help-frame").elementHandle();
        const frame = await handle?.contentFrame();
        return frame ? frame.evaluate(() => location.hash) : "";
      }).toBe("#s-4-17");
    });

    test("a cross reference inside the manual panel jumps to its section", async ({ app }) => {
      const { page } = app;
      await open(app);
      await page.keyboard.press("F1");
      await expect(page.getByTestId("help-panel")).toBeVisible();
      const handle = await page.getByTestId("help-frame").elementHandle();
      const frame = (await handle?.contentFrame())!;
      // The whole page first: it is over a megabyte long, and the section the first link points at stands near its end.
      await frame.waitForLoadState("load");
      await expect.poll(() => frame.evaluate(() => document.readyState === "complete" && document.querySelector("#content a.xref") !== null)).toBe(true);
      const result = await frame.evaluate(() => {
        const link = document.querySelector<HTMLAnchorElement>("#content a.xref")!;
        const id = link.getAttribute("href")!.slice(1);
        link.click();
        return { id, hash: location.hash.slice(1), exists: document.getElementById(id) !== null };
      });
      expect(result.exists).toBe(true);
      expect(result.hash).toBe(result.id);
    });
  });
}

test.describe("the button 3D drucken", () => {
  test("shows its card while it can be used, and keeps its tooltip while it cannot", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const button = page.getByTestId("print-button");
    const at = (await button.boundingBox())!;
    // With no body the button is disabled: no card, the tooltip says why.
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.waitForTimeout(1_200);
    await expect(card(page)).toHaveCount(0);
    await makeSketchWithRectangle(page);
    await page.getByTestId("tool-extrude").click();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
    await expect(button).toBeEnabled();
    await page.mouse.move(0, 300);
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await expect(card(page)).toHaveAttribute("data-tool", "body:print", { timeout: 5_000 });
  });
});
