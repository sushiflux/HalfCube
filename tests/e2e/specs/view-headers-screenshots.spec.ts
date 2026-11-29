// Headless screenshots of the views with headers, the layout list, the menu of a view, one view alone and the Home button with its menu, in the
// theme Präzision, light and dark. Runs only when HALFCUBE_HEADER_SHOTS names a target folder, and only in the Electron program.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { extrudeWithDialog, makeSketchWithRectangle } from "../support/files.ts";

const modes = [
  { mode: "light", name: "hell" },
  { mode: "dark", name: "dunkel" },
] as const;

type Hooks = { __halfcube: { viewport: { paneCount(): number; paneViewport(slot: number): unknown; whenIdle(): Promise<void> } } };

async function allReady(page: Page, count: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate((n) => {
        const g = (window as unknown as Hooks).__halfcube.viewport;
        return g.paneCount() === n && Array.from({ length: n }, (_, i) => g.paneViewport(i)).every((p) => p !== null);
      }, count),
    )
    .toBe(true);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
}

async function chooseLayout(page: Page, kind: string, count: number): Promise<void> {
  await page.getByTestId("nav-views").click();
  await page.getByTestId(`nav-layout-${kind}`).click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", kind);
  await allReady(page, count);
}

for (const { mode, name } of modes) {
  test(`screenshots of the view headers, the layout list, the menus and the Home button (${mode})`, async ({ app }) => {
    test.skip(process.env.HALFCUBE_HEADER_SHOTS === undefined, "only when HALFCUBE_HEADER_SHOTS names a folder");
    test.setTimeout(180_000);
    const dir = process.env.HALFCUBE_HEADER_SHOTS!;
    const { page } = app;
    await app.open(`?screen=main&lang=de&theme=praezision&mode=${mode}`);
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
    await makeSketchWithRectangle(page, 60, 40);
    await extrudeWithDialog(page, "20");
    await allReady(page, 1);
    /** A picture of the window; a menu that is open keeps the focus (it closes with Esc), otherwise nothing shows a tip. */
    const shot = async (file: string, menuOpen = false) => {
      await page.mouse.move(2, 2);
      if (!menuOpen) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${dir}/kopfzeilen-${file}-${name}.png` });
    };

    // The sketch left the view looking from above: Home brings the isometric start view.
    await page.getByTestId("nav-home").click();
    await allReady(page, 1);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    // One view with the Home button.
    await shot("eine-ansicht-mit-home");

    // The Home menu.
    await page.getByTestId("nav-home").click({ button: "right" });
    await expect(page.getByTestId("home-menu")).toBeVisible();
    await shot("home-menue", true);
    await page.keyboard.press("Escape");

    // Four views, coupled, the active one is the perspective view.
    await chooseLayout(page, "four", 4);
    await shot("vier-ansichten-gekoppelt");

    // The list "Aufteilung".
    await page.getByTestId("nav-views").click();
    await expect(page.getByTestId("nav-views-card")).toBeVisible();
    await shot("aufteilung", true);
    await page.keyboard.press("Escape");

    // The menu of the name of a view.
    await page.getByTestId("view-name-2").click();
    await expect(page.getByTestId("view-menu-2")).toBeVisible();
    await shot("ansichtsmenue", true);
    await page.keyboard.press("Escape");

    // One view alone.
    await page.getByTestId("view-solo-2").click();
    await expect(page.getByTestId("view-solo-tag")).toBeVisible();
    await allReady(page, 1);
    await shot("allein");
    await page.getByTestId("view-solo-back").click();
    await allReady(page, 4);
  });
}
