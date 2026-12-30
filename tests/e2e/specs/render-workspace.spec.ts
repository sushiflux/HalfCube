// The render workspace in the real program with the stand-in picture program: from the model to a picture and back, by mouse and keyboard; light, shape and lens; the
// picture that goes on while one builds; saving, copying, deleting; what is said when the memory is not enough; and that nothing moves or gets cut off.
import type { Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RENDER_QUALITIES, RENDER_SIZES } from "../../../app/src/render/output.ts";
import { expect, test } from "../support/files.ts";
import { readContrast, type ContrastTarget } from "../support/contrast.ts";
import { boxOn, cylinderOn, documentWith, look, openScene, sphereOn, type V3 } from "../support/inspect.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

const SHOTS = process.env.HALFCUBE_RENDER_SHOTS;

interface Picture { checksum: string; width: number; height: number; stopped: boolean; mood: string; transparent: boolean }
interface Hooks {
  __halfcube: {
    model: {
      commands: { run(id: string, params?: object): Promise<{ ok: boolean }> };
      document: { getSnapshot(): { render?: Record<string, unknown> }; undo(): void; isDirty: boolean };
      render: { getState(): { phase: string; job: { part: number } | null; failure: { reason: string } | null } };
      pictures: { list(): Picture[] };
    };
    viewport: { getCameraPose(): { eye: number[]; target: number[]; projection: string } };
  };
}

type App = Parameters<typeof openScene>[0];
interface Options { mode?: "light" | "dark"; width?: number; height?: number; lang?: "de" | "en" | "es" | "fr" | "it" | "ru"; theme?: string; workspace?: boolean }

const product = () =>
  documentWith(
    [
      cylinderOn("f1", "Dose", [-30, 20], 104, 74, { body: "b1" }),
      sphereOn("f2", "Kugel", [58, -22], 60, { body: "b2" }),
      boxOn("f3", "Platte", [12, -66], [44, 30, 14], { body: "b3" }),
    ],
    [
      { id: "b1", name: "Dose", createdBy: "f1" },
      { id: "b2", name: "Kugel", createdBy: "f2" },
      { id: "b3", name: "Platte", createdBy: "f3" },
    ],
  );

async function open(page: Page, app: App, o: Options = {}): Promise<void> {
  await openScene(app, await page.context().newCDPSession(page), product(), 3, { lang: o.lang ?? "de", scale: 1, mode: o.mode ?? "light", ...(o.theme ? { theme: o.theme } : {}), size: { width: o.width ?? 1440, height: o.height ?? 900 } });
  await look(page, [0, 0, 30], [0.45, -1, 0.35] as V3, 620);
  if (o.workspace !== false) await choose(page, "render");
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function choose(page: Page, id: "design" | "animation" | "render"): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", id);
}

const misbehave = (app: App, how: string) =>
  app.electron.evaluate((_, mode) => {
    process.env.HALFCUBE_TEST_RENDER = mode;
  }, how);
const setupOf = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().render ?? null);
const undo = (page: Page) => page.evaluate(() => void (window as unknown as Hooks).__halfcube.model.commands.run("edit.undo"));
const pictures = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.pictures.list().map(({ checksum, width, height, stopped, mood, transparent }) => ({ checksum, width, height, stopped, mood, transparent })));
const pose = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getCameraPose());
const jobRuns = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().job !== null);
const stage = (page: Page) => page.getByTestId("render-stage");
const message = (page: Page) => page.getByTestId("status-message");
const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

/** The smallest and quickest picture. */
async function smallDraft(page: Page): Promise<void> {
  await page.getByTestId("render-choose").click();
  await page.getByTestId("render-quality-draft").click();
  await page.getByTestId("render-size-small").click();
  await page.keyboard.press("Escape");
}
async function makePicture(page: Page): Promise<void> {
  await page.getByTestId("render-start").click();
  await expect(stage(page)).toHaveAttribute("data-shown", "picture", { timeout: 60_000 });
}

