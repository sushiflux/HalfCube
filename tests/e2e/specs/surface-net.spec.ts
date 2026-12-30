// The surfaces from the net in the list, beside the model and in the window of the design workspace: nothing is asked for before the button, every state of a search and
// of a download, that a find lands on the part that was chosen at the click, the keyboard, taking one out of the project, every language and both modes.
// The main process is answered by the test (support/net-surfaces.ts); nothing here goes to the net. HALFCUBE_SURFACE_SHOTS=<folder> saves pictures.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { readContrast } from "../support/contrast.ts";
import { expect, test } from "../support/files.ts";
import { look, openScene, type V3 } from "../support/inspect.ts";
import { documentOf, openTool, selectBody, twoBodies, undoByKey, undoDepth } from "../support/materials.ts";
import { fakeNet, someFinds } from "../support/net-surfaces.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

type App = Parameters<typeof openScene>[0];
const SHOTS = process.env.HALFCUBE_SURFACE_SHOTS;
const OFFLINE = { kind: "failed", code: "HC-SURFACE-005", systemText: "net::ERR_INTERNET_DISCONNECTED" } as const;

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}
async function scene(app: App, o: { lang?: string; mode?: "light" | "dark"; width?: number; height?: number } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), twoBodies(), 2, { lang: (o.lang ?? "de") as "de", mode: o.mode ?? "light", scale: 1, size: { width: o.width ?? 1440, height: o.height ?? 900 } });
  await look(page, [0, 0, 8], [0.35, -1, 0.55] as V3, 190);
  return page;
}
async function beside(page: Page): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await page.getByTestId("render-tab-surfaces").click();
}
const lookOf = async (page: Page, body: string) => {
  const doc = await documentOf(page), id = doc.components.flatMap((c) => c.bodies).find((b) => b.id === body)?.appearance;
  return doc.appearances?.find((a) => a.id === id);
};
const find = (page: Page, id: string) => page.getByTestId(`net-find-${id}`);
const results = (page: Page) => page.getByTestId("net-results");

