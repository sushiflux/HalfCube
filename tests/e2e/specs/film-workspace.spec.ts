// Films in the render workspace of the real program with the stand-in picture program, by mouse and keyboard: chosen at the button, set up beside the model, turned
// as a preview, started, watched growing, paused, gone on with, played, saved and deleted; and that nothing is cut off in the narrowest window in any language.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { FilmState } from "../../../app/src/film/types.ts";
import { openVideoScene } from "../support/animation-video.ts";
import { readContrast, type ContrastTarget } from "../support/contrast.ts";
import { expect, test } from "../support/files.ts";
import { boxOn, cylinderOn, documentWith, look, openScene, type V3 } from "../support/inspect.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { readMp4 } from "../support/video.ts";
import { closeWindowWithEsc, openWindowWithoutFocus } from "../support/window-on-top.ts";

const SHOTS = process.env.HALFCUBE_FILM_SHOTS;

interface Hooks {
  __halfcube: {
    model: { films: { getState(): FilmState }; pictures: { list(): unknown[] } };
    viewport: { getCameraPose(): { eye: number[] } };
  };
}

type App = Parameters<typeof openScene>[0];
interface Options { mode?: "light" | "dark"; width?: number; height?: number; lang?: "de" | "en" | "es" | "fr" | "it" | "ru" }

const product = () =>
  documentWith(
    [cylinderOn("f1", "Dose", [-30, 20], 104, 74, { body: "b1" }), boxOn("f2", "Platte", [12, -66], [44, 30, 14], { body: "b2" })],
    [
      { id: "b1", name: "Dose", createdBy: "f1" },
      { id: "b2", name: "Platte", createdBy: "f2" },
    ],
  );

const films = (page: Page): Promise<FilmState> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.films.getState());
const film = async (page: Page) => (await films(page)).films[0]!;

async function workspace(page: Page, id: "design" | "render"): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", id);
}

