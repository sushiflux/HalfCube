// The origin in the 3D view and the eyes of the browser node "Ursprung" (roadmap 1.2 "Ursprung neu", decision E95), in the real program:
// the three planes form an open corner in the positive octant, the axes are solid out to the plane edge and dashed behind it (the negative
// half only dashed and paler), the planes are always drawn while the origin is shown, a click on a plane starts a sketch there, the tooltips
// name the plane or axis under the pointer, and the eye of the node and of each plane and axis hides it (one undo step, saved in the
// document). Parts 1 and 2 run on the demo page with WebGPU and with the WebGL2 fallback, part 3 in the main window.
import type { Page } from "@playwright/test";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { colourDistance, decodePng, hexToRgb, meanColour, pixelAt, type Rgb } from "../support/png.ts";
import { extrudeWithDialog, makeSketchWithRectangle, openMain as openMainFiles, test as testWithFiles } from "../support/files.ts";
import { backendOf, demo, idle, openDemo, setView, shootHost, type HostShot, type Vec3 } from "../support/viewport.ts";

const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);
const light = getTheme("praezision").tokens.light;

interface OriginInfo {
  edge: number;
  planes: Record<"xy" | "xz" | "yz", boolean>;
  axes: [boolean, boolean, boolean];
  point: boolean;
  choice: boolean;
  hover: { kind: "plane"; plane: string } | { kind: "axis"; axis: string } | null;
}

const originInfo = (page: Page): Promise<OriginInfo> => demo<OriginInfo>(page, "viewport.originInfo");
const toClient = async (page: Page, p: Vec3): Promise<{ x: number; y: number }> => {
  const c = await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [p]);
  if (!c) throw new Error(`no screen point for ${p.join(",")}`);
  return c;
};

/** An empty scene with the origin only: no bodies, no sketches, no grid (the axes go with the grid, see axisScene). */
async function emptyScene(page: Page, grid = false): Promise<void> {
  await demo<void>(page, "viewport.setBodies", [[]]);
  await demo<void>(page, "viewport.setSketches", [[]]);
  await demo<void>(page, "viewport.setPreview", [null]);
  await demo<void>(page, "viewport.setGridVisible", [grid]);
  await idle(page);
}

/** The colour of the picture at a world point, the mean over a small square. */
async function colourAt(page: Page, shot: HostShot, p: Vec3, half = 1): Promise<Rgb> {
  const at = shot.at(await toClient(page, p));
  return meanColour(shot.image, at.x, at.y, half);
}

/** A point on the plane, in client coordinates, where that plane is the nearest thing under the pointer (the view's own pick says so). */
async function freeOn(page: Page, plane: "xy" | "xz" | "yz"): Promise<{ x: number; y: number }> {
  const { edge } = await originInfo(page);
  for (const f of [0.5, 0.6, 0.4, 0.7, 0.3, 0.8]) {
    for (const g of [0.5, 0.6, 0.4, 0.7, 0.3, 0.8]) {
      const p = await demo<{ x: number; y: number } | null>(page, "planePoint", [plane, f * edge, g * edge]);
      if (!p) continue;
      const hit = await demo<{ ref: { kind: string; plane?: string } } | null>(page, "viewport.pick", [p.x, p.y]);
      if (hit?.ref.kind === "plane" && hit.ref.plane === plane) return p;
    }
  }
  throw new Error(`no free point on the ${plane} plane`);
}

const backgroundOf = (shot: HostShot): Rgb => pixelAt(shot.image, 3, 3);
const apart = (a: Rgb, b: Rgb): number => colourDistance(a, b);

