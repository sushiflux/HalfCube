// The analysis displays in the real program with the real engine, on both graphics backends (WebGPU and the WebGL2 fallback): an entry
// from the "Analyse" menu, the eye and the rule "only one entry colours a body", rename and delete with our own question, the properties
// with their live checks (every edit one undo step), save and open, the colour bar, the comb on a body edge and on a sketch curve, the
// pause in a wireframe, and the colours of the analysis being the same in a moving frame and in the rest image.
import type { Page } from "@playwright/test";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, readDocument, saveAs, test } from "../support/files.ts";
import { colourDistance, decodePng, meanColour, pixelAt, type Rgb } from "../support/png.ts";
import { openTool } from "../support/tools.ts";

type Renderer = "auto" | "webgl2";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");

interface Entry {
  id: string;
  kind: "zebra" | "curvatureMap" | "curvatureComb";
  name: string;
  visible: boolean;
  target: { kind: string; [key: string]: unknown };
  [setting: string]: unknown;
}
interface ViewportHooks {
  analysisInfo(): { surfaces: number; triangles: number; combSegments: number; hiddenBodies: string[] };
  whenIdle(): Promise<void>;
  requestRender(): void;
  capture(maxSide: number): Promise<Uint8Array | null>;
  restInfo(): { pipeline: boolean; frames: number; samplesDone: number; waiting: boolean };
  setGraphics(options: Record<string, unknown>): void;
  setDisplayStyle(style: string): void;
  setCameraPose(pose: unknown, animate?: boolean): void;
  getCameraPose(): unknown;
  orbitBy(dx: number, dy: number): void;
  worldToClient(p: [number, number, number]): { x: number; y: number } | null;
  canvas: HTMLCanvasElement;
  backend: { backend: string };
}
interface Hooks {
  __halfcube: {
    viewport: ViewportHooks;
    editor: { addCircle(center: { x: number; y: number }, diameter: { value: number; unit: string }): Promise<{ ok: boolean }> };
    model: {
      document: { getSnapshot(): { analyses?: Entry[]; components: { id: string; bodies: { id: string }[] }[] } };
      getModelView(): { bodies: { id: string; preview: boolean; edges: { name: string }[]; faces: { name: string }[] }[] };
    };
  };
}

/** The model with the analysis service (the dev hook of the window). */
interface AnalysisModelHooks {
  getModelView(): { bodies: { id: string; preview: boolean; edges: { name: string }[] }[] };
  analysis: {
    comb(request: unknown): Promise<{ points: Float32Array; curves: { edge: string; closed: boolean; sampleStart: number; sampleCount: number }[]; spacing: number }>;
    surface(request: unknown): Promise<unknown>;
  };
}

const entries = (page: Page): Promise<Entry[]> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().analyses ?? []);
const info = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.analysisInfo());
const idle = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
const rowOf = (page: Page, kind: Entry["kind"]) => page.locator(`[data-testid^='tree-row-analysis:'][data-kind='${kind}']`);

async function openAnalysis(app: AppUnderTest, renderer: Renderer): Promise<void> {
  if (renderer === "auto") {
    await openMain(app, "en");
    return;
  }
  await app.open("?screen=main&lang=en&renderer=webgl2");
  await expect(app.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await app.page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
  expect(await app.page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.backend.backend)).toBe("WebGL2");
}

/** A block: a rectangle sketch pulled up 10 mm. */
async function makeBlock(page: Page): Promise<void> {
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "10");
  await expect.poll(async () => (await readDocument(page)).volumes.length).toBe(1);
}

/** A cylinder: a circle sketch of 20 mm diameter pulled up 10 mm. */
async function makeCylinder(page: Page): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube.editor.addCircle({ x: 0, y: 0 }, { value: 20, unit: "mm" }));
  expect(drawn.ok).toBe(true);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await extrudeWithDialog(page, "10");
  await expect.poll(async () => (await readDocument(page)).volumes.length).toBe(1);
}

