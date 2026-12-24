// Captures the figures of the user manual about connections between parts and the exploded view (9.53 to 9.55, folder "bilder" of docs/handbuch/de and en): the window of the tool
// with its two points taken and the door in its place, the menu with the rarer kinds, the folder of the connections with their signs in the view, the bar of an
// open door, the limits of the door in the picture, the result of "Bewegung prüfen" for the door, and the whole
// cabinet pulled apart, once at rest and once while its door is dragged further.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-joints
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up bedside
// cabinet with a door and a drawer.
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, test } from "../support/fixtures.ts";
import { look } from "../support/inspect.ts";
import { NIGHTSTAND_DOOR_AWAY, nightstand } from "../support/manual-device.ts";
import { around, badge, capture, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, worldPoint, type Vec3 } from "../support/manual-shots.ts";
import { openTool } from "../support/tools.ts";

const plus = (a: Vec3, b: { x: number; y: number; z: number }): Vec3 => [a[0] + b.x, a[1] + b.y, a[2] + b.z];
/** On the door where it lies beside the cabinet: the middle of its right back edge, the hinge side. On the cabinet: the front edge of the right side. */
const DOOR_HINGE: Vec3 = plus([206, -190, 238], NIGHTSTAND_DOOR_AWAY);
const CABINET_HINGE: Vec3 = [207, -190, 239];
/** On the front of the drawer beside its handle, and on the front edge of the right side of the cabinet. */
const DRAWER_FRONT: Vec3 = [-130, -208, 530];
const CABINET_FRONT: Vec3 = [216, -190, 300];
/** From the front right, a little from above. */
const FRONT_RIGHT: Vec3 = [0.55, -1, 0.45];
/** The figures of moving parts: the cabinet with its door open to the front, from the front right and above, filling the view beside the bar. */
const MOVING_TARGET: Vec3 = [-150, -260, 360];
const MOVING_FROM: Vec3 = [0.5, -1, 0.55];
const MOVING_DISTANCE = 2050;
/** The exploded cabinet: all of it above the panel of the view bar. */
const EXPLODED_TARGET: Vec3 = [-20, -230, 290];
const EXPLODED_DISTANCE = 3100;

