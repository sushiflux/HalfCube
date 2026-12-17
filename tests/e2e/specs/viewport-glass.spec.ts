// In the real program (demo page ?demo=viewport): a pane of clear glass is seen through and mirrors the lights of its room. A wall, half black and half white, stands
// behind the pane; the same points are measured with the pane and without it. Looked at straight the pane is nearly clear, at a flat angle it mirrors clearly more,
// what stands behind stays told apart at both, the lights move when the view turns, and frosted glass covers far more than clear glass. With WebGPU and with WebGL2, on
// the lowest and the highest graphics quality, in light and dark mode, in both projections.
import type { ViewState } from "../../../app/src/viewport/camera.ts";
import { graphicsForQuality, type GraphicsQuality } from "../../../app/src/viewport/graphics.ts";
import type { AppearanceLook } from "../../../app/src/materials/appearance.ts";
import { lookOf } from "../../../app/src/materials/appearance.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { meanColour } from "../support/png.ts";
import { backendOf, demo, openDemo, setViewAndProjection, shootHost, type Vec3 } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");

const glass = lookOf({ baseColor: "#f2f3f3", metalness: 0, roughness: 0.04, libraryId: "glass" });
const frosted = lookOf({ baseColor: "#f2f3f3", metalness: 0, roughness: 0.7, libraryId: "glass" });

const PANE_FRONT = -2, WALL_FRONT = 4;
const boxes = (pane: boolean) => [
  { id: "black", min: [-60, WALL_FRONT, 0], max: [0, WALL_FRONT + 4, 80], color: "#000000" },
  { id: "white", min: [0, WALL_FRONT, 0], max: [60, WALL_FRONT + 4, 80], color: "#ffffff" },
  ...(pane ? [{ id: "pane", min: [-70, PANE_FRONT, 0], max: [70, 2, 80] }] : []),
];
const view = (azimuth: number, projection: "perspective" | "orthographic"): ViewState => ({ target: [0, 0, 40], azimuth, elevation: 0.1, distance: 300, projection });
// Enough views of each kind that lights and dark places of the room fall into both; up to 17 degrees off the normal a pane mirrors as it does straight on.
const STRAIGHT = [-0.3, -0.15, 0, 0.15, 0.3], FLAT = [1.1, 1.18, 1.26, 1.34, 1.42];

async function shown(app: AppUnderTest, look: AppearanceLook | null): Promise<void> {
  await demo<void>(app.page, "setBoxes", [boxes(look !== null)]);
  await app.page.evaluate((l) => {
    const v = (window as unknown as { __viewportDemo: { viewport: { setBodyLooks(m: Map<string, unknown>): void } } }).__viewportDemo.viewport;
    v.setBodyLooks(new Map(l ? [["pane", { body: l, faces: new Map() }]] : []));
  }, look);
}

/** The mean grey (0 .. 255) at points of the pane's front before the black and before the white half of the wall. */
async function measure(app: AppUnderTest, at: ViewState): Promise<{ black: number[]; white: number[] }> {
  const { page } = app;
  await setViewAndProjection(page, at);
  await page.waitForFunction(() => {
    const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean; pipeline: boolean; samplesDone: number } } }).__viewportDemo.restInfo();
    return !i.moving && !i.waiting && (!i.pipeline || i.samplesDone >= 16);
  });
  const shot = await shootHost(page);
  // Seen at an angle, a point of the wall lies further along than the point of the pane before it.
  const shift = Math.tan(at.azimuth) * (WALL_FRONT - PANE_FRONT);
  const read = async (onWall: readonly number[]): Promise<number[]> => {
    const out: number[] = [];
    for (const x of onWall)
      for (const z of [20, 40, 60]) {
        const c = await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [[x + shift, PANE_FRONT, z] satisfies Vec3]);
        if (!c) throw new Error("The point is not on the screen.");
        const p = shot.at(c);
        out.push(meanColour(shot.image, p.x, p.y, 1).reduce((a, b) => a + b, 0) / 3);
      }
    return out;
  };
  return { black: await read([-40, -32, -24, -16, -8]), white: await read([4, 8, 12, 16]) };
}

