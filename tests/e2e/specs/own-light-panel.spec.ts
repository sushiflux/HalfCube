// A picture of the user as light, as it is worked with in the light tab: chosen, turned, replaced, taken out, what waits while it is there, and what is said about a
// file that is not taken and a picture that is missing. What the light does to the view and the rendered picture is in own-light.spec.ts.
// With HALFCUBE_LAMP_SHOTS=<folder> it saves pictures of the panel; HALFCUBE_OWN_LIGHT_FILES=<.hdr files, separated by ;> takes these for them.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { writeSurroundings } from "../../../app/src/surroundings/rgbe.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";
import { directionsPicture } from "../../unit/surroundings/pictures-made.ts";
import { readContrast } from "../support/contrast.ts";
import { expect, test } from "../support/files.ts";
import { idle, openScene } from "../support/inspect.ts";
import { chooseTheme, documentOf, undoByKey, undoDepth } from "../support/materials.ts";
import { shelfDocument } from "../support/shelf.ts";

type App = Parameters<typeof openScene>[0];
type Lang = "de" | "en" | "es" | "fr" | "it" | "ru";
interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): object; setCameraPose(pose: unknown, animate: boolean): void };
    model: { ownLight: { set(patch: object): void } };
  };
}
const SHOTS = process.env.HALFCUBE_LAMP_SHOTS;
const LOOKS = process.env.HALFCUBE_OWN_LIGHT_FILES?.split(";") ?? [];
const FILE = writeSurroundings(512, 256, directionsPicture(512).rgbe);

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(SHOTS, `oberflaeche-${name}.png`) });
}

async function open(app: App, { doc = shelfDocument(), lang = "de", width = 1440 }: { doc?: HalfCubeDocument; lang?: Lang; width?: number } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), doc, 5, { lang, scale: 1, size: { width, height: 900 } });
  await page.evaluate(() => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    vp.setCameraPose({ ...vp.getCameraPose(), target: [0, 0, 400], eye: [520, -2200, 760], up: [0, 0, 1], projection: "perspective", orthoHeight: 1500 }, false);
  });
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await expect(page.getByTestId("render-light")).toBeVisible();
  await idle(page);
  return page;
}
const setupOf = async (page: Page) => (await documentOf(page)).render;
const chosen = (page: Page) => page.getByTestId("own-light-chosen");
const checkedMoods = (page: Page) => page.locator('[data-testid^=render-mood-][aria-checked="true"]').evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset["testid"]));
/** Where everything of the panel stands. */
const places = (page: Page) =>
  page.evaluate(() => Object.fromEntries(["render-mood-studio", "render-mood-dark", "render-finer", "lights-title", "render-mirror", "render-transparent"].map((id) => {
    const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
    return [id, [r.x, r.y, r.width, r.height]];
  })));
const tipOf = (page: Page, testId: string) => page.getByTestId(testId).evaluate((e) => e.closest<HTMLElement>(".hc-tip")!.dataset["tip"]);

/** A file with this name, from the given pictures when there are any. */
function made(files: { path(name: string): string }, name: string, look = 0): string {
  const path = files.path(name);
  if (LOOKS[look]) copyFileSync(LOOKS[look], path);
  else writeFileSync(path, FILE);
  return path;
}

/** A document whose picture of the light is not in the program. */
const missing = (): HalfCubeDocument =>
  withRenderSetup(shelfDocument(), { ...DEFAULT_RENDER_SETUP, mood: "evening", surroundings: { name: "Mein Hof", checksum: "a".repeat(64), width: 512, height: 256, bytes: 1000 } });

