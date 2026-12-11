// The see-through look while the right Alt key (AltGr) is held, in the 3D view of the demo page (?demo=viewport) and in the main window:
// every body strongly translucent, visible edges solid, hidden edges dashed, nothing else in the view hidden by a body; releasing the key
// restores the picture pixel for pixel; no setting, no document and no picking changes; a text field never starts it; a lost keyup, a
// window that loses the focus and the other mouse and key bindings are no problem; ground shadow and ambient occlusion rest meanwhile.
// Runs in the Electron program, with WebGPU when available and with the WebGL2 fallback.
import type { Page } from "@playwright/test";
import { getTheme } from "../../../app/src/theme/themes.ts";
import type { ViewState } from "../../../app/src/viewport/camera.ts";
import { keepDifference } from "../support/difference.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { inkAlong, lineKind } from "../support/line-kind.ts";
import { colourDistance, differenceOf, hexToRgb, meanColour, pixelAt, type Image, type Rgb } from "../support/png.ts";
import { demo, idle, shootHost, type HostShot } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
type V3 = [number, number, number];
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");
const light = getTheme("praezision").tokens.light;
const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);

interface Box {
  id: string;
  min: V3;
  max: V3;
  color?: string;
  opacity?: number;
}

/** The demo with nothing but the bodies (no grid, origin, sketches, preview or panel); extra URL parameters go through `extra`. */
async function openBodies(app: AppUnderTest, renderer: Renderer, extra: Record<string, string> = {}): Promise<void> {
  const { page } = app;
  const q = new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", ...extra });
  if (renderer === "webgl2") q.set("renderer", "webgl2");
  await app.open(`?${q.toString()}`);
  await page.waitForFunction(() => (window as unknown as { __viewportDemo?: unknown }).__viewportDemo !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate(() => {
    const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void } } }).__viewportDemo.viewport;
    v.setGridVisible(false);
    v.setOriginVisible(false);
    v.setSketches([]);
    v.setPreview(null);
  });
  await idle(page);
}

const setBoxes = async (page: Page, boxes: Box[]): Promise<void> => {
  await demo<void>(page, "setBoxes", [boxes]);
  await idle(page);
};
const setView = async (page: Page, view: ViewState): Promise<void> => {
  await demo<void>(page, "viewport.setView", [view, false]);
  await idle(page);
};
const toClient = (page: Page, p: V3) => demo<{ x: number; y: number }>(page, "viewport.worldToClient", [p]);
const seeThrough = (page: Page) => demo<boolean>(page, "viewport.getSeeThrough");

/** Holds or releases the right Alt key as the keyboard of the page does and waits until the frame it causes is on the screen. */
async function hold(page: Page, down: boolean): Promise<void> {
  if (down) await page.keyboard.down("AltRight");
  else await page.keyboard.up("AltRight");
  await idle(page);
  // Two more animation frames: the compositor has the new picture before a screenshot is taken.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function colourOf(page: Page, shot: HostShot, p: V3): Promise<Rgb> {
  const at = shot.at(await toClient(page, p));
  return meanColour(shot.image, at.x, at.y, 2);
}

/** Pixels that differ at all between two screenshots of the same size. */
function differing(a: Image, b: Image): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error("The two screenshots differ in size.");
  let n = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (colourDistance(pixelAt(a, x, y), pixelAt(b, x, y)) > 0) n++;
  return n;
}

/** The picture of the view once it stands still: taken until two in a row are the same, pixel for pixel. */
async function steadyShot(page: Page, what: string): Promise<HostShot> {
  let last = await shootHost(page);
  let changed = 0;
  for (let i = 0; i < 20; i++) {
    const next = await shootHost(page);
    changed = differing(last.image, next.image);
    if (changed === 0) return next;
    last = next;
  }
  throw new Error(`${what}: the view never gave the same picture twice in a row; the last two differ in ${changed} pixels.`);
}

/** Two pictures may differ in so many pixels; beyond that both, their difference and where it is largest are kept with the result. */
async function expectSame(before: Image, after: Image, most: number, what: string): Promise<void> {
  const d = differenceOf(before, after);
  const said = `${d.pixels} pixels differ, by ${d.largest} of 255 at most${d.at ? ` (at ${d.at.x}, ${d.at.y})` : ""}${d.box ? `, all within x ${d.box.x0} to ${d.box.x1}, y ${d.box.y0} to ${d.box.y1}` : ""}`;
  test.info().annotations.push({ type: "difference", description: said });
  if (d.pixels > most) await keepDifference(before, after);
  expect(d.pixels, `${what}; ${said}`).toBeLessThanOrEqual(most);
}