async function addFromMenu(page: Page, kind: "zebra" | "curvatureMap" | "curvatureComb"): Promise<void> {
  const before = (await entries(page)).length;
  await openTool(page, "inspect", "analysis");
  await expect(page.getByTestId("analysis-kind-menu")).toBeVisible();
  await page.getByTestId(`analysis-new-${kind}`).click();
  await expect(page.getByTestId("analysis-kind-menu")).toHaveCount(0);
  await expect.poll(async () => (await entries(page)).length).toBe(before + 1);
}

async function undo(page: Page): Promise<void> {
  // Ctrl+Z belongs to the window unless a text field has the focus.
  await page.keyboard.press("Control+z");
}

for (const renderer of renderers) {
  test.describe(label(renderer), () => {
    test("an entry from the menu, the eye, one colouring entry per body, rename, delete and undo", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeBlock(page);

      // The toolbar group "Inspect" has the menu button; the menu lists the three kinds with their hints.
      await expect(page.getByRole("group", { name: "Inspect" })).toBeVisible();
      await openTool(page, "inspect", "analysis");
      await expect(page.getByTestId("analysis-new-zebra")).toContainText("Zebra");
      await expect(page.getByTestId("analysis-new-curvatureMap")).toContainText("Curvature map");
      await expect(page.getByTestId("analysis-new-curvatureComb")).toContainText("Curvature comb");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("analysis-kind-menu")).toHaveCount(0);

      // A zebra: an entry named "Zebra 1" under the node "Analyses", selected, shown; the view draws the engine's analysis mesh and
      // leaves out the body's own faces.
      await addFromMenu(page, "zebra");
      await expect(page.getByTestId("tree-row-analyses")).toContainText("Analyses");
      await expect(page.getByTestId("analyses-count")).toHaveText("1");
      await expect(rowOf(page, "zebra")).toContainText("Zebra 1");
      await expect(rowOf(page, "zebra")).toHaveAttribute("aria-selected", "true");
      await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);
      expect((await info(page)).hiddenBodies).toHaveLength(1);
      expect((await entries(page))[0]).toMatchObject({ name: "Zebra 1", kind: "zebra", visible: true, direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine" });
      await expect(page.getByTestId("analysis-properties")).toBeVisible();

      // A curvature map on the same body displaces the zebra (its eye goes off in the same step), and the colour bar appears.
      await addFromMenu(page, "curvatureMap");
      await expect(rowOf(page, "zebra")).toHaveAttribute("data-visible", "false");
      await expect(rowOf(page, "curvatureMap")).toHaveAttribute("data-visible", "true");
      await expect(page.getByTestId("status-message")).toContainText("Zebra 1 hidden");
      await expect(page.getByTestId("analysis-legend")).toBeVisible();
      await expect.poll(async () => (await info(page)).surfaces).toBe(1);

      // The eye of the zebra shows it again and hides the map; the colour bar goes with the map.
      const zebraId = (await entries(page)).find((e) => e.kind === "zebra")!.id;
      await page.getByTestId(`tree-eye-analysis:${zebraId}`).click();
      await expect(rowOf(page, "zebra")).toHaveAttribute("data-visible", "true");
      await expect(rowOf(page, "curvatureMap")).toHaveAttribute("data-visible", "false");
      await expect(page.getByTestId("analysis-legend")).toHaveCount(0);
      // Undo brings the eyes back as they were (one undo step).
      await undo(page);
      await expect(rowOf(page, "curvatureMap")).toHaveAttribute("data-visible", "true");
      await expect(rowOf(page, "zebra")).toHaveAttribute("data-visible", "false");

      // Rename in the row: live check, Esc drops, Enter keeps.
      await rowOf(page, "zebra").dblclick();
      const field = page.getByTestId("analysis-rename");
      await field.fill("");
      await expect(page.getByTestId("analysis-rename-message")).toBeVisible();
      await field.press("Escape");
      await expect(field).toHaveCount(0);
      await expect(rowOf(page, "zebra")).toContainText("Zebra 1");
      await rowOf(page, "zebra").dblclick();
      await page.getByTestId("analysis-rename").fill("Door zebra");
      await page.getByTestId("analysis-rename").press("Enter");
      await expect(rowOf(page, "zebra")).toContainText("Door zebra");

      // Delete asks first (our own dialog); undo brings the entry back.
      await rowOf(page, "zebra").click();
      await rowOf(page, "zebra").press("Delete");
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await page.getByRole("button", { name: "Delete" }).click();
      await expect(rowOf(page, "zebra")).toHaveCount(0);
      expect((await entries(page)).map((e) => e.kind)).toEqual(["curvatureMap"]);
      await undo(page);
      await expect(rowOf(page, "zebra")).toHaveCount(1);
      expect(app.errors).toEqual([]);
    });

    test("the properties: every edit is one undo step, a typed range is checked on every key, and nothing moves", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeBlock(page);

      await addFromMenu(page, "zebra");
      const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      const props = await box("analysis-properties");
      const hint = await box("analysis-hint");

      await page.getByTestId("analysis-direction-vertical").click();
      await expect.poll(async () => (await entries(page))[0]!.direction).toBe("vertical");
      await page.getByTestId("analysis-spacing-4").click();
      await expect.poll(async () => (await entries(page))[0]!.spacing).toBe(28);
      await page.getByTestId("analysis-fixed-view").click();
      await expect.poll(async () => (await entries(page))[0]!.fixedTo).toBe("view");
      await page.getByTestId("analysis-accuracy-veryFine").click();
      await expect.poll(async () => (await entries(page))[0]!.accuracy).toBe("veryFine");
      await page.getByTestId("analysis-edges").uncheck();
      await expect.poll(async () => (await entries(page))[0]!.showEdges).toBe(false);
      await undo(page);
      await expect.poll(async () => (await entries(page))[0]!.showEdges).toBe(true);
      await undo(page);
      await expect.poll(async () => (await entries(page))[0]!.accuracy).toBe("fine");
      // The properties kept their place and size through all of it.
      expect(await box("analysis-properties")).toEqual(props);
      expect(await box("analysis-hint")).toEqual(hint);

      // The target: all bodies, then back to the component.
      await page.getByTestId("analysis-target-all").click();
      await expect.poll(async () => (await entries(page))[0]!.target.kind).toBe("allBodies");
      await page.getByTestId("analysis-target-component").click();
      await expect.poll(async () => (await entries(page))[0]!.target.kind).toBe("component");

      // A curvature map: choosing the Gaussian curvature puts its own default range (1/mm^2); typing is checked on every key.
      await addFromMenu(page, "curvatureMap");
      await page.getByTestId("analysis-kind-gaussian").click();
      await expect.poll(async () => (await entries(page)).find((e) => e.kind === "curvatureMap")!.curvature).toBe("gaussian");
      expect((await entries(page)).find((e) => e.kind === "curvatureMap")!.range).toEqual({ mode: "auto", min: -0.01, max: 0.01 });
      await expect(page.getByTestId("analysis-range-min")).toBeDisabled();
      await page.getByTestId("analysis-range-manual").click();
      await expect(page.getByTestId("analysis-range-min")).toBeEnabled();
      const mapHint = await box("analysis-hint");
      await page.getByTestId("analysis-range-max").fill("abc");
      await expect(page.getByTestId("analysis-range-message")).toContainText("Not a number");
      expect(await box("analysis-hint")).toEqual(mapHint);
      await page.getByTestId("analysis-range-max").fill("-1");
      await expect(page.getByTestId("analysis-range-message")).toContainText("greater than the lower end");
      expect((await entries(page)).find((e) => e.kind === "curvatureMap")!.range).toMatchObject({ max: 0.01 });
      await page.getByTestId("analysis-range-min").fill("-0.2");
      await page.getByTestId("analysis-range-max").fill("0.3");
      await page.getByTestId("analysis-range-max").press("Enter");
      await expect.poll(async () => (await entries(page)).find((e) => e.kind === "curvatureMap")!.range).toEqual({ mode: "manual", min: -0.2, max: 0.3 });
      await expect(page.getByTestId("analysis-range-message")).toHaveText("");
      expect(app.errors).toEqual([]);
    });

    test("entries are saved with the document and come back when it is opened", async ({ app, files }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeCylinder(page);
      await addFromMenu(page, "curvatureMap");
      await addFromMenu(page, "curvatureComb");
      const before = await entries(page);
      expect(before.map((e) => e.kind)).toEqual(["curvatureMap", "curvatureComb"]);

      const target = files.path("analysed.hcube");
      await saveAs(page, files, target);
      await page.getByTestId("file-menu-button").click();
      await page.getByTestId("file-menu-new").click();
      await expect.poll(async () => (await entries(page)).length).toBe(0);
      await expect(page.getByTestId("analyses-count")).toHaveText("0");
      await expect(page.getByTestId("analysis-legend")).toHaveCount(0);

      await files.answerOpen(target);
      await page.keyboard.press("Control+o");
      await expect.poll(async () => (await entries(page)).length).toBe(2);
      expect(await entries(page)).toEqual(before);
      await expect(page.getByTestId("analysis-legend")).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);
      expect(app.errors).toEqual([]);
    });

    test("the colour bar names the kind and the range; the comb sits on a sketch curve and on a body edge", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeCylinder(page);

      // Mean curvature of a cylinder of radius 10 is 0.05 1/mm: the automatic range reaches exactly that, the bar says so.
      await addFromMenu(page, "curvatureMap");
      const legend = page.getByTestId("analysis-legend");
      await expect(legend).toBeVisible({ timeout: 30_000 });
      await expect(legend).toContainText("Mean curvature H");
      await expect(legend).toContainText("1/mm");
      await expect(page.getByTestId("analysis-legend-ticks")).toContainText("≤ −0.05");
      await expect(page.getByTestId("analysis-legend-ticks")).toContainText("≥ +0.05");
      await expect(legend).toContainText("convex");
      // It only shows: it does not catch the pointer.
      expect(await legend.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
      // The Gaussian curvature of a cylinder is 0: the bar falls back to the default range of its kind, and says "in 1/mm²".
      await page.getByTestId("analysis-kind-gaussian").click();
      await expect(legend).toContainText("1/mm²");
      await expect(page.getByTestId("analysis-legend-ticks")).toContainText("≥ +0.01");

      // A comb: starts on the newest sketch (the circle of the cylinder); its teeth are drawn. The extrusion hid that sketch and a comb
      // belongs to its sketch while the sketch is shown, so its eye is switched on first.
      await page.locator("[data-testid^='tree-eye-sketch:']").first().click();
      await addFromMenu(page, "curvatureComb");
      const comb = (await entries(page)).find((e) => e.kind === "curvatureComb")!;
      expect(comb.target.kind).toBe("sketch");
      expect(comb).toMatchObject({ teeth: 100, lengthScale: 20, envelope: true, side: "outside" });
      await expect.poll(async () => (await info(page)).combSegments, { timeout: 30_000 }).toBeGreaterThan(100);
      const onSketch = (await info(page)).combSegments;

      // The body edge: a click on "Edge" points the comb at the first edge of the body and starts picking edges.
      await page.getByTestId("analysis-target-edges").click();
      await expect.poll(async () => (await entries(page)).find((e) => e.kind === "curvatureComb")!.target.kind).toBe("edges");
      await expect(page.getByTestId("analysis-hint")).toContainText("Click edges");
      await expect.poll(async () => (await info(page)).combSegments, { timeout: 30_000 }).toBeGreaterThan(50);
      // The density is a slider of its own: fewer teeth, fewer segments (evenly along the length, never denser where it bends).
      await page.getByTestId("analysis-teeth-0").click();
      await expect.poll(async () => (await entries(page)).find((e) => e.kind === "curvatureComb")!.teeth).toBe(30);
      await expect.poll(async () => (await info(page)).combSegments, { timeout: 30_000 }).toBeLessThan(onSketch);
      await page.keyboard.press("Escape");

      // The curve: a click on "Curve" points the comb at the first curve of the newest sketch and starts picking curves.
      await page.getByTestId("analysis-target-curves").click();
      await expect.poll(async () => (await entries(page)).find((e) => e.kind === "curvatureComb")!.target.kind).toBe("sketchCurves");
      await expect(page.getByTestId("analysis-hint")).toContainText("Click sketch curves");
      await expect(page.getByTestId("analysis-target-summary")).toContainText("Curves: 1");
      await expect.poll(async () => (await info(page)).combSegments, { timeout: 30_000 }).toBeGreaterThan(20);
      // The sketch with its comb: back to "Sketch" shows the comb of all curves again.
      await page.getByTestId("analysis-target-sketch").click();
      await expect.poll(async () => (await entries(page)).find((e) => e.kind === "curvatureComb")!.target.kind).toBe("sketch");
      expect(app.errors).toEqual([]);
    });

    test("a wireframe has no faces: the analysis pauses, says so, and comes back with the button", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeBlock(page);
      await addFromMenu(page, "zebra");
      await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);
      await page.getByTestId("nav-display").click();
      await page.getByTestId("nav-display-wireframe").click();
      await expect(page.getByTestId("analysis-show-shaded")).toBeVisible();
      await idle(page);
      await page.getByTestId("analysis-show-shaded").click();
      await expect(page.getByTestId("analysis-show-shaded")).toHaveCount(0);
      expect((await info(page)).hiddenBodies).toHaveLength(1);
      expect(app.errors).toEqual([]);
    });

    test("zebra and curvature colours are the same in a moving frame and in the rest image, whatever the light settings", async ({ app }) => {
      test.setTimeout(180_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeBlock(page);
      // Everything that could change a lit surface is on: soft light, ambient occlusion, environment light, tone curve, ground shadow.
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setGraphics({ toneMapping: true, environment: true, groundShadow: true, restSamples: 16, ambientOcclusion: true }));
      await addFromMenu(page, "zebra");
      await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);

      const grab = async (): Promise<ReturnType<typeof decodePng>> => {
        const bytes = await page.evaluate(async () => {
          const v = (window as unknown as Hooks).__halfcube.viewport;
          const png = await v.capture(900);
          return png ? Array.from(png) : null;
        });
        expect(bytes).not.toBeNull();
        return decodePng(Buffer.from(bytes!));
      };
      const topFace = async () => {
        // The four corners of the top of the block (x 0..40, y 0..25, z 10) on the screen.
        const pts = await page.evaluate(() => {
          const v = (window as unknown as Hooks).__halfcube.viewport;
          return ([[0, 0, 10], [40, 0, 10], [40, 25, 10], [0, 25, 10]] as [number, number, number][]).map((p) => v.worldToClient(p));
        });
        return pts as { x: number; y: number }[];
      };
      // The share of the pixels inside the top face that show a stripe colour (either of the two, or a soft edge between them).
      const stripeColours: Rgb[] = [[244, 247, 250], [18, 28, 38]];
      const classify = async (): Promise<{ pure: number; mean: Rgb }> => {
        const img = await grab();
        const canvas = await page.evaluate(() => {
          const c = (window as unknown as Hooks).__halfcube.viewport.canvas;
          const r = c.getBoundingClientRect();
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        });
        const pts = await topFace();
        const sx = img.width / canvas.width, sy = img.height / canvas.height;
        const xs = pts.map((p) => (p.x - canvas.left) * sx), ys = pts.map((p) => (p.y - canvas.top) * sy);
        const cx = xs.reduce((a, b) => a + b, 0) / 4, cy = ys.reduce((a, b) => a + b, 0) / 4;
        let pure = 0, total = 0;
        for (let k = 0; k < 400; k++) {
          // Points inside the quadrilateral: along both diagonals towards the middle.
          const t = ((k % 20) + 0.5) / 20, u = (Math.floor(k / 20) + 0.5) / 20;
          const x = (xs[0]! + (xs[1]! - xs[0]!) * t) * (1 - u) + (xs[3]! + (xs[2]! - xs[3]!) * t) * u;
          const y = (ys[0]! + (ys[1]! - ys[0]!) * t) * (1 - u) + (ys[3]! + (ys[2]! - ys[3]!) * t) * u;
          const p = pixelAt(img, x, y);
          total++;
          if (stripeColours.some((c) => colourDistance(p, c) <= 10)) pure++;
        }
        return { pure: pure / total, mean: meanColour(img, cx, cy, 20) };
      };

      await idle(page);
      // The rest pipeline really runs here (it is what could change the colours), with ambient occlusion on.
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.restInfo().pipeline)).toBe(true);
      // A moving frame: the camera was just moved and no rest frame has been drawn yet.
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.orbitBy(30, 18));
      const moving = await classify();
      // The rest image: wait until every rest sample is averaged, then read the converged picture.
      await expect
        .poll(async () => page.evaluate(() => { const r = (window as unknown as Hooks).__halfcube.viewport.restInfo(); return r.samplesDone >= r.frames && !r.waiting; }), { timeout: 60_000 })
        .toBe(true);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.requestRender());
      const rest = await classify();
      // Both show the stripe colours as they are (no light, no occlusion, no tone curve changes them) ...
      expect(moving.pure).toBeGreaterThan(0.8);
      expect(rest.pure).toBeGreaterThan(0.8);
      // ... and the picture is the same: the rest image only smooths the edges of the stripes.
      expect(Math.abs(rest.pure - moving.pure)).toBeLessThan(0.1);
      expect(app.errors).toEqual([]);
    });

    test("a face of the target is chosen by a click in the view; only that face is coloured", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeBlock(page);
      await addFromMenu(page, "zebra");
      await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);
      expect((await info(page)).hiddenBodies).toHaveLength(1);

      // "Face" starts the pick mode (the hint says how); a click on the top of the block names that face as the target.
      await page.getByTestId("analysis-target-faces").click();
      await expect(page.getByTestId("analysis-hint")).toContainText("Click faces");
      const top = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.worldToClient([20, 12.5, 10]));
      expect(top).not.toBeNull();
      // The pick mode listens from the render after the button; a click before that is lost, so the click is repeated until it counts.
      await expect
        .poll(
          async () => {
            if ((await entries(page))[0]!.target.kind !== "faces") {
              await page.mouse.click(top!.x, top!.y);
              await page.waitForTimeout(250);
            }
            return (await entries(page))[0]!.target.kind;
          },
          { timeout: 20_000 },
        )
        .toBe("faces");
      const faces = (await entries(page))[0]!.target.faces as { body: string; face: string }[];
      expect(faces).toHaveLength(1);
      expect(faces[0]!.face).toMatch(/:end$/);
      // The body keeps its other faces: it is not left out of the picture as a whole any more.
      await expect.poll(async () => (await info(page)).hiddenBodies, { timeout: 30_000 }).toEqual([]);
      expect((await info(page)).surfaces).toBe(1);
      await expect(page.getByTestId("tree-row-analysis:" + (await entries(page))[0]!.id)).toContainText("Faces: 1");
      // A click on the same face takes it out; the last one stays (a target is never empty).
      await page.mouse.click(top!.x, top!.y);
      await page.waitForTimeout(300);
      expect(((await entries(page))[0]!.target.faces as unknown[]).length).toBe(1);
      // Esc ends the pick mode.
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("analysis-hint")).not.toContainText("Click faces");
      // Back to the component: the whole body is coloured again, in one undo step of its own.
      await page.getByTestId("analysis-target-component").click();
      await expect.poll(async () => (await entries(page))[0]!.target.kind).toBe("component");
      await expect.poll(async () => (await info(page)).hiddenBodies.length, { timeout: 30_000 }).toBe(1);
      expect(app.errors).toEqual([]);
    });

    test("the comb of a body edge shows the same teeth as the comb of the sketch curve it was made from; the engine refuses an unknown body", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openAnalysis(app, renderer);
      await makeCylinder(page);

      const answer = await page.evaluate(async () => {
        const model = (window as unknown as { __halfcube: { model: AnalysisModelHooks } }).__halfcube.model;
        const body = model.getModelView().bodies.find((b) => !b.preview)!;
        const start = body.edges.find((e) => e.name.includes(":start:"))!;
        const result = await model.analysis.comb({ edges: [{ body: body.id, edge: start.name }], teeth: 20 });
        const curve = result.curves[0]!;
        const feet: number[][] = [];
        for (let k = 0; k < curve.sampleCount; k++) feet.push([result.points[(curve.sampleStart + k) * 3]!, result.points[(curve.sampleStart + k) * 3 + 1]!, result.points[(curve.sampleStart + k) * 3 + 2]!]);
        let unknown = "";
        try {
          await model.analysis.surface({ body: "b99", faces: null, accuracy: "fine" });
        } catch (e) {
          unknown = (e as { code?: string }).code ?? String(e);
        }
        return { feet, closed: curve.closed, spacing: result.spacing, unknown };
      });
      // The circle edge: closed, the last sample is the first again, 20 intervals of 2 pi r / 20 along it, starting where the sketch's circle starts.
      expect(answer.closed).toBe(true);
      expect(answer.feet).toHaveLength(21);
      expect(answer.spacing).toBeCloseTo((2 * Math.PI * 10) / 20, 6);
      const angleOf = (p: number[]) => Math.atan2(p[1]!, p[0]!);
      expect(answer.feet[0]![0]).toBeCloseTo(10, 4);
      expect(answer.feet[0]![1]).toBeCloseTo(0, 4);
      for (const p of answer.feet) expect(Math.hypot(p[0]!, p[1]!)).toBeCloseTo(10, 4);
      // The same 20 feet the sketch's own comb has (a foot every 18 degrees from the +u axis), whichever way the edge runs.
      const wanted = Array.from({ length: 20 }, (_, k) => (k * 18 * Math.PI) / 180);
      const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      for (const p of answer.feet.slice(0, 20)) {
        const a = norm(angleOf(p));
        expect(wanted.some((w) => Math.abs(norm(w) - a) < 1e-3 || Math.abs(Math.abs(norm(w) - a) - 2 * Math.PI) < 1e-3)).toBe(true);
      }
      // A body the engine did not build is refused with its own code (the window words it as a note without an error code: it asks again with the next model).
      expect(answer.unknown).toBe("unknown_body");
      expect(app.errors).toEqual([]);
    });

    test("a comb needs a sketch with curves or a body with edges: the menu says so while there is none", async ({ app }) => {
      const { page } = app;
      await openAnalysis(app, renderer);
      await openTool(page, "inspect", "analysis");
      await expect(page.getByTestId("analysis-new-curvatureComb")).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByTestId("analysis-new-curvatureComb")).toHaveAttribute("data-tip", /sketch with drawn lines or curves/);
      await expect(page.getByTestId("analysis-new-zebra")).toHaveAttribute("aria-disabled", "false");
      // A click on a disabled entry does nothing.
      await page.getByTestId("analysis-new-curvatureComb").click({ force: true });
      await expect(page.getByTestId("analysis-kind-menu")).toBeVisible();
      expect(await entries(page)).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  });
}

