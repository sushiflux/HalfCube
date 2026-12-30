// Captures the figure of the user manual about the surfaces from the net (14.4): the list of finds beside the model. The service is the stand-in on this computer, filled with
// real surfaces whose pictures lie in _build/polyhaven; nothing is asked for on the net. Runs only when HALFCUBE_MANUAL_SHOTS is set (see manual-screenshots-render).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { bytes, listed, PICTURES, startService, type StandIn } from "../../fixtures/net-surfaces/service.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, test as base } from "../support/fixtures.ts";
import { look } from "../support/inspect.ts";
import { visitorChair } from "../support/manual-device.ts";
import { badge, capture, clearMarks, languages, manualDisabled, openMain, pointerAway, restImageDone, saver } from "../support/manual-shots.ts";
import { selectBody } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";

const source = join(repoRoot, "_build", "polyhaven");
const balls = join(repoRoot, "app", "src", "materials", "surfaces", "balls");
/** The id of the service and the shipped ball made from that surface. */
const FINDS: readonly (readonly [string, string])[] = [
  ["plywood", "plywoodface"],
  ["oak_veneer_01", "oaknatural"],
  ["brown_leather", "leathercognac"],
  ["rosewood_veneer1", "rosewood"],
  ["brushed_concrete", "concretelight"],
  ["rough_linen", "linennatural"],
  ["poly_wool_herringbone", "woolgrey"],
  ["ribbed_corduroy", "corduroysand"],
];

const test = base.extend<object, { electronHandle: LaunchedElectron; remote: StandIn }>({
  remote: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, provide) => {
      const all = JSON.parse(readFileSync(join(source, "textures.json"), "utf8")) as Record<string, { name: string; category: string; dimensions: number[]; download_count: number; authors: object }>;
      const remote = await startService(Object.fromEntries(FINDS.map(([id]) => {
        const { name, category, dimensions, download_count, authors } = all[id]!;
        return [id, listed(id, name.trim(), category, { dimensions, download_count, authors })];
      })));
      const file = (id: string, map: string): Uint8Array => new Uint8Array(readFileSync(join(source, "textures", id, `${map}.jpg`)));
      for (const [id, ball] of FINDS) {
        // Not every folder has a roughness picture; the stand-in then sends the relief in its place (only the size of the download depends on it here).
        const rough = existsSync(join(source, "textures", id, "rough.jpg")) ? "rough" : "displacement";
        remote.pictures.set(id, { diff: file(id, "diffuse"), rough: file(id, rough), disp: file(id, "displacement") });
        remote.answers.set(`/${PICTURES}/asset_img/thumbs/${id}.png`, bytes(new Uint8Array(readFileSync(join(balls, `${ball}.webp`)))));
      }
      await provide(remote);
      await remote.close();
    },
    { scope: "worker" },
  ],
  electronHandle: [
    async ({ remote }, provide) => {
      const launched = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_NET_SURFACES_URL: `${remote.url}/` } });
      await provide(launched);
      await launched.close();
    },
    { scope: "worker" },
  ],
});

test.describe("manual figures: surfaces from the net", () => {
  test.skip(manualDisabled || !existsSync(join(source, "textures.json")), "only when HALFCUBE_MANUAL_SHOTS is set and the surfaces lie in _build/polyhaven");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figure of the surfaces from the net (${lang})`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openMain(app, cdp, lang, "", { doc: serializeDocument(visitorChair(lang)), rest: true });
      await page.getByTestId("workspace-button").click();
      await page.getByTestId("workspace-render").click();
      await page.getByTestId("render-tab-surfaces").click();
      await look(page, [0, 0, 450], [0.7, -1, 0.6], 2600);
      await selectBody(page, "b11");
      await page.getByTestId("surfaces-net").click();
      await page.getByTestId("net-search").click();
      await page.getByTestId("net-find-brown_leather").click();
      await expect(page.getByTestId("pattern-size-field")).toHaveValue("400", { timeout: 30_000 });
      await page.getByTestId("appearance-list").evaluate((el) => [el, ...el.querySelectorAll("*")].forEach((x) => (x.scrollTop = 0)));
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await restImageDone(page);
      await pointerAway(page);
      await badge(page, page.getByTestId("surfaces-net"), 1, "l");
      await badge(page, page.getByTestId("net-found"), 2, "l");
      await badge(page, page.getByTestId("net-find-brown_leather"), 3, "t");
      await badge(page, page.getByTestId("pattern-size-field"), 4, "l");
      const panel = (await page.getByTestId("render-panel").boundingBox())!;
      saver(lang)("rendern-netz", await capture(cdp, { x: panel.x - 34, y: panel.y, width: panel.width + 34, height: panel.height }));
      await clearMarks(page);
    });
  }
});
