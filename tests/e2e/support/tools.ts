// Starting a tool of the body tab's row the way the user does, at any window width and in every language. Where the row is too narrow for all buttons, some
// of them move into the menu under the name of their group (app/src/screens/main/toolbar-fit.ts); which ones depends on the width and on the words of the
// language, so a spec never takes for granted that a tool has a button. The tools of the sketch tab are not moved and need none of this.
import type { Locator, Page } from "@playwright/test";
import type { ToolbarGroupId } from "../../../app/src/screens/main/toolbar-types.ts";
import { expect } from "./fixtures.ts";

/** What a user points at for a tool: its button while its group shows one, otherwise its entry in the group's menu, which this opens. */
export async function toolControl(page: Page, group: ToolbarGroupId, id: string): Promise<Locator> {
  const button = page.getByTestId(`tool-${id}`);
  const menu = page.getByTestId(`toolgroup-${group}-menu`);
  await expect(button.or(menu).first()).toBeVisible();
  // The row fits itself to a new window width in the frame that has the width: two frames later it stands.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  if ((await button.count()) > 0) return button;
  await menu.click();
  return page.getByTestId(`toolmenu-${id}`);
}

/** Starts a tool: the click on its button or on its menu entry. */
export async function openTool(page: Page, group: ToolbarGroupId, id: string): Promise<void> {
  await (await toolControl(page, group, id)).click();
}
