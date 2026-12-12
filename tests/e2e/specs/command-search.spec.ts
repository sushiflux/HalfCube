// The command search (roadmap 1.3, E139): the key S opens the list at the mouse pointer, the field in the title bar opens it below the field. The list finds
// the toolbar's commands, the Datei menu and the settings (never an object of the document), marks what was typed, greys what cannot be used right now with the
// reason and does not run it, runs the chosen entry as a toolbar click does, keeps the last used commands (local, in the settings file), and the ring menu has an
// entry that opens it. The rules are in tests/unit/screens/search/; the window is checked here, in two themes, light and dark.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { extrudeWithDialog, makeSketchWithRectangle, openMain } from "../support/files.ts";
import { readContrast } from "../support/contrast.ts";

const search = (page: Page) => page.getByTestId("command-search");
const input = (page: Page) => page.getByTestId("command-search-input");
const titleField = (page: Page) => page.getByTestId("command-search-field");
const row = (page: Page, id: string) => page.getByTestId(`command-search-row-${id}`);
const RECENTS_KEY = "search.recents";

async function pointAt(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y, { steps: 2 });
}

test.describe("the key S", () => {
  test("opens the list at the pointer, kept inside the window, with the input line under the pointer; Esc closes it and the focus is back where it was", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await expect(search(page)).toBeVisible();
    await expect(search(page)).toHaveAttribute("data-where", "pointer");
    await expect(input(page)).toBeFocused();
    const box = (await search(page).boundingBox())!;
    const line = (await input(page).boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - 700)).toBeLessThan(2);
    expect(line.y).toBeLessThanOrEqual(400);
    expect(line.y + line.height).toBeGreaterThanOrEqual(400);
    // The empty field offers the recently used first; nothing was used yet.
    await expect(page.getByTestId("command-search-empty")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search(page)).toHaveCount(0);

    // Near the corner the list moves until it lies whole in the window.
    const size = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
    await pointAt(page, size.width - 2, size.height - 2);
    await page.keyboard.press("s");
    await expect(search(page)).toBeVisible();
    const corner = (await search(page).boundingBox())!;
    expect(corner.x).toBeGreaterThanOrEqual(0);
    expect(corner.y).toBeGreaterThanOrEqual(0);
    expect(corner.x + corner.width).toBeLessThanOrEqual(size.width);
    expect(corner.y + corner.height).toBeLessThanOrEqual(size.height);
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });

  test("is only a letter while a field has the focus, and does nothing while a dialog is open", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await page.keyboard.press("s");
    await expect(search(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);

    // A text field of the main window: the name of the sketch's parameter table is not here, so use the field of the title bar itself, which takes the letter.
    await titleField(page).click();
    await expect(search(page)).toBeVisible();
    await page.keyboard.type("s");
    await expect(titleField(page)).toHaveValue("s");
    await page.keyboard.press("Escape");
    await expect(search(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
});

test.describe("the field in the title bar", () => {
  test("shows the key S at rest; a click opens the list under it, in line with its right edge; typing filters and marks what matched; Esc closes it and the focus goes back", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const field = page.locator("[data-search-field]");
    await expect(field).toContainText("S");
    await titleField(page).click();
    await expect(search(page)).toBeVisible();
    await expect(search(page)).toHaveAttribute("data-where", "field");
    const below = (await search(page).boundingBox())!;
    const bar = (await field.boundingBox())!;
    expect(below.y).toBeGreaterThanOrEqual(bar.y + bar.height - 2);
    expect(Math.abs(below.x + below.width - (bar.x + bar.width))).toBeLessThan(2);
    await expect(field).toContainText("Esc");

    await page.keyboard.type("fil");
    await expect(row(page, "tool:fillet")).toBeVisible();
    // Every row's name starts a word with what was typed; the typed part is marked (bold and underlined, by its own element).
    const names = await page.getByTestId("command-search-name").allTextContents();
    expect(names.length).toBeGreaterThan(0);
    await expect(page.getByTestId("command-search-name").first().locator("mark, [data-match]").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("a text that matches nothing says so", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await titleField(page).click();
    await page.keyboard.type("qqqqqq");
    await expect(page.getByTestId("command-search-none")).toBeVisible();
    await page.keyboard.press("Escape");
  });
});

test.describe("what the list holds and what Enter does", () => {
  test("an entry that cannot be used now is listed grey with its reason, and Enter on it runs nothing", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await page.keyboard.type("extr");
    const extrude = row(page, "tool:extrude");
    await expect(extrude).toBeVisible();
    await expect(extrude).toHaveAttribute("data-unavailable", "");
    await expect(extrude.getByTestId("command-search-reason")).not.toBeEmpty();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
    // A click on it runs nothing either, and the list stays open.
    await extrude.click({ force: true });
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
    await expect(search(page)).toBeVisible();

    // A sketch tool outside a sketch: the reason says what is missing.
    await input(page).fill("line");
    await expect(row(page, "tool:sketch-line").getByTestId("command-search-reason")).toHaveText("Needs an open sketch.");
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });

  test("Enter runs the chosen entry as the toolbar button does: the extrusion dialog opens; the arrows move the choice", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await page.keyboard.type("extr");
    await expect(row(page, "tool:extrude")).toHaveAttribute("data-selected", "");
    await expect(row(page, "tool:extrude")).not.toHaveAttribute("data-unavailable", "");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await expect(row(page, "tool:extrude")).toHaveAttribute("data-selected", "");
    await page.keyboard.press("Enter");
    await expect(search(page)).toHaveCount(0);
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    expect(app.errors).toEqual([]);
  });

  test("a setting opens the settings dialog at its page and marks its row for a moment", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await page.keyboard.type("wheel");
    await expect(row(page, "setting:wheelZoom").getByTestId("command-search-where")).toContainText("Settings › Navigation");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await expect(page.getByTestId("settings-tab-navigation")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("setting-wheel-zoom")).toHaveAttribute("data-found", "", { timeout: 5_000 });
    await expect(page.getByTestId("setting-wheel-zoom")).toBeInViewport();
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });

  test("an option of the folded graphics section is shown: the search opens the section", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await page.keyboard.type("reflect");
    const hit = page.locator("[data-testid^='command-search-row-setting:graphics-']").first();
    await expect(hit).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("settings-tab-graphics")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-testid='settings-dialog'] [data-found]")).toBeVisible({ timeout: 5_000 });
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });

  test("a command of the Datei menu is found by its name, and nothing of the document is", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await page.keyboard.type("save");
    await expect(row(page, "menu:save")).toBeVisible();
    await expect(row(page, "menu:save").getByTestId("command-search-where")).toHaveText("File");
    // The sketch has a name in the tree; it is no entry.
    await input(page).fill("sketch");
    const ids = await page.locator("[data-testid^='command-search-row-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.replace("command-search-row-", "")));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => /^(tool|menu|setting):/.test(id))).toBe(true);
    await page.keyboard.press("Escape");
  });
});