test.describe("surfaces from the net", () => {
  test.beforeEach(() => test.setTimeout(240_000));

  test("a search: nothing before the button, progress, cancel, finds, more, nothing found, no internet; the switch is kept, a search never runs by itself", async ({ app }) => {
    const net = await fakeNet(app.electron), page = await scene(app), finds = await someFinds();
    await beside(page);
    await selectBody(page, "b1");
    await page.getByTestId("appearance-search").fill("Stoff");
    await page.getByTestId("surfaces-net").click();
    await expect(page.getByTestId("appearance-group-project")).toHaveCount(0);
    await expect(page.getByTestId("net-search")).toContainText("Bei Poly Haven nach „Stoff“ suchen");
    await expect(results(page)).toContainText("Internetadresse");
    await page.getByTestId("appearance-search").press("Enter");
    expect((await net.asked()).searches).toEqual([]);
    await shot(page, "netz-01-vor-der-suche");

    await page.getByTestId("net-search").click();
    await expect.poll(async () => (await net.asked()).searches).toEqual([{ query: "Stoff", group: null, from: 0 }]);
    await net.tell({ of: "search", done: 4, total: 10 });
    await expect(page.getByTestId("net-search-bar")).toHaveAttribute("style", /40%/);
    await shot(page, "netz-02-sucht");
    // The list has the keyboard, so Esc stops the search and nothing else.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("net-search")).toBeVisible();
    expect((await net.asked()).cancelled).toEqual(["search"]);

    await page.getByTestId("net-search").click();
    await expect(results(page)).toHaveAttribute("data-state", "searching");
    await net.found({ kind: "found", finds, next: 24 });
    await expect(find(page, "denim_fabric")).toContainText("2,2 MB");
    await expect(find(page, "terry_cloth")).toContainText("0,1 MB");
    await expect(page.getByTestId("net-found")).toHaveText("Bei Poly Haven gefunden für „Stoff“");
    await expect(page.getByTestId("net-found"), "in sight without scrolling").toBeInViewport();
    await expect(page.getByTestId("net-source")).toContainText("CC0");
    await shot(page, "netz-03-ergebnis");
    await page.getByTestId("net-more").click();
    await net.found(OFFLINE);
    await expect(page.getByTestId("net-more-failure")).toHaveAttribute("data-error-code", "HC-SURFACE-005");
    await page.getByTestId("net-more-failure-retry").click();
    await net.found({ kind: "found", finds: [{ ...finds[0]!, id: "one_more", name: "One More" }], next: null });
    await expect(find(page, "one_more")).toBeVisible();
    await expect(page.getByTestId("net-more")).toHaveCount(0);

    await page.getByTestId("net-source").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("net-found"), "the source stays in sight while the finds scroll").toBeInViewport({ ratio: 1 });
    // Other words: the button lies over the heading, in sight, and the old finds stay where they are until it is pressed.
    const y = (await find(page, "denim_fabric").boundingBox())!.y;
    await page.getByTestId("appearance-search").fill("Xylophon");
    await expect(page.getByTestId("net-search")).toContainText("Xylophon");
    await expect(page.getByTestId("net-search")).toBeInViewport({ ratio: 1 });
    expect((await find(page, "denim_fabric").boundingBox())!.y).toBe(y);
    await shot(page, "netz-03b-andere-woerter");
    await page.getByTestId("net-search").click();
    await net.found({ kind: "found", finds: [], next: null });
    await expect(results(page)).toContainText("Nichts gefunden für „Xylophon“");
    await shot(page, "netz-04-nichts-gefunden");
    await page.getByTestId("appearance-search").fill("Leder");
    await page.getByTestId("net-search").click();
    await net.found(OFFLINE);
    await expect(page.getByTestId("net-failure")).toHaveAttribute("data-error-code", "HC-SURFACE-005");
    await shot(page, "netz-05-kein-internet");
    await page.getByTestId("net-failure").getByRole("button", { name: "Details anzeigen" }).click();
    await expect(page.getByTestId("net-failure")).toContainText("ERR_INTERNET_DISCONNECTED");

    const before = (await net.asked()).searches.length;
    await page.reload();
    await expect(page.getByTestId("surfaces-net")).toHaveAttribute("aria-checked", "true", { timeout: 60_000 });
    await expect(page.getByTestId("net-search")).toBeVisible();
    expect((await net.asked()).searches).toHaveLength(before);
  });

  test("a download: it lands on the part chosen at the click, whatever is chosen meanwhile; cancel, failure, a second click, something else instead", async ({ app }) => {
    const net = await fakeNet(app.electron), page = await scene(app);
    await beside(page);
    await page.getByTestId("surfaces-net").click();
    await page.getByTestId("net-search").click();
    await net.found({ kind: "found", finds: await someFinds(), next: null });
    await expect(find(page, "denim_fabric")).toHaveAttribute("aria-disabled", "true");
    await selectBody(page, "b1");
    const steps = await undoDepth(page);

    await find(page, "denim_fabric").click();
    await net.tell({ of: "load", done: 1_100_000, total: 2_240_000 });
    await expect(find(page, "denim_fabric")).toContainText("1,1 von 2,2 MB");
    await shot(page, "netz-06-laedt");
    await page.getByTestId("net-load-cancel").click();
    await expect(find(page, "denim_fabric")).toContainText("2,2 MB");
    await expect(page.getByTestId("surface-failure")).toHaveCount(0);

    await find(page, "denim_fabric").click();
    await expect.poll(async () => (await net.asked()).loads.length).toBe(2);
    await net.loaded({ kind: "failed", code: "HC-SURFACE-008", systemText: "color.jpg: other checksum" });
    await expect(page.getByTestId("surface-failure")).toHaveAttribute("data-error-code", "HC-SURFACE-008");
    await page.getByTestId("surface-failure").getByRole("button", { name: "Details anzeigen" }).click();
    await expect(page.getByTestId("surface-failure")).toContainText("other checksum");
    await shot(page, "netz-07-fehler");
    await page.getByTestId("surface-failure-close").click();
    expect(await undoDepth(page), "nothing changed").toBe(steps);

    // The second click takes the place of the first; then another part is chosen while it loads.
    await find(page, "rough_linen").click();
    await find(page, "denim_fabric").click();
    await expect.poll(async () => (await net.asked()).loads.at(-1)).toBe("denim_fabric");
    await selectBody(page, "b2");
    await net.loaded({ kind: "loaded" });
    await expect.poll(async () => (await lookOf(page, "b1"))?.libraryId).toMatch(/^polyhaven\/denim_fabric\?width=/);
    expect(await lookOf(page, "b2")).toBeUndefined();
    expect((await lookOf(page, "b1"))?.texture?.tileWidth).toBe(2000);
    expect(await undoDepth(page)).toBe(steps + 1);
    await expect(find(page, "denim_fabric")).toContainText("im Projekt");
    await expect(find(page, "denim_fabric")).toHaveAttribute("aria-checked", "false");
    await selectBody(page, "b1");
    await expect(find(page, "denim_fabric")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("2000");
    await expect(page.getByTestId("surface-box")).toBeVisible();
    await shot(page, "netz-08-liegt-auf-dem-teil");
    // One in the project needs no net.
    await selectBody(page, "b2");
    const loads = (await net.asked()).loads.length;
    await find(page, "denim_fabric").click();
    await expect.poll(async () => (await lookOf(page, "b2"))?.libraryId).toMatch(/^polyhaven\/denim_fabric\?width=/);
    expect((await net.asked()).loads).toHaveLength(loads);

    // A surface of this computer for the same part: the download is not wanted any more.
    await find(page, "rough_linen").click();
    await expect.poll(async () => (await net.asked()).loads.length).toBe(loads + 1);
    await page.getByTestId("surfaces-here").click();
    await page.getByTestId("appearance-row-surface:oaknatural").click();
    await expect.poll(async () => (await lookOf(page, "b2"))?.libraryId).toBe("surface/oaknatural");
    await page.waitForTimeout(300);
    expect((await net.asked()).cancelled.at(-1)).toBe("load");
    expect((await lookOf(page, "b2"))?.libraryId).toBe("surface/oaknatural");
  });

  test("by keyboard, and taking a surface nothing uses out of the project", async ({ app }) => {
    const net = await fakeNet(app.electron), page = await scene(app);
    await beside(page);
    await selectBody(page, "b1");
    await page.getByTestId("surfaces-net").click();
    await page.getByTestId("net-search").focus();
    await page.keyboard.press("Enter");
    await net.found({ kind: "found", finds: await someFinds(), next: null });
    await expect(find(page, "fabric_pattern_05")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(find(page, "fabric_pattern_05")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(find(page, "denim_fabric")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("net-load-cancel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("net-load-cancel")).toHaveCount(0);
    await expect(find(page, "denim_fabric")).toBeFocused();
    await page.keyboard.press("Space");
    await expect.poll(async () => (await net.asked()).loads.length).toBe(2);
    await net.loaded({ kind: "loaded" });
    await expect.poll(async () => (await lookOf(page, "b1"))?.libraryId).toMatch(/^polyhaven\/denim_fabric\?width=/);

    const { id } = (await lookOf(page, "b1"))!, remove = page.getByTestId(`appearance-remove-${id}`);
    await page.getByTestId("surfaces-here").click();
    await expect(page.getByTestId(`appearance-row-doc:${id}`)).toBeVisible();
    await expect(remove, "a part uses it").toHaveCount(0);
    await page.getByTestId("appearance-row-none").click();
    await expect(remove).toBeVisible();
    await shot(page, "netz-09-herausnehmen");
    const steps = await undoDepth(page);
    await remove.click();
    await expect(page.getByTestId(`appearance-row-doc:${id}`)).toHaveCount(0);
    await expect(page.getByTestId("appearance-row-none")).toBeFocused();
    expect(await undoDepth(page)).toBe(steps + 1);
    await undoByKey(page);
    await expect(page.getByTestId(`appearance-row-doc:${id}`)).toBeVisible();
    await page.getByTestId(`appearance-row-doc:${id}`).focus();
    await page.keyboard.press("Delete");
    await expect(page.getByTestId(`appearance-row-doc:${id}`)).toHaveCount(0);
    expect((await documentOf(page)).components.flatMap((c) => c.bodies)).toHaveLength(2);
  });

  test("in the window of the design workspace a find is only shown until OK", async ({ app }) => {
    const net = await fakeNet(app.electron), page = await scene(app);
    await selectBody(page, "b1");
    const before = await documentOf(page), steps = await undoDepth(page);
    await openTool(page, "appearance");
    await page.getByTestId("surfaces-net").click();
    await page.getByTestId("net-search").click();
    await net.found({ kind: "found", finds: await someFinds(), next: null });
    await find(page, "rough_linen").click();
    await expect(page.getByTestId("appearance-ok")).toBeDisabled();
    await expect(page.getByTestId("net-load-cancel")).toBeVisible();
    await shot(page, "netz-10-fenster-laedt");
    // Esc stops the download, not the window.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("net-load-cancel")).toHaveCount(0);
    await expect(page.getByTestId("appearance-dialog")).toBeVisible();
    await find(page, "rough_linen").click();
    await expect.poll(async () => (await net.asked()).loads.length).toBe(2);
    await net.loaded({ kind: "loaded" });
    await expect(find(page, "rough_linen")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("550");
    expect(await documentOf(page)).toEqual(before);
    await shot(page, "netz-11-fenster-vorschau");
    await page.getByTestId("appearance-cancel").click();
    expect(await documentOf(page)).toEqual(before);

    // Closed while it loads: nothing comes later.
    await openTool(page, "appearance");
    await find(page, "rough_linen").click();
    await expect.poll(async () => (await net.asked()).loads.length).toBe(3);
    await page.getByTestId("appearance-cancel").click();
    await expect.poll(async () => (await net.asked()).cancelled.at(-1)).toBe("load");
    expect(await documentOf(page)).toEqual(before);

    await openTool(page, "appearance");
    await find(page, "rough_linen").click();
    await expect.poll(async () => (await net.asked()).loads.length).toBe(4);
    await net.loaded({ kind: "loaded", metal: true });
    await expect(find(page, "rough_linen")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("pattern-size-field").fill("80");
    await page.getByTestId("appearance-ok").click();
    await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);
    expect(await undoDepth(page)).toBe(steps + 1);
    const look1 = await lookOf(page, "b1");
    expect(look1).toMatchObject({ name: "Rough Linen", libraryId: "polyhaven/rough_linen?width=550", texture: { tileWidth: 80 } });
    expect(Object.keys(look1!.texture!)).toEqual(expect.arrayContaining(["color", "roughness", "height"]));
    // The picture for the metal is the one of the roughness here.
    expect(look1!.metalness).toBeGreaterThan(0);
    expect(look1!.metalness).toBeCloseTo(look1!.roughness, 1);

    // Reset goes back to its real size, though the project was saved with another.
    await openTool(page, "appearance");
    await page.getByTestId("pattern-reset").click();
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("550");
    await page.getByTestId("appearance-ok").click();
    await expect.poll(async () => (await lookOf(page, "b1"))?.texture?.tileWidth).toBe(550);
    expect((await lookOf(page, "b1"))!.metalness).toBe(look1!.metalness);
  });

  for (const width of [NARROWEST_WIDTH, 1024, 1920])
    test(`every language at ${width} px: nothing is cut or stands out`, async ({ app }) => {
      const net = await fakeNet(app.electron), finds = await someFinds();
      for (const lang of ["de", "en", "es", "fr", "it", "ru"]) {
        const page = await scene(app, { lang, width, height: width === 1920 ? 1080 : 760 });
        await beside(page);
        await selectBody(page, "b1");
        await page.getByTestId("surfaces-net").click();
        const panel = page.getByTestId("render-panel");
        const cut = () => panel.evaluate((el) => [...el.querySelectorAll("span,button,h3,p,div[role=radiogroup]")].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline" && !x.closest("[data-tip]:not(:has(button))") && !x.classList.contains("sr-only")).map((x) => x.textContent));
        const fine = async (state: string) => {
          expect(await cut(), `${lang}: ${state}`).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth), lang).toBeLessThanOrEqual(width);
        };
        await fine("before");
        await page.getByTestId("appearance-search").fill("Oberflächenbeschaffenheit");
        await fine("a long word");
        await page.getByTestId("net-search").click();
        await fine("searching");
        await net.found(OFFLINE);
        await expect(page.getByTestId("net-failure")).toBeVisible();
        await fine("failed");
        await page.getByTestId("net-failure-retry").click();
        await expect(results(page)).toHaveAttribute("data-state", "searching");
        await net.found({ kind: "found", finds, next: 24 });
        const tile = find(page, "quatrefoil_jacquard"), high = async () => (await tile.boundingBox())!.height;
        await expect(tile).toBeVisible();
        await fine("found");
        const still = await high();
        await tile.click();
        await net.tell({ of: "load", done: 10_100_000, total: 12_940_000 });
        await expect(page.getByTestId("net-load-bar")).toHaveAttribute("style", /78%/);
        await fine("loading");
        expect(await high(), `${lang}: the tile keeps its height`).toBe(still);
        await shot(page, `netz-breite-${width}-${lang}`);
        await page.getByTestId("net-load-cancel").click();
      }
    });

  test("light and dark: every text can be read", async ({ app }) => {
    const net = await fakeNet(app.electron), finds = await someFinds();
    for (const mode of ["light", "dark"] as const) {
      const page = await scene(app, { mode });
      await beside(page);
      await selectBody(page, "b1");
      await page.getByTestId("surfaces-net").click();
      const id = (name: string, more = "") => ({ name: name + more, selector: `[data-testid='${name}']${more}`, need: 4.5 });
      const low = async (...ids: ReturnType<typeof id>[]) => (await readContrast(page, ids)).filter((r) => r.ratio < r.need);
      expect(await low(id("net-search"), id("surfaces-net"), id("surfaces-here"), id("net-results", " p")), mode).toEqual([]);
      await page.getByTestId("net-search").click();
      expect(await low(id("net-results", " [role=status]"), id("net-search-cancel")), mode).toEqual([]);
      await net.found({ kind: "found", finds, next: null });
      await find(page, "rough_linen").click();
      await net.tell({ of: "load", done: 900_000, total: 1_830_000 });
      expect(await low(id("net-find-denim_fabric"), id("net-find-rough_linen"), id("net-find-rough_linen", " > span:nth-child(3)"), id("net-source"), id("net-found")), mode).toEqual([]);
      await shot(page, `netz-12-${mode}`);
      await page.getByTestId("net-load-cancel").click();
    }
  });
});