// The box A spans x -40..40, y -25..25, z 0..20; the small red box B lies behind it. Seen from the front and a little above, B is hidden by
// A's top face, A's back-bottom edge lies behind its front face, and A's front-bottom edge is in front.
const boxView: ViewState = { target: [0, 0, 10], azimuth: 0, elevation: 0.35, distance: 190 };
const sceneBoxes: Box[] = [
  { id: "a", min: [-40, -25, 0], max: [40, 25, 20] },
  { id: "b", min: [-10, 30, 2], max: [10, 60, 14], color: "#d94f3a" },
];
const behindPoint: V3 = [0, 45, 8];
const frontFacePoint: V3 = [0, -25, 10];

for (const renderer of renderers) {
  test(`holding AltRight shows the bodies translucent with solid visible and dashed hidden edges, and releasing restores the picture exactly (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await openBodies(app, renderer);
    await setBoxes(page, sceneBoxes);
    await setView(page, boxView);
    const background = hexToRgb(light.viewport);
    const a = await toClient(page, [-40, 25, 0]), b = await toClient(page, [40, 25, 0]);
    const c = await toClient(page, [-40, -25, 0]), d = await toClient(page, [40, -25, 0]);

    const before = await shootHost(page);
    const faceBefore = await colourOf(page, before, frontFacePoint);
    const behindBefore = await colourOf(page, before, behindPoint);
    expect(lineKind(inkAlong(before, a, b)), "normal look: the back-bottom edge is hidden").toBe("none");
    expect(colourDistance(faceBefore, background), "normal look: the front face is solid").toBeGreaterThan(40);
    // B is hidden by A's top face: its point shows grey, not red.
    expect(behindBefore[0] - behindBefore[2], "normal look: B does not show through A").toBeLessThan(12);

    await hold(page, true);
    expect(await seeThrough(page), "the key is held").toBe(true);
    const held = await shootHost(page);
    const faceHeld = await colourOf(page, held, frontFacePoint);
    const behindHeld = await colourOf(page, held, behindPoint);
    test.info().annotations.push({ type: `held (${renderer})`, description: `front face ${colourDistance(faceBefore, background)} -> ${colourDistance(faceHeld, background)} from the background; B behind A r-b ${behindBefore[0] - behindBefore[2]} -> ${behindHeld[0] - behindHeld[2]}` });
    // Strongly translucent: the face is much closer to the view colour, but still a face (not gone).
    expect(colourDistance(faceHeld, background), "held: the front face is translucent").toBeLessThan(colourDistance(faceBefore, background) * 0.7);
    expect(colourDistance(faceHeld, background), "held: the front face is still there").toBeGreaterThan(4);
    // What lies behind a body shows through it.
    expect(behindHeld[0] - behindHeld[2], "held: B shows through A").toBeGreaterThan(behindBefore[0] - behindBefore[2] + 15);
    // The hidden edge is dashed, the visible one solid.
    expect(lineKind(inkAlong(held, a, b)), "held: the back-bottom edge is dashed").toBe("dashed");
    expect(lineKind(inkAlong(held, c, d)), "held: the front-bottom edge is solid").toBe("solid");
    // Nothing of the document or the settings changed.
    expect(await demo<string>(page, "viewport.getDisplayStyle")).toBe("shadedEdges");
    expect(await demo<number>(page, "viewport.getBodyOpacity", ["a"])).toBe(1);

    await hold(page, false);
    expect(await seeThrough(page), "the key is released").toBe(false);
    const after = await shootHost(page);
    expect(differing(before.image, after.image), "released: the picture is the one from before, pixel for pixel").toBe(0);
    noErrors(app);
  });

  test(`a body that is more transparent than 75 % keeps its own transparency, one that is less is drawn at 75 % (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, renderer);
    const background = hexToRgb(light.viewport);
    const distances: Record<string, { normal: number; held: number }> = {};
    for (const opacity of [1, 0.5, 0.25, 0.1]) {
      await setBoxes(page, [{ id: "a", min: [-40, -25, 0], max: [40, 25, 20], opacity }]);
      await setView(page, boxView);
      const normal = colourDistance(await colourOf(page, await shootHost(page), frontFacePoint), background);
      await hold(page, true);
      const held = colourDistance(await colourOf(page, await shootHost(page), frontFacePoint), background);
      await hold(page, false);
      distances[String(opacity)] = { normal, held };
    }
    test.info().annotations.push({ type: `distances from the view colour (${renderer})`, description: JSON.stringify(distances) });
    // The own transparency stays where it is higher: 90 % and 75 % bodies look the same held or not.
    expect(Math.abs(distances["0.1"]!.held - distances["0.1"]!.normal)).toBeLessThanOrEqual(3);
    expect(Math.abs(distances["0.25"]!.held - distances["0.25"]!.normal)).toBeLessThanOrEqual(6);
    // Less transparent bodies (opaque, 50 %) are drawn as the 75 % one: all three look alike while held.
    expect(Math.abs(distances["1"]!.held - distances["0.25"]!.held)).toBeLessThanOrEqual(6);
    expect(Math.abs(distances["0.5"]!.held - distances["0.25"]!.held)).toBeLessThanOrEqual(6);
    expect(distances["1"]!.held).toBeLessThan(distances["1"]!.normal);
    expect(distances["0.5"]!.held).toBeLessThan(distances["0.5"]!.normal);
    noErrors(app);
  });

  test(`what is picked does not change while the key is held: the see-through look selects nothing (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, renderer);
    await setBoxes(page, sceneBoxes);
    await setView(page, boxView);
    const points: V3[] = [frontFacePoint, behindPoint, [30, -25, 5], [0, 25, 0], [0, 55, 8]];
    const pickAt = async (p: V3) => {
      const at = await toClient(page, p);
      return demo<{ ref: unknown; point: number[]; depth: number } | null>(page, "viewport.pick", [at.x, at.y]);
    };
    const normal = [];
    for (const p of points) normal.push(await pickAt(p));
    // The point behind A's top face is picked as A's face (B does not count behind a solid), whatever is drawn.
    expect(normal[1]?.ref).toMatchObject({ kind: "face", bodyId: "a" });
    await hold(page, true);
    const heldPicks = [];
    for (const p of points) heldPicks.push(await pickAt(p));
    expect(heldPicks).toEqual(normal);
    await hold(page, false);
    noErrors(app);
  });

  test(`a lost keyup, a window that loses the focus and a pointer that shows no Alt end the look by themselves (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, renderer);
    await setBoxes(page, sceneBoxes);
    await setView(page, boxView);

    // The window loses the focus.
    await hold(page, true);
    expect(await seeThrough(page)).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    expect(await seeThrough(page), "blur ends it").toBe(false);
    await page.keyboard.up("AltRight");

    // The keyup was lost: the next pointer event says no Alt is down.
    await hold(page, true);
    expect(await seeThrough(page)).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointermove", { altKey: false, bubbles: true })));
    expect(await seeThrough(page), "a pointer without Alt ends it").toBe(false);
    await page.keyboard.up("AltRight");

    // ... and so does the next key.
    await hold(page, true);
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", key: "a", altKey: false, bubbles: true })));
    expect(await seeThrough(page), "a key without Alt ends it").toBe(false);
    await page.keyboard.up("AltRight");
    await idle(page);
    expect(await seeThrough(page)).toBe(false);
    noErrors(app);
  });

  test(`AltGr characters typed into a text field never start it, and nothing is drawn meanwhile (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, renderer);
    await setBoxes(page, sceneBoxes);
    await setView(page, boxView);
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "text";
      input.setAttribute("data-testid", "see-through-field");
      input.style.cssText = "position:fixed;left:8px;top:8px;z-index:99;width:160px";
      document.body.appendChild(input);
      const area = document.createElement("textarea");
      area.setAttribute("data-testid", "see-through-area");
      area.style.cssText = "position:fixed;left:8px;top:40px;z-index:99;width:160px";
      document.body.appendChild(area);
      const editable = document.createElement("div");
      editable.setAttribute("data-testid", "see-through-editable");
      editable.contentEditable = "true";
      editable.style.cssText = "position:fixed;left:8px;top:110px;z-index:99;width:160px;height:20px;background:#fff";
      document.body.appendChild(editable);
    });
    const frames = await demo<number>(page, "viewport.renderCount");
    for (const id of ["see-through-field", "see-through-area", "see-through-editable"]) {
      await page.getByTestId(id).focus();
      // What a German layout sends for AltGr + Q: ControlLeft, AltRight, then the letter.
      await page.keyboard.down("ControlLeft");
      await page.keyboard.down("AltRight");
      expect(await seeThrough(page), `${id}: AltGr in the field`).toBe(false);
      await page.keyboard.press("q");
      expect(await seeThrough(page), `${id}: AltGr + Q in the field`).toBe(false);
      await page.keyboard.up("AltRight");
      await page.keyboard.up("ControlLeft");
      expect(await seeThrough(page)).toBe(false);
    }
    await page.waitForTimeout(150);
    expect(await demo<number>(page, "viewport.renderCount"), "no frame was drawn while typing").toBe(frames);
    // Outside the field the same keys do start it.
    await page.getByTestId("see-through-field").blur();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await hold(page, true);
    expect(await seeThrough(page)).toBe(true);
    await hold(page, false);
    noErrors(app);
  });

  test(`ground shadow and ambient occlusion rest while the look holds and come back exactly with the key (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openBodies(app, renderer, { graphics: "maximum" });
    const boxes: Box[] = [
      { id: "a", min: [-40, -25, 0], max: [40, 25, 20] },
      { id: "c", min: [50, -20, 0], max: [70, 0, 40] },
    ];
    await setBoxes(page, boxes);
    await setView(page, { target: [0, 0, 10], azimuth: 0.6, elevation: 0.5, distance: 260 });
    const background = hexToRgb(light.viewport);
    // The ground around the bodies: everything outside their screen boxes (a margin for the lines) and outside the corners that carry the
    // navigator and the info box of the demo. It is the plain view colour unless a shadow lies on it.
    const hulls: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const sample = await shootHost(page);
    for (const box of boxes) {
      const corners = await Promise.all(Array.from({ length: 8 }, (_, i) => toClient(page, [(i & 1 ? box.max : box.min)[0], (i & 2 ? box.max : box.min)[1], (i & 4 ? box.max : box.min)[2]])));
      const px = corners.map((c) => sample.at(c));
      const m = 8 * sample.scale;
      hulls.push({ x0: Math.min(...px.map((q) => q.x)) - m, y0: Math.min(...px.map((q) => q.y)) - m, x1: Math.max(...px.map((q) => q.x)) + m, y1: Math.max(...px.map((q) => q.y)) + m });
    }
    // (and the outermost few pixels, where the edge of the page shows)
    const frame = 4 * sample.scale;
    const skip = [
      { x0: 0, y0: 0, x1: sample.image.width, y1: frame },
      { x0: 0, y0: sample.image.height - frame, x1: sample.image.width, y1: sample.image.height },
      { x0: 0, y0: 0, x1: frame, y1: sample.image.height },
      { x0: sample.image.width - frame, y0: 0, x1: sample.image.width, y1: sample.image.height },
      { x0: sample.image.width - 300 * sample.scale, y0: 0, x1: sample.image.width, y1: 300 * sample.scale },
      { x0: 0, y0: sample.image.height - 140 * sample.scale, x1: 1400 * sample.scale, y1: sample.image.height },
    ];
    const groundInk = (img: Image): number => {
      let n = 0;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          if ([...hulls, ...skip].some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1)) continue;
          if (colourDistance(pixelAt(img, x, y), background) > 3) n++;
        }
      }
      return n;
    };
    const before = await steadyShot(page, "before");
    const shadowBefore = groundInk(before.image);
    expect(shadowBefore, "the ground shadow is drawn before").toBeGreaterThan(500);
    const renders = (await demo<{ shadowRenders: number }>(page, "graphicsInfo")).shadowRenders;

    await hold(page, true);
    const held = await shootHost(page);
    test.info().annotations.push({ type: `ground shadow (${renderer})`, description: `${shadowBefore} pixels of shadow before, ${groundInk(held.image)} held` });
    expect(groundInk(held.image), "held: no shadow under the translucent bodies").toBe(0);
    // The shadow map is not rendered again for this (it only stops being drawn).
    expect((await demo<{ shadowRenders: number }>(page, "graphicsInfo")).shadowRenders - renders).toBeLessThanOrEqual(0);

    await hold(page, false);
    const after = await steadyShot(page, "after");
    // The rest image of this quality level is sampled with noise (shadow filter, occlusion): a handful of pixels may differ in the last digit.
    await expectSame(before.image, after.image, 60, "released: the picture with its shadow and occlusion is the one from before");
    expect((await demo<{ shadowRenders: number }>(page, "graphicsInfo")).shadowRenders - renders, "the map is made once again at most").toBeLessThanOrEqual(1);
    noErrors(app);
  });

  test(`switching on and off is instant on a heavy body and uploads nothing (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openBodies(app, renderer, { heavy: "1" });
    const stats = () => demo<{ geometries: number; textures: number; bufferBytes: number }>(page, "viewport.resourceStats");
    const before = await stats();
    const ms = await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setSeeThrough(on: boolean): void } } }).__viewportDemo.viewport;
      const out: number[] = [];
      for (const on of [true, false, true, false]) {
        const t0 = performance.now();
        v.setSeeThrough(on);
        out.push(performance.now() - t0);
      }
      return { first: out[0] ?? 0, rest: Math.max(...out.slice(1)) };
    });
    test.info().annotations.push({ type: `switch (${renderer})`, description: `setSeeThrough on 500 000 triangles: first ${ms.first.toFixed(2)} ms, later ${ms.rest.toFixed(2)} ms` });
    expect(ms.first).toBeLessThan(25);
    expect(ms.rest).toBeLessThan(10);
    await idle(page);
    const after = await stats();
    expect(after.bufferBytes, "no vertex or index data uploaded").toBe(before.bufferBytes);
    expect(after.geometries, "no new geometry: the extra passes share the body's").toBe(before.geometries);
    // The first frame of the look builds the extra passes' shaders; it is measured, not a switch of its own.
    const t0 = Date.now();
    await hold(page, true);
    const frame = Date.now() - t0;
    test.info().annotations.push({ type: `first frame held (${renderer})`, description: `${frame} ms to the first drawn frame` });
    expect(frame).toBeLessThan(2000);
    await hold(page, false);
    noErrors(app);
  });
}

interface Pane {
  getSeeThrough(): boolean;
  getView(): { azimuth: number; elevation: number; distance: number };
  whenIdle(): Promise<void>;
}
interface Group extends Pane {
  paneViewport(slot: number): Pane | null;
  paneCount(): number;
}
interface Hooks {
  __halfcube: { viewport: Group | null };
}

async function openMain(app: AppUnderTest): Promise<Page> {
  const { page } = app;
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
  return page;
}

test("the look holds in every view of the multi-view and in sketch mode, and the other mouse bindings keep working while it holds", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app);
  const states = () =>
    page.evaluate(() => {
      const g = (window as unknown as Hooks).__halfcube.viewport!;
      return { group: g.getSeeThrough(), panes: Array.from({ length: g.paneCount() }, (_, i) => g.paneViewport(i)?.getSeeThrough() ?? null) };
    });

  // Four views: every one of them is see-through while the key is held, none afterwards.
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-four").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
  await expect.poll(() => page.evaluate(() => { const v = (window as unknown as Hooks).__halfcube.viewport!; return v.paneCount() === 4 && [0, 1, 2, 3].every((i) => v.paneViewport(i) !== null); })).toBe(true);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
  await page.keyboard.down("AltRight");
  expect(await states()).toEqual({ group: true, panes: [true, true, true, true] });
  await page.keyboard.up("AltRight");
  expect(await states()).toEqual({ group: false, panes: [false, false, false, false] });

  // One view and a sketch open on the XY plane.
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-one").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "one");
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
  await page.keyboard.down("AltRight");
  expect((await states()).group, "in sketch mode").toBe(true);

  // A drag and the wheel with the key held still work (the key adds a modifier, nothing more) and do not end the look.
  const host = await page.getByTestId("viewport-host").boundingBox();
  if (!host) throw new Error("no view");
  const before = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getView());
  await page.mouse.move(host.x + host.width * 0.3, host.y + host.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(host.x + host.width * 0.3 + 80, host.y + host.height * 0.6 + 30, { steps: 6 });
  await page.mouse.up();
  await page.mouse.wheel(0, -200);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
  const after = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getView());
  expect(after.azimuth !== before.azimuth || after.elevation !== before.elevation, "the drag turned the view").toBe(true);
  expect(after.distance, "the wheel zoomed").toBeLessThan(before.distance);
  expect((await states()).group, "still held").toBe(true);
  await page.keyboard.up("AltRight");
  expect((await states()).group, "released").toBe(false);
  expect(app.errors).toEqual([]);
});

test("Alt shows no menu bar of the window: it has none (removeMenu) and none that hides until Alt is pressed", async ({ app }) => {
  const { page } = app;
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  const menu = await app.electron.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return win ? { visible: win.isMenuBarVisible(), autoHide: win.isMenuBarAutoHide() } : null;
  });
  expect(menu).toEqual({ visible: false, autoHide: false });
  // Pressing and releasing Alt (the left one, as the program's own bindings use it) and AltGr changes no page state and shows nothing.
  await page.keyboard.press("Alt");
  await page.keyboard.press("AltRight");
  const after = await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMenuBarVisible() ?? null);
  expect(after).toBe(false);
  noErrors(app);
});
