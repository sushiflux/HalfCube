// The analyses of the group "Inspect" besides the section, in the real program on both graphics backends: find overlap, centre of mass, draft angle, minimum
// radius, environment map, isocurves and accessibility. Each one is created from the menu, its colours or lines are looked for where they must be (the scenes
// and their sizes are in support/inspect.ts, the colours come from the theme module), then its settings, the eye, undo, a changed model, a section through it,
// and save and open. The menu and the panels are in inspect-layout.spec.ts.
import type { Page } from "@playwright/test";
import { ACCESSIBILITY_COLOURS } from "../../../app/src/theme/analysis-colours.ts";
import { DRAFT_COLOURS, RADIUS_STOPS } from "../../../app/src/theme/analysis-scales.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { expect, saveAs, test } from "../support/files.ts";
import { addAnalysis, backendLabel, boxOn, colourAt, command, cylinderOn, documentWith, entries, floatingScene, hint, idle, info, look, massScene, openScene, overhangScene, OVERLAPS, overlapScene, picture, renderers, roundScene, setSettings, withoutOrigin, type Shot, type V3 } from "../support/inspect.ts";
import { colourDistance, hexToRgb as rgb, pixelAt, type Rgb } from "../support/png.ts";
import { addSection, clientOf } from "../support/section.ts";

const FRONT: V3 = [0.45, -0.75, 0.55];
const FREE = rgb(ACCESSIBILITY_COLOURS.free), HIDDEN = rgb(ACCESSIBILITY_COLOURS.covered);
const ENOUGH = rgb(DRAFT_COLOURS.enough), SHORT = rgb(DRAFT_COLOURS.short), AGAINST = rgb(DRAFT_COLOURS.against);

/** The colour of a radius on the bar from 0 to the limit. */
function radiusColour(share: number): Rgb {
  const hi = RADIUS_STOPS.findIndex((s) => s.at >= share);
  const b = RADIUS_STOPS[hi]!, a = RADIUS_STOPS[Math.max(0, hi - 1)]!;
  const t = b.at === a.at ? 0 : (share - a.at) / (b.at - a.at);
  const ca = rgb(a.colour), cb = rgb(b.colour);
  return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
}

/** The surfaces carry no light: what is drawn is the colour of the scale, up to rounding and the filter of the rest picture. */
const SAME = 8;

async function near(page: Page, shot: Shot, at: V3, colour: Rgb, what: string): Promise<void> {
  const found = await colourAt(page, shot, at, 3);
  expect.soft(colourDistance(found, colour), `${what}: expected ${colour.map(Math.round).join(",")}, found ${found.join(",")}`).toBeLessThanOrEqual(SAME);
}

const eye = (page: Page, id: string) => page.getByTestId(`tree-eye-analysis:${id}`);
const visibleOf = async (page: Page, id: string) => (await entries(page)).find((e) => e.id === id)?.visible;

/** Nothing of any analysis is drawn. */
const nothingDrawn = async (page: Page) => {
  const i = await info(page);
  return i.surfaces === 0 && i.combSegments === 0 && Object.values(i.parts ?? {}).every((part) => Object.values(part).every((n) => n === 0));
};

/** The numbers of a text with groups of thousands and a decimal point, without the units. */
const numbers = (text: string): number[] =>
  (text.replace(/mm[⁵³²]?/g, "").replace(/(\d)[    ](?=\d{3}(?!\d))/g, "$1").match(/[-−]?\d+(\.\d+)?/g) ?? []).map((n) => Number(n.replace("−", "-")));

