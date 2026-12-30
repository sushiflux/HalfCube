// Captures the figures of the user manual about the render workspace (9.62 to 9.66, folder "bilder" of docs/handbuch/de and en): the menu of the workspaces, the
// window, the lens, the light, the surfaces beside the model and the frame on a part, the choice of quality and size, the same model in the four moods, a finished picture and one that is being made,
// and of films (9.67 and 9.68): the settings of the turntable and a film that is half finished.
// The pictures in the figures come from the real picture program (Cycles), not from the stand-in of the other tests: it has to be built into the folder of the
// engine (render/scripts/build-windows.ps1 -Install). The spec takes several minutes, because every picture is calculated on the processor.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-render
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up bedside
// cabinet with a door and a drawer.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { engineExecutable, HELP_ALL_SEEN, launchElectron, resizeWindow } from "../support/electron-app.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { clearSettings, settingsFileOf, writeSettings } from "../support/settings.ts";
import { look } from "../support/inspect.ts";
import { cameraPoseOf, setCamera } from "../support/manual-shots.ts";
import { nightstand, visitorChair } from "../support/manual-device.ts";
import { aroundAll, badge, capture, clearMarks, composeGrid, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, type Lang } from "../support/manual-shots.ts";
import { selectBody } from "../support/materials.ts";

const MOODS = ["studio", "window", "evening", "dark"] as const;
const MOOD_NAMES: Record<Lang, readonly string[]> = { de: ["Studio", "Fensterlicht", "Abendsonne", "Dunkel"], en: ["Studio", "Window light", "Evening sun", "Dark"] };

/** The cabinet with its door in place and its drawer pulled out a little. */
function cabinet(lang: Lang): string {
  const doc = nightstand(lang);
  const move: Record<string, { x: number; y: number; z: number }> = { t1: { x: 0, y: 0, z: 0 }, s1: { x: 0, y: -90, z: 0 } };
  for (const o of doc.occurrences ?? []) if (move[o.id]) Object.assign(o.place!, { move: move[o.id]! });
  return serializeDocument(doc);
}

