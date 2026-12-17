// The contour of curved faces (demo page ?demo=viewport): nothing that lies behind a closed body may show at its contour or through it.
//   - The back of a face is hidden on a closed body, but the triangles seen almost edge-on at a contour let splinters of it through; they must have the
//     colour of the contour. Checked against the same body without the triangles that face away, which is what a viewer really sees.
//   - The outline of the inner wall of a shell lies behind the outer wall and must not come through it. Checked against the outer wall alone.
// In the light and the dark look, in perspective and orthographic, with WebGPU when available and with the WebGL2 fallback.
import type { Page } from "@playwright/test";
import { cylinderBody, torusBody } from "../../../app/src/dev/viewport-sample.ts";
import { cameraBasis, type ViewState } from "../../../app/src/viewport/camera.ts";
import { graphicsForQuality } from "../../../app/src/viewport/graphics.ts";
import { hollowShell, SHELL_FACES, someTriangles } from "../../fixtures/meshes/hollow-shell.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, pixelAt, type Image } from "../support/png.ts";
import { demo, idle, openDemo, setViewAndProjection, shootHost } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
type Mode = "light" | "dark";
const CASES = (["auto", "webgl2"] as const).flatMap((renderer) => (["light", "dark"] as const).map((mode) => ({ renderer, mode })));
const label = (c: { renderer: Renderer; mode: Mode }) => `${c.renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"}, ${c.mode}`;
const PROJECTIONS = ["perspective", "orthographic"] as const;
const LIGHT_BODY = "#e4e4e2";

async function openBare(app: AppUnderTest, c: { renderer: Renderer; mode: Mode }, style: "shaded" | "shadedEdges"): Promise<void> {
  const { page } = app;
  await openDemo(app, { panel: false, mode: c.mode, ...(c.renderer === "webgl2" ? { renderer: "webgl2" as const } : {}) });
  await page.evaluate(() => {
    const { viewport } = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void } } }).__viewportDemo;
    viewport.setGridVisible(false);
    viewport.setOriginVisible(false);
    viewport.setSketches([]);
    viewport.setPreview(null);
  });
  // The program's own look at rest. Without the ground shadow: the bodies compared here cast different ones.
  await demo<void>(page, "viewport.setGraphics", [{ ...graphicsForQuality("high"), groundShadow: false }]);
  await demo<void>(page, "viewport.setDisplayStyle", [style]);
  await idle(page);
}

async function picture(page: Page, body: BodyData): Promise<Image> {
  await page.evaluate((b) => (window as unknown as { __viewportDemo: { viewport: { setBodies(x: unknown[]): void } } }).__viewportDemo.viewport.setBodies([b]), body);
  await idle(page);
  return (await shootHost(page)).image;
}

/** The triangles of the body that face the eye. */
function facing(body: BodyData, view: ViewState): BodyData {
  const basis = cameraBasis(view);
  const p = body.positions;
  return someTriangles(body, (t) => {
    const [a, b, c] = [0, 1, 2].map((k) => body.indices[t * 3 + k]! * 3) as [number, number, number];
    const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!) as [number, number, number], v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!) as [number, number, number];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const toEye = view.projection === "orthographic" ? basis.forward.map((f) => -f) : [0, 1, 2].map((k) => basis.eye[k]! - p[a + k]!);
    return n[0]! * toEye[0]! + n[1]! * toEye[1]! + n[2]! * toEye[2]! > 0;
  });
}

/** The largest difference between two pictures in the rows from `from` to `to` (shares of the height), and how many pixels differ by more than `over`. */
function compare(a: Image, b: Image, over: number, from = 0, to = 1): { worst: number; count: number; where: string[] } {
  let worst = 0, count = 0;
  const where: string[] = [];
  for (let y = Math.floor(a.height * from); y < Math.floor(a.height * to); y++) {
    for (let x = 0; x < a.width; x++) {
      const d = colourDistance(pixelAt(a, x, y), pixelAt(b, x, y));
      worst = Math.max(worst, d);
      if (d > over && ++count <= 5) where.push(`${x},${y}: ${pixelAt(a, x, y).join("/")} instead of ${pixelAt(b, x, y).join("/")}`);
    }
  }
  return { worst, count, where };
}

for (const c of CASES) {
  test(`no dark points at the contour of a light curved body (${label(c)})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openBare(app, c, "shaded");
    // A ring is curved everywhere, every pixel has to be right. At the sharp rim of a drum the face that is
    // hidden has quite another normal than its neighbour: single pixels there may differ, but not the whole rim (some 400 pixels).
    const bodies = [
      { body: { ...torusBody("ring", [0, 0, 50], 45, 18, 96, 48), color: LIGHT_BODY }, elevation: 0.5, over: 14, allowed: 0 },
      { body: { ...cylinderBody("drum", [0, 0], 50, 0, 100, 96), color: LIGHT_BODY }, elevation: 0.25, over: 24, allowed: 150 },
    ];
    let worst = 0;
    for (const { body, elevation, over, allowed } of bodies) {
      for (const projection of PROJECTIONS) {
        for (let k = 0; k < 6; k++) {
          const view = await setViewAndProjection<ViewState>(page, { target: [0, 0, 50], azimuth: 0.4 + k * 1.013, elevation, distance: 320, projection });
          const whole = await picture(page, body);
          const seen = await picture(page, facing(body, view));
          const result = compare(whole, seen, over);
          worst = Math.max(worst, result.worst);
          expect(result.count, `${body.id}, ${projection}, direction ${k}: pixels unlike the faces that can be seen (${result.where.join("; ")})`).toBeLessThanOrEqual(allowed);
        }
      }
    }
    test.info().annotations.push({ type: "contour", description: `largest difference ${worst} of 255` });
    expect(app.errors, "no console errors").toEqual([]);
  });

  test(`the outline of the inner wall does not come through the outer one (${label(c)})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openBare(app, c, "shadedEdges");
    const shell = hollowShell("shell", { outer: 50, inner: 47.5, height: 100, around: 96, along: 24, jitter: 0.6, color: LIGHT_BODY });
    const outerWall = someTriangles(shell, (t) => shell.faceIds[t] !== SHELL_FACES.inner);
    for (const projection of PROJECTIONS) {
      for (let k = 0; k < 12; k++) {
        await setViewAndProjection<ViewState>(page, { target: [0, 0, 50], azimuth: 0.03 + (k * Math.PI) / 6, elevation: 0, distance: 320, projection });
        // The rows away from the rims, where only the outer wall and its contour can be seen.
        const result = compare(await picture(page, shell), await picture(page, outerWall), 24, 0.35, 0.65);
        expect(result.count, `${projection}, direction ${k}: something shows through the wall (${result.where.join("; ")})`).toBe(0);
      }
    }
    expect(app.errors, "no console errors").toEqual([]);
  });
}