async function open(page: Page, app: App, o: Options = {}): Promise<void> {
  await openScene(app, await page.context().newCDPSession(page), product(), 2, { lang: o.lang ?? "de", scale: 1, mode: o.mode ?? "light", size: { width: o.width ?? 1440, height: o.height ?? 900 } });
  await look(page, [0, 0, 30], [0.45, -1, 0.35] as V3, 620);
  await workspace(page, "render");
  // Films of an earlier test are still on this PC.
  await page.evaluate(async () => {
    const { model } = (window as unknown as { __halfcube: { model: { films: { getState(): { films: { id: string }[]; loaded: boolean }; delete(id: string): Promise<unknown> } } } }).__halfcube;
    for (const f of model.films.getState().films) await model.films.delete(f.id);
  });
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** The smallest, quickest and shortest turn, chosen at the button and beside the model. */
async function turntable(page: Page): Promise<void> {
  await page.getByTestId("render-choose").click();
  await page.getByTestId("render-make-turntable").click();
  await page.getByTestId("render-quality-draft").click();
  await page.getByTestId("render-size-small").click();
  await page.keyboard.press("Escape");
  await page.getByTestId("film-seconds").fill("3");
  await page.getByTestId("film-seconds").blur();
}

/** Every element whose words do not fit into it. */
const cutOff = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((root) =>
    [root, ...root.querySelectorAll("span,button,p,b,h4")]
      .filter((x) => !x.closest("[aria-hidden=true], .invisible") && getComputedStyle(x).display !== "inline" && x.scrollWidth > x.clientWidth + 1 && !x.matches("[role=slider], input"))
      .map((x) => x.textContent),
  );

test.describe("films in the render workspace", () => {
  test.beforeEach(() => test.setTimeout(420_000));
  // The program is shared with the specs that follow: no film of these may stay behind.
  test.afterEach(({ app }) =>
    app.page.evaluate(async () => {
      const films = (window as unknown as { __halfcube?: { model?: { films?: { getState(): { films: { id: string }[] }; delete(id: string): Promise<unknown> } } } }).__halfcube?.model?.films;
      for (const film of films?.getState().films ?? []) await films!.delete(film.id);
    }),
  );

  for (const mode of ["light", "dark"] as const) {
    test(`a turntable from the menu to a saved video (${mode})`, async ({ app, files }) => {
      const { page } = app;
      await open(page, app, { mode });
      const button = async () => (await page.getByTestId("render-start").boundingBox())!.width;
      const wide = await button();
      await page.getByTestId("render-choose").click();
      await shot(page, `${mode}-01-menu-picture`);
      await page.getByTestId("render-make-turntable").click();
      await expect(page.getByTestId("render-start-label")).toHaveText("Drehteller rendern");
      expect(await button()).toBe(wide);
      await expect(page.getByTestId("film-estimate")).toHaveCount(2);
      await shot(page, `${mode}-02-menu-turntable`);
      await page.getByTestId("render-quality-draft").click();
      await page.getByTestId("render-size-small").click();
      await page.keyboard.press("Escape");

      // The tab of the film is in front; the duration is checked while it is typed.
      await expect(page.getByTestId("film-panel")).toBeVisible();
      const seconds = page.getByTestId("film-seconds");
      await seconds.fill("99");
      await expect(page.getByTestId("film-seconds-rule")).toBeVisible();
      expect((await films(page)).settings.seconds).toBe(8);
      await seconds.fill("3");
      await expect(page.getByTestId("film-seconds-rule")).toBeHidden();
      await seconds.blur();
      expect((await films(page)).settings.seconds).toBe(3);
      await page.getByTestId("film-direction-right").click();
      expect((await films(page)).settings.direction).toBe("right");

      // The preview turns the parts and leaves them where they were; no film comes of it.
      const eye = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getCameraPose().eye);
      await page.getByTestId("film-preview").click();
      await expect(page.getByTestId("film-preview")).toHaveAttribute("aria-pressed", "true");
      await shot(page, `${mode}-03-preview`);
      // With a window on top, Esc closes the window and the preview goes on.
      await openWindowWithoutFocus(page);
      await closeWindowWithEsc(page);
      await expect(page.getByTestId("film-preview")).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("film-preview")).toHaveAttribute("aria-pressed", "false");
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getCameraPose().eye)).toEqual(eye);
      expect((await films(page)).films).toEqual([]);

      // Without a measured picture the time is unknown; a trial picture measures it and is no picture of the project.
      const panel = page.getByTestId("film-panel");
      if (await panel.getByTestId("film-trial").isVisible()) {
        await shot(page, `${mode}-04-unknown`);
        await panel.getByTestId("film-trial").click();
        await expect(panel.getByTestId("film-estimate-time")).toBeVisible({ timeout: 60_000 });
        await expect(page.getByTestId("render-stage")).toHaveAttribute("data-shown", "model");
        expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.pictures.list().length)).toBe(0);
      }
      await expect(page.getByTestId("render-duration")).toContainText("etwa");
      await shot(page, `${mode}-05-estimate`);

      await page.getByTestId("render-start").click();
      await expect(page.getByTestId("render-stage")).toHaveAttribute("data-shown", "film");
      await expect(page.getByTestId("render-start")).toHaveAttribute("aria-disabled", "true");
      const tile = page.locator("[data-testid^=render-tile-film-]").first();
      await expect(tile).toContainText("Drehteller");
      await expect.poll(async () => (await film(page)).done, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
      await expect(tile).toContainText("%");
      await shot(page, `${mode}-06-running`);

      // In another workspace the status bar says that it goes on, and leads back.
      await workspace(page, "design");
      await expect(page.getByTestId("status-film")).toBeVisible();
      await shot(page, `${mode}-07-chip`);
      await page.getByTestId("status-film").click();
      await expect(page.getByTestId("film-bar")).toBeVisible();

      await page.getByTestId("film-pause").click();
      await expect(page.getByTestId("film-resume")).toBeVisible();
      const done = (await film(page)).done;
      await page.getByTestId("film-play").click();
      await expect.poll(async () => Number(await page.getByTestId("film-picture").getAttribute("data-at"))).toBeGreaterThan(0);
      await page.getByTestId("film-play").click();
      await page.getByTestId("film-place").focus();
      await page.keyboard.press("End");
      await expect(page.getByTestId("film-picture")).toHaveAttribute("data-at", String(done - 1));
      await shot(page, `${mode}-08-paused`);

      // What is there can be saved before the film is finished.
      const part = files.path(`part-${mode}.mp4`);
      await files.answerSave(part);
      await page.getByTestId("film-save").click();
      await expect(page.getByTestId("status-message")).toContainText("Gespeichert als", { timeout: 60_000 });
      expect(readMp4(part).samples).toHaveLength(done);

      await page.getByTestId("film-resume").click();
      await expect.poll(async () => (await film(page)).phase, { timeout: 200_000 }).toBe("finished");
      await expect(page.getByTestId("film-status")).toContainText("Fertig");
      await expect(tile).not.toContainText("%");
      await shot(page, `${mode}-09-finished`);
      const whole = files.path(`whole-${mode}.mp4`);
      await files.answerSave(whole);
      await page.getByTestId("film-save").click();
      await expect.poll(() => (async () => readMp4(whole).samples.length)().catch(() => 0), { timeout: 60_000 }).toBe(90);

      const check: ContrastTarget[] = [
        { name: "facts", selector: '[data-testid="film-status"]', need: 4.5 },
        { name: "save", selector: '[data-testid="film-save"]', need: 4.5 },
        { name: "time", selector: '[data-testid="film-time"]', need: 4.5 },
        { name: "tab", selector: '[data-testid="render-tab-film"]', need: 4.5 },
      ];
      expect((await readContrast(page, check)).filter((r) => r.ratio < r.need).map((r) => `${r.name} ${r.ratio.toFixed(2)}`)).toEqual([]);

      await page.getByTestId("film-delete").click();
      await expect(page.getByRole("alertdialog").or(page.getByRole("dialog"))).toContainText("Film löschen?");
      await shot(page, `${mode}-10-delete`);
      await page.getByRole("button", { name: "Behalten" }).click();
      expect((await films(page)).films).toHaveLength(1);
      await tile.focus();
      await page.keyboard.press("Delete");
      await page.getByRole("button", { name: "Löschen", exact: true }).click();
      await expect.poll(async () => (await films(page)).films.length).toBe(0);
      await expect(page.getByTestId("render-stage")).toHaveAttribute("data-shown", "model");
    });
  }

  test("a video without an animation says why it cannot be made", async ({ app }) => {
    const { page } = app;
    await open(page, app);
    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-make-animation").click();
    await expect(page.getByTestId("film-no-animation")).toHaveCount(2);
    await shot(page, "light-11-no-animation");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("render-start")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("film-preview")).toHaveCount(0);
    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-make-picture").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("render-start")).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("render-tab-film")).toHaveCount(0);
  });

  test("a video of an animation: chosen beside the model, shown as a preview, started", async ({ app }) => {
    const { page, animation } = await openVideoScene(app);
    await workspace(page, "render");
    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-make-animation").click();
    await page.getByTestId("render-quality-draft").click();
    await page.getByTestId("render-size-small").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId(`film-animation-${animation}`)).toHaveAttribute("aria-checked", "true");

    // The preview plays the animation in the view and leaves parts and camera where they were.
    const pose = () => page.evaluate(() => JSON.stringify((window as unknown as Hooks).__halfcube.viewport.getCameraPose(), (_, v: unknown) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)));
    const before = await pose();
    await page.getByTestId("film-preview").click();
    await expect(page.getByTestId("film-preview")).toHaveAttribute("aria-pressed", "true");
    await shot(page, "light-12-video-preview");
    await expect(page.getByTestId("film-preview")).toHaveAttribute("aria-pressed", "false", { timeout: 30_000 });
    expect(await pose()).toEqual(before);
    expect((await films(page)).films).toEqual([]);

    await page.getByTestId("render-start").click();
    await expect.poll(async () => (await films(page)).films[0]?.done ?? 0, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    expect((await film(page)).kind).toBe("animation");
    await expect(page.locator("[data-testid^=render-tile-film-]").first()).toContainText("Video");
    await shot(page, "light-13-video-running");
    await page.getByTestId("film-delete").click();
    await page.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect.poll(async () => (await films(page)).films.length).toBe(0);
  });

  test("a film is 16 : 9 whatever the format of the pictures, and a video says that it shows every part", async ({ app }) => {
    const { page } = await openVideoScene(app);
    await workspace(page, "render");
    const frame = async () => {
      const box = (await page.getByTestId("render-frame").boundingBox())!;
      return Math.round((box.width / box.height) * 100) / 100;
    };
    await page.getByTestId("tool-renderFormat").click();
    await page.getByTestId("render-format-square").click();
    expect(await frame()).toBe(1);
    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-make-turntable").click();
    await page.getByTestId("render-quality-draft").click();
    await page.getByTestId("render-size-small").click();
    await page.keyboard.press("Escape");
    expect(await frame()).toBe(1.78);
    await expect(page.getByTestId("render-badge-format")).toContainText("16 : 9");
    await expect(page.getByTestId("tool-renderFormat")).toBeDisabled();
    await shot(page, "light-14-film-frame");
    await page.getByTestId("film-preview").click();
    expect(await frame()).toBe(1.78);
    await page.getByTestId("film-preview").click();

    // What start() is told about the frame is what the frame shows.
    await page.evaluate(() => {
      const store = (window as unknown as { __halfcube: { model: { films: { start(view: { share?: number }): Promise<unknown> } } } }).__halfcube.model.films;
      const original = store.start.bind(store);
      store.start = (view) => ((document.body.dataset.share = String(view.share)), original(view));
    });
    const part = (await page.getByTestId("render-frame").boundingBox())!.height / (await page.getByTestId("render-stage").boundingBox())!.height;
    await page.getByTestId("render-start").click();
    await expect.poll(async () => (await films(page)).films.length, { timeout: 60_000 }).toBe(1);
    expect(Number(await page.evaluate(() => document.body.dataset.share))).toBeCloseTo(part, 2);
    await page.getByTestId("film-delete").click();
    await page.getByRole("button", { name: "Löschen", exact: true }).click();

    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-make-picture").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tool-renderFormat")).toBeEnabled();
    expect(await frame()).toBe(1);

    // The note has its room before it is needed: the button under it does not move.
    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-make-animation").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("film-video-whole")).toBeHidden();
    const button = await page.getByTestId("film-preview").boundingBox();
    await workspace(page, "design");
    await page.evaluate((id) => (window as unknown as { __halfcube: { model: { commands: { run(c: string, p: object): Promise<unknown> } } } }).__halfcube.model.commands.run("view.isolate", { kind: "body", id }), "b7");
    await workspace(page, "render");
    await expect(page.getByTestId("film-video-whole")).toBeVisible();
    expect(await page.getByTestId("film-preview").boundingBox()).toEqual(button);
    await shot(page, "light-15-video-isolated");
  });

  test("the narrowest window: nothing cut off in any language", async ({ app }) => {
    const { page } = app;
    const found: string[] = [];
    const note = async (lang: string, id: string) => {
      for (const text of await cutOff(page, id)) found.push(`${lang} ${id}: ${text}`);
    };
    for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
      await open(page, app, { width: NARROWEST_WIDTH, height: 700, lang });
      await turntable(page);
      await page.getByTestId("render-choose").click();
      await note(lang, "render-menu");
      const menu = (await page.getByTestId("render-menu").boundingBox())!;
      expect(menu.x, lang).toBeGreaterThanOrEqual(0);
      expect(menu.y + menu.height, lang).toBeLessThanOrEqual(700);
      await shot(page, `narrow-${lang}-menu`);
      await page.keyboard.press("Escape");
      await note(lang, "film-panel");
      await note(lang, "render-split");
      await shot(page, `narrow-${lang}-panel`);
      expect(await page.getByTestId("tool-row").evaluate((el) => (el as HTMLElement).offsetHeight), lang).toBe(64);
      await page.getByTestId("render-start").click();
      await expect.poll(async () => (await film(page))?.done ?? 0, { timeout: 90_000 }).toBeGreaterThanOrEqual(1);
      await note(lang, "film-bar");
      await shot(page, `narrow-${lang}-running`);
      await page.getByTestId("film-pause").click();
      await expect(page.getByTestId("film-resume")).toBeVisible();
      await note(lang, "film-bar");
      const bar = (await page.getByTestId("film-bar").boundingBox())!, view = (await page.getByTestId("viewport-host").boundingBox())!;
      expect(bar.x, lang).toBeGreaterThanOrEqual(view.x);
      expect(bar.x + bar.width, lang).toBeLessThanOrEqual(view.x + view.width);
      const picture = (await page.getByTestId("film-picture").boundingBox())!;
      expect(picture.y + picture.height, `${lang} picture above bar`).toBeLessThanOrEqual(bar.y + 1);
      await shot(page, `narrow-${lang}-paused`);
    }
    expect(found).toEqual([]);
  });
});
