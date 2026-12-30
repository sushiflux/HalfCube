// A modal window over the program with the keyboard on nothing in it, as after a click on its bare ground or when the button that had the focus is gone. Key
// presses then arrive at the body of the page and must not reach the program behind the window.
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";

export async function openWindowWithoutFocus(page: Page): Promise<void> {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  // The window takes the keyboard when it opens; only then is it let go.
  await expect.poll(() => page.evaluate(() => document.querySelector("[data-testid=settings-dialog]")!.closest("[aria-modal]")!.contains(document.activeElement))).toBe(true);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
}

/** Esc closes the window although nothing in it has the keyboard. */
export async function closeWindowWithEsc(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}