for (const renderer of ["auto", "webgl2"] as const) {
  const label = renderer === "auto" ? "WebGPU when available" : "WebGL2 forced";

  test.describe(`the origin in the 3D view (${label})`, () => {
    test("the three planes form an open corner in the positive octant: tinted on the positive side, bare on the negative side", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page);
      await demo<void>(page, "viewport.setOriginParts", [{ axes: { x: false, y: false, z: false } }]);
      // From the front right and above, so every plane is seen from a side where nothing covers it.
      await setView(page, { target: [0, 0, 0], azimuth: 0.7, elevation: 0.5, distance: 300 });
      const info = await originInfo(page);
      expect(info.planes).toEqual({ xy: true, xz: true, yz: true });
      const e = info.edge;
      const shot = await shootHost(page);
      const bg = backgroundOf(shot);
      // The middle of each plane square is tinted; the same place mirrored to the negative side is the plain view colour.
      const inside: Record<string, Vec3> = { xy: [e * 0.5, e * 0.5, 0], xz: [e * 0.5, 0, e * 0.5], yz: [0, e * 0.5, e * 0.5] };
      const mirrored: Record<string, Vec3> = { xy: [-e * 0.5, -e * 0.5, 0], xz: [-e * 0.5, 0, -e * 0.5], yz: [0, -e * 0.5, -e * 0.5] };
      for (const plane of ["xy", "xz", "yz"]) {
        const tint = apart(await colourAt(page, shot, inside[plane]!, 2), bg);
        const bare = apart(await colourAt(page, shot, mirrored[plane]!, 2), bg);
        test.info().annotations.push({ type: `${plane} plane (${label})`, description: `inside ${tint.toFixed(1)}, mirrored ${bare.toFixed(1)}` });
        expect(tint, `inside the ${plane} plane`).toBeGreaterThan(4);
        expect(bare, `the ${plane} plane mirrored to the negative side`).toBeLessThan(2);
      }
      noErrors(app);
    });

    test("the planes keep their size on the screen at every zoom: a sixth of the view's shorter side", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page);
      const box = await page.getByTestId("viewport-host").boundingBox();
      if (!box) throw new Error("no 3D view");
      const expected = Math.min(box.width, box.height) / 6;
      for (const distance of [40, 300, 4000]) {
        await setView(page, { target: [0, 0, 0], azimuth: 0, elevation: Math.PI / 2, distance });
        const { edge } = await originInfo(page);
        const a = await toClient(page, [0, 0, 0]), b = await toClient(page, [edge, 0, 0]);
        expect(Math.abs(b.x - a.x), `at distance ${distance}`).toBeCloseTo(expected, 0);
      }
      noErrors(app);
    });

    test("the orthographic view draws the same marker: planes of the same screen size, tinted, with the axes and the point", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page, true);
      await demo<void>(page, "viewport.setProjection", ["orthographic", false]);
      const box = await page.getByTestId("viewport-host").boundingBox();
      if (!box) throw new Error("no 3D view");
      const expected = Math.min(box.width, box.height) / 6;
      for (const distance of [60, 600]) {
        // From above: the XY plane is seen square-on, its edge along X is a row of pixels.
        await setView(page, { target: [0, 0, 0], azimuth: 0, elevation: Math.PI / 2, distance });
        const { edge } = await originInfo(page);
        const a = await toClient(page, [0, 0, 0]), b = await toClient(page, [edge, 0, 0]);
        expect(Math.abs(b.x - a.x), `an edge at distance ${distance}`).toBeCloseTo(expected, 0);
        const shot = await shootHost(page);
        const bg = backgroundOf(shot);
        expect(apart(await colourAt(page, shot, [edge * 0.5, edge * 0.5, 0], 2), bg), "the XY plane is tinted").toBeGreaterThan(4);
        expect(apart(await colourAt(page, shot, [0, 0, 0], 1), bg), "the point").toBeGreaterThan(80);
      }
      noErrors(app);
    });

    test("the point is a dark disc in a light ring at the origin; it goes with the node's eye", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page);
      await demo<void>(page, "viewport.setOriginParts", [{ planes: { xy: false, xz: false, yz: false }, axes: { x: false, y: false, z: false } }]);
      await setView(page, { target: [0, 0, 0], azimuth: 0.7, elevation: 0.5, distance: 300 });
      const shot = await shootHost(page);
      const bg = backgroundOf(shot);
      const centre = await colourAt(page, shot, [0, 0, 0], 1);
      expect(apart(centre, bg), "the disc at the origin").toBeGreaterThan(80);
      expect((await originInfo(page)).point).toBe(true);
      // The ring around it is the view colour: a pixel a few px out is the plain background.
      const o = shot.at(await toClient(page, [0, 0, 0]));
      expect(apart(pixelAt(shot.image, o.x + 14 * shot.scale, o.y), bg)).toBeLessThan(2);
      await demo<void>(page, "viewport.setOriginVisible", [false]);
      await idle(page);
      expect((await originInfo(page)).point).toBe(false);
      expect(apart(await colourAt(page, await shootHost(page), [0, 0, 0], 1), bg), "nothing at the origin with its eye off").toBeLessThan(2);
      noErrors(app);
    });

    test("an axis is solid out to the plane edge and dashed behind it; the negative half is dashed from the origin on", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page, true);
      await demo<void>(page, "viewport.setOriginParts", [{ planes: { xy: false, xz: false, yz: false } }]);
      // Looking straight down: the X axis runs along a row of pixels, to the right for the positive half.
      await setView(page, { target: [0, 0, 0], azimuth: 0, elevation: Math.PI / 2, distance: 300 });
      const { edge } = await originInfo(page);
      const shot = await shootHost(page);
      const o = shot.at(await toClient(page, [0, 0, 0]));
      const end = shot.at(await toClient(page, [edge, 0, 0]));
      const bg = backgroundOf(shot);
      // The grid lies under the axis (and is darker than the view); the X axis is the red one: ink is a pixel that is clearly redder than
      // the view colour (a grey grid line is not).
      const redness = (c: Rgb): number => c[0] - (c[1] + c[2]) / 2;
      const base = redness(bg);
      expect(redness(hexToRgb(light.axisX)) - base, "the axis colour is red against the view").toBeGreaterThan(60);
      const isAxis = (px: number, py: number): boolean => {
        let best = -1e9;
        for (let dy = -1; dy <= 1; dy++) best = Math.max(best, redness(pixelAt(shot.image, px, py + dy)));
        return best - base > 12;
      };
      const row = Math.round(o.y);
      const column = (from: number, to: number): boolean[] => {
        const out: boolean[] = [];
        for (let px = Math.ceil(from); px < to; px++) out.push(isAxis(px, row));
        return out;
      };
      const gaps = (bits: boolean[]): number => bits.reduce((n, b, i) => (i > 0 && bits[i - 1] && !b ? n + 1 : n), 0);
      const solid = column(o.x + 6 * shot.scale, end.x - 3 * shot.scale);
      const dashed = column(end.x + 3 * shot.scale, end.x + 3 * shot.scale + 140 * shot.scale);
      const negative = column(o.x - 6 * shot.scale - 90 * shot.scale, o.x - 6 * shot.scale).reverse();
      const share = (bits: boolean[]) => bits.filter(Boolean).length / bits.length;
      test.info().annotations.push({ type: `X axis ink (${label})`, description: `solid ${share(solid).toFixed(2)}, dashed ${share(dashed).toFixed(2)} with ${gaps(dashed)} gaps, negative ${share(negative).toFixed(2)} with ${gaps(negative)} gaps` });
      expect(share(solid), "no gap in the solid part").toBeGreaterThan(0.97);
      expect(gaps(solid)).toBe(0);
      expect(gaps(dashed), "dashes behind the plane edge").toBeGreaterThanOrEqual(4);
      expect(share(dashed)).toBeLessThan(0.85);
      expect(share(dashed)).toBeGreaterThan(0.2);
      expect(gaps(negative), "the negative half is dashed from the start").toBeGreaterThanOrEqual(3);
      expect(share(negative)).toBeLessThan(0.85);
      noErrors(app);
    });

    test("the axes go with the grid, and with the eye of the node or of the axis; the planes and the point stay with the grid off", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page, true);
      let info = await originInfo(page);
      expect(info.axes).toEqual([true, true, true]);
      await demo<void>(page, "viewport.setGridVisible", [false]);
      info = await originInfo(page);
      expect(info.axes).toEqual([false, false, false]);
      expect(info.planes).toEqual({ xy: true, xz: true, yz: true });
      expect(info.point).toBe(true);
      await demo<void>(page, "viewport.setGridVisible", [true]);
      await demo<void>(page, "viewport.setOriginParts", [{ axes: { y: false } }]);
      expect((await originInfo(page)).axes).toEqual([true, false, true]);
      await demo<void>(page, "viewport.setOriginVisible", [false]);
      info = await originInfo(page);
      expect(info).toMatchObject({ axes: [false, false, false], planes: { xy: false, xz: false, yz: false }, point: false });
      noErrors(app);
    });

    test("a hidden axis is not drawn: the picture at the old place of the Y axis is the plain grid", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page, true);
      await demo<void>(page, "viewport.setOriginParts", [{ planes: { xy: false, xz: false, yz: false } }]);
      await setView(page, { target: [0, 0, 0], azimuth: 0, elevation: Math.PI / 2, distance: 300 });
      const { edge } = await originInfo(page);
      const at = async (): Promise<number> => {
        const shot = await shootHost(page);
        const p = shot.at(await toClient(page, [0, edge * 0.5, 0]));
        let best = 0;
        for (let dx = -2; dx <= 2; dx++) best = Math.max(best, apart(pixelAt(shot.image, p.x + dx, p.y), backgroundOf(shot)));
        return best;
      };
      const shown = await at();
      await demo<void>(page, "viewport.setOriginParts", [{ planes: { xy: false, xz: false, yz: false }, axes: { y: false } }]);
      await idle(page);
      const hidden = await at();
      test.info().annotations.push({ type: `Y axis ink (${label})`, description: `shown ${shown.toFixed(0)}, hidden ${hidden.toFixed(0)}` });
      expect(shown).toBeGreaterThan(hidden + 15);
      noErrors(app);
    });

    test("an axis on the face of a body is covered by the face: content is in front", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page, true);
      await demo<void>(page, "setBoxes", [[{ id: "box", min: [-30, -30, 0], max: [30, 30, 20] }]]);
      await demo<void>(page, "viewport.setOriginParts", [{ planes: { xy: false, xz: false, yz: false } }]);
      await idle(page);
      // From below: the X axis lies in the bottom face of the box (z = 0) between x = 0 and 30.
      await setView(page, { target: [0, 0, 0], azimuth: 0.6, elevation: -0.7, distance: 260 });
      const shot = await shootHost(page);
      const onAxis = await colourAt(page, shot, [18, 0, 0], 1);
      const beside = await colourAt(page, shot, [18, 6, 0], 1);
      test.info().annotations.push({ type: `axis on a body face (${label})`, description: `difference ${apart(onAxis, beside).toFixed(1)}` });
      expect(apart(onAxis, beside), "the face covers the axis").toBeLessThan(6);
      noErrors(app);
    });

    test("the pointer on a plane names it, on an axis names the axis; the axis wins at the edge of a plane", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page, true);
      await setView(page, { target: [0, 0, 0], azimuth: 0.7, elevation: 0.5, distance: 300 });
      const { edge } = await originInfo(page);
      const tip = page.getByTestId("origin-hover-tip");
      await expect(tip).toHaveCount(0);
      const names: Record<string, string> = { xy: "XY plane · Top", xz: "XZ plane · Front", yz: "YZ plane · Right" };
      for (const plane of ["xy", "xz", "yz"] as const) {
        // Away from the axes, which run along the plane edges, and where no other plane is in front.
        const p = await freeOn(page, plane);
        await page.mouse.move(p.x + 1, p.y + 1);
        await page.mouse.move(p.x, p.y);
        await expect(tip).toHaveText(names[plane]!);
        await expect(tip).toHaveAttribute("data-origin", `plane:${plane}`);
        expect((await originInfo(page)).hover).toEqual({ kind: "plane", plane });
      }
      // On the Z axis, which is the edge of two planes: the axis is what the pointer is on.
      const z = await toClient(page, [0, 0, edge * 0.55]);
      await page.mouse.move(z.x + 1, z.y);
      await page.mouse.move(z.x, z.y);
      await expect(tip).toHaveText("Z axis · points up");
      await expect(tip).toHaveAttribute("data-origin", "axis:z");
      // The negative half of an axis counts as well.
      const nx = await toClient(page, [-edge * 0.4, 0, 0]);
      await page.mouse.move(nx.x + 1, nx.y);
      await page.mouse.move(nx.x, nx.y);
      await expect(tip).toHaveText("X axis · points right");
      // Away from everything, no tooltip.
      await page.mouse.move(8, 8);
      await expect(tip).toHaveCount(0);
      noErrors(app);
    });

    test("while a sketch plane is chosen the planes are stronger, and the one under the pointer strongest; a plane is picked only where it is shown", async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      await emptyScene(page);
      await demo<void>(page, "viewport.setOriginParts", [{ axes: { x: false, y: false, z: false } }]);
      await setView(page, { target: [0, 0, 0], azimuth: 0.7, elevation: 0.5, distance: 300 });
      const { edge } = await originInfo(page);
      const inside: Vec3 = [edge * 0.5, 0, edge * 0.5];
      const strength = async (): Promise<number> => {
        const shot = await shootHost(page);
        return apart(await colourAt(page, shot, inside, 2), backgroundOf(shot));
      };
      const rest = await strength();
      await demo<void>(page, "viewport.setPlaneChoice", [true]);
      await idle(page);
      const choosing = await strength();
      const p = await toClient(page, inside);
      await page.mouse.move(p.x + 1, p.y);
      await page.mouse.move(p.x, p.y);
      await idle(page);
      const hovered = await strength();
      test.info().annotations.push({ type: `plane strength rest / choosing / hovered (${label})`, description: `${rest.toFixed(1)} / ${choosing.toFixed(1)} / ${hovered.toFixed(1)}` });
      expect(choosing).toBeGreaterThan(rest + 1.5);
      expect(hovered).toBeGreaterThan(choosing + 1.5);
      // The pick: the plane under the pointer, while the plane is shown.
      expect((await demo<{ ref: { kind: string; plane?: string } } | null>(page, "viewport.pick", [p.x, p.y]))?.ref).toEqual({ kind: "plane", plane: "xz" });
      await page.mouse.move(8, 8);
      await demo<void>(page, "viewport.setPlaneChoice", [false]);
      await demo<void>(page, "viewport.setOriginParts", [{ planes: { xz: false }, axes: { x: false, y: false, z: false } }]);
      await idle(page);
      expect((await originInfo(page)).planes).toEqual({ xy: true, xz: false, yz: true });
      expect((await demo<{ ref: { plane?: string } } | null>(page, "viewport.pick", [p.x, p.y]))?.ref.plane, "a hidden plane cannot be picked").not.toBe("xz");
      // Choosing brings the hidden plane back, and the planes go again after it, also with the whole origin hidden.
      await demo<void>(page, "viewport.setOriginVisible", [false]);
      await demo<void>(page, "viewport.setPlaneChoice", [true]);
      expect(await originInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, point: false, axes: [false, false, false], choice: true });
      expect((await demo<{ ref: { plane?: string } } | null>(page, "viewport.pick", [p.x, p.y]))?.ref.plane).toBe("xz");
      await demo<void>(page, "viewport.setPlaneChoice", [false]);
      expect((await originInfo(page)).planes).toEqual({ xy: false, xz: false, yz: false });
      noErrors(app);
    });

    test("the rest image keeps the look of the planes and axes: the picture of a moving camera and the rest image differ by a few levels at most", async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await openDemo(app, { renderer, panel: false });
      // The far edge of a plane lies a sixth of the view's height from the axis, so a third of the height from its top: at a height that is no multiple of
      // three it falls inside a row of pixels. The picture of a moving camera (4 samples per pixel) covers such a pixel in steps of a quarter,
      // the rest image (16 shifted frames) in finer ones: up to 14 levels along the whole line that say nothing about its look. At this size
      // the edge falls on the border of two rows.
      await page.setViewportSize({ width: 1440, height: 864 });
      await emptyScene(page, true);
      // A top view: the X axis runs along one row of pixels, the planes' frames along rows and columns (the others are edge-on).
      await setView(page, { target: [0, 0, 0], azimuth: 0, elevation: Math.PI / 2, distance: 300 });
      const { edge } = await originInfo(page);
      interface Canvas { png: string; width: number; rect: { left: number; top: number; width: number } }
      const base = { toneMapping: false, environment: false, groundShadow: false, resolutionScale: 1, ambientOcclusion: false, reflections: false };
      // restSamples 0 draws the picture of a moving camera also at rest (MSAA 4x only); 16 is the rest image, frames shifted by sub-pixels.
      const shoot = async (restSamples: number) => {
        await demo<void>(page, "viewport.setGraphics", [{ ...base, restSamples }]);
        await idle(page);
        await page.waitForTimeout(500);
        const c = await demo<Canvas>(page, "canvasPng");
        return { image: decodePng(Buffer.from(c.png, "base64")), scale: c.width / c.rect.width, left: c.rect.left, top: c.rect.top };
      };
      const moving = await shoot(0);
      const rest = await shoot(16);
      const o = await toClient(page, [0, 0, 0]);
      const e = await toClient(page, [edge, 0, 0]);
      const ox = (o.x - moving.left) * moving.scale, oy = (o.y - moving.top) * moving.scale, ex = (e.x - moving.left) * moving.scale;
      const px = moving.scale;
      /**
       * The largest and the mean difference (levels of 255, the largest channel) of the two pictures in a rectangle; `along` is the direction the
       * line in it runs. The largest difference leaves out the pixels at the end of a dash, at a segment join and at a line's end (a pixel whose
       * neighbour along the line differs by more than ENDS levels in either picture): there the moving picture decides each pixel at its centre
       * (a dash or a cut is whole or absent) and the rest image, which averages shifted frames, gives the part of the pixel that is covered, so the
       * two differ by up to half the line's contrast wherever an end falls inside a pixel. That is the sub-pixel position of the end, not the look.
       */
      const ENDS = 24;
      const difference = (x0: number, x1: number, y0: number, y1: number, along: "x" | "y"): { max: number; mean: number } => {
        const [dx, dy] = along === "x" ? [1, 0] : [0, 1];
        const atAnEnd = (x: number, y: number): boolean =>
          [moving.image, rest.image].some((img) => [-1, 1].some((k) => colourDistance(pixelAt(img, x, y), pixelAt(img, x + k * dx, y + k * dy)) > ENDS));
        let max = 0, sum = 0, n = 0;
        for (let y = Math.round(y0); y <= y1; y++) {
          for (let x = Math.round(x0); x <= x1; x++) {
            const d = colourDistance(pixelAt(moving.image, x, y), pixelAt(rest.image, x, y));
            if (!atAnEnd(x, y)) max = Math.max(max, d);
            sum += d;
            n++;
          }
        }
        return { max, mean: sum / n };
      };
      const parts = {
        "solid X axis": difference(ox + 8 * px, ex - 4 * px, oy - 3 * px, oy + 3 * px, "x"),
        "dashed X axis": difference(ex + 4 * px, ex + 130 * px, oy - 3 * px, oy + 3 * px, "x"),
        "negative X axis": difference(ox - 130 * px, ox - 8 * px, oy - 3 * px, oy + 3 * px, "x"),
        "solid Y axis": difference(ox - 3 * px, ox + 3 * px, oy - (ex - ox) + 4 * px, oy - 8 * px, "y"),
        "plane frame (XY, far edge)": difference(ox + 4 * px, ex + 3 * px, oy - (ex - ox) - 3 * px, oy - (ex - ox) + 3 * px, "x"),
      };
      test.info().annotations.push({ type: `moving camera against rest image, largest and mean difference in levels (${label})`, description: Object.entries(parts).map(([k, v]) => `${k} ${v.max}/${v.mean.toFixed(2)}`).join(", ") });
      for (const [name, d] of Object.entries(parts)) {
        expect(d.max, `${name}: largest difference`).toBeLessThanOrEqual(16);
        expect(d.mean, `${name}: mean difference`).toBeLessThan(2.5);
      }
      noErrors(app);
    });

    test(`it reports its backend (${label})`, async ({ app }) => {
      await openDemo(app, { renderer, panel: false });
      const backend = await backendOf(app.page);
      if (renderer === "webgl2") expect(backend).toBe("WebGL2");
      expect(["WebGPU", "WebGL2"]).toContain(backend);
    });
  });
}