for (const renderer of renderers) {
  test.describe(backendLabel(renderer), () => {
    test.beforeEach(() => test.setTimeout(180_000));
    test.afterEach(({ app }) => expect(app.errors).toEqual([]));

    test("draft angle: the colour follows the angle of every place, the limit while it is typed, and the direction turned round", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), roundScene(), 3, { renderer });
      await withoutOrigin(page);
      await look(page, [0, 0, 5], FRONT, 230);
      await addAnalysis(page, "draft");
      // The ball: centre (-60, 0, 0), radius 15. A place at the height h has the draft asin(h / 15). The places lie on its front.
      const ball = (deg: number): V3 => {
        const e = (deg * Math.PI) / 180;
        return [-60, -15 * Math.cos(e), 15 * Math.sin(e)];
      };
      const top: V3 = [55, -4, 30], wall: V3 = [55, -10, 15];
      let shot = await picture(page);
      await near(page, shot, top, ENOUGH, "the top of the post");
      await near(page, shot, wall, SHORT, "the wall of the post along the pull direction");
      await near(page, shot, ball(40), ENOUGH, "the upper half of the ball");
      await near(page, shot, ball(-15), AGAINST, "the lower half of the ball");
      await expect(page.getByTestId("analysis-legend-enough")).toContainText("≥ 1°");

      const field = page.getByTestId("analysis-draft-angle");
      await field.click();
      await page.keyboard.press("Control+a");
      await field.pressSequentially("30");
      // The view follows while it is typed.
      shot = await picture(page);
      await near(page, shot, ball(40), ENOUGH, "40° with a limit of 30°");
      await near(page, shot, ball(18), SHORT, "18° with a limit of 30°");
      await near(page, shot, ball(-15), SHORT, "-15° with a limit of 30°");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await entries(page))[0]!.minAngle).toBe(30);

      await page.getByTestId("analysis-flip").click();
      await expect.poll(async () => (await entries(page))[0]!.flip).toBe(true);
      shot = await picture(page);
      await near(page, shot, top, AGAINST, "the top, pulled downwards");
      await near(page, shot, wall, SHORT, "the wall, pulled downwards");

      // A value that makes no sense is said at once and not stored.
      await field.click();
      await page.keyboard.press("Control+a");
      await field.pressSequentially("95");
      await expect(page.getByTestId("analysis-draft-angle-message")).toBeVisible();
      await expect(page.getByTestId("analysis-draft-angle-message")).not.toBeEmpty();
      expect((await entries(page))[0]!.minAngle).toBe(30);
    });

    test("minimum radius: the tube of the ring is marked, the exact smallest radius and its place, the side and the limit", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), roundScene(), 3, { renderer });
      await withoutOrigin(page);
      await look(page, [0, 0, 5], FRONT, 230);
      const id = await addAnalysis(page, "minRadius");
      await expect(page.getByTestId("analysis-smallest-value")).toHaveText(/^6\s*mm$/);
      await expect(page.getByTestId("analysis-legend-smallest")).toContainText("raised");
      const ring: V3 = [-24, 0, 6], ball: V3 = [-60, -15 * Math.SQRT1_2, 15 * Math.SQRT1_2], wall: V3 = [55, -10, 15], top: V3 = [55, -4, 30];
      let shot = await picture(page);
      await near(page, shot, ring, radiusColour(0.6), "the tube, radius 6 of 10");
      for (const [at, what] of [[ball, "the ball, radius 15"], [wall, "the post, radius 10"], [top, "the flat top"]] as const) await near(page, shot, at, radiusColour(1), what);

      await setSettings(page, id, { limit: 20 });
      shot = await picture(page);
      await near(page, shot, ring, radiusColour(0.3), "the tube, radius 6 of 20");
      await near(page, shot, ball, radiusColour(0.75), "the ball, radius 15 of 20");
      await near(page, shot, wall, radiusColour(0.5), "the post, radius 10 of 20");
      await near(page, shot, top, radiusColour(1), "the flat top");

      // Hollow is only the inside of the ring, with the ring's radius minus the tube's.
      await page.getByTestId("analysis-side-concave").click();
      await expect(page.getByTestId("analysis-smallest-value")).toHaveText(/^18\s*mm$/);
      shot = await picture(page);
      await near(page, shot, ball, radiusColour(1), "the ball is raised");
      await page.getByTestId("analysis-side-convex").click();
      await expect(page.getByTestId("analysis-smallest-value")).toHaveText(/^6\s*mm$/);

      // The button brings the place into the middle of the view: a point of the ring's surface, 6 mm from the circle of 24 mm.
      await page.getByTestId("analysis-show-place").click();
      const offCircle = () =>
        page.evaluate(() => {
          const t = (window as unknown as { __halfcube: { viewport: { getCameraPose(): { target: V3 } } } }).__halfcube.viewport.getCameraPose().target;
          return Math.hypot(Math.hypot(t[0], t[1]) - 24, t[2]);
        });
      await expect.poll(offCircle).toBeCloseTo(6, 3);
    });

    test("environment map: the faces mirror a room in greys, and the mirror image moves with the camera", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), roundScene(), 3, { renderer });
      await withoutOrigin(page);
      await look(page, [0, 0, 5], FRONT, 230);
      await addAnalysis(page, "environmentMap");
      // Places of the ball that both cameras see.
      const places = Array.from({ length: 24 }, (_, i): V3 => {
        const e = ((20 + (i % 4) * 12) * Math.PI) / 180, a = ((-120 + Math.floor(i / 4) * 10) * Math.PI) / 180;
        return [-60 + 15 * Math.cos(e) * Math.cos(a), 15 * Math.cos(e) * Math.sin(a), 15 * Math.sin(e)];
      });
      const read = async () => {
        const shot = await picture(page);
        return Promise.all(places.map((p) => colourAt(page, shot, p, 1)));
      };
      const first = await read();
      for (const c of first) expect(Math.max(...c) - Math.min(...c), `grey, found ${c.join(",")}`).toBeLessThanOrEqual(6);
      const light = first.map((c) => c[1]);
      expect(Math.max(...light) - Math.min(...light), "the mirror image has lights and darks").toBeGreaterThan(40);
      await look(page, [0, 0, 5], [0.1, -0.85, 0.55], 230);
      const second = await read();
      expect(second.filter((c, i) => colourDistance(c, first[i]!) > 12).length, "places whose mirror image changed").toBeGreaterThan(6);
    });

    test("isocurves: the lines lie in the middle of equal steps in the two colours, and their number follows the setting", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), massScene(), 2, { renderer });
      await withoutOrigin(page);
      await look(page, [0, 0, 20], [0.02, -0.02, 1], 55);
      const plain = await picture(page);
      const id = await addAnalysis(page, "isocurves");
      const colours = getTheme("praezision").tokens.light;
      const lines = [rgb(colours.isocurveU), rgb(colours.isocurveV)] as const;
      const families = new Set<number>();
      for (const n of [10, 4]) {
        if (n !== 10) {
          await setSettings(page, id, { count: n });
          await expect(hint(page)).toHaveAttribute("data-state", "ready");
        }
        const shot = await picture(page);
        // The pixel within 4 device pixels of a place on the cube's top (20 x 20 mm) that the lines change most: how much, and towards which of the two colours.
        // A line is thinner than its place is exact, so its full colour need not be reached.
        const changed = async (at: V3): Promise<{ by: number; family: number }> => {
          const c = shot.at(await clientOf(page, at));
          let by = 0, family = -1;
          for (let dx = -4; dx <= 4; dx++) {
            for (let dy = -4; dy <= 4; dy++) {
              const p = pixelAt(shot.image, c.x + dx, c.y + dy), was = pixelAt(plain.image, c.x + dx, c.y + dy);
              const d = colourDistance(p, was);
              if (d <= by) continue;
              by = d;
              family = colourDistance(p, lines[0]) < colourDistance(p, lines[1]) ? 0 : 1;
            }
          }
          return { by, family };
        };
        const step = 20 / n;
        // 4 mm beside the middle: between two lines of the other direction for both numbers, and not under the label of an axis.
        for (const along of ["x", "y"] as const) {
          const at = (v: number): V3 => (along === "x" ? [v, -4, 20] : [-4, v, 20]);
          const on = await Promise.all(Array.from({ length: n }, (_, i) => changed(at(-10 + step * (i + 0.5)))));
          const gaps = await Promise.all(Array.from({ length: n - 1 }, (_, i) => changed(at(-10 + step * (i + 1)))));
          families.add(on[0]!.family);
          for (const [i, d] of on.entries()) {
            expect.soft(d.by, `${n} lines, line ${i + 1} across ${along}`).toBeGreaterThan(40);
            expect.soft(d.family, `${n} lines, colour of line ${i + 1} across ${along}`).toBe(on[0]!.family);
          }
          for (const [i, d] of gaps.entries()) expect.soft(d.by, `${n} lines, gap ${i + 1} across ${along}`).toBeLessThan(10);
        }
      }
      expect(families.size, "each direction has its own colour").toBe(2);
    });

    test("accessibility: the border of what is hidden lies where the roof ends", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), overhangScene(), 1, { renderer });
      await withoutOrigin(page);
      // From the right and above, so the plate is seen far under the roof.
      await look(page, [0, 0, 20], [1, -0.4, 0.35], 170);
      const id = await addAnalysis(page, "accessibility");
      let shot = await picture(page);
      await near(page, shot, [-15, 0, 10], HIDDEN, "under the roof");
      await near(page, shot, [25, 10, 10], FREE, "the free half");
      for (const y of [-20, 0, 20]) {
        await near(page, shot, [-1.5, y, 10], HIDDEN, `1.5 mm inside the roof's edge, y = ${y}`);
        await near(page, shot, [1.5, y, 10], FREE, `1.5 mm outside the roof's edge, y = ${y}`);
      }
      await page.getByTestId("analysis-flip").click();
      await expect.poll(async () => (await entries(page)).find((e) => e.id === id)!.flip).toBe(true);
      await expect(hint(page)).toHaveAttribute("data-state", "ready");
      shot = await picture(page);
      await near(page, shot, [25, 10, 10], HIDDEN, "the top of the plate, seen from below");
    });

    test("accessibility: another body hides what is under it, also in the middle of a large face", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), floatingScene(), 2, { renderer });
      await withoutOrigin(page);
      await look(page, [0, 0, 15], [0.8, -0.8, 0.35], 170);
      await addAnalysis(page, "accessibility");
      const shot = await picture(page);
      await near(page, shot, [30, -20, 10], FREE, "beside the block");
      await near(page, shot, [6, -6, 10], HIDDEN, "under the block");
      await near(page, shot, [0, 0, 10], HIDDEN, "under the middle of the block");
    });

    for (const [kind, floor, side] of [["draft", ENOUGH, SHORT], ["accessibility", HIDDEN, HIDDEN]] as const) {
      test(`${kind}: the colours are not darkened in corners`, async ({ app }) => {
        const { page } = app;
        await openScene(app, await page.context().newCDPSession(page), overhangScene(), 1, { renderer });
        await withoutOrigin(page);
        await look(page, [0, 0, 20], [1, -0.4, 0.35], 170);
        await addAnalysis(page, kind);
        const shot = await picture(page);
        // The wall and the plate meet at x = -30, z = 10. The closest places still lie beside the drawn edge.
        const probe = async (at: V3, colour: Rgb, what: string) => {
          const c = shot.at(await clientOf(page, at));
          const found = pixelAt(shot.image, c.x, c.y);
          expect.soft(colourDistance(found, colour), `${what}: expected ${colour.join(",")}, found ${found.join(",")}`).toBeLessThanOrEqual(SAME);
        };
        for (const y of [-20, 12]) {
          for (const mm of [15, 4, 2, 1.2, 0.7]) {
            await probe([-30 + mm, y, 10], floor, `the plate ${mm} mm from the corner, y = ${y}`);
            await probe([-30, y, 10 + mm], side, `the wall ${mm} mm from the corner, y = ${y}`);
          }
        }
      });
    }

    test("centre of mass: the marks stand at the centres, the numbers are right and can be copied", { tag: "@clipboard" }, async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), massScene(), 2, { renderer });
      await withoutOrigin(page);
      await look(page, [25, 0, 10], FRONT, 170);
      await addAnalysis(page, "centerOfMass");
      expect((await info(page)).parts?.markers?.marks).toBe(3);
      const sections = page.getByTestId("analysis-mass-section");
      await expect(sections).toHaveCount(3);
      expect(numbers(await sections.nth(0).innerText())).toEqual([2, 33.333, 0, 10, 24000]);
      expect(numbers(await sections.nth(1).innerText())).toEqual([0, 0, 10, 8000]);
      expect(numbers(await sections.nth(2).innerText())).toEqual([50, 0, 10, 16000]);

      // A quartered disc at each centre: opposite quarters are alike, neighbours light and dark.
      const shot = await picture(page);
      for (const at of [[100 / 3, 0, 10], [0, 0, 10], [50, 0, 10]] as V3[]) {
        const c = shot.at(await clientOf(page, at));
        const r = 3 * shot.scale;
        const quarter = (x: number, y: number) => pixelAt(shot.image, c.x + x * r, c.y + y * r)[1];
        const [a, b, d, e] = [quarter(-1, -1), quarter(1, 1), quarter(1, -1), quarter(-1, 1)];
        expect.soft(Math.abs(a - b), `${at.join(",")}: one diagonal`).toBeLessThan(20);
        expect.soft(Math.abs(d - e), `${at.join(",")}: the other diagonal`).toBeLessThan(20);
        expect.soft(Math.abs(a - d), `${at.join(",")}: light against dark`).toBeGreaterThan(100);
      }

      await page.getByTestId("analysis-properties").getByRole("button", { name: "Copy values" }).click();
      await expect.poll(() => app.readClipboard()).toContain("33.333");
      const text = await app.readClipboard();
      for (const part of ["24000", "8000", "16000", "Cube", "Block"]) expect(text).toContain(part);

      // The moments of both bodies about the common centre, which lies 33.333 mm from the cube's and 16.667 mm from the block's.
      await page.getByTestId("analysis-mass-show-inertia").click();
      const values = page.getByTestId("analysis-mass-values");
      await expect(values).toContainText("Ixx");
      const inertia = await values.innerText();
      const moment = (name: string) => Number(new RegExp(`${name}\\s+(\\S+)`).exec(inertia)![1]);
      const along = (8000 * 400) / 6 + (16000 * 800) / 12;
      const across = (8000 * 400) / 6 + 8000 * (100 / 3) ** 2 + (16000 * 2000) / 12 + 16000 * (50 / 3) ** 2;
      for (const [name, exact] of [["Ixx", along], ["Iyy", across], ["Izz", across]] as const) expect(Math.abs(moment(name) / exact - 1), name).toBeLessThan(1e-5);
      // The scene is symmetric: the products are 0, not the rounding errors of the computation.
      for (const name of ["Ixy", "Ixz", "Iyz"]) expect.soft(moment(name), name).toBe(0);
      await page.getByTestId("analysis-mass-show-values").click();
      await expect.poll(async () => (await info(page)).parts?.markers?.cards).toBe(0);
      expect((await info(page)).parts?.markers?.marks).toBe(3);
      // Only the centre of all of them together, in the view and in the list.
      await page.getByTestId("analysis-mass-show-each").click();
      await expect.poll(async () => (await info(page)).parts?.markers?.marks).toBe(1);
      await expect(sections.filter({ hasText: /^(Cube|Block)/ })).toHaveCount(0);
    });

    test("find overlap: every pair with its volume and extent, hatched where it is, one can be chosen, touching bodies on request", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), overlapScene(), 4, { renderer });
      await withoutOrigin(page);
      await look(page, [20, 0, 10], FRONT, 200);
      const before = await picture(page);
      await addAnalysis(page, "interference");
      expect((await entries(page))[0]!.name).toBe("Overlap 1");
      const pairs = page.getByTestId("analysis-interference-pair");
      await expect(pairs).toHaveCount(2);
      await expect(pairs.nth(0)).toContainText("Box × Lid");
      await expect(pairs.nth(1)).toContainText("Box × Pin");
      expect(numbers(await pairs.nth(0).innerText())).toEqual([OVERLAPS.boxLid, 10, 40, 20]);
      expect(numbers(await pairs.nth(1).innerText())).toEqual([Number(OVERLAPS.boxPin.toFixed(3)), 12, 12, 20]);

      // Red is only where the two bodies overlap (x from 10 to 20).
      const shot = await picture(page);
      const red = async (s: Shot, at: V3) => {
        const c = s.at(await clientOf(page, at));
        let most = 0;
        for (let dx = -16; dx <= 16; dx += 2) {
          for (let dy = -16; dy <= 16; dy += 2) {
            const p = pixelAt(s.image, c.x + dx, c.y + dy);
            most = Math.max(most, p[0] - p[1]);
          }
        }
        return most;
      };
      expect(await red(before, [15, 0, 20]), "before").toBeLessThan(25);
      expect(await red(shot, [15, 0, 20]), "in the overlap").toBeGreaterThan(80);
      // Far enough from the overlap that its back end, which lies deeper and shows through the lid, is not behind the place either (in the orthographic view it reaches x = 35).
      expect(await red(shot, [44, 0, 20]), "in the lid beside it").toBeLessThan(25);
      expect(await red(shot, [62, 0, 20]), "the body that only touches").toBeLessThan(25);

      // Choosing a pair is a look at it and no change of the document.
      const doc = JSON.stringify(await entries(page));
      await pairs.nth(1).click();
      await expect(pairs.nth(1)).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => (await info(page)).parts?.volumes?.emphasized).toBe(1);
      expect(numbers(await page.getByTestId("interference-chip").innerText())).toEqual([Number(OVERLAPS.boxPin.toFixed(3))]);
      expect(JSON.stringify(await entries(page))).toBe(doc);
      await pairs.nth(1).click();
      await expect(page.getByTestId("interference-chip")).toHaveCount(0);

      await expect(page.getByTestId("analysis-interference-touching-list")).toHaveCount(0);
      await page.getByTestId("analysis-interference-touching").click();
      await expect(page.getByTestId("analysis-interference-touching-list")).toContainText("Lid × Stop");

      // The lid is moved away: its pair is gone, the other one stays.
      await command(page, "box.edit", { feature: "f2", centerX: 100 });
      await expect(pairs).toHaveCount(1);
      await expect(pairs.first()).toContainText("Box × Pin");
    });

    // ---- what every kind has in common --------------------------------------------------------------------------------------------------------

    for (const kind of ["interference", "centerOfMass", "draft", "minRadius", "environmentMap", "isocurves", "accessibility"] as const) {
      test(`${kind}: the eye, undo and redo, a changed model, save and open`, async ({ app, files }) => {
        const { page } = app;
        await openScene(app, await page.context().newCDPSession(page), overlapScene(), 4, { renderer });
        await withoutOrigin(page);
        await look(page, [20, 0, 10], FRONT, 200);
        const id = await addAnalysis(page, kind);
        await expect.poll(() => nothingDrawn(page)).toBe(false);
        const drawn = JSON.stringify(await info(page));

        await eye(page, id).click();
        await expect.poll(() => visibleOf(page, id)).toBe(false);
        await expect.poll(() => nothingDrawn(page)).toBe(true);
        await eye(page, id).click();
        await expect.poll(async () => JSON.stringify(await info(page))).toBe(drawn);

        // Off, on and the entry itself are one step each.
        for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
        await expect.poll(async () => (await entries(page)).length).toBe(0);
        await expect.poll(() => nothingDrawn(page)).toBe(true);
        for (let i = 0; i < 3; i++) await page.keyboard.press("Control+y");
        await expect.poll(async () => JSON.stringify(await info(page))).toBe(drawn);

        // The pin gets higher: what is drawn follows without a click.
        const at: V3 = [-8, -6, 50];
        const was = await picture(page);
        await command(page, "cylinder.edit", { feature: "f3", height: { value: 60, unit: "mm" } });
        await expect
          .poll(async () => colourDistance(await colourAt(page, await picture(page), at, 2), await colourAt(page, was, at, 2)), { timeout: 20_000 })
          .toBeGreaterThan(4);

        const stored = await entries(page);
        const target = files.path(`${kind}.hcube`);
        await saveAs(page, files, target);
        await page.getByTestId("file-menu-button").click();
        await page.getByTestId("file-menu-new").click();
        await expect.poll(async () => (await entries(page)).length).toBe(0);
        await files.answerOpen(target);
        await page.keyboard.press("Control+o");
        await expect.poll(() => entries(page)).toEqual(stored);
        await expect.poll(() => nothingDrawn(page), { timeout: 30_000 }).toBe(false);
      });
    }

    for (const kind of ["draft", "minRadius", "environmentMap", "isocurves", "accessibility", "interference"] as const) {
      test(`${kind}: a section removes it together with the half of the bodies it hides`, async ({ app }) => {
        const { page } = app;
        await openScene(app, await page.context().newCDPSession(page), overlapScene(), 4, { renderer });
        await withoutOrigin(page);
        // The scene in the upper right part of the view, away from the colour bar.
        await look(page, [5, 0, -15], FRONT, 230);
        await addSection(page);
        const id = await addAnalysis(page, kind);
        const withIt = await picture(page);
        await command(page, "analysis.setVisible", { id, visible: false });
        await idle(page);
        const without = await picture(page);
        // Places of the front face that is cut away (y = -20) with nothing of the shown half behind them: both pictures show the empty view there.
        let compared = 0;
        const left: string[] = [];
        for (let x = -18; x <= 68; x += 2) {
          for (const z of [0.5, 1.5, 3, 5]) {
            const c = await clientOf(page, [x, -20, z]);
            const empty = await page.evaluate(([cx, cy]) => {
              const vp = (window as unknown as { __halfcube: { viewport: { surfaceAt(x: number, y: number): unknown } } }).__halfcube.viewport;
              const over = document.elementsFromPoint(cx, cy).some((e) => e.closest("[data-overlay]") !== null);
              return !over && [-3, 0, 3].every((dx) => [-3, 0, 3].every((dy) => vp.surfaceAt(cx + dx, cy + dy) === null));
            }, [c.x, c.y] as const);
            if (!empty) continue;
            compared++;
            const p = withIt.at(c);
            const a = pixelAt(withIt.image, p.x, p.y), b = pixelAt(without.image, p.x, p.y);
            if (colourDistance(a, b) > 10) left.push(`${x},-20,${z}: ${a.join(",")} instead of ${b.join(",")}`);
          }
        }
        expect(compared, "places that were compared").toBeGreaterThan(20);
        expect(left, "places of the removed half where the analysis is still drawn").toEqual([]);
        // What is left of the bodies still has it.
        const shown = withIt.at(await clientOf(page, [15, 12, 20]));
        let differing = 0;
        for (let dx = -20; dx <= 20; dx++) for (let dy = -20; dy <= 20; dy++) if (colourDistance(pixelAt(withIt.image, shown.x + dx, shown.y + dy), pixelAt(without.image, shown.x + dx, shown.y + dy)) > 10) differing++;
        expect(differing, "pixels of the shown half that the analysis changes").toBeGreaterThan(40);
      });
    }

    test("minimum radius: the ring round the smallest radius goes with the half that a section hides", async ({ app }) => {
      const { page } = app;
      // The block is cut in the middle, the post (the only round body) stands completely in the half that is hidden.
      const doc = documentWith(
        [boxOn("f1", "Block", [0, 0], [60, 40, 20], { body: "b1" }), cylinderOn("f2", "Post", [50, -40], 12, 20, { body: "b2" })],
        [
          { id: "b1", name: "Block", createdBy: "f1" },
          { id: "b2", name: "Post", createdBy: "f2" },
        ],
      );
      await openScene(app, await page.context().newCDPSession(page), doc, 2, { renderer });
      await withoutOrigin(page);
      const id = await addAnalysis(page, "minRadius");
      await page.getByTestId("analysis-show-place").click();
      const target = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getCameraPose(): { target: V3 } } } }).__halfcube.viewport.getCameraPose().target);
      await expect.poll(async () => { const t = await target(); return Math.hypot(t[0] - 50, t[1] + 40); }).toBeCloseTo(6, 3);
      const place = await target();
      await look(page, [20, 0, 0], FRONT, 230);
      const changed = async () => {
        await command(page, "analysis.setVisible", { id, visible: true });
        await idle(page);
        const on = await picture(page);
        await command(page, "analysis.setVisible", { id, visible: false });
        await idle(page);
        const off = await picture(page);
        const c = on.at(await clientOf(page, place));
        const half = Math.round(12 * on.scale);
        let n = 0;
        for (let dx = -half; dx <= half; dx++) for (let dy = -half; dy <= half; dy++) if (colourDistance(pixelAt(on.image, c.x + dx, c.y + dy), pixelAt(off.image, c.x + dx, c.y + dy)) > 40) n++;
        return n;
      };
      expect(await changed(), "pixels round the place without a section").toBeGreaterThan(40);
      await addSection(page);
      expect(await changed(), "pixels round the place that the analysis still changes on the hidden half").toBe(0);
    });
  });
}
