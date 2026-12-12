// The "Grafik" tab of the settings dialog, in the real program: the quality level and every option reach the open 3D view at once
// (read back through the viewport's getGraphics), one changed option makes the choice custom without losing the own set, the reset,
// the display accuracy rebuilds the model with finer triangles, a reload keeps the tab and every value, and nothing in the dialog
// moves when a choice changes (German and English, at the narrowest window). Runs in the Electron program with the native engine.
import type { Page } from "@playwright/test";
import { graphicsPresets, type GraphicsOptions } from "../../../app/src/viewport/graphics.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNotTruncated, expectNothingMoved, snapshot, type LayoutSnapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

interface Hooks {
  __halfcube: {
    viewport: { getGraphics(): GraphicsOptions } | null;
    model: {
      getModelView(): { revision: number; pending: boolean; bodies: { preview: boolean; volume: number; mesh: { indices: Uint32Array } }[] };
    };
  };
}

async function openMain(app: AppUnderTest, search: string): Promise<void> {
  const { page } = app;
  await app.open(`?screen=main&${search}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as unknown as Hooks).__halfcube?.viewport), undefined, { timeout: 60_000 });
}

const graphics = (page: Page): Promise<GraphicsOptions> => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getGraphics());
const expectGraphics = (page: Page, expected: GraphicsOptions) => expect.poll(() => graphics(page), { message: "the 3D view has these graphics options" }).toEqual(expected);
/** The stored text of a dialog setting in the program's settings file (written in the background, so callers poll). */
const stored = (app: AppUnderTest, key: string) => app.settings.read(`settings.${key}`);

/** The committed body's triangle count, its volume and the revision of the model's last answer. */
const bodyInfo = (page: Page) =>
  page.evaluate(() => {
    const view = (window as unknown as Hooks).__halfcube.model.getModelView();
    const body = view.bodies.find((b) => !b.preview);
    return { revision: view.revision, pending: view.pending, triangles: body ? body.mesh.indices.length / 3 : 0, volume: body?.volume ?? 0 };
  });

/** A cylinder (circle of 20 mm, 10 mm high): a body with curved faces, so the display accuracy shows in its triangles. */
async function makeCylinder(page: Page): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  const drawn = await page.evaluate(() => (window as unknown as { __halfcube: { editor: { addCircle(c: unknown, d: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addCircle({ x: 0, y: 0 }, { value: 20, unit: "mm" }));
  expect(drawn.ok).toBe(true);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-distance").fill("10");
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await bodyInfo(page)).triangles, { message: "the committed body arrived", timeout: 30_000 }).toBeGreaterThan(0);
}

const high = graphicsPresets.high;

/** The individual options sit in a section that is closed at the levels Standard, High and Maximum: opens it (nothing happens when it is open already). */
async function openIndividual(page: Page): Promise<void> {
  const toggle = page.getByTestId("graphics-individual-toggle");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("graphics-individual")).toBeVisible();
}

/**
 * The positions are read as the box plus what the scrolled areas have scrolled; a click that scrolls the dialog's body by a
 * fraction changes that sum by float noise (about 1e-5 px). A hundredth of a pixel is not movement.
 */
const hundredths = (s: LayoutSnapshot): LayoutSnapshot => ({
  ...s,
  boxes: Object.fromEntries(Object.entries(s.boxes).map(([k, b]) => [k, { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 }])),
});

test.describe("the graphics tab", () => {
  test("opens on level High, is in the address, and the view has that level's options", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-graphics").click();
    await expect.poll(() => page.url()).toContain("settings=graphics");
    await expect(page.getByTestId("settings-tab-graphics")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("graphics-quality-high")).toHaveAttribute("aria-checked", "true");
    for (const other of ["standard", "maximum", "custom"]) await expect(page.getByTestId(`graphics-quality-${other}`)).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("graphics-note")).toContainText("apply to the open 3D view at once");
    await expect(page.getByTestId("graphics-quality-help")).toContainText("Like Standard, plus environment light");
    await expect(page.getByTestId("graphics-reset")).toBeDisabled();
    await expect(page.getByTestId("display-accuracy-normal")).toHaveAttribute("aria-checked", "true");
    // The individual options are in a section that is closed at a level: the level bar and the accuracy are what is shown.
    await expect(page.getByTestId("graphics-individual-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("graphics-individual-toggle")).toContainText("Adjust individually");
    await expect(page.getByTestId("graphics-individual")).toHaveCount(0);
    await expect(page.getByTestId("graphics-environment")).toHaveCount(0);
    await openIndividual(page);
    // The controls show the values of the level that applies.
    await expect(page.getByTestId("graphics-environment")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-shadowMapSize-2048")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-resolutionScale-1")).toHaveAttribute("aria-checked", "true");
    await expectGraphics(page, high);
    expect(app.errors).toEqual([]);
  });

  test("a level reaches the open view at once; the own set survives the levels", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en&settings=graphics");
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    await openIndividual(page);

    await page.getByTestId("graphics-quality-standard").click();
    await expectGraphics(page, graphicsPresets.standard);
    await expect(page.getByTestId("graphics-environment")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("graphics-shadowMapSize-1024")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => stored(app, "graphicsQuality")).toBe("standard");

    await page.getByTestId("graphics-quality-maximum").click();
    await expectGraphics(page, graphicsPresets.maximum);
    await expect(page.getByTestId("graphics-resolutionScale-2")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-shadowMapSize-4096")).toHaveAttribute("aria-checked", "true");

    // One option from level Maximum: the choice becomes custom, the others keep what the level showed.
    await page.getByTestId("graphics-environment").click();
    const custom: GraphicsOptions = { ...graphicsPresets.maximum, environment: false };
    await expectGraphics(page, custom);
    await expect(page.getByTestId("graphics-quality-custom")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-quality-maximum")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("graphics-quality-help")).toContainText("started from the level “Maximum”");
    await expect(page.getByTestId("graphics-reset")).toBeEnabled();
    await expect.poll(() => stored(app, "graphicsQuality")).toBe("custom");
    await expect.poll(() => stored(app, "graphicsBase")).toBe("maximum");

    // A level in between does not lose the own set, "Custom" brings it back.
    await page.getByTestId("graphics-quality-standard").click();
    await expectGraphics(page, graphicsPresets.standard);
    await expect(page.getByTestId("graphics-reset")).toBeDisabled();
    await page.getByTestId("graphics-quality-custom").click();
    await expectGraphics(page, custom);
    await expect(page.getByTestId("graphics-environment")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("graphics-resolutionScale-2")).toHaveAttribute("aria-checked", "true");

    // The reset goes back to the level the own set started from, with its values.
    await page.getByTestId("graphics-reset").click();
    await expectGraphics(page, graphicsPresets.maximum);
    await expect(page.getByTestId("graphics-quality-maximum")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-environment")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-reset")).toBeDisabled();
    expect(app.errors).toEqual([]);
  });

  test("every option reaches the view; the shadow size is greyed out while the ground shadow is off", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en&settings=graphics");
    await openIndividual(page);
    await page.getByTestId("graphics-toneMapping").click();
    await expectGraphics(page, { ...high, toneMapping: false });
    await page.getByTestId("graphics-resolutionScale-2").click();
    await expectGraphics(page, { ...high, toneMapping: false, resolutionScale: 2 });
    await page.getByTestId("graphics-shadowMapSize-4096").click();
    await expectGraphics(page, { ...high, toneMapping: false, resolutionScale: 2, shadowMapSize: 4096 });
    await expect(page.getByTestId("graphics-shadowMapSize-1024")).toBeEnabled();

    await page.getByTestId("graphics-groundShadow").click();
    await expectGraphics(page, { ...high, toneMapping: false, resolutionScale: 2, shadowMapSize: 4096, groundShadow: false });
    for (const size of [1024, 2048, 4096]) await expect(page.getByTestId(`graphics-shadowMapSize-${size}`)).toBeDisabled();
    // The value stays shown and stored, so switching the shadow on again finds it as it was.
    await expect(page.getByTestId("graphics-shadowMapSize-4096")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("graphics-groundShadow").click();
    await expect(page.getByTestId("graphics-shadowMapSize-2048")).toBeEnabled();
    await expectGraphics(page, { ...high, toneMapping: false, resolutionScale: 2, shadowMapSize: 4096 });
    expect(app.errors).toEqual([]);
  });

  test("the rest-image smoothing, ambient occlusion and reflections reach the view and make the choice custom", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en&settings=graphics");
    await openIndividual(page);
    // Level High: 32 samples with ambient occlusion, no reflections (graphicsPresets).
    await expect(page.getByTestId(`graphics-restSamples-${high.restSamples}`)).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("graphics-restSamples-16").click();
    await expectGraphics(page, { ...high, restSamples: 16 });
    await expect(page.getByTestId("graphics-quality-custom")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-restSamples-16")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("graphics-ambientOcclusion").click();
    await expectGraphics(page, { ...high, restSamples: 16, ambientOcclusion: !high.ambientOcclusion });
    await page.getByTestId("graphics-reflections").click();
    await expectGraphics(page, { ...high, restSamples: 16, ambientOcclusion: !high.ambientOcclusion, reflections: !high.reflections });
    await expect(page.getByTestId("graphics-reflections")).toHaveAttribute("aria-checked", String(!high.reflections));
    await page.getByTestId("graphics-restSamples-64").click();
    await expectGraphics(page, { ...high, restSamples: 64, ambientOcclusion: !high.ambientOcclusion, reflections: !high.reflections });
    await expect.poll(() => stored(app, "graphicsRestSamples")).toBe("64");
    await expect.poll(() => stored(app, "graphicsAmbientOcclusion")).toBe(high.ambientOcclusion ? "off" : "on");
    await expect.poll(() => stored(app, "graphicsReflections")).toBe(high.reflections ? "off" : "on");
    await page.getByTestId("graphics-reset").click();
    await expectGraphics(page, high);
    expect(app.errors).toEqual([]);
  });

  test("the display accuracy rebuilds the body with finer triangles, the volume stays; every level is kept after a reload", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await makeCylinder(page);
    const normal = await bodyInfo(page);

    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-graphics").click();
    await page.getByTestId("display-accuracy-fine").click();
    await expect(page.getByTestId("display-accuracy-fine")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => stored(app, "displayAccuracy")).toBe("fine");
    await expect.poll(async () => (await bodyInfo(page)).triangles, { message: "the body was rebuilt finer", timeout: 30_000 }).toBeGreaterThan(normal.triangles);
    const fine = await bodyInfo(page);
    expect(fine.revision).toBeGreaterThan(normal.revision);
    expect(fine.volume).toBeCloseTo(normal.volume, 6);

    await page.getByTestId("display-accuracy-veryFine").click();
    await expect.poll(async () => (await bodyInfo(page)).triangles, { message: "the body was rebuilt even finer", timeout: 30_000 }).toBeGreaterThan(fine.triangles);
    const veryFine = await bodyInfo(page);
    expect(veryFine.volume).toBeCloseTo(normal.volume, 6);

    // The level of the graphics options does not touch the accuracy.
    await page.getByTestId("graphics-quality-maximum").click();
    await expectGraphics(page, graphicsPresets.maximum);
    expect((await bodyInfo(page)).triangles).toBe(veryFine.triangles);

    // Back to normal: coarser again.
    await page.getByTestId("display-accuracy-normal").click();
    await expect.poll(async () => (await bodyInfo(page)).triangles, { timeout: 30_000 }).toBe(normal.triangles);
    await page.getByTestId("display-accuracy-veryFine").click();
    await expect.poll(async () => (await bodyInfo(page)).triangles, { timeout: 30_000 }).toBe(veryFine.triangles);

    // F5: the tab, the level and the accuracy are where they were, the view has the options, the body is built at that accuracy.
    await openIndividual(page);
    await page.getByTestId("graphics-shadowMapSize-4096").click();
    await page.getByTestId("graphics-environment").click();
    const custom: GraphicsOptions = { ...graphicsPresets.maximum, environment: false };
    await expectGraphics(page, custom);
    await page.reload();
    await expect(page.getByTestId("settings-dialog")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("settings-tab-graphics")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("graphics-quality-custom")).toHaveAttribute("aria-checked", "true");
    // A fresh start has forgotten what the user opened, but the level "Custom" shows its options by itself.
    await expect(page.getByTestId("graphics-individual-toggle")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("graphics-environment")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("display-accuracy-veryFine")).toHaveAttribute("aria-checked", "true");
    await page.waitForFunction(() => Boolean((window as unknown as Hooks).__halfcube?.viewport), undefined, { timeout: 60_000 });
    await expectGraphics(page, custom);
    await expect.poll(async () => (await bodyInfo(page)).triangles, { message: "the restored body is built at the stored accuracy", timeout: 60_000 }).toBe(veryFine.triangles);
    expect(app.errors).toEqual([]);
  });

  for (const lang of ["en", "de"] as const) {
    test(`nothing in the dialog moves when a choice changes, and every text is shown in full, at the narrowest width (${lang === "de" ? "German" : "English"})`, async ({ app }) => {
      const { page } = app;
      await openMain(app, `lang=${lang}&settings=graphics`);
      await expect(page.getByTestId("settings-dialog")).toBeVisible();
      await app.setWidth(NARROWEST_WIDTH);
      await openIndividual(page);
      const rows = ["quality", "toneMapping", "environment", "groundShadow", "shadowMapSize", "resolutionScale", "restSamples", "ambientOcclusion", "reflections"].map((name) => [name, page.getByTestId(`setting-graphics-${name}`)] as const);
      const targets = (): Targets => ({
        dialog: page.getByTestId("settings-dialog"),
        tabs: page.getByTestId("settings-tab-graphics"),
        note: page.getByTestId("graphics-note"),
        help: page.getByTestId("graphics-quality-help"),
        reset: page.getByTestId("graphics-reset"),
        accuracy: page.getByTestId("setting-display-accuracy"),
        ...Object.fromEntries(rows),
      });
      await expectNoHorizontalOverflow(page, "settings dialog, graphics tab");
      const start = hundredths(await snapshot(page, targets()));

      const steps: [string, string][] = [
        ["graphics-quality-standard", "level Standard"],
        ["graphics-quality-maximum", "level Maximum"],
        ["graphics-quality-custom", "custom"],
        ["graphics-environment", "environment light switched"],
        ["graphics-groundShadow", "ground shadow off (the size choice is greyed out)"],
        ["graphics-groundShadow", "ground shadow on"],
        ["graphics-shadowMapSize-1024", "shadow size"],
        ["graphics-resolutionScale-1", "render resolution"],
        ["graphics-restSamples-64", "rest-image smoothing"],
        ["graphics-ambientOcclusion", "ambient occlusion"],
        ["graphics-reflections", "reflections"],
        ["graphics-reset", "reset to level"],
        ["display-accuracy-fine", "display accuracy Fine"],
        ["display-accuracy-veryFine", "display accuracy Very fine"],
        ["display-accuracy-normal", "display accuracy Normal"],
        ["graphics-quality-high", "level High"],
      ];
      for (const [id, what] of steps) {
        await page.getByTestId(id).click();
        expectNothingMoved(start, hundredths(await snapshot(page, targets())), what);
      }

      // Every option and every text in full, none cut.
      for (const id of ["graphics-quality-standard", "graphics-quality-high", "graphics-quality-maximum", "graphics-quality-custom", "graphics-shadowMapSize-4096", "graphics-resolutionScale-2", "graphics-restSamples-64", "graphics-restSamples-0", "display-accuracy-veryFine", "graphics-reset"]) {
        await expectNotTruncated(page.getByTestId(id), id);
      }
      for (const [name, row] of rows) {
        for (const p of await row.locator("p").all()) await expectNotTruncated(p, `text in row ${name}`);
      }
      for (const p of await page.getByTestId("setting-display-accuracy").locator("p").all()) await expectNotTruncated(p, "text of the display accuracy");
      await expectNotTruncated(page.getByTestId("graphics-note"), "note");
      await expectNoHorizontalOverflow(page, "settings dialog, graphics tab, after the changes");

      // Closing and opening the section moves nothing above it (the level bar, its texts and the accuracy stay where they are).
      const above = (): Targets => ({ dialog: page.getByTestId("settings-dialog"), tabs: page.getByTestId("settings-tab-graphics"), note: page.getByTestId("graphics-note"), quality: page.getByTestId("setting-graphics-quality"), help: page.getByTestId("graphics-quality-help"), accuracy: page.getByTestId("setting-display-accuracy"), toggle: page.getByTestId("graphics-individual-toggle") });
      const open = hundredths(await snapshot(page, above()));
      await page.getByTestId("graphics-individual-toggle").click();
      await expect(page.getByTestId("graphics-individual")).toHaveCount(0);
      expectNothingMoved(open, hundredths(await snapshot(page, above())), "closing the individual options", { height: ["dialog"] });
      await page.getByTestId("graphics-individual-toggle").click();
      await expect(page.getByTestId("graphics-individual")).toBeVisible();
      expectNothingMoved(open, hundredths(await snapshot(page, above())), "opening the individual options", { height: ["dialog"] });
      expect(app.errors).toEqual([]);
    });
  }

  test("the individual options are one section: closed at a level, open at Custom, remembered while the program runs; the closed tab is about one screen high", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en&settings=graphics");
    const toggle = page.getByTestId("graphics-individual-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("graphics-quality-high")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("graphics-individual")).toHaveCount(0);
    // The level bar and the display accuracy stay in sight while the section is closed.
    await expect(page.getByTestId("graphics-quality-standard")).toBeVisible();
    await expect(page.getByTestId("display-accuracy-fine")).toBeVisible();

    // About one screen: what the dialog shows at once (its scrolling area) holds the whole tab, give or take a few lines.
    // The dialog has one fixed size for every page (E140); the page scrolls in its own area inside the dialog.
    const screens = await page.getByTestId("settings-dialog").evaluate((el) => {
      const node = [...el.querySelectorAll<HTMLElement>("[role=tabpanel], [role=tabpanel] *")].find((n) => /(auto|scroll)/.test(getComputedStyle(n).overflowY)) ?? null;
      return node ? { content: node.scrollHeight, shown: node.clientHeight } : null;
    });
    expect(screens, "the dialog has a scrolling area").not.toBeNull();
    expect(screens!.content / screens!.shown, `the closed tab is ${screens!.content} px high in an area of ${screens!.shown} px`).toBeLessThanOrEqual(1.0);

    // The keyboard opens it too, and the state is kept when the dialog is closed and opened again (remembered while the program runs).
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("graphics-environment")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-graphics").click();
    await expect(page.getByTestId("graphics-individual-toggle")).toHaveAttribute("aria-expanded", "true");

    // The level "Custom" shows its options even when the user had closed them.
    await page.getByTestId("graphics-individual-toggle").click();
    await expect(page.getByTestId("graphics-individual")).toHaveCount(0);
    await page.getByTestId("graphics-quality-custom").click();
    await expect(page.getByTestId("graphics-individual")).toBeVisible();
    await expect(page.getByTestId("graphics-individual-toggle")).toHaveAttribute("aria-expanded", "true");
    expect(app.errors).toEqual([]);
  });
});