// --- the eyes and the clicks in the main window -----------------------------------------------------------------------

interface MainHooks {
  __halfcube?: {
    model: { document: { getSnapshot(): { originHidden?: { origin?: boolean; planes?: string[]; axes?: string[] }; timeline: { id: string; type: string; plane?: { plane: string } }[] }; isDirty: boolean } };
    viewport: { originInfo(): OriginInfo; worldToClient(p: Vec3): { x: number; y: number } | null; pick(x: number, y: number): { ref: { kind: string; plane?: string } } | null } | null;
  };
}

async function openMain(app: AppUnderTest, search: string): Promise<void> {
  const { page } = app;
  await app.open(`?screen=main&${search}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.waitForFunction(() => (window as unknown as MainHooks).__halfcube?.viewport !== null && (window as unknown as MainHooks).__halfcube?.viewport !== undefined, undefined, { timeout: 30_000 });
}

const mainInfo = (page: Page): Promise<OriginInfo> => page.evaluate(() => (window as unknown as MainHooks).__halfcube!.viewport!.originInfo());
const hiddenInDocument = (page: Page) => page.evaluate(() => (window as unknown as MainHooks).__halfcube!.model.document.getSnapshot().originHidden ?? null);
const sketchesInDocument = (page: Page) => page.evaluate(() => (window as unknown as MainHooks).__halfcube!.model.document.getSnapshot().timeline.filter((f) => f.type === "sketch").map((f) => f.plane?.plane));
const mainClient = (page: Page, p: Vec3): Promise<{ x: number; y: number }> =>
  page.evaluate((point) => {
    const c = (window as unknown as MainHooks).__halfcube!.viewport!.worldToClient(point);
    if (!c) throw new Error("no screen point");
    return c;
  }, p);

function targetsOf(page: Page): Targets {
  return {
    titlebar: page.getByTestId("titlebar"),
    toolbar: page.getByTestId("toolbar"),
    tree: page.getByTestId("browser-tree"),
    contextBar: page.getByTestId("context-bar"),
    viewport: page.getByTestId("viewport"),
    navbar: page.getByTestId("navbar"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
    row: page.getByTestId("tree-row-origin"),
    rowXz: page.getByTestId("tree-row-plane:xz"),
    rowZ: page.getByTestId("tree-row-axis:z"),
  };
}

test.describe("the eyes of the browser node Ursprung", () => {
  test("the node and every plane and axis below it has an eye: it hides the part in the 3D view, moves nothing, and undo brings it back", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("tree-row-origin").dblclick();
    await expect(page.getByTestId("tree-row-plane:xz")).toBeVisible();
    for (const id of ["origin", "plane:xy", "plane:xz", "plane:yz", "axis:x", "axis:y", "axis:z"]) await expect(page.getByTestId(`tree-eye-${id}`)).toHaveAttribute("data-shown", "true");
    // The other rows have none.
    await expect(page.getByTestId("tree-eye-component:root")).toHaveCount(0);
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, axes: [true, true, true], point: true });

    const start = await snapshot(page, targetsOf(page));
    await page.getByTestId("tree-eye-plane:xz").click();
    await expect(page.getByTestId("tree-eye-plane:xz")).toHaveAttribute("data-shown", "false");
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: false, yz: true } });
    expect(await hiddenInDocument(page)).toEqual({ planes: ["xz"] });
    expectNothingMoved(start, await snapshot(page, targetsOf(page)), "the eye of a plane switched");

    await page.getByTestId("tree-eye-axis:z").click();
    expect((await mainInfo(page)).axes).toEqual([true, true, false]);
    expect(await hiddenInDocument(page)).toEqual({ planes: ["xz"], axes: ["z"] });
    // The tag of the hidden axis is gone from the view, the others stay.
    await expect(page.getByTestId("origin-axis-z")).toHaveCount(0);
    await expect(page.getByTestId("origin-axis-x")).toBeVisible();
    expectNothingMoved(start, await snapshot(page, targetsOf(page)), "the eye of an axis switched");

    // The node's eye hides everything of the origin; the eyes below are off, dimmed and out of reach, and keep what they were.
    await page.getByTestId("tree-eye-origin").click();
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: false, xz: false, yz: false }, axes: [false, false, false], point: false });
    for (const id of ["plane:xy", "plane:xz", "plane:yz", "axis:x", "axis:y", "axis:z"]) {
      await expect(page.getByTestId(`tree-eye-${id}`)).toHaveAttribute("data-shown", "false");
      await expect(page.getByTestId(`tree-eye-${id}`)).toHaveAttribute("aria-disabled", "true");
    }
    await expect(page.getByTestId("origin-axis-x")).toHaveCount(0);
    await page.getByTestId("tree-eye-plane:xy").click({ force: true });
    expect(await hiddenInDocument(page)).toEqual({ origin: true, planes: ["xz"], axes: ["z"] });
    expectNothingMoved(start, await snapshot(page, targetsOf(page)), "the eye of the node switched");

    // Showing the node brings back what was shown before, and the plane and axis that were hidden stay hidden.
    await page.getByTestId("tree-eye-origin").click();
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: false, yz: true }, axes: [true, true, false], point: true });

    // One undo step per click: undo goes back through them, redo forward again.
    await page.keyboard.press("Control+z");
    expect(await hiddenInDocument(page)).toEqual({ origin: true, planes: ["xz"], axes: ["z"] });
    await page.keyboard.press("Control+z");
    expect(await hiddenInDocument(page)).toEqual({ planes: ["xz"], axes: ["z"] });
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    expect(await hiddenInDocument(page)).toBeNull();
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, axes: [true, true, true] });
    await page.keyboard.press("Control+y");
    expect(await hiddenInDocument(page)).toEqual({ planes: ["xz"] });
    expect(app.errors).toEqual([]);
  });

  test("the eye is part of the document: it marks it changed, undo back to the start makes it clean, and the V key works on a focused row", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    const dirty = () => page.evaluate(() => (window as unknown as MainHooks).__halfcube!.model.document.isDirty);
    expect(await dirty()).toBe(false);
    await page.getByTestId("tree-row-origin").click();
    await page.keyboard.press("v");
    expect(await hiddenInDocument(page)).toEqual({ origin: true });
    expect(await dirty()).toBe(true);
    await page.keyboard.press("Control+z");
    expect(await hiddenInDocument(page)).toBeNull();
    expect(await dirty()).toBe(false);
    expect(app.errors).toEqual([]);
  });

  test("the eyes have names in the language of the window (German)", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=de");
    await page.getByTestId("tree-row-origin").dblclick();
    await expect(page.getByTestId("tree-eye-origin")).toHaveAccessibleName("Ursprung ausblenden");
    await expect(page.getByTestId("tree-eye-plane:xz")).toHaveAccessibleName("Vorne (XZ) ausblenden");
    await page.getByTestId("tree-eye-plane:xz").click();
    await expect(page.getByTestId("tree-eye-plane:xz")).toHaveAccessibleName("Vorne (XZ) einblenden");
    await page.getByTestId("tree-eye-origin").click();
    await expect(page.getByTestId("tree-eye-axis:y")).toHaveAccessibleName("Y-Achse: ausgeblendet, weil der Ursprung ausgeblendet ist");
    expect(app.errors).toEqual([]);
  });
});

test.describe("choosing and starting a sketch on the origin planes", () => {
  /** A point on the plane where it is the thing under the pointer (the view's own pick says so). */
  async function freePoint(page: Page, plane: "xy" | "xz" | "yz"): Promise<{ x: number; y: number }> {
    const { edge } = await mainInfo(page);
    for (const [u, v] of [[0.5, 0.5], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3], [0.5, 0.8], [0.8, 0.5], [0.3, 0.3]] as const) {
      const w: Vec3 = plane === "xy" ? [u * edge, v * edge, 0] : plane === "xz" ? [u * edge, 0, v * edge] : [0, u * edge, v * edge];
      const c = await mainClient(page, w);
      const hit = await page.evaluate(({ x, y }) => (window as unknown as MainHooks).__halfcube!.viewport!.pick(x, y)?.ref ?? null, c);
      if (hit?.kind === "plane" && hit.plane === plane) return c;
    }
    throw new Error(`no free point on the ${plane} plane`);
  }

  test("a click on a plane starts a sketch there, at rest; in the sketch the planes are gone, and they are back after it", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, choice: false });
    const p = await freePoint(page, "xz");
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("origin-hover-tip")).toHaveText("XZ plane · Front");
    // The row in the tree is marked while the pointer is on its plane.
    await expect(page.getByTestId("tree-row-plane:xz")).toHaveCount(0); // the origin node is closed: no row to mark yet
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    expect(await sketchesInDocument(page)).toEqual(["xz"]);
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: false, xz: false, yz: false }, axes: [false, false, false], point: false });
    await expect(page.getByTestId("origin-axis-labels").locator("[data-axis]")).toHaveCount(0);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, point: true });
    expect(app.errors).toEqual([]);
  });

  test("the tooltips name the plane and the axis in the language of the window (German)", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=de");
    const tip = page.getByTestId("origin-hover-tip");
    const names: Record<"xy" | "xz" | "yz", string> = { xy: "XY-Ebene · Oben", xz: "XZ-Ebene · Vorne", yz: "YZ-Ebene · Rechts" };
    for (const plane of ["xy", "xz", "yz"] as const) {
      const p = await freePoint(page, plane);
      await page.mouse.move(p.x + 1, p.y + 1);
      await page.mouse.move(p.x, p.y);
      await expect(tip).toHaveText(names[plane]);
    }
    const { edge } = await mainInfo(page);
    const z = await mainClient(page, [0, 0, edge * 0.55]);
    await page.mouse.move(z.x + 1, z.y);
    await page.mouse.move(z.x, z.y);
    await expect(tip).toHaveText("Z-Achse · zeigt nach oben");
    expect(app.errors).toEqual([]);
  });

  test("the tree row of the plane or axis under the pointer is marked", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("tree-row-origin").dblclick();
    await expect(page.getByTestId("tree-row-plane:yz")).toBeVisible();
    const p = await freePoint(page, "yz");
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId("tree-row-plane:yz")).toHaveAttribute("data-marked", "true");
    await expect(page.getByTestId("tree-row-plane:xz")).not.toHaveAttribute("data-marked", "true");
    const { edge } = await mainInfo(page);
    const z = await mainClient(page, [0, 0, edge * 0.55]);
    await page.mouse.move(z.x + 1, z.y);
    await page.mouse.move(z.x, z.y);
    await expect(page.getByTestId("tree-row-axis:z")).toHaveAttribute("data-marked", "true");
    await expect(page.getByTestId("tree-row-plane:yz")).not.toHaveAttribute("data-marked", "true");
    await page.mouse.move(6, 6);
    await expect(page.getByTestId("tree-row-axis:z")).not.toHaveAttribute("data-marked", "true");
    expect(app.errors).toEqual([]);
  });

  test("with the origin hidden, 'New sketch' shows the planes for the choice only: Esc and a finished choice hide them again", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("tree-row-origin").dblclick();
    await page.getByTestId("tree-eye-origin").click();
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: false, xz: false, yz: false }, point: false, choice: false });
    // A click where the planes would be does nothing: they are not there.
    const { edge } = await mainInfo(page);
    const ghost = await mainClient(page, [edge * 0.5, 0, edge * 0.5]);
    await page.mouse.click(ghost.x, ghost.y);
    await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
    expect(await sketchesInDocument(page)).toEqual([]);

    await page.getByTestId("tool-sketch").click();
    await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, choice: true, point: false, axes: [false, false, false] });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: false, xz: false, yz: false }, choice: false });

    await page.getByTestId("tool-sketch").click();
    const p = await freePoint(page, "xy");
    await page.mouse.click(p.x, p.y);
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    expect(await sketchesInDocument(page)).toEqual(["xy"]);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
    // After the sketch the origin is still hidden, as the user left it.
    expect(await mainInfo(page)).toMatchObject({ planes: { xy: false, xz: false, yz: false }, choice: false, point: false });
    expect(await hiddenInDocument(page)).toEqual({ origin: true });
    expect(app.errors).toEqual([]);
  });

  test("a plane whose own eye is off is back for the choice, and gone again after it", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("tree-row-origin").dblclick();
    await page.getByTestId("tree-eye-plane:yz").click();
    expect((await mainInfo(page)).planes).toEqual({ xy: true, xz: true, yz: false });
    await page.getByTestId("tool-sketch").click();
    expect((await mainInfo(page)).planes).toEqual({ xy: true, xz: true, yz: true });
    await page.keyboard.press("Escape");
    expect((await mainInfo(page)).planes).toEqual({ xy: true, xz: true, yz: false });
    expect(app.errors).toEqual([]);
  });
});

// --- content wins, and the eyes are saved ------------------------------------------------------------------------------------

testWithFiles("a body under the pointer wins over an origin plane that lies in front of it: the click picks the face, not the plane", async ({ app }) => {
  const { page } = app;
  await openMainFiles(app, "en");
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "12.5");
  // Look at the body from the front right, as the start view does, and walk over the screen area of the body.
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { goHome(animate: boolean): void } } }).__halfcube.viewport.goHome(false));
  const found = await page.evaluate(async () => {
    type V = {
      originInfo(): { edge: number };
      contentBounds(): { min: number[]; max: number[] };
      worldToClient(p: number[]): { x: number; y: number } | null;
      pick(x: number, y: number): { ref: { kind: string } } | null;
      pointOnPlane(x: number, y: number, plane: string): { u: number; v: number } | null;
      setOriginParts(p: unknown): void;
      whenIdle(): Promise<void>;
    };
    const v = (window as unknown as { __halfcube: { viewport: V } }).__halfcube.viewport;
    await v.whenIdle();
    const { edge } = v.originInfo();
    const b = v.contentBounds();
    const corners: { x: number; y: number }[] = [];
    for (const x of [b.min[0]!, b.max[0]!]) for (const y of [b.min[1]!, b.max[1]!]) for (const z of [b.min[2]!, b.max[2]!]) {
      const c = v.worldToClient([x, y, z]);
      if (c) corners.push(c);
    }
    const x0 = Math.min(...corners.map((c) => c.x)), x1 = Math.max(...corners.map((c) => c.x));
    const y0 = Math.min(...corners.map((c) => c.y)), y1 = Math.max(...corners.map((c) => c.y));
    let overlapped = 0, wrong = 0, faces = 0;
    for (let y = y0 + 2; y < y1 - 2; y += 4) {
      for (let x = x0 + 2; x < x1 - 2; x += 4) {
        const hit = v.pick(x, y);
        if (hit?.ref.kind !== "face") continue;
        faces++;
        // Is a plane drawn at this point (the ray meets one inside its square)?
        const onAPlane = (["xy", "xz", "yz"] as const).some((id) => {
          const q = v.pointOnPlane(x, y, id);
          return q !== null && q.u >= 0 && q.v >= 0 && q.u <= edge && q.v <= edge;
        });
        if (onAPlane) overlapped++;
      }
    }
    // The same points with the planes put away give the same faces: nothing was taken from the body by a plane.
    v.setOriginParts({ planes: { xy: false, xz: false, yz: false } });
    await v.whenIdle();
    let facesBare = 0;
    for (let y = y0 + 2; y < y1 - 2; y += 4) for (let x = x0 + 2; x < x1 - 2; x += 4) if (v.pick(x, y)?.ref.kind === "face") facesBare++;
    v.setOriginParts({});
    wrong = faces === facesBare ? 0 : Math.abs(faces - facesBare);
    return { faces, facesBare, overlapped, wrong, edge };
  });
  test.info().annotations.push({ type: "body under the origin planes", description: JSON.stringify(found) });
  expect(found.faces, "the body is under the pointer in many places").toBeGreaterThan(50);
  expect(found.overlapped, "places where a plane lies over the body").toBeGreaterThan(5);
  expect(found.wrong, "faces lost to a plane").toBe(0);
  expect(app.errors).toEqual([]);
});

testWithFiles("the eyes are saved with the file: hidden parts are hidden again after Save, New and Open", async ({ app, files }) => {
  const { page } = app;
  await openMainFiles(app, "en");
  await page.getByTestId("tree-row-origin").dblclick();
  await page.getByTestId("tree-eye-plane:yz").click();
  await page.getByTestId("tree-eye-axis:z").click();
  expect(await hiddenInDocument(page)).toEqual({ planes: ["yz"], axes: ["z"] });
  const target = files.path("eyes.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-name")).toHaveText("eyes.hcube");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  // New: the document starts with everything shown.
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  expect(await hiddenInDocument(page)).toBeNull();
  expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: true }, axes: [true, true, true] });
  // Open: the eyes are as they were saved, in the tree and in the 3D view.
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("eyes.hcube");
  expect(await hiddenInDocument(page)).toEqual({ planes: ["yz"], axes: ["z"] });
  expect(await mainInfo(page)).toMatchObject({ planes: { xy: true, xz: true, yz: false }, axes: [true, true, false] });
  // The origin node stays open over New and Open, so its rows are there.
  await expect(page.getByTestId("tree-eye-plane:yz")).toHaveAttribute("data-shown", "false");
  await expect(page.getByTestId("tree-eye-axis:z")).toHaveAttribute("data-shown", "false");
  await expect(page.getByTestId("tree-eye-plane:xy")).toHaveAttribute("data-shown", "true");
  expect(app.errors).toEqual([]);
});