test.describe("manual figures: rendering", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(1_800_000);

  for (const lang of languages) {
    test(`figures of the render workspace (${lang})`, async ({ app }) => {
      const { page, electron } = app;
      const real = join(dirname(engineExecutable()), "halfcube-render.exe");
      expect(existsSync(real), `the picture program is not built: ${real}`).toBe(true);
      // The program looks for the picture program when the workspace starts it; the other specs of the worker get the stand-in back.
      const before = await electron.evaluate((_, exe) => {
        const old = process.env.HALFCUBE_RENDER_EXE;
        process.env.HALFCUBE_RENDER_EXE = exe;
        return old ?? "";
      }, real);

      const save = saver(lang);
      const runner = figureRunner();
      /** HALFCUBE_MANUAL_ONLY may name the figures wanted, separated by commas. */
      const only = process.env.HALFCUBE_MANUAL_ONLY?.split(",").filter((s) => s !== "");
      const figures = { run: (name: string, work: () => Promise<void>) => (only && !only.includes(name) ? Promise.resolve() : runner.run(name, work)), finish: () => runner.finish() };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      const aim = async (): Promise<void> => {
        // Far enough that the whole cabinet lies inside the frame of the picture, and upright.
        await look(page, [0, -40, 290], [0.55, -1, 0.42], 2300);
        await setCamera(page, { ...(await cameraPoseOf(page)), up: [-0.166, 0.303, 0.939] });
      };
      const enter = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: cabinet(lang), rest: true });
        await aim();
        await page.getByTestId("workspace-button").click();
        await page.getByTestId("workspace-render").click();
        await expect(page.getByTestId("render-light")).toBeVisible();
        await aim();
      };
      const window_ = (): Promise<Buffer> => capture(cdp, { x: 0, y: 0, width: 1280, height: 800 });
      const menuFigure = async (entry: "animation" | "render", name: string): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: cabinet(lang), rest: true });
        await page.getByTestId("workspace-button").click();
        await expect(page.getByTestId("workspace-menu")).toBeVisible();
        await pointerAway(page);
        await badge(page, page.getByTestId("workspace-button"), 1, "t");
        await badge(page, page.getByTestId(`workspace-${entry}`), 2, "r");
        save(name, await aroundAll(cdp, [page.getByTestId("workspace-button"), page.getByTestId("workspace-menu")], 30));
        await clearMarks(page);
      };
      const stage = page.getByTestId("render-stage");
      /** One picture in HD and standard quality, with the mood. */
      const picture = async (mood: (typeof MOODS)[number]): Promise<void> => {
        await page.getByTestId(`render-mood-${mood}`).click();
        await restImageDone(page);
        await page.getByTestId("render-start").click();
        await expect(stage).toHaveAttribute("data-shown", "picture", { timeout: 600_000 });
        await expect(page.getByTestId("render-progress")).toHaveCount(0, { timeout: 600_000 });
      };
      const choose = async (quality: string, size: string): Promise<void> => {
        await page.getByTestId("render-choose").click();
        await page.getByTestId(`render-quality-${quality}`).click();
        await page.getByTestId(`render-size-${size}`).click();
        await page.keyboard.press("Escape");
      };

      try {
        // Both show the menu with all three workspaces.
        await figures.run("rendern-arbeitsbereich", () => menuFigure("render", "rendern-arbeitsbereich"));
        await figures.run("animation-arbeitsbereich", () => menuFigure("animation", "animation-arbeitsbereich"));

        await figures.run("rendern-fenster", async () => {
          await enter();
          await pointerAway(page);
          await badge(page, page.getByTestId("tool-renderView"), 1, "b");
          await badge(page, page.getByTestId("render-badge"), 2, "b");
          await badge(page, page.getByTestId("render-tab-light"), 3, "r");
          await badge(page, page.getByTestId("render-split"), 4, "l");
          await badge(page, page.getByTestId("render-empty"), 5, "r");
          save("rendern-fenster", await window_());
          await clearMarks(page);
        });

        await figures.run("rendern-objektiv", async () => {
          await enter();
          await page.getByTestId("tool-renderLens").click();
          await expect(page.getByTestId("render-lens")).toBeVisible();
          await pointerAway(page);
          save("rendern-objektiv", await aroundAll(cdp, [page.getByTestId("tool-renderLens"), page.getByTestId("render-lens")], 16));
          await page.keyboard.press("Escape");
        });

        await figures.run("rendern-licht", async () => {
          await enter();
          await page.getByTestId("render-finer").click();
          await expect(page.getByTestId("render-sliders")).toBeVisible();
          await pointerAway(page);
          await badge(page, page.getByTestId("render-mood-studio"), 1, "l");
          await badge(page, page.getByTestId("render-finer"), 2, "l");
          const panel = (await page.getByTestId("render-panel").boundingBox())!;
          const ground = (await page.getByTestId("render-light").locator("h3").last().locator("..").boundingBox())!;
          save("rendern-licht", await capture(cdp, { x: panel.x - 34, y: panel.y, width: panel.width + 34, height: Math.min(panel.height, ground.y + ground.height + 14 - panel.y) }));
          await clearMarks(page);
          await page.getByTestId("render-finer").click();
        });

        /** A visitor chair with the tab of the surfaces: oak on its boards, corduroy on its cushions, the seat cushion chosen. */
        const surfaces = async (): Promise<void> => {
          await openMain(app, cdp, lang, "", { doc: serializeDocument(visitorChair(lang)), rest: true });
          const front = (): Promise<void> => look(page, [0, 0, 450], [0.7, -1, 0.6], 2600);
          await front();
          await page.getByTestId("workspace-button").click();
          await page.getByTestId("workspace-render").click();
          await page.getByTestId("render-tab-surfaces").click();
          await front();
          const lay = async (bodies: readonly string[], surface: string, size: string): Promise<void> => {
            for (const id of bodies) {
              await selectBody(page, id);
              await page.getByTestId(`appearance-row-surface:${surface}`).click();
              await expect(page.getByTestId("pattern-size-field")).toHaveValue(size);
            }
          };
          await lay(["b9", "b10"], "oaknatural", "1000");
          await lay(["b11", "b12"], "corduroyrust", "266");
          await selectBody(page, "b11");
          await expect(page.getByTestId("surface-box")).toBeVisible();
          await page.getByTestId("appearance-list").evaluate((el) => [el, ...el.querySelectorAll("*")].forEach((x) => (x.scrollTop = 0)));
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await restImageDone(page);
          await pointerAway(page);
        };

        await figures.run("rendern-erscheinungsbild", async () => {
          await surfaces();
          // The seat board: its tile stands in the first row, so the chosen one is seen whole.
          await selectBody(page, "b9");
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("render-tab-surfaces"), 1, "l");
          await badge(page, page.getByTestId("surface-target"), 2, "l");
          await badge(page, page.getByTestId("appearance-search"), 3, "l");
          await badge(page, page.getByTestId("pattern"), 4, "l");
          const panel = (await page.getByTestId("render-panel").boundingBox())!;
          save("rendern-erscheinungsbild", await capture(cdp, { x: panel.x - 34, y: panel.y, width: panel.width + 34, height: panel.height }));
          await clearMarks(page);
        });

        await figures.run("rendern-muster-rahmen", async () => {
          await surfaces();
          // Closer to the seat, so that one repeat of the pattern is large enough to carry the frame on the cushion itself.
          await page.getByTestId("pattern-size-field").fill("180");
          await page.getByTestId("pattern-size-field").press("Enter");
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await look(page, [0, 0, 500], [0.45, -0.75, 1], 1250);
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("surface-size-handle"), 1, "r");
          await badge(page, page.getByTestId("surface-turn-handle"), 2, "r");
          await badge(page, page.getByTestId("surface-size-field"), 3, "b");
          save("rendern-muster-rahmen", await aroundAll(cdp, [page.getByTestId("surface-box"), page.getByTestId("surface-turn-handle"), page.getByTestId("surface-size-field")], 130));
          await clearMarks(page);
        });

        await figures.run("rendern-qualitaet", async () => {
          await enter();
          await page.getByTestId("render-choose").click();
          await expect(page.getByTestId("render-menu")).toBeVisible();
          await pointerAway(page);
          save("rendern-qualitaet", await aroundAll(cdp, [page.getByTestId("render-split"), page.getByTestId("render-menu")], 14));
          await page.keyboard.press("Escape");
        });

        await figures.run("rendern-stimmungen", async () => {
          await enter();
          await choose("standard", "small");
          const shots: Buffer[] = [];
          for (const mood of MOODS) {
            await picture(mood);
            await pointerAway(page);
            shots.push(await aroundAll(cdp, [page.getByTestId("render-sheet")], 0));
          }
          expect(await page.evaluate(() => (window as unknown as { __halfcube: { model: { render: { getState(): { program: { name: string } | null } } } } }).__halfcube.model.render.getState().program?.name)).toBe("cycles");

          // The finished picture with the bar under it and the strip of all four.
          await picture("window");
          await pointerAway(page);
          await badge(page, page.getByTestId("render-save"), 1, "t");
          await badge(page, page.getByTestId("render-tile-model"), 2, "t");
          const view = (await page.getByTestId("viewport-host").boundingBox())!;
          const strip = (await page.getByTestId("render-strip").boundingBox())!;
          save("rendern-fertig", await capture(cdp, { x: 0, y: view.y, width: 1280, height: strip.y + strip.height - view.y }));
          await clearMarks(page);

          save("rendern-stimmungen", await composeGrid(page, cdp, shots.map((image, i) => ({ image, caption: MOOD_NAMES[lang][i]! })), { columns: 2, gap: 14, fit: true }));
        });

        await figures.run("rendern-entsteht", async () => {
          await enter();
          // The highest quality stays on its way long enough to be photographed with its first, grainy state.
          await choose("ultra", "fullHd");
          await page.getByTestId("render-start").click();
          await expect(page.getByTestId("render-cover")).toBeVisible({ timeout: 600_000 });
          await expect(page.getByTestId("render-progress")).toBeVisible();
          await pointerAway(page);
          await badge(page, page.getByTestId("render-percent"), 1, "t");
          await badge(page, page.getByTestId("render-cancel"), 2, "t");
          const view = (await page.getByTestId("viewport-host").boundingBox())!;
          save("rendern-entsteht", await capture(cdp, view));
          await clearMarks(page);
          await page.getByTestId("render-cancel").click();
          await expect(page.getByTestId("render-progress")).toHaveCount(0, { timeout: 120_000 });
          await choose("standard", "fullHd");
        });
      } finally {
        await electron.evaluate((_, exe) => {
          process.env.HALFCUBE_RENDER_EXE = exe;
        }, before);
        figures.finish();
      }
    });
  }
});

