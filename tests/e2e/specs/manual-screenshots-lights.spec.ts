// Captures the figures of the user manual about lamps, light groups and a surround photo of one's own (section 14.4, folder "bilder" of docs/handbuch/de and en).
// Only the 3D view is shown, so no picture program is needed. The model is a made-up shelf on a wall with small lights along its front.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-lights
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual.
import { writeFileSync } from "node:fs";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { GLOW_COLOURS } from "../../../app/src/materials/glow.ts";
import { putLight, writeSurroundings } from "../../../app/src/surroundings/rgbe.ts";
import { clickWorld, hoverWorld } from "../support/block4.ts";
import { expect, test } from "../support/files.ts";
import { idle } from "../support/inspect.ts";
import { aroundAll, badge, capture, clearMarks, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, type Lang } from "../support/manual-shots.ts";
import { documentOf, run } from "../support/materials.ts";
import { diodes, shelfDocument } from "../support/shelf.ts";

const FIGURES = ["rendern-leuchten-menue", "rendern-leuchten-ring", "rendern-leuchten-liste", "rendern-leuchten-gruppe", "rendern-eigenes-licht"] as const;

const ENGLISH: Readonly<Record<string, string>> = { Wand: "Wall", Brett: "Shelf", Kugel: "Ball", Dose: "Can", Klotz: "Block" };

function shelf(lang: Lang, withDiodes: boolean): string {
  const doc = shelfDocument({ withDiodes });
  if (lang === "en") for (const c of doc.components) for (const b of c.bodies) b.name = ENGLISH[b.name] ?? b.name;
  return serializeDocument(doc);
}

/** A made-up room as far as a surround photo shows it: a dim ceiling, a wooden floor and two bright windows. */
function room(): Uint8Array {
  const width = 512, height = 256, rgbe = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const up = 1 - y / (height - 1), at = x / width;
      let [r, g, b] = up > 0.5 ? [0.35 + up * 0.35, 0.36 + up * 0.36, 0.4 + up * 0.4] : [0.16 + up * 0.5, 0.11 + up * 0.36, 0.07 + up * 0.22];
      const window = (at > 0.3 && at < 0.42) || (at > 0.62 && at < 0.7);
      if (window && up > 0.5 && up < 0.72) [r, g, b] = [5, 5.4, 6];
      putLight(rgbe, (y * width + x) * 4, r, g, b);
    }
  }
  return writeSurroundings(width, height, rgbe);
}

const WALL: [number, number, number] = [-140, 145, 420], BULB: [number, number, number] = [360, 145, 430];