test.describe("manual figures: connections", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figures of connections between parts (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      /** The cabinet with the door beside it, both to the right of the tool's window. */
      const openCabinet = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(nightstand(lang)), rest: true });
        await look(page, [-260, -150, 250], FRONT_RIGHT, 2300);
        await restImageDone(page);
      };
      const click = async (p: Vec3): Promise<void> => {
        const at = await worldPoint(page, p);
        await page.mouse.move(at.x, at.y, { steps: 2 });
        await page.mouse.click(at.x, at.y);
      };
      const connect = async (kind: string, moving: Vec3, target: Vec3, asBuilt = false): Promise<void> => {
        await openTool(page, "assembly", "joint");
        await page.getByTestId(`joint-kind-${kind}`).click();
        await click(moving);
        await click(target);
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        if (asBuilt) {
          await page.getByTestId("joint-as-built").click();
          await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        }
      };
      const viewAndTree = async (): Promise<Buffer> => {
        const view = (await page.getByTestId("viewport-host").boundingBox())!;
        return capture(cdp, { x: 0, y: view.y, width: 1280, height: view.height });
      };

      try {
        // 9.53: Drehen chosen, both points taken; the door already hangs in the opening, Tab would show the other position.
        await figures.run("verbinden-fenster", async () => {
          await openCabinet();
          await connect("revolute", DOOR_HINGE, CABINET_HINGE);
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("joint-kinds"), 1, "t");
          await badge(page, page.getByTestId("joint-step-1"), 2, "r");
          await badge(page, page.getByTestId("joint-flip"), 3, "b");
          await badge(page, page.getByTestId("joint-create"), 4, "b");
          save("verbinden-fenster", await viewAndTree());
        });

        // 9.53: "Mehr" opens the four rarer kinds, each with one sentence.
        await figures.run("verbinden-mehr", async () => {
          await openCabinet();
          await openTool(page, "assembly", "joint");
          await page.getByTestId("joint-kind-more").click();
          await expect(page.getByTestId("joint-more-menu")).toBeVisible();
          await pointerAway(page);
          save("verbinden-mehr", await around(cdp, page.getByTestId("joint-window"), 14));
        });

        // 9.53: two connections in the folder; the chosen one shows its sign in full, the other one its quiet dot.
        await figures.run("verbindungen-ordner", async () => {
          await openCabinet();
          await connect("revolute", DOOR_HINGE, CABINET_HINGE);
          await page.getByTestId("joint-create").click();
          await expect(page.getByTestId("joint-window")).toHaveCount(0);
          await connect("slider", DRAWER_FRONT, CABINET_FRONT, true);
          await page.getByTestId("joint-create").click();
          await expect(page.getByTestId("joint-window")).toHaveCount(0);
          await look(page, [-30, -200, 340], FRONT_RIGHT, 1800);
          await page.getByTestId("tree-row-folder:joints").getByRole("button").first().click();
          const rows = page.locator('[data-testid^="tree-row-joint:"]');
          await expect(rows).toHaveCount(2);
          await rows.first().click();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("tree-row-folder:joints"), 1, "r");
          await badge(page, rows.first(), 2, "r");
          const signs = page.locator('[data-testid^="joint-sign-"]');
          await badge(page, signs.first(), 3, "r");
          await badge(page, signs.last(), 4, "r");
          save("verbindungen-ordner", await viewAndTree());
        });

        /** The door and the drawer connected, the folder open, seen from the front right and above; a positive angle opens the door to the front. */
        const connected = async (): Promise<void> => {
          await connectBoth();
          await look(page, MOVING_TARGET, MOVING_FROM, MOVING_DISTANCE);
          await page.getByTestId("tree-row-folder:joints").getByRole("button").first().click();
          await expect(page.locator('[data-testid^="tree-row-joint:"]')).toHaveCount(2);
          await page.locator('[data-testid^="tree-row-joint:"]').first().click();
          await expect(page.getByTestId("joint-bar")).toBeVisible();
        };
        const connectBoth = async (): Promise<void> => {
          await openCabinet();
          await connect("revolute", DOOR_HINGE, CABINET_HINGE);
          await page.getByTestId("joint-create").click();
          await expect(page.getByTestId("joint-window")).toHaveCount(0);
          await connect("slider", DRAWER_FRONT, CABINET_FRONT, true);
          await page.getByTestId("joint-create").click();
          await expect(page.getByTestId("joint-window")).toHaveCount(0);
        };
        const typeValue = async (value: string): Promise<void> => {
          await page.getByTestId("joint-value-0").fill(value);
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("joint-value-0")).toHaveValue(value);
          await page.getByTestId("joint-value-0").blur();
        };
        const typeLimit = async (end: "min" | "max", value: string): Promise<void> => {
          await page.getByTestId(`joint-grip-0-${end}`).click();
          await page.getByTestId("joint-grip-field").fill(value);
          await page.keyboard.press("Enter");
          await expect(page.getByTestId(`joint-grip-0-${end}`)).toHaveAttribute("data-set", "");
        };

        // 9.54: the bar of the door, opened to the front.
        await figures.run("teile-bewegen-leiste", async () => {
          await connected();
          await typeValue("70");
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("joint-slider-0"), 1, "b");
          await badge(page, page.getByTestId("joint-value-0"), 2, "b");
          await badge(page, page.getByTestId("joint-rest"), 3, "b");
          await badge(page, page.getByTestId("joint-check"), 4, "b");
          await badge(page, page.getByTestId("joint-play"), 5, "b");
          save("teile-bewegen-leiste", await viewAndTree());
        });

        // 9.54: the limits of the door, 0 to 110, the upper one being typed.
        await figures.run("teile-bewegen-grenzen", async () => {
          await connected();
          await typeValue("60");
          await typeLimit("min", "0");
          await typeLimit("max", "110");
          await page.getByTestId("joint-grip-0-max").click();
          await expect(page.getByTestId("joint-grip-field")).toBeVisible();
          await restImageDone(page);
          await badge(page, page.getByTestId("joint-grip-0-min"), 1, "r");
          await badge(page, page.getByTestId("joint-grip-0-max"), 2, "l");
          save("teile-bewegen-grenzen", await viewAndTree());
        });

        // 9.54: "Bewegung prüfen" for the door between 0 and 110: beyond 90 its edge at the hinge runs into the side of the carcass.
        await figures.run("teile-bewegen-pruefen", async () => {
          await connected();
          await typeLimit("min", "0");
          await typeLimit("max", "110");
          await typeValue("100");
          await page.getByTestId("joint-check").click();
          await expect(page.getByTestId("joint-run")).toHaveCount(0, { timeout: 120_000 });
          await expect(page.getByTestId("joint-bar-line")).toHaveAttribute("data-tone", "warning");
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("joint-bar-line"), 1, "b");
          save("teile-bewegen-pruefen", await viewAndTree());
        });

        /** The connected cabinet pulled apart, from the front right and above, with room for the panel below it. */
        const pulledApart = async (): Promise<void> => {
          await connectBoth();
          await look(page, EXPLODED_TARGET, FRONT_RIGHT, EXPLODED_DISTANCE);
          await page.getByTestId("nav-explode").click();
          await expect(page.getByTestId("explode-slider")).toHaveAttribute("aria-valuenow", "100");
        };

        // 9.55: every board on its own, the panel with its numbers.
        await figures.run("explosion-offen", async () => {
          await pulledApart();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("nav-explode"), 1, "b");
          await badge(page, page.getByTestId("explode-slider"), 2, "b");
          await badge(page, page.getByTestId("explode-lines"), 3, "b");
          await badge(page, page.getByTestId("explode-depth-one"), 4, "b");
          await badge(page, page.getByTestId("explode-reset"), 5, "b");
          // A little more than the view, so the mark under the view bar is whole.
          const view = (await page.getByTestId("viewport-host").boundingBox())!;
          save("explosion-offen", await capture(cdp, { x: 0, y: view.y, width: 1280, height: view.height + 16 }));
        });

        // 9.55: the door is dragged to the right, the value stands beside its arrow.
        await figures.run("explosion-ziehen", async () => {
          await pulledApart();
          const middle = await page.evaluate(() => {
            const view = (window as unknown as { __halfcube: { explosion: { scene(): { nodes: Map<string, { bounds: { min: number[]; max: number[] } }> }; displacementOf(id: string): number[] } } }).__halfcube.explosion;
            const { min, max } = view.scene().nodes.get("t1")!.bounds;
            const by = view.displacementOf("t1");
            return min.map((v, i) => (v + max[i]!) / 2 + by[i]!) as [number, number, number];
          });
          await click([middle[0] + 60, middle[1], middle[2] - 100]);
          await expect(page.getByTestId("explode-handles")).toHaveAttribute("data-node", "t1");
          const from = await worldPoint(page, middle);
          const along = await worldPoint(page, [middle[0] + 100, middle[1], middle[2]]);
          const n = Math.hypot(along.x - from.x, along.y - from.y);
          const at = (px: number) => ({ x: from.x + ((along.x - from.x) / n) * px, y: from.y + ((along.y - from.y) / n) * px });
          await page.mouse.move(at(70).x, at(70).y, { steps: 3 });
          await page.mouse.down();
          await page.mouse.move(at(130).x, at(130).y, { steps: 8 });
          await expect(page.getByTestId("explode-offset")).toBeVisible();
          await restImageDone(page);
          await badge(page, page.getByTestId("explode-offset"), 1, "t");
          save("explosion-ziehen", await viewAndTree());
          await page.mouse.up();
        });
      } finally {
        figures.finish();
      }
    });
  }
});