test.describe("a picture of the user as light, in the light tab", () => {
  test.beforeEach(() => test.setTimeout(240_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  test("chosen, turned, replaced and taken out; a mood takes its place, also the one from before", async ({ app, files }) => {
    const page = await open(app);
    await page.getByTestId("render-mood-evening").click();
    await expect.poll(() => checkedMoods(page)).toEqual(["render-mood-evening"]);
    await shot(page, "30-eigenes-licht-leer");
    const before = await documentOf(page), at = await places(page), steps = await undoDepth(page);

    // Cancelled: nothing happens.
    await files.answerOpen(null);
    await page.getByTestId("own-light-add").click();
    await expect.poll(async () => (await files.calls()).length).toBe(1);
    await expect(page.getByTestId("own-light-add")).not.toHaveAttribute("aria-busy", "true");
    expect(await documentOf(page)).toEqual(before);

    await files.answerOpen(made(files, "Mein Hof.hdr"));
    await page.getByTestId("own-light-add").click();
    await expect(chosen(page)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("own-light-second")).toHaveText("Mein Hof");
    await expect(page.getByTestId("own-light-image")).toBeVisible();
    expect(await page.getByTestId("own-light-image").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    expect(await checkedMoods(page)).toEqual([]);
    expect(await places(page)).toEqual(at);
    expect(await undoDepth(page)).toBe(steps + 1);
    // The button that was pressed is gone: the focus stays in the row, and the tooltip of what came under the resting pointer is not shown in a corner.
    await expect(chosen(page)).toBeFocused();
    const tip = await chosen(page).evaluate((e) => {
      const el = e.closest<HTMLElement>(".hc-tip")!;
      return { shown: getComputedStyle(el, "::after").opacity !== "0", left: parseFloat(el.style.getPropertyValue("--hc-tip-left")) };
    });
    expect(!tip.shown || tip.left > 500).toBe(true);
    await idle(page);
    await shot(page, "31-eigenes-licht-light");

    // Turned: seen at every step of the drag, stored once.
    await page.getByTestId("render-finer").click();
    const slider = page.getByTestId("render-direction"), track = (await slider.boundingBox())!;
    await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.75, track.y + track.height / 2, { steps: 4 });
    const turned = Number(await slider.getAttribute("data-value"));
    expect(turned).toBeGreaterThan(60);
    await expect(page.getByTestId("render-direction-text")).toHaveText(`${turned}°`);
    expect((await setupOf(page))!.direction).toBe(0);
    await page.mouse.up();
    await expect.poll(async () => (await setupOf(page))!.direction).toBe(turned);
    expect(await undoDepth(page)).toBe(steps + 2);
    expect((await setupOf(page))!.surroundings?.name).toBe("Mein Hof");
    await page.getByTestId("render-brightness").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await setupOf(page))!.brightness).toBeGreaterThan(0);

    // What comes from the picture waits, says why, and is reached by the keyboard.
    const stored = await setupOf(page);
    for (const key of ["shadow", "warmth"]) {
      await expect(page.getByTestId(`render-${key}`)).toHaveAttribute("aria-disabled", "true");
      await page.getByTestId(`render-${key}`).focus();
      const seen = await page.getByTestId(`render-${key}`).boundingBox();
      await page.keyboard.press("End");
      expect(await page.getByTestId(`render-${key}`).boundingBox()).toEqual(seen);
      expect(await tipOf(page, `render-${key}`)).toBe("Schatten und Lichtfarbe kommen vom Rundum-Foto");
      await expect(page.getByTestId(`render-${key}`)).toHaveAttribute("aria-description", "Schatten und Lichtfarbe kommen vom Rundum-Foto");
    }
    await shot(page, "32-eigenes-licht-regler");
    await expect(page.getByTestId("render-mirror")).toBeDisabled();
    expect(await tipOf(page, "render-mirror")).toBe("Der Boden kommt vom Rundum-Foto und spiegelt nicht");
    expect(await tipOf(page, "render-transparent")).toContain("Das Rundum-Foto gibt nur noch Licht.");
    expect(await setupOf(page)).toEqual(stored);

    // Another file, then none: the mood from before gives the light again. One step back brings the picture back.
    await files.answerOpen(made(files, "Werkstatt.hdr", 1));
    await page.getByTestId("own-light-replace").click();
    await expect(page.getByTestId("own-light-second")).toHaveText("Werkstatt");
    await page.getByTestId("own-light-remove").click();
    await expect(page.getByTestId("own-light-add")).toBeFocused();
    expect(await checkedMoods(page)).toEqual(["render-mood-evening"]);
    await expect(page.getByTestId("render-shadow")).not.toHaveAttribute("aria-disabled", "true");
    await undoByKey(page);
    await expect(page.getByTestId("own-light-second")).toHaveText("Werkstatt");

    // The arrows only move the focus away from it; a click on the mood that is stored still takes the picture out.
    await chosen(page).focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("render-mood-dark")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("render-mood-evening")).toBeFocused();
    expect((await setupOf(page))!.surroundings?.name).toBe("Werkstatt");
    await page.getByTestId("render-mood-evening").click();
    await expect(page.getByTestId("own-light-add")).toBeVisible();
    expect((await setupOf(page))!).toMatchObject({ mood: "evening", direction: turned });
    expect((await setupOf(page))!.surroundings).toBeUndefined();
  });

  test("a file that is refused says why in full, can be copied, and nothing moves", { tag: "@clipboard" }, async ({ app, files }) => {
    const page = await open(app), at = await places(page), before = await documentOf(page);
    const name = "Ein sehr langer Name für ein Foto vom Innenhof hinter der Werkstatt.hdr";
    writeFileSync(files.path(name), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    await files.answerOpen(files.path(name));
    await page.getByTestId("own-light-add").click();
    const notice = page.getByTestId("own-light-failure");
    await expect(notice).toContainText("HC-LIGHT-001");
    await expect(notice).toContainText(name);
    expect(await places(page)).toEqual(at);
    expect(await documentOf(page)).toEqual(before);
    // Nothing of it is cut.
    expect(await notice.evaluate((n) => [...n.querySelectorAll("*")].filter((e) => getComputedStyle(e).textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth).length)).toBe(0);
    await shot(page, "33-datei-abgelehnt");
    await notice.getByRole("button", { name: "Kopieren" }).click();
    await expect.poll(() => app.electron.evaluate(({ clipboard }) => clipboard.readText())).toContain("HC-LIGHT-001");
    expect(await app.electron.evaluate(({ clipboard }) => clipboard.readText())).toContain("Endung .hdr oder .exr");
    await page.getByTestId("own-light-failure-close").click();
    await expect(notice).toHaveCount(0);
    expect(await places(page)).toEqual(at);
  });

  test("a picture that is missing says so once in full, and again when asked", async ({ app, files }) => {
    const page = await open(app, { doc: missing() });
    const notice = page.getByTestId("own-light-failure"), row = page.getByTestId("own-light");
    await expect(row).toHaveAttribute("data-state", "lost");
    await expect(notice).toContainText("HC-RENDER-013");
    await shot(page, "34-bild-fehlt");
    const at = await places(page);
    await page.getByTestId("own-light-failure-close").click();
    await expect(notice).toHaveCount(0);
    expect(await places(page)).toEqual(at);
    await expect(page.getByTestId("own-light-second")).toHaveText("Fehlt. Warum?");
    await chosen(page).click();
    await expect(notice).toContainText("HC-RENDER-013");
    // Another file puts it right.
    await page.getByTestId("own-light-failure-close").click();
    await files.answerOpen(made(files, "Mein Hof.hdr"));
    await page.getByTestId("own-light-replace").click();
    await expect(row).toHaveAttribute("data-state", "ready");
    await expect(notice).toHaveCount(0);
  });

  test("while a file is read the row says so and keeps its place; without files it is greyed out", async ({ app }) => {
    const page = await open(app), at = await places(page);
    const set = (patch: object) => page.evaluate((p) => (window as unknown as Hooks).__halfcube.model.ownLight.set(p), patch);
    await set({ loading: { step: "reading", name: "Mein Hof.hdr" } });
    const add = page.getByTestId("own-light-add");
    await expect(add).toHaveAttribute("aria-busy", "true");
    await expect(add).toContainText("Wird gelesen…");
    await expect(add).toContainText("Mein Hof.hdr");
    expect(await places(page)).toEqual(at);
    await shot(page, "35-wird-gelesen");
    await set({ loading: null, available: false });
    await expect(add).toHaveAttribute("aria-disabled", "true");
    expect(await tipOf(page, "own-light-add")).toBe("Nur im Programm möglich");
    await add.click({ force: true });
    await expect(add).not.toHaveAttribute("aria-busy", "true");
    expect(await places(page)).toEqual(at);
    await shot(page, "36-nur-im-programm");
  });

  test("the tooltip of a slider covers no word of the panel", async ({ app }) => {
    const page = await open(app);
    await page.getByTestId("render-finer").click();
    await page.getByTestId("render-direction").focus();
    await page.keyboard.press("ArrowRight");
    const { box, panel } = await page.getByTestId("render-direction").evaluate((e) => {
      const tip = e.closest(".hc-tip")!, s = getComputedStyle(tip, "::after"), left = parseFloat((tip as HTMLElement).style.getPropertyValue("--hc-tip-left"));
      return { box: { right: left, tip: tip.getAttribute("data-tip"), shift: (tip as HTMLElement).style.getPropertyValue("--hc-tip-tx"), position: s.position }, panel: document.querySelector("[data-testid=render-panel]")!.getBoundingClientRect().left };
    });
    expect(box).toMatchObject({ tip: "Dreht das Licht um das Modell herum", shift: "-100%", position: "fixed" });
    expect(box.right).toBeLessThanOrEqual(panel);
    await shot(page, "37-tooltip");
    // A row that the focus brings into sight has its tooltip beside it, not where it was before the scrolling.
    await page.mouse.move(5, 5);
    await (await page.context().newCDPSession(page)).send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 620, deviceScaleFactor: 1, mobile: false });
    await page.getByTestId("render-mood-studio").focus();
    await page.getByTestId("render-shadow").focus();
    await expect.poll(() => page.getByTestId("render-shadow").evaluate((e) => {
      const tip = e.closest<HTMLElement>(".hc-tip")!, r = tip.getBoundingClientRect();
      return Math.abs(parseFloat(tip.style.getPropertyValue("--hc-tip-top")) - (r.top + r.bottom) / 2);
    })).toBeLessThan(1);
  });

  test("readable in every theme, light and dark", async ({ app, files }) => {
    const page = await open(app);
    await files.answerOpen(made(files, "Mein Hof.hdr"));
    await page.getByTestId("own-light-add").click();
    await expect(page.getByTestId("own-light-image")).toBeVisible();
    await page.getByTestId("render-finer").click();
    for (const mode of ["light", "dark"] as const)
      for (const theme of themeKeys) {
        await chooseTheme(page, theme, mode);
        const found = await readContrast(page, [
          { name: "title", selector: "[data-testid=own-light-chosen] > span:nth-of-type(2) > span:first-child", need: 4.5 },
          { name: "name", selector: "[data-testid=own-light-second]", need: 4.5 },
          { name: "replace", selector: "[data-testid=own-light-replace]", need: 3 },
          { name: "remove", selector: "[data-testid=own-light-remove]", need: 3 },
        ]);
        for (const f of found) expect(f.ratio, `${theme} ${mode}: ${f.name}`).toBeGreaterThanOrEqual(f.need);
        if (theme === themeKeys[0] && mode === "dark") await shot(page, "31-eigenes-licht-dark");
      }
  });

  for (const lang of ["en", "es", "fr", "it", "ru"] as const) {
    test(`the row fits (${lang})`, async ({ app, files }) => {
      const page = await open(app, { lang, width: 1024 });
      const cut = () => page.getByTestId("render-moods").evaluate((s) => [...s.querySelectorAll<HTMLElement>("span")].filter((e) => getComputedStyle(e).textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth).map((e) => e.textContent));
      expect(await cut()).toEqual([]);
      await files.answerOpen(made(files, "Mein Hof.hdr"));
      await page.getByTestId("own-light-add").click();
      await expect(page.getByTestId("own-light-image")).toBeVisible();
      expect(await cut()).toEqual([]);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.ownLight.set({ picture: { name: "Mein Hof", checksum: "b".repeat(64), width: 512, height: 256, state: "lost", thumbnail: null } }));
      await expect(page.getByTestId("own-light")).toHaveAttribute("data-state", "lost");
      expect(await cut()).toEqual([]);
    });
  }

  test("pictures of the panel with a real room", async ({ app, files }) => {
    test.skip(!SHOTS || LOOKS.length === 0, "only for looking at it");
    const page = await open(app);
    await files.answerOpen(made(files, basename(LOOKS[0]!)));
    await page.getByTestId("own-light-add").click();
    await expect(page.getByTestId("own-light-image")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("render-transparent").check();
    await page.getByTestId("render-transparent").focus();
    await shot(page, "38-ohne-hintergrund");
  });
});