test.describe("manual figures: lamps and a surround photo", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    for (const figure of FIGURES) {
    test(`figure ${figure} (${lang})`, async ({ app, files }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = { run: async (name: string, work: () => Promise<void>): Promise<void> => (name === figure ? work() : undefined) };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      const view = async (): Promise<{ x: number; y: number; width: number; height: number }> => (await page.getByTestId("viewport-host").boundingBox())!;
      const panelBox = async () => (await page.getByTestId("render-panel").boundingBox())!;
      const settleView = async (): Promise<void> => {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await idle(page);
        await restImageDone(page);
        await pointerAway(page);
      };
      const enter = async (withDiodes: boolean): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: shelf(lang, withDiodes), rest: true });
        await page.evaluate(() => {
          const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
          vp.setCameraPose({ ...vp.getCameraPose(), target: [0, 0, 420], eye: [620, -2200, 800], up: [0, 0, 1], orthoHeight: 1150 }, false);
        });
        await page.getByTestId("workspace-button").click();
        await page.getByTestId("workspace-render").click();
        await expect(page.getByTestId("lights")).toBeVisible();
        await idle(page);
      };
      /** The list of the lights from its heading down. */
      const toLights = async (): Promise<void> => {
        await page.getByTestId("lights").evaluate((el) => el.scrollIntoView({ block: "start" }));
        await idle(page);
      };
      const put = async (kind: "spot" | "bulb" | "panel", at: [number, number, number]): Promise<void> => {
        const had = (await documentOf(page)).lamps?.length ?? 0;
        await page.getByTestId("lights-add").click();
        await page.getByTestId(`lights-add-${kind}`).click();
        await hoverWorld(page, at);
        await clickWorld(page, at, "face");
        await expect.poll(async () => (await documentOf(page)).lamps?.length ?? 0).toBe(had + 1);
      };

      await figures.run("rendern-leuchten-menue", async () => {
        await enter(false);
        await toLights();
        await page.getByTestId("lights-add").click();
        await expect(page.getByTestId("lights-add-menu")).toBeVisible();
        await pointerAway(page);
        await badge(page, page.getByTestId("lights-add"), 1, "l");
        save("rendern-leuchten-menue", await aroundAll(cdp, [page.getByTestId("lights-title"), page.getByTestId("lights-add"), page.getByTestId("lights-add-menu")], 22));
        await clearMarks(page);
        await page.keyboard.press("Escape");
      });

      await figures.run("rendern-leuchten-ring", async () => {
        await enter(false);
        await put("spot", WALL);
        await expect(page.getByTestId("lamp-ring")).toBeVisible();
        await settleView();
        await expect(page.getByTestId("lamp-hint")).toBeVisible();
        await badge(page, page.locator("[data-testid^=lamp-sign-z]").first(), 1, "l");
        await badge(page, page.getByTestId("lamp-ring"), 2, "r");
        save("rendern-leuchten-ring", await capture(cdp, await view()));
        await clearMarks(page);
      });

      await figures.run("rendern-leuchten-liste", async () => {
        await enter(false);
        await put("bulb", BULB);
        await put("spot", WALL);
        await toLights();
        await settleView();
        const spot = (await documentOf(page)).lamps!.find((l) => l.kind === "spot")!.id;
        await expect(page.getByTestId("light-details")).toBeVisible();
        await badge(page, page.getByTestId("lights-add"), 1, "l");
        await badge(page, page.getByTestId(`light-on-lamp:${spot}`), 2, "l");
        await badge(page, page.getByTestId("light-strength"), 3, "l");
        await badge(page, page.getByTestId("light-cone"), 4, "l");
        await badge(page, page.getByTestId("light-move"), 5, "l");
        const panel = await panelBox(), title = (await page.getByTestId("lights-title").boundingBox())!, details = (await page.getByTestId("light-details").boundingBox())!;
        const top = title.y - 12, bottom = Math.min(panel.y + panel.height, details.y + details.height + 8);
        save("rendern-leuchten-liste", await capture(cdp, { x: panel.x - 34, y: top, width: panel.width + 34, height: bottom - top }));
        await clearMarks(page);
      });

      await figures.run("rendern-leuchten-gruppe", async () => {
        await enter(true);
        for (const [i, id] of diodes.entries()) await run(page, "body.setGlow", { bodies: [id], on: true, color: GLOW_COLOURS[i % GLOW_COLOURS.length]!.color, strength: 60, language: lang });
        await run(page, "lightGroup.create", { name: lang === "de" ? "LED-Streifen" : "LED strip", members: diodes.map((body) => ({ kind: "body", body })) });
        const group = (await documentOf(page)).lightGroups![0]!.id;
        await run(page, "lightGroup.setGradient", { group, gradient: { colors: GLOW_COLOURS.map((c) => c.color) } });
        await page.getByTestId(`light-name-group:${group}`).click();
        await page.getByTestId(`light-fold-${group}`).click();
        await toLights();
        await settleView();
        await expect(page.getByTestId("group-details")).toBeVisible();
        await badge(page, page.getByTestId(`light-on-group:${group}`), 1, "l");
        await badge(page, page.getByTestId("group-brightness"), 2, "l");
        const colour = (await page.getByTestId("group-gradient-none").boundingBox())!;
        await badge(page, { x: (await panelBox()).x, y: colour.y + colour.height / 2 }, 3, "l");
        const area = await view(), panel = await panelBox();
        save("rendern-leuchten-gruppe", await capture(cdp, { x: area.x + 80, y: area.y, width: panel.x + panel.width - area.x - 80, height: area.height }));
        await clearMarks(page);
      });

      await figures.run("rendern-eigenes-licht", async () => {
        await enter(false);
        const path = files.path(lang === "de" ? "Wohnzimmer.hdr" : "Living room.hdr");
        writeFileSync(path, room());
        await files.answerOpen(path);
        await page.getByTestId("own-light-add").click();
        await expect(page.getByTestId("own-light-image")).toBeVisible({ timeout: 60_000 });
        await page.getByTestId("render-finer").click();
        await settleView();
        await badge(page, page.getByTestId("own-light-chosen"), 1, "l");
        const area = await view(), panel = await panelBox();
        // In the margin of the panel, each at the height of its row: on the slider it would cover the label.
        for (const [index, id] of ["render-brightness", "render-shadow"].entries()) {
          const row = (await page.getByTestId(id).boundingBox())!;
          await badge(page, { x: panel.x, y: row.y + row.height / 2 }, index + 2, "l");
        }
        save("rendern-eigenes-licht", await capture(cdp, { x: area.x + 80, y: area.y, width: panel.x + panel.width - area.x - 80, height: area.height }));
        await clearMarks(page);
      });

    });
    }
  }
});