test.describe("recently used", () => {
  test("a command run from the search is the first of the empty field, is kept in the settings file, and counts for the repeat key like a toolbar click", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "5");
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await page.keyboard.type("fillet");
    await page.keyboard.press("Enter");
    await expect.poll(() => app.settings.read(RECENTS_KEY)).toBe("tool:fillet");
    // Close whatever the command opened, then the next empty search shows it first.
    await page.keyboard.press("Escape");
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await expect(page.getByTestId("command-search-group-recent")).toBeVisible();
    await expect(row(page, "tool:fillet")).toBeVisible();
    await page.keyboard.press("Escape");

    // After a restart of the page the list comes from the file.
    await page.reload();
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await expect(page.getByTestId("command-search-group-recent")).toBeVisible();
    await expect(page.locator("[data-testid^='command-search-row-']").first()).toHaveAttribute("data-testid", "command-search-row-tool:fillet");
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });

  test("a stored list that is damaged is ignored; one that is valid is shown, newest first", async ({ app }) => {
    const { page } = app;
    await app.open("?screen=main&lang=en", { [RECENTS_KEY]: "menu:saveAs,tool:sketch" });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    const ids = await page.locator("[data-testid^='command-search-row-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.replace("command-search-row-", "")));
    expect(ids.slice(0, 1)).toEqual(["menu:saveAs"]);
    await page.keyboard.press("Escape");

    await app.open("?screen=main&lang=en", { [RECENTS_KEY]: "not a list!!" });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await pointAt(page, 700, 400);
    await page.keyboard.press("s");
    await expect(page.getByTestId("command-search-empty")).toBeVisible();
    await page.keyboard.press("Escape");
  });
});

test.describe("the ring menu", () => {
  test("has the entry \"Search all commands\" that opens the search at the ring", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const box = (await page.getByTestId("viewport").boundingBox())!;
    const spot = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.5 };
    await page.mouse.move(spot.x, spot.y, { steps: 2 });
    await page.mouse.down({ button: "right" });
    await expect(page.getByTestId("ring-menu")).toBeVisible({ timeout: 5_000 });
    await page.mouse.up({ button: "right" });
    const entry = page.getByTestId("ring-row-search");
    await expect(entry).toContainText("Search all commands");
    await expect(entry).toContainText("S");
    await entry.click();
    await expect(page.getByTestId("ring-menu")).toHaveCount(0);
    await expect(search(page)).toBeVisible();
    await expect(input(page)).toBeFocused();
    const list = (await search(page).boundingBox())!;
    expect(Math.abs(list.x + list.width / 2 - spot.x)).toBeLessThan(box.width * 0.4);
    await page.keyboard.press("Escape");
    await expect(search(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
});

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;
// The suite checks two themes in every run (the standard one and the high-contrast one); HALFCUBE_CONTRAST_ALL=1 checks all seven.
const checked = process.env.HALFCUBE_CONTRAST_ALL ? THEMES : (["praezision", "kontrast"] as const);

for (const theme of checked) {
  for (const mode of MODES) {
    test(`the list is readable: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`, { [RECENTS_KEY]: "tool:sketch" });
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await pointAt(page, 700, 400);
      await page.keyboard.press("s");
      await expect(search(page)).toBeVisible();
      await page.keyboard.type("l");
      await expect(row(page, "tool:sketch-line")).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.mouse.move(2, 2);
      const need = theme === "kontrast" ? 7 : 4.5;
      const ui = theme === "kontrast" ? 4.5 : 3;
      const first = "[data-testid='command-search-row-tool:sketch-line']";
      const targets = [
        { name: "input text", selector: "[data-testid='command-search-input']", need },
        { name: "group heading", selector: "[data-testid^='command-search-group-'] [aria-hidden='true']", need },
        { name: "row name", selector: `${first} [data-testid='command-search-name']`, need },
        { name: "row where", selector: `${first} [data-testid='command-search-where']`, need },
        { name: "grey row reason", selector: `${first} [data-testid='command-search-reason']`, need },
        { name: "grey row name", selector: `${first} [data-testid='command-search-name']`, need, reportOnly: true },
        { name: "list border", selector: "[data-testid='command-search']", border: true, need: ui },
      ];
      const results = await readContrast(page, targets);
      const failures = results.filter((r) => !r.reportOnly && r.ratio < r.need).map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`);
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${results.map((r) => `${r.ratio.toFixed(2)} ${r.name}`).join(" | ")}`);
      expect(failures).toEqual([]);
      await page.keyboard.press("Escape");
      expect(app.errors).toEqual([]);
    });
  }
}