const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

for (const renderer of ["auto", "webgl2"] as const) {
  test(`glass mirrors more at a flat angle than straight on, and what stands behind stays visible (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(600_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void; setDisplayStyle(s: string): void } } }).__viewportDemo.viewport;
      v.setGridVisible(false);
      v.setOriginVisible(false);
      v.setSketches([]);
      v.setPreview(null);
      v.setDisplayStyle("shaded");
    });
    const backend = await backendOf(page);
    expect(backend).toBe(renderer === "webgl2" ? "WebGL2" : backend);
    const cases: readonly [GraphicsQuality, "light" | "dark", "perspective" | "orthographic"][] = [
      ["standard", "light", "perspective"],
      ["maximum", "light", "perspective"],
      ["maximum", "dark", "perspective"],
      ["maximum", "dark", "orthographic"],
    ];
    for (const [quality, mode, projection] of cases) {
      const where = `${backend} ${quality} ${mode} ${projection}`;
      await demo<void>(page, "setTheme", ["praezision", mode]);
      await demo<void>(page, "viewport.setGraphics", [graphicsForQuality(quality)]);
      const run = async (azimuths: readonly number[]) => {
        const of: { lift: number; kept: number; profile: number[] }[] = [];
        for (const azimuth of azimuths) {
          const at = view(azimuth, projection);
          await shown(app, null);
          const bare = await measure(app, at);
          await shown(app, glass);
          const through = await measure(app, at);
          of.push({ lift: mean(through.black) - mean(bare.black), kept: (mean(through.white) - mean(through.black)) / (mean(bare.white) - mean(bare.black)), profile: through.black });
        }
        return { lift: mean(of.map((o) => o.lift)), kept: mean(of.map((o) => o.kept)), worst: Math.min(...of.map((o) => o.kept)), profiles: of.map((o) => o.profile) };
      };
      const straight = await run(STRAIGHT), flat = await run(FLAT);
      const numbers = `straight: lift ${straight.lift.toFixed(1)}, contrast kept ${straight.kept.toFixed(2)}; flat: lift ${flat.lift.toFixed(1)}, contrast kept ${flat.kept.toFixed(2)}`;
      test.info().annotations.push({ type: where, description: numbers });
      console.log(`[glass] ${where}: ${numbers}`);
      expect(flat.lift, `${where}: mirrors more at a flat angle (${numbers})`).toBeGreaterThan(straight.lift * 1.25);
      expect(straight.worst, `${where}: black and white told apart straight on`).toBeGreaterThan(0.5);
      expect(flat.worst, `${where}: black and white told apart at a flat angle`).toBeGreaterThan(0.25);
      const moved = Math.max(...straight.profiles[1]!.map((v, i) => Math.abs(v - straight.profiles[3]![i]!)));
      expect(moved, `${where}: the lights move when the view turns`).toBeGreaterThan(6);

      const at = view(0.12, projection);
      await shown(app, frosted);
      const matt = await measure(app, at);
      await shown(app, glass);
      const clear = await measure(app, at);
      expect(mean(matt.white) - mean(matt.black), `${where}: frosted glass covers more than clear glass`).toBeLessThan(0.6 * (mean(clear.white) - mean(clear.black)));
    }
  });
}

// ---- the shadow of glass on the ground ------------------------------------------------------------------------------------------------------

const acrylic = lookOf({ baseColor: "#eef5f8", metalness: 0, roughness: 0.08, libraryId: "acrylic" });
const smoked = lookOf({ baseColor: "#20262e", metalness: 0, roughness: 0.05, libraryId: "glass" });

for (const renderer of ["auto", "webgl2"] as const) {
  test(`glass throws a light shadow with a darker rim on the ground; the shadow of a solid body stays as it is (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void; setDisplayStyle(s: string): void } } }).__viewportDemo.viewport;
      v.setGridVisible(false);
      v.setOriginVisible(false);
      v.setSketches([]);
      v.setPreview(null);
      v.setDisplayStyle("shaded");
    });
    // A pane lying 100 mm above the ground beside a solid post that stands on it. The light leans by 0.2 in x and 0.3 in y per unit of height, so the shadow of the pane
    // lies at x 0 .. 60 and y 0 .. 60, and the tip of the post's around (-55, 30).
    const post = { id: "post", min: [-80, -5, 0], max: [-70, 5, 100], color: "#d0d0d0" }, pane = { id: "pane", min: [-20, -30, 100], max: [40, 30, 110] };
    const scene = async (look: AppearanceLook | null, withPane = true) => {
      await demo<void>(page, "setBoxes", [withPane ? [post, pane] : [post]]);
      await page.evaluate((l) => {
        const v = (window as unknown as { __viewportDemo: { viewport: { setBodyLooks(m: Map<string, unknown>): void } } }).__viewportDemo.viewport;
        v.setBodyLooks(new Map(l ? [["pane", { body: l, faces: new Map() }]] : []));
      }, look);
      await setViewAndProjection(page, { target: [0, 30, 20], azimuth: Math.PI, elevation: 1, distance: 420, projection: "perspective" } satisfies ViewState);
      await page.waitForFunction(() => {
        const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean; pipeline: boolean; samplesDone: number } } }).__viewportDemo.restInfo();
        return !i.moving && !i.waiting && (!i.pipeline || i.samplesDone >= 16);
      });
      const shot = await shootHost(page);
      const at = async (x: number, y: number, half: number): Promise<number> => {
        const c = await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [[x, y, 0] satisfies Vec3]);
        if (!c) throw new Error("The point is not on the screen.");
        const p = shot.at(c);
        return meanColour(shot.image, p.x, p.y, half).reduce((a, b) => a + b, 0) / 3;
      };
      // Along a line over the border of the pane's shadow: its darkest place is the rim.
      const across: number[] = [];
      for (let x = -4; x <= 8; x += 0.5) across.push(await at(x, 30, 0));
      return { middle: await at(30, 30, 2), post: await at(-58, 25.5, 1), free: await at(100, 60, 2), rim: Math.min(...across) };
    };
    for (const [quality, mode] of [["standard", "light"], ["maximum", "light"], ["maximum", "dark"]] as const) {
      await demo<void>(page, "setTheme", ["praezision", mode]);
      await demo<void>(page, "viewport.setGraphics", [graphicsForQuality(quality)]);
      const alone = await scene(null, false), solid = await scene(null), clear = await scene(acrylic), dark = await scene(smoked), cloudy = await scene(frosted);
      const full = solid.free - solid.middle;
      const numbers = `free ${solid.free.toFixed(1)}, under solid ${solid.middle.toFixed(1)}, acrylic ${clear.middle.toFixed(1)} (rim ${clear.rim.toFixed(1)}), smoked ${dark.middle.toFixed(1)}, frosted ${cloudy.middle.toFixed(1)}; post alone ${alone.post.toFixed(1)}, beside solid ${solid.post.toFixed(1)}, beside glass ${clear.post.toFixed(1)}`;
      console.log(`[glass shadow] ${label(renderer)} ${quality} ${mode}: ${numbers}`);
      expect(full, numbers).toBeGreaterThan(mode === "light" ? 15 : 5);
      const share = (v: { free: number; middle: number }) => (v.free - v.middle) / full;
      expect(share(clear), `a clear pane throws a light shadow (${numbers})`).toBeGreaterThan(0.04);
      expect(share(clear), numbers).toBeLessThan(0.4);
      expect(clear.middle - clear.rim, `the rim is darker (${numbers})`).toBeGreaterThan(0.05 * full);
      expect(share(cloudy), `frosted glass takes more light (${numbers})`).toBeGreaterThan(share(clear) + 0.2);
      expect(share(dark), numbers).toBeGreaterThan(share(clear));
      expect(Math.abs(clear.post - solid.post), `the solid body's shadow does not change (${numbers})`).toBeLessThanOrEqual(1);
    }
  });
}