// A body that is not built (its step switched off, or behind the rollback marker) has no mesh, so its analysis shows nothing. The entry says why,
// in the area under the properties that is reserved for its notes, and nothing around it moves. Not tied to a graphics backend.
const unbuiltTexts = {
  en: {
    suppressed: (body: string, step: string) => `The body “${body}” is not computed right now: its step “${step}” is suppressed.`,
    rolledBack: (body: string, step: string) => `The body “${body}” is not computed right now: its step “${step}” is behind the rollback marker.`,
  },
  de: {
    suppressed: (body: string, step: string) => `Der Körper „${body}“ ist gerade nicht berechnet: Sein Schritt „${step}“ ist unterdrückt.`,
    rolledBack: (body: string, step: string) => `Der Körper „${body}“ ist gerade nicht berechnet: Sein Schritt „${step}“ liegt hinter der Zurückroll-Marke.`,
  },
} as const;

for (const lang of ["en", "de"] as const) {
  test(`an entry whose body is not built says why (suppressed, behind the marker) in its reserved note area and nothing moves: ${lang}`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openMain(app, lang);
    await makeBlock(page);
    await addFromMenu(page, "zebra");
    await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);

    const names = await page.evaluate(() => {
      type Doc = { timeline: { id: string; type: string; name: string }[]; components: { bodies: { id: string; name: string }[] }[] };
      const doc = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): Doc } } } }).__halfcube.model.document.getSnapshot();
      const extrude = doc.timeline.find((f) => f.type === "extrude")!;
      return { stepId: extrude.id, step: extrude.name, sketchId: doc.timeline.find((f) => f.type === "sketch")!.id, body: doc.components[0]!.bodies[0]!.name };
    });
    const stepMenu = async (id: string, action: string) => {
      await page.getByTestId(`timeline-step-${id}`).click({ button: "right" });
      await page.getByTestId(`edit-menu-${action}`).click();
    };
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const hintNote = page.getByTestId("analysis-hint-unbuilt");
    const props = await box("analysis-properties");
    const area = await box("analysis-hint");
    const rows = await box("analysis-spacing");
    await expect(page.getByTestId("analysis-hint")).toHaveAttribute("data-state", "ready");
    await expect(hintNote).toHaveCount(0);

    // Switched off: no mesh, nothing drawn, and the note names the body and the step and the case.
    await stepMenu(names.stepId, "suppress");
    await expect(hintNote).toHaveText(unbuiltTexts[lang].suppressed(names.body, names.step));
    await expect(page.getByTestId("analysis-hint")).toHaveAttribute("data-state", "empty");
    await expect.poll(async () => (await info(page)).surfaces).toBe(0);
    expect(await box("analysis-properties")).toEqual(props);
    expect(await box("analysis-hint")).toEqual(area);
    expect(await box("analysis-spacing")).toEqual(rows);

    // Switched on again: the note is gone and the analysis is drawn again.
    await stepMenu(names.stepId, "unsuppress");
    await expect(hintNote).toHaveCount(0);
    await expect(page.getByTestId("analysis-hint")).toHaveAttribute("data-state", "ready");
    await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);
    expect(await box("analysis-hint")).toEqual(area);

    // Behind the rollback marker: another case, another sentence.
    await stepMenu(names.stepId, "rollBefore");
    await expect(hintNote).toHaveText(unbuiltTexts[lang].rolledBack(names.body, names.step));
    await expect.poll(async () => (await info(page)).surfaces).toBe(0);
    expect(await box("analysis-properties")).toEqual(props);
    expect(await box("analysis-hint")).toEqual(area);
    expect(await box("analysis-spacing")).toEqual(rows);
    await stepMenu(names.sketchId, "rollEnd");
    await expect(hintNote).toHaveCount(0);
    await expect.poll(async () => (await info(page)).surfaces, { timeout: 30_000 }).toBe(1);
    expect(app.errors).toEqual([]);
  });
}