test.describe("the render workspace", () => {
  test.beforeEach(() => test.setTimeout(240_000));
  // The program is shared with the specs that follow.
  test.afterEach(({ app }) =>
    app.electron.evaluate(() => {
      delete process.env.HALFCUBE_TEST_RENDER;
    }),
  );

  for (const mode of ["light", "dark"] as const) {
    test(`from the model to a picture and back (${mode})`, async ({ app, files }) => {
      const { page } = app;
      // The picture program reads it when it starts, which is when the workspace opens.
      await misbehave(app, "slow");
      await open(page, app, { mode, workspace: false });
      const before = await pose(page);
      await choose(page, "render");
      await expect(page.getByTestId("tab-render")).toHaveText("Bild");
      await expect(page.getByTestId("render-frame")).toBeVisible();
      await expect(page.getByTestId("render-empty")).toHaveText("Deine Bilder und Filme erscheinen hier.");
      await expect(page.getByTestId("timeline")).toBeHidden();
      expect(await pose(page)).toEqual(before);
      await shot(page, `${mode}-01-ruhe`);

      await page.getByTestId("render-choose").click();
      await expect(page.getByTestId("render-size-fullHd")).toContainText("1920 × 1080");
      await expect(page.getByTestId("render-time")).toHaveText("Wie lange es dauert, steht hier nach dem ersten Bild.");
      await shot(page, `${mode}-02-qualitaet`);
      // Every size and quality is there; neither the longest choice nor the shortest changes the size of the button.
      await expect(page.locator("[data-testid^=render-size-]")).toHaveText([/HD.*1280 × 720/, /Full HD.*1920 × 1080/, /WQHD.*2560 × 1440/, /4K.*3840 × 2160/]);
      const button = await boxOf(page, "render-split");
      for (const q of RENDER_QUALITIES)
        for (const s of RENDER_SIZES) {
          await page.getByTestId(`render-quality-${q}`).click();
          await page.getByTestId(`render-size-${s}`).click();
          expect(await boxOf(page, "render-split")).toEqual(button);
        }
      // The menu stays while one chooses, and the button says it.
      await page.getByTestId("render-quality-draft").click();
      await page.getByTestId("render-size-small").click();
      await expect(page.getByTestId("render-choice")).toHaveText("Entwurf · HD");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("render-menu")).toBeHidden();
      await expect(page.getByTestId("render-choose")).toBeFocused();

      const places = async () => Promise.all(["render-split", "render-light", "render-strip", "viewport-host", "status-bar"].map((id) => boxOf(page, id)));
      const still = await places();
      const frame = await boxOf(page, "render-frame");
      await page.getByTestId("render-start").click();
      await expect(stage(page)).toHaveAttribute("data-shown", "job");
      await expect(page.getByTestId("render-start")).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByTestId("render-sheet")).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => Number.parseInt((await page.getByTestId("render-percent").textContent())!, 10), { timeout: 30_000 }).toBeGreaterThan(4);
      await shot(page, `${mode}-03-rechnet`);
      expect(await places()).toEqual(still);
      // The picture lies where the frame was.
      const sheet = await boxOf(page, "render-sheet");
      for (const side of ["x", "y", "width", "height"] as const) expect(sheet[side]).toBeCloseTo(frame[side], 0);
      await expect(stage(page)).toHaveAttribute("data-shown", "picture", { timeout: 90_000 });
      await expect(page.getByTestId("render-facts")).toHaveText("StudioEntwurf · 1280 × 720");
      await expect(page.getByTestId("render-unsaved")).toContainText("Neue Bilder bleiben nur, wenn du das Projekt speicherst.");
      await shot(page, `${mode}-04-fertig`);
      expect(await places()).toEqual(still);
      // Measured now.
      await page.getByTestId("render-choose").click();
      await expect(page.getByTestId("render-time")).toHaveText(/^So hat das letzte Bild \d+ (s|min) gedauert\.$/);
      await page.keyboard.press("Escape");

      // Saving the project keeps the pictures, so the note goes.
      await files.answerSave(files.path(`render-${mode}.hcube`));
      await page.keyboard.press("Control+s");
      await expect(page.getByTestId("render-unsaved")).toBeHidden({ timeout: 20_000 });

      // Esc: the model again; the strip brings the picture back; a drag over it turns the model at once.
      await page.keyboard.press("Escape");
      await expect(stage(page)).toHaveAttribute("data-shown", "model");
      await page.getByTestId("render-strip").getByRole("radio").nth(1).click();
      await expect(stage(page)).toHaveAttribute("data-shown", "picture");
      const at = await boxOf(page, "render-sheet");
      const x = at.x + at.width / 2, y = at.y + at.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(x + 30, y + 10, { steps: 3 });
      await page.mouse.move(x + 90, y + 20, { steps: 5 });
      await page.mouse.up({ button: "middle" });
      await expect(stage(page)).toHaveAttribute("data-shown", "model");
      await expect.poll(() => pose(page)).not.toEqual(before);

      await choose(page, "design");
      await expect(page.getByTestId("render-strip")).toBeHidden();
      await expect(page.getByTestId("timeline")).toBeVisible();
      await expect(page.getByTestId("navbar").getByTestId("nav-grid")).toBeVisible();
    });
  }

  test("light: moods, sliders by mouse and key, one undo step each, and reset", async ({ app }) => {
    const { page } = app;
    await open(page, app);
    await page.getByTestId("render-mood-evening").click();
    await expect.poll(() => setupOf(page)).toMatchObject({ mood: "evening" });
    await shot(page, "light-05-abend");
    await page.getByTestId("render-mood-evening").press("ArrowRight");
    await expect(page.getByTestId("render-mood-dark")).toBeFocused();
    await shot(page, "light-06-dunkel");
    await expect(page.getByTestId("render-light-reset")).toBeHidden();
    await page.getByTestId("render-finer").click();
    const slider = page.getByTestId("render-direction");
    const at = (await slider.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + 12);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width * 0.8, at.y + 12, { steps: 6 });
    // Shown while it is dragged, stored when it is let go.
    expect(Number(await slider.getAttribute("data-value"))).toBeGreaterThan(60);
    expect(await setupOf(page)).toEqual(expect.objectContaining({ direction: 0 }));
    await page.mouse.up();
    await expect.poll(async () => (await setupOf(page))?.direction).toBeGreaterThan(60);
    await undo(page);
    await expect.poll(async () => (await setupOf(page))?.direction).toBe(0);
    await page.getByTestId("render-brightness").press("ArrowRight");
    await expect(page.getByTestId("render-brightness-text")).toHaveText(/^\+5/);
    await page.getByTestId("render-shadow").press("End");
    await expect(page.getByTestId("render-shadow-text")).toHaveText("weich");
    await page.getByTestId("render-warmth").press("Home");
    await expect(page.getByTestId("render-warmth-text")).toHaveText("kühl");
    await page.getByTestId("render-transparent").check();
    await expect(page.getByTestId("render-mirror")).toBeDisabled();
    await expect.poll(() => setupOf(page)).toMatchObject({ mood: "dark", brightness: 5, shadow: 100, warmth: -100, transparent: true });
    await shot(page, "light-07-regler");
    await page.getByTestId("render-light-reset").click();
    await expect.poll(() => setupOf(page)).toMatchObject({ mood: "dark", brightness: 0, shadow: 50, warmth: 0, transparent: false });
    await expect(page.getByTestId("render-light-reset")).toBeHidden();
  });

  test("shape and lens: the frame follows, the camera stays, and the picture has the shape", async ({ app }) => {
    const { page } = app;
    await open(page, app);
    const before = await pose(page);
    await page.getByTestId("tool-renderFormat").click();
    await shot(page, "light-08-format");
    await page.getByTestId("render-format-portrait").click();
    await expect(page.getByTestId("render-badge-format")).toHaveText("Bildausschnitt 4 : 5");
    const frame = await boxOf(page, "render-frame");
    expect(frame.width / frame.height).toBeCloseTo(0.8, 1);
    await page.getByTestId("tool-renderLens").click();
    await page.getByTestId("render-lens-wide").click();
    await expect.poll(() => setupOf(page)).toMatchObject({ aspect: "portrait", focalLength: 24 });
    // The program starts orthographic, where a lens would change nothing.
    expect(before.projection).toBe("orthographic");
    await expect.poll(async () => (await pose(page)).projection).toBe("perspective");
    await page.getByTestId("render-blur").press("PageUp");
    await expect.poll(() => setupOf(page)).toMatchObject({ blur: 25 });
    await shot(page, "light-09-objektiv");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("render-lens")).toBeHidden();
    const now = await pose(page);
    now.eye.forEach((v, i) => expect(v).toBeCloseTo(before.eye[i]!, 3));
    await page.getByTestId("render-transparent").check();
    await smallDraft(page);
    await makePicture(page);
    expect(await pictures(page)).toMatchObject([{ width: 720, height: 900, transparent: true }]);
    await shot(page, "light-10-ohne-hintergrund");
    await choose(page, "design");
    await expect.poll(async () => (await pose(page)).projection).toBe("orthographic");
    (await pose(page)).eye.forEach((v, i) => expect(v).toBeCloseTo(before.eye[i]!, 3));
  });

  test("a picture goes on while one builds, and the status bar leads back to it", async ({ app }) => {
    const { page } = app;
    await misbehave(app, "slow");
    await open(page, app);
    await smallDraft(page);
    await page.getByTestId("render-start").click();
    await expect(page.getByTestId("render-sheet")).toBeVisible({ timeout: 30_000 });
    await choose(page, "design");
    await expect(page.getByTestId("status-render")).toContainText("Bild entsteht");
    expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("parameter.add", { name: "Breite", value: "10" }))).toMatchObject({ ok: true });
    await shot(page, "light-11-nebenher");
    await page.getByTestId("status-render").click();
    await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", "render");
    await expect(stage(page)).toHaveAttribute("data-shown", "job");
    await choose(page, "animation");
    await expect(page.getByTestId("status-render")).toBeVisible();
    await expect(message(page)).toHaveText("Das Bild ist fertig. Du findest es im Bereich Rendern.", { timeout: 90_000 });
    await expect(page.getByTestId("status-render")).toBeHidden();
    expect(await pictures(page)).toHaveLength(1);
    await choose(page, "render");
    await expect(stage(page)).toHaveAttribute("data-shown", "picture");
  });

  test("cancelling keeps what is there; save, copy and delete", async ({ app, files }) => {
    const { page } = app;
    await misbehave(app, "slow");
    await open(page, app);
    await smallDraft(page);
    await page.getByTestId("render-start").click();
    await expect(page.getByTestId("render-sheet")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("render-cancel").click();
    await expect.poll(() => jobRuns(page), { timeout: 20_000 }).toBe(false);
    await expect(message(page)).toHaveText("Abgebrochen. Das Bild bleibt so, wie es bis dahin war.");
    await expect(page.getByTestId("render-facts")).toContainText(/^Abgebrochen bei \d+/);
    expect(await pictures(page)).toMatchObject([{ stopped: true }]);
    await shot(page, "light-12-abgebrochen");

    const target = files.path("Bild.png");
    await files.answerSave(target);
    await page.getByTestId("render-save").click();
    await expect(message(page)).toHaveText("Gespeichert als Bild.png.");
    expect(existsSync(target)).toBe(true);
    expect(readFileSync(target).subarray(1, 4).toString("latin1")).toBe("PNG");

    await page.getByTestId("render-copy").click();
    await expect(page.getByTestId("render-copy")).toHaveAttribute("data-copy-state", "copied");

    await page.getByTestId("render-delete").click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("Das lässt sich nicht rückgängig machen.");
    await shot(page, "light-13-loeschen");
    await page.keyboard.press("Escape");
    await expect(question).toBeHidden();
    expect(await pictures(page)).toHaveLength(1);
    // The keyboard in the strip: the tile, Delete, the question.
    await page.getByTestId("render-strip").getByRole("radio").nth(1).focus();
    await page.keyboard.press("Delete");
    await question.getByRole("button", { name: "Löschen" }).click();
    await expect.poll(async () => (await pictures(page)).length).toBe(0);
    await expect(stage(page)).toHaveAttribute("data-shown", "model");
  });

  test("too little memory: the next smaller size is offered and works", async ({ app }) => {
    const { page } = app;
    // The picture program reads it when it starts, which is when the workspace opens.
    await misbehave(app, "memory");
    await open(page, app);
    await page.getByTestId("render-start").click();
    await expect(page.getByTestId("render-failure")).toContainText("HC-RENDER-003", { timeout: 30_000 });
    await expect(page.getByTestId("render-smaller")).toHaveText("In HD rendern");
    await expect(page.getByTestId("render-tile-failure")).toHaveAttribute("aria-checked", "true");
    await shot(page, "light-14-speicher");
    // A program that starts afresh is well again.
    await misbehave(app, "");
    await choose(page, "design");
    await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().phase)).toBe("off");
    await choose(page, "render");
    await page.getByTestId("render-tile-failure").click();
    await page.getByTestId("render-smaller").click();
    await expect(stage(page)).toHaveAttribute("data-shown", "picture", { timeout: 60_000 });
    await expect(page.getByTestId("render-choice")).toHaveText("Standard · HD");
    await expect(page.getByTestId("render-tile-failure")).toBeHidden();
  });

  test("help, search and settings know the workspace", async ({ app }) => {
    const { page } = app;
    await open(page, app);
    await page.getByTestId("hint-button").click();
    await expect(page.getByTestId("hint-layer")).toHaveAttribute("data-view", "render");
    for (const title of ["Was aufs Bild kommt", "Das Licht", "Leuchten", "Rendern", "Deine Bilder und Filme", "Hilfe"]) {
      await expect(page.getByTestId("hint-title")).toHaveText(title);
      await shot(page, `light-15-hinweis-${title.replaceAll(" ", "-").toLowerCase()}`);
      if (title !== "Hilfe") await page.getByTestId("hint-next").click();
    }
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("hint-layer")).toHaveCount(0);
    // The search finds the tools of the tab and runs them.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("s");
    await expect(page.getByTestId("command-search-input")).toBeFocused();
    await page.keyboard.type("Objektiv");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("render-lens")).toBeVisible();
    await page.keyboard.press("Escape");
    // The letters of the design tools do nothing here.
    await page.keyboard.press("e");
    await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", "render");
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await openScene(app, await page.context().newCDPSession(page), product(), 3, { lang: "de", scale: 1, query: "&settings=graphics", size: { width: 1440, height: 900 } });
    // With one device there is nothing to choose.
    await expect(page.getByTestId("setting-graphics-individual")).toBeVisible();
    await expect(page.getByTestId("setting-render-device")).toHaveCount(0);
  });

  test("a saved view and another appearance, right from the tab", async ({ app }) => {
    const { page } = app;
    await open(page, app);
    await expect(page.getByTestId("tool-renderView")).toBeDisabled();
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.commands.run("view.add", { name: "Schräg" }));
    const saved = await pose(page);
    await look(page, [0, 0, 30], [0, -1, 0.1] as V3, 900);
    await page.getByTestId("tool-renderView").click();
    await shot(page, "light-17-ansicht");
    await page.getByTestId("render-views").getByRole("menuitem", { name: "Schräg" }).click();
    await expect.poll(async () => Math.hypot(...(await pose(page)).eye.map((v, i) => v - saved.eye[i]!))).toBeLessThan(1);
    // The appearance: a click on a body, the tool, the tab beside the model; no dialog comes.
    const area = await boxOf(page, "render-frame");
    await page.mouse.click(area.x + area.width * 0.46, area.y + area.height * 0.42);
    await page.getByTestId("tool-renderAppearance").click();
    await expect(page.getByTestId("surface-panel")).toBeVisible();
    await expect(page.getByTestId("tool-renderAppearance")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);
    await shot(page, "light-18-erscheinungsbild");
    await page.getByTestId("render-tab-light").click();
    await expect(page.getByTestId("render-light")).toBeVisible();
    await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", "render");
  });

  test("a 4K picture: the strip holds a small one, and the window goes on answering", async ({ app }) => {
    const { page } = app;
    await open(page, app);
    await page.getByTestId("render-choose").click();
    await page.getByTestId("render-quality-draft").click();
    await page.getByTestId("render-size-4k").click();
    await page.keyboard.press("Escape");
    const canvasOf = (tile: string) => page.locator(`${tile} canvas`).evaluateAll((all) => all.map((c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]));
    await page.getByTestId("render-start").click();
    await expect.poll(() => canvasOf("[data-testid=render-tile-job]")).toEqual([[242, 136]]);
    await expect(stage(page)).toHaveAttribute("data-shown", "picture", { timeout: 240_000 });
    expect((await pictures(page)).map((p) => [p.width, p.height])).toEqual([[3840, 2160]]);
    await expect.poll(() => canvasOf("[data-tile]")).toEqual([[242, 136]]);
    // Scrolling the strip and changing between model and picture with the picture there: the longest wait for a frame.
    const longest = await page.evaluate(async () => {
      const tiles = [...document.querySelectorAll<HTMLElement>("[data-tile]")];
      let worst = 0;
      let before = performance.now();
      for (let i = 0; i < 60; i++) {
        if (i % 10 === 0) tiles[(i / 10) % tiles.length]!.click();
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        worst = Math.max(worst, now - before);
        before = now;
      }
      return worst;
    });
    console.log(`[render-workspace] longest frame with a 4K picture: ${longest.toFixed(0)} ms`);
    expect(longest).toBeLessThan(500);
    await shot(page, "light-19-4k");
  });

  test("contrast in every theme, light and dark", async ({ app }) => {
    test.setTimeout(480_000);
    const { page } = app;
    const id = (name: string, need = 4.5, border = false): ContrastTarget => ({ name, selector: `[data-testid="${name}"]`, need, border });
    const low: string[] = [];
    for (const theme of ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"]) {
      for (const mode of ["light", "dark"] as const) {
        await open(page, app, { theme, mode });
        await page.getByTestId("render-finer").click();
        const check = async (targets: ContrastTarget[]) => {
          for (const r of await readContrast(page, targets)) if (r.ratio < r.need) low.push(`${theme} ${mode} ${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background})`);
        };
        await check([id("render-start"), id("render-choice"), id("render-empty"), id("render-badge-format"), id("render-badge", 3, true), id("render-direction-text"), id("render-finer"), id("render-mood-studio"), id("render-mood-dark"), id("render-mood-dark", 3, true)]);
        await smallDraft(page);
        await makePicture(page);
        await check([id("render-facts"), { name: "size", selector: '[data-testid="render-facts"] span', need: 4.5 }, id("render-save"), id("render-save", 3, true), id("render-copy"), id("render-delete", 3), id("render-unsaved")]);
        await shot(page, `thema-${theme}-${mode}`);
      }
    }
    expect(low).toEqual([]);
  });

  test("the buttons beside the navigator lie on the line of the badge, clear of the frame", async ({ app }) => {
    const { page } = app;
    for (const [width, height] of [[NARROWEST_WIDTH, 700], [1280, 800], [1440, 900]] as const) {
      await open(page, app, { width, height });
      const frame = await boxOf(page, "render-frame"), badge = await boxOf(page, "render-badge");
      const home = await boxOf(page, "nav-home-group"), other = await boxOf(page, "nav-opposite-group");
      expect(frame.y - (home.y + home.height), `${width}`).toBeGreaterThanOrEqual(8);
      expect(frame.y - (other.y + other.height), `${width}`).toBeGreaterThanOrEqual(8);
      expect(home.x, `${width}`).toBeGreaterThanOrEqual(badge.x + badge.width);
      expect(frame.y - (badge.y + badge.height), `${width}`).toBeGreaterThanOrEqual(8);
      await shot(page, `light-20-knoepfe-${width}`);
    }
  });

  test("the narrowest window: one row in every language, nothing cut off or on top of each other", async ({ app }) => {
    const { page } = app;
    for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
      await open(page, app, { width: NARROWEST_WIDTH, height: 700, lang });
      expect(await page.getByTestId("tool-row").evaluate((el) => (el as HTMLElement).offsetHeight), lang).toBe(64);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), lang).toBeLessThanOrEqual(NARROWEST_WIDTH);
      for (const id of ["render-split", "render-light", "render-strip", "render-badge"]) {
        const b = await boxOf(page, id);
        expect(b.x + b.width, `${lang} ${id}`).toBeLessThanOrEqual(NARROWEST_WIDTH);
      }
      const badge = await boxOf(page, "render-badge");
      expect((await boxOf(page, "nav-home-group")).x, lang).toBeGreaterThanOrEqual(badge.x + badge.width);
      expect((await boxOf(page, "render-frame")).y, lang).toBeGreaterThanOrEqual(badge.y + badge.height + 8);
      await page.getByTestId("render-finer").click();
      expect(await page.getByTestId("render-light").evaluate((el) => [...el.querySelectorAll("span,button,h2,h3")].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline").map((x) => x.textContent)), lang).toEqual([]);
      await shot(page, `schmal-${lang}`);
      // The menu: one line for every quality and size.
      await page.getByTestId("render-choose").click();
      const rows = await page.locator("[data-testid=render-menu] [data-testid^=render-quality-], [data-testid=render-menu] button[data-testid^=render-size-]").evaluateAll((all) => all.map((row) => (row as HTMLElement).offsetHeight));
      expect(rows, lang).toEqual(Array.from({ length: RENDER_QUALITIES.length + RENDER_SIZES.length }, () => 32));
      await shot(page, `schmal-${lang}-menue`);
      await page.keyboard.press("Escape");
      await smallDraft(page);
      await makePicture(page);
      const bar = await boxOf(page, "render-bar"), view = await boxOf(page, "viewport-host");
      expect(bar.x, lang).toBeGreaterThanOrEqual(view.x);
      expect(bar.x + bar.width, lang).toBeLessThanOrEqual(view.x + view.width);
      expect(await page.getByTestId("render-bar").evaluate((el) => el.scrollWidth - el.clientWidth), lang).toBeLessThanOrEqual(0);
      await shot(page, `schmal-${lang}-bild`);
    }
  });
});