// ---- the colour of what stands behind -------------------------------------------------------------------------------------------------------

/** The glass of the library, which has a colour of its own. */
const libraryGlass = lookOf({ baseColor: "#a9cfd0", metalness: 0, roughness: 0.15, libraryId: "glass" });

for (const renderer of ["auto", "webgl2"] as const) {
  test(`black behind clear glass stays neutral, also behind two panes, and white gets a faint tint (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void; setDisplayStyle(s: string): void } } }).__viewportDemo.viewport;
      v.setGridVisible(false);
      v.setOriginVisible(false);
      v.setSketches([]);
      v.setPreview(null);
      v.setDisplayStyle("shaded");
    });
    const behind = async (panes: number) => {
      const row = Array.from({ length: panes }, (_, i) => ({ id: `pane${i}`, min: [-70, PANE_FRONT - 20 * i, 0], max: [70, PANE_FRONT + 4 - 20 * i, 80] }));
      await demo<void>(page, "setBoxes", [[...boxes(false), ...row]]);
      await page.evaluate(
        ([l, n]) => {
          const v = (window as unknown as { __viewportDemo: { viewport: { setBodyLooks(m: Map<string, unknown>): void } } }).__viewportDemo.viewport;
          v.setBodyLooks(new Map(Array.from({ length: n }, (_, i) => [`pane${i}`, { body: l, faces: new Map() }])));
        },
        [libraryGlass, panes] as const,
      );
      await setViewAndProjection(page, view(0, "perspective"));
      await page.waitForFunction(() => {
        const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean; pipeline: boolean; samplesDone: number } } }).__viewportDemo.restInfo();
        return !i.moving && !i.waiting && (!i.pipeline || i.samplesDone >= 16);
      });
      const shot = await shootHost(page);
      const at = async (x: number): Promise<readonly [number, number, number]> => {
        const c = await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [[x, WALL_FRONT, 40] satisfies Vec3]);
        if (!c) throw new Error("The point is not on the screen.");
        const p = shot.at(c);
        return meanColour(shot.image, p.x, p.y, 2);
      };
      return { black: await at(-25), white: await at(25) };
    };
    // How much greener than red a colour is: the tint of clear glass.
    const tint = (c: readonly [number, number, number]) => c[1] - c[0];
    for (const [quality, mode] of [["standard", "light"], ["maximum", "light"], ["maximum", "dark"]] as const) {
      await demo<void>(page, "setTheme", ["praezision", mode]);
      await demo<void>(page, "viewport.setGraphics", [graphicsForQuality(quality)]);
      const bare = await behind(0), one = await behind(1), two = await behind(2);
      const text = (c: readonly number[]) => c.map((v) => v.toFixed(0)).join("/");
      const numbers = `black ${text(bare.black)} -> ${text(one.black)} -> ${text(two.black)}, white ${text(bare.white)} -> ${text(one.white)} -> ${text(two.white)}`;
      console.log(`[glass tint] ${label(renderer)} ${quality} ${mode}: ${numbers}`);
      expect(Math.abs(tint(one.black) - tint(bare.black)), `black stays neutral behind a pane (${numbers})`).toBeLessThanOrEqual(5);
      expect(Math.abs(tint(two.black) - tint(bare.black)), `and behind two (${numbers})`).toBeLessThanOrEqual(8);
      expect(tint(one.white) - tint(bare.white), `white gets a tint (${numbers})`).toBeGreaterThanOrEqual(1);
      expect(tint(two.white), `and more of it behind two (${numbers})`).toBeGreaterThan(tint(one.white));
      expect(tint(one.white) - tint(bare.white), `but a faint one (${numbers})`).toBeLessThanOrEqual(25);
    }
  });
}