// The two figures of films need a program of their own: the tests of the other specs make every picture of a film with one sample, and here the
// pictures have to be real ones (an empty HALFCUBE_TEST_FILM_SAMPLES leaves the samples of the quality).
test.describe("manual figures: films", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(1_800_000);

  for (const lang of languages) {
    test(`figures of the films (${lang})`, async () => {
      const real = join(dirname(engineExecutable()), "halfcube-render.exe");
      expect(existsSync(real), `the picture program is not built: ${real}`).toBe(true);
      const only = process.env.HALFCUBE_MANUAL_ONLY?.split(",").filter((s) => s !== "");
      const wanted = ["rendern-film-drehteller", "rendern-film-halb"].filter((name) => !only || only.includes(name));
      test.skip(wanted.length === 0, "no figure of films is wanted");

      const launched = await launchElectron({ language: lang, colorMode: "light", env: { HALFCUBE_RENDER_EXE: real, HALFCUBE_TEST_FILM_SAMPLES: "" } });
      try {
        const { page, app: electron } = launched;
        const settingsFile = settingsFileOf(launched.userData);
        // As the fixture of the other specs opens a page, as far as openMain needs it.
        const app = {
          page,
          open: async (search = "", settings: Record<string, string> = {}, session: Record<string, string> = {}) => {
            await page.goto("app://halfcube/licenses/halfcube-license.txt");
            await page.evaluate((entries) => {
              localStorage.clear();
              sessionStorage.clear();
              for (const [key, value] of Object.entries(entries)) sessionStorage.setItem(key, value);
            }, session);
            await electron.evaluate(() => undefined);
            clearSettings(settingsFile);
            writeSettings(settingsFile, { "help.seen": HELP_ALL_SEEN, ...settings });
            await resizeWindow(electron, 1440, 900);
            await page.goto(`app://halfcube/index.html${search}`);
          },
        } as unknown as AppUnderTest;
        const save = saver(lang);
        const cdp = await page.context().newCDPSession(page);
        await page.emulateMedia({ reducedMotion: "reduce" });

        const aim = async (): Promise<void> => {
          await look(page, [0, -40, 290], [0.55, -1, 0.42], 2300);
          await setCamera(page, { ...(await cameraPoseOf(page)), up: [-0.166, 0.303, 0.939] });
        };
        await openMain(app, cdp, lang, "", { doc: cabinet(lang), rest: true });
        await aim();
        await page.getByTestId("workspace-button").click();
        await page.getByTestId("workspace-render").click();
        await expect(page.getByTestId("render-light")).toBeVisible();
        await aim();
        await page.getByTestId("render-choose").click();
        await page.getByTestId("render-make-turntable").click();
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("film-panel")).toBeVisible();

        if (wanted.includes("rendern-film-drehteller")) {
          // One picture as a test, so the box says a time.
          await page.getByTestId("film-trial").click();
          await expect(page.getByTestId("film-estimate-time")).toBeVisible({ timeout: 600_000 });
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await restImageDone(page);
          await pointerAway(page);
          const panel = (await page.getByTestId("render-panel").boundingBox())!;
          // The badges stand in the margin left of the panel, each at the height of its row: inside it they would lie on the controls.
          const rows = ["film-seconds", "film-direction-left", "film-preview", "film-estimate-time"];
          for (const [index, id] of rows.entries()) {
            const row = (await page.getByTestId(id).boundingBox())!;
            await badge(page, { x: panel.x, y: row.y + row.height / 2 }, index + 1, "l");
          }
          save("rendern-film-drehteller", await capture(cdp, { x: panel.x - 34, y: panel.y, width: panel.width + 34, height: panel.height }));
          await clearMarks(page);
        }

        if (wanted.includes("rendern-film-halb")) {
          await page.getByTestId("render-choose").click();
          await page.getByTestId("render-size-small").click();
          // The lowest quality: the figure shows the bar, and 45 pictures of a better one take many minutes.
          await page.getByTestId("render-quality-draft").click();
          await page.keyboard.press("Escape");
          // The shortest turn: 90 pictures.
          await page.getByTestId("film-seconds").fill("3");
          await page.getByTestId("film-seconds").blur();
          await page.getByTestId("render-start").click();
          const done = (): Promise<number> =>
            page.evaluate(() => (window as unknown as { __halfcube: { model: { films: { getState(): { films: { done: number }[] } } } } }).__halfcube.model.films.getState().films[0]?.done ?? 0);
          await expect.poll(done, { timeout: 1_500_000, intervals: [1000] }).toBeGreaterThanOrEqual(45);
          await expect(page.getByTestId("film-pause")).toBeVisible();
          await pointerAway(page);
          await badge(page, page.locator("[data-testid=render-strip] [data-film]").first(), 1, "r");
          await badge(page, page.getByTestId("film-play"), 2, "l");
          await badge(page, page.getByTestId("film-status"), 3, "r");
          await badge(page, page.getByTestId("film-pause"), 4, "l");
          const view = (await page.getByTestId("viewport-host").boundingBox())!;
          const strip = (await page.getByTestId("render-strip").boundingBox())!;
          // From the left edge of the window: the strip with the tile of the film runs under the browser too.
          save("rendern-film-halb", await capture(cdp, { x: 0, y: view.y, width: view.x + view.width, height: strip.y + strip.height - view.y }));
          await clearMarks(page);
          await page.evaluate(async () => {
            const { films } = (window as unknown as { __halfcube: { model: { films: { getState(): { films: { id: string }[] }; delete(id: string): Promise<unknown> } } } }).__halfcube.model;
            for (const film of films.getState().films) await films.delete(film.id);
          });
        }
      } finally {
        await launched.close();
      }
    });
  }
});
