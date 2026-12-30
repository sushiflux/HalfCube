// The tools of the body tab stay in one row in the narrowest window, in every language: buttons move into the menu of their group (screens/main/toolbar-fit.ts).
// Nothing flickers while the window changes its width, what is shown depends on the width alone, a running tool can be seen although its button is in the menu,
// and the help card and F1 work from there.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { readContrast } from "../support/contrast.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { expectNothingMoved, snapshot } from "../support/layout.ts";
import { NIGHTSTAND_BODIES, nightstand } from "../support/manual-device.ts";
import "../support/manual-folder.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

const SHOTS = process.env.HALFCUBE_EXPLODE_SHOTS;
const WIDE = 1500;

/** The buttons of the row by group, and the height of the row. */
const rowOf = (page: Page) =>
  page.getByTestId("tool-row").evaluate((row) => ({
    height: (row as HTMLElement).offsetHeight,
    groups: Array.from(row.querySelectorAll(":scope > [role=group]"), (g) => Array.from(g.querySelectorAll("[data-row-tool]"), (b) => b.getAttribute("data-row-tool")!)),
  }));

/** Every tool of the row and of the menus, by id. */
async function allTools(page: Page): Promise<string[]> {
  const ids = (await rowOf(page)).groups.flat();
  for (const name of await page.locator("[data-testid^='toolgroup-'][data-testid$='-menu']").all()) {
    await name.click();
    ids.push(...(await page.locator("[data-testid^='toolmenu-']").evaluateAll((list) => list.map((el) => el.getAttribute("data-testid")!.slice("toolmenu-".length)))));
    await page.keyboard.press("Escape");
  }
  return ids.sort();
}

for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
  test(`one row in the narrowest window, every tool still there (${lang})`, async ({ app }) => {
    const { page } = app;
    await app.open(`?screen=main&lang=${lang}`);
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await app.setWidth(WIDE);
    const wide = await rowOf(page);
    expect(wide.height).toBe(64);
    expect(wide.groups[0]).toEqual(["newComponent", "joint"]);
    expect(wide.groups.map((g) => g.length)).toEqual([2, 4, 4, 1, 2]);
    const tools = await allTools(page);

    // The window changes its width step by step; every picture is looked at right after the browser has painted it
    // (a message sent in the animation frame arrives after the layout, its observers and the painting of that frame; when the
    // window has got another width since, the frame says nothing any more).
    await page.evaluate(() => {
      const w = window as unknown as { heights: Set<number>; pictures: number; watching: boolean };
      w.heights = new Set();
      w.pictures = 0;
      w.watching = true;
      const painted = new MessageChannel();
      let width = 0;
      painted.port1.onmessage = () => {
        if (window.innerWidth === width) {
          w.pictures++;
          w.heights.add(document.querySelector<HTMLElement>("[data-testid='tool-row']")!.offsetHeight);
        }
        if (w.watching) next();
      };
      const next = (): number => requestAnimationFrame(() => {
        width = window.innerWidth;
        painted.port2.postMessage(null);
      });
      next();
    });
    const seen = new Map<number, string>();
    const widths = Array.from({ length: 10 }, (_, i) => WIDE - i * 60);
    expect(widths.at(-1)).toBe(NARROWEST_WIDTH);
    for (const width of [...widths, ...widths.toReversed()]) {
      const inner = await app.setWidth(width);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const shown = JSON.stringify(await rowOf(page));
      expect(seen.get(inner) ?? shown, `the same buttons at ${inner} px, whichever way the width came`).toBe(shown);
      seen.set(inner, shown);
    }
    const watched = await page.evaluate(() => {
      const w = window as unknown as { heights: Set<number>; pictures: number; watching: boolean };
      w.watching = false;
      return { heights: [...w.heights], pictures: w.pictures };
    });
    expect(watched.heights).toEqual([64]);
    expect(watched.pictures).toBeGreaterThan(widths.length * 2);
    expect(await rowOf(page)).toEqual(wide);

    await app.setWidth(NARROWEST_WIDTH);
    // As above: the row is read once the browser has painted the new width, not between the new width and its layout.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const narrow = await rowOf(page);
    console.info(`${lang}: ${JSON.stringify(narrow.groups)}`);
    expect(narrow.height).toBe(64);
    for (const group of narrow.groups) expect(group.length).toBeGreaterThan(0);
    expect(await allTools(page)).toEqual(tools);
    // Nothing is cut and nothing stands out of the row.
    const cut = await page.getByTestId("tool-row").evaluate((row) => {
      const right = row.getBoundingClientRect().right;
      return Array.from(row.querySelectorAll("button"), (b) => (b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > right ? b.textContent : "")).filter(Boolean);
    });
    expect(cut).toEqual([]);
    expect(app.errors).toEqual([]);
  });
}

for (const mode of ["light", "dark"] as const) {
  test(`a tool whose button is in the menu: its card, F1 and that it is seen while it runs (${mode})`, async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), nightstand("de"), NIGHTSTAND_BODIES, { lang: "de", scale: 1, mode, size: { width: NARROWEST_WIDTH, height: 700 } });
    const name = page.getByTestId("toolgroup-assembly-menu");
    await expect(page.getByTestId("tool-joint")).toHaveCount(0);
    await expect(name).not.toHaveAttribute("data-running");
    const targets = { row: page.getByTestId("tool-row"), name, first: page.getByTestId("tool-newComponent"), next: page.getByTestId("tool-sketch") };
    const before = await snapshot(page, targets);

    // The card at the entry; F1 opens the manual at the tool.
    await name.click();
    await page.getByTestId("toolmenu-joint").hover();
    await expect(page.getByTestId("tool-help-card")).toHaveAttribute("data-tool", "body:joint", { timeout: 5_000 });
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toBeVisible();
    await expect.poll(async () => (await (await page.getByTestId("help-frame").elementHandle())?.contentFrame())?.evaluate(() => location.hash)).toBe("#s-9-53");
    if ((await page.getByTestId("toolgroup-assembly-list").count()) > 0) await page.keyboard.press("Escape");
    await page.getByTestId("help-close").click();
    await expect(page.getByTestId("help-panel")).toHaveCount(0);

    // Started from the menu: the name of the group shows it, without anything moving, and so does the entry.
    await name.click();
    await page.getByTestId("toolmenu-joint").click();
    await expect(name).toHaveAttribute("data-running", "joint");
    await expect(name).toHaveAttribute("aria-label", "Baugruppe: weitere Werkzeuge, „Verbinden“ läuft");
    await page.mouse.move(5, 690);
    expectNothingMoved(before, await snapshot(page, targets), "a tool of the menu is running");
    const [ratio] = await readContrast(page, [{ name: "the name of the group", selector: "[data-testid='toolgroup-assembly-menu']", need: 4.5 }]);
    expect(ratio!.ratio, JSON.stringify(ratio)).toBeGreaterThanOrEqual(ratio!.need);
    await name.click();
    await expect(page.getByTestId("toolmenu-joint")).toHaveAttribute("aria-checked", "true");
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `toolbar-${mode}.png`) });
    }
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(name).not.toHaveAttribute("data-running");
    expect(app.errors).toEqual([]);
  });
}
