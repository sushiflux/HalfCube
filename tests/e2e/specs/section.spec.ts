// The section in the real program, on both graphics backends (WebGPU and the WebGL 2 fallback): what closes the cut and in which colour, the exact areas, that
// nothing on the hidden side can be pointed at or selected, the arrow and its value (one undo step per drag, Esc and the right button put the plane back), one
// visible section at a time, the switch of each view, and save and open. The scene and its numbers are in support/section.ts.
import type { Page } from "@playwright/test";
import { capFills } from "../../../app/src/viewport/analysis-style.ts";
import { expect, saveAs, test } from "../support/files.ts";
import { restImageDone } from "../support/manual-shots.ts";
import { colourDistance, dominantColour, hexToRgb, pixelAt, type Image, type Rgb } from "../support/png.ts";
import { addSection, AREAS, AT, clientOf, cutInfo, idle, openWithScene, toriScene, sections, sectionScene, type Hooks, type Ref, type Renderer, type V3 } from "../support/section.ts";
import { shootHost } from "../support/viewport.ts";

type P = { x: number; y: number };

const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");
const refText = (r: Ref): string => [r.kind, r.bodyId, r.faceId].filter((x) => x !== undefined).join(":");
const selection = async (page: Page): Promise<string[]> => (await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection())).map(refText).sort();
const surfaceAt = (page: Page, p: P, slot: number | null = null) =>
  page.evaluate(([x, y, s]) => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    return (s === null ? vp : vp.paneViewport(s)!).surfaceAt(x, y);
  }, [p.x, p.y, slot] as const);

/** Only these kinds can be selected. */
const onlyPick = (page: Page, kinds: readonly string[]) =>
  page.evaluate((on) => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    vp.setSelectFilter(Object.fromEntries(Object.keys(vp.getSelectFilter()).map((k) => [k, on.includes(k)])));
  }, kinds);

/** Nothing but the bodies and their cut: no origin, and not the plane of the selected section with its arrow. */
const bare = (page: Page) =>
  page.evaluate(() => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    vp.setOriginVisible(false);
    vp.setSectionHandle(null);
  });

const patch = async (page: Page, settings: Record<string, unknown>): Promise<void> => {
  const ok = await page.evaluate(async (s) => {
    const { model } = (window as unknown as Hooks).__halfcube;
    const entry = model.document.getSnapshot().analyses!.find((a) => a.kind === "section" && a.visible)!;
    return (await model.commands.run("analysis.setSettings", { id: entry.id, settings: s })).ok;
  }, settings);
  expect(ok).toBe(true);
};

/** The colour most pixels have around a point of the world (the hatching covers the smaller share). */
async function colourAt(page: Page, image: { image: Image; scale: number; at(p: P): P }, world: V3, halfPx = 14): Promise<Rgb> {
  const c = image.at(await clientOf(page, world));
  const half = Math.round(halfPx * image.scale);
  const size = half * 2 + 1;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([...pixelAt(image.image, Math.round(c.x) - half + x, Math.round(c.y) - half + y), 255], (y * size + x) * 4);
  return dominantColour({ width: size, height: size, data });
}

const areaRows = async (page: Page): Promise<number[]> => {
  await expect(page.getByTestId("analysis-section-area")).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
  return (await page.getByTestId("analysis-section-area-row").locator(".mono").allTextContents()).map(Number);
};

async function drag(page: Page, points: readonly P[]): Promise<void> {
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 5 });
  await page.mouse.up();
}

/** The arrow stands in the middle of the bodies and points to the front (-y). `at` is on its shaft, `along` the way it points, with a length of 1 px. */
async function arrow(page: Page): Promise<{ at: P; along: P; pxPerMm: number }> {
  const from = await clientOf(page, [10, 0, 20]), to = await clientOf(page, [10, -5, 20]);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  return { at: { x: from.x + along.x * 70, y: from.y + along.y * 70 }, along, pxPerMm: length / 5 };
}
const beyond = (a: { at: P; along: P }, px: number): P => ({ x: a.at.x + a.along.x * px, y: a.at.y + a.along.y * px });

for (const renderer of ["auto", "webgl2"] as const) {
  test.describe(label(renderer), () => {
    test.beforeEach(async ({ app }) => {
      test.setTimeout(150_000);
      const cdp = await app.page.context().newCDPSession(app.page);
      await openWithScene(app, cdp, sectionScene(), 3, { renderer });
    });
    test.afterEach(({ app }) => expect(app.errors).toEqual([]));

    test("the cut is closed on every body in its tint, holes and cavities stay open, and the areas are exact", async ({ app }) => {
      const { page } = app;
      await addSection(page);
      expect(await areaRows(page)).toEqual([AREAS.block, AREAS.pin, AREAS.second, AREAS.block + AREAS.pin + AREAS.second]);
      await expect(page.getByTestId("analysis-section-area-row").first()).toContainText("Block (2 pieces)");

      await bare(page);
      await page.mouse.move(2, 2);
      await restImageDone(page);
      const [first, second] = capFills("praezision", "light").map(hexToRgb) as [Rgb, Rgb];
      const cut = await shootHost(page);
      const near = async (world: V3, colour: Rgb, what: string) => expect(colourDistance(await colourAt(page, cut, world, 6), colour), what).toBeLessThanOrEqual(6);
      await near(AT.block, first, "the block");
      await near(AT.pin, second, "the pin in the hole");
      await near(AT.second, first, "the third body");
      // Where the removed pin stood on the removed half nothing darkens the cut: the picture of ambient occlusion is cut too.
      await near([-4, 0, 26], first, "the block beside the removed part of the pin");
      // The closed cavity is open, it shows its far walls.
      for (const c of [first, second]) expect(colourDistance(await colourAt(page, cut, AT.cavity, 6), c)).toBeGreaterThan(25);

      // Open cuts show the inside; the other side shows the outer faces where the caps are seen from behind.
      await patch(page, { showCap: false });
      await expect.poll(async () => (await cutInfo(page))?.triangles).toBe(0);
      await bare(page);
      await restImageDone(page);
      expect(colourDistance(await colourAt(page, await shootHost(page), AT.block, 6), first), "no closed cut").toBeGreaterThan(25);
      await patch(page, { showCap: true, flip: true });
      await expect.poll(async () => (await cutInfo(page))?.triangles ?? 0).toBeGreaterThan(0);
      await bare(page);
      await restImageDone(page);
      expect(colourDistance(await colourAt(page, await shootHost(page), AT.block, 6), first), "the cut faces away").toBeGreaterThan(25);
    });

    test("the hidden side cannot be pointed at or clicked; what lies behind it can, and the cut stands for its body", async ({ app }) => {
      const { page } = app;
      await onlyPick(page, ["face"]);
      const front = await clientOf(page, [-20, -20, 8]);
      const whole = (await surfaceAt(page, front))!;
      expect(whole.point[1]).toBeCloseTo(-20, 3);
      await addSection(page);
      await bare(page);
      await idle(page);

      // Over the whole view: every hit, also of the things behind the first one, lies on the shown side.
      const low = await page.evaluate(() => {
        const vp = (window as unknown as Hooks).__halfcube.viewport;
        const r = vp.canvas.getBoundingClientRect();
        let hits = 0, lowest = Infinity;
        for (let x = r.left + 5; x < r.right; x += 12) {
          for (let y = r.top + 5; y < r.bottom; y += 12) {
            const s = vp.surfaceAt(x, y);
            for (const p of [...(s ? [s.point] : []), ...[vp.pick(x, y)].flatMap((h) => (h?.ref.bodyId ? [h.point] : [])), ...vp.hitStack(x, y).filter((h) => h.ref.bodyId && h.point).map((h) => h.point)]) {
              hits++;
              lowest = Math.min(lowest, p[1]);
            }
          }
        }
        return { hits, lowest };
      });
      expect(low.hits).toBeGreaterThan(200);
      expect(low.lowest).toBeGreaterThan(-1e-3);

      // The wall of the cavity behind the cut: a face, under the pointer and by a click.
      const cavity = await clientOf(page, AT.cavity);
      await page.mouse.move(cavity.x, cavity.y, { steps: 3 });
      await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getHover()?.kind)).toBe("face");
      await page.mouse.click(cavity.x, cavity.y);
      await expect.poll(() => selection(page)).toHaveLength(1);
      const wall = await selection(page);
      expect(wall[0]).toMatch(/^face:b1:\d+$/);

      // The closed cut is no face of the model: with only faces allowed a click on it takes nothing, with bodies it takes the body.
      const cap = await clientOf(page, AT.pin);
      await page.mouse.click(cap.x, cap.y);
      await expect.poll(() => selection(page)).toEqual([]);
      await onlyPick(page, ["body"]);
      await page.mouse.click(cap.x, cap.y);
      await expect.poll(() => selection(page)).toEqual(["body:b2"]);
      const block = await clientOf(page, AT.block);
      await page.mouse.click(block.x, block.y);
      await expect.poll(() => selection(page)).toEqual(["body:b1"]);
    });

    test("window, freehand and brush do not reach the hidden side", async ({ app }) => {
      const { page } = app;
      await onlyPick(page, ["face"]);
      const frontOf = async (world: V3) => {
        const hit = (await surfaceAt(page, await clientOf(page, world)))!;
        expect(hit.point[1]).toBeCloseTo(-20, 3);
        return `face:${hit.bodyId}:${hit.faceId}`;
      };
      const gone = [await frontOf([-20, -20, 8]), await frontOf([40, -20, 5])];
      const corners = await Promise.all([[-30, -20, 0], [50, -20, 0], [-30, 20, 30], [50, 20, 20], [10, 8, 40], [-30, -20, 30], [50, 20, 0]].map((p) => clientOf(page, p as V3)));
      const box = { x0: Math.min(...corners.map((p) => p.x)) - 6, y0: Math.min(...corners.map((p) => p.y)) - 6, x1: Math.max(...corners.map((p) => p.x)) + 6, y1: Math.max(...corners.map((p) => p.y)) + 6 };
      const acrossFront = [await clientOf(page, [-28, -20, 4]), await clientOf(page, [28, -20, 4]), await clientOf(page, [48, -20, 4])];
      const tool = async (name: "window" | "freehand" | "paint") => {
        await page.getByTestId("nav-select-choose").click();
        await page.getByTestId(`nav-select-tool-${name}`).click();
        await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", name);
      };
      const gestures = {
        window: [{ x: box.x1, y: box.y0 }, { x: box.x0, y: box.y1 }],
        // Counter-clockwise: also what the loop touches.
        freehand: [{ x: box.x0, y: box.y0 }, { x: box.x0, y: box.y1 }, { x: box.x1, y: box.y1 }, { x: box.x1, y: box.y0 }, { x: box.x0 + 2, y: box.y0 }],
        paint: acrossFront,
      } satisfies Record<string, P[]>;

      const taken: Record<string, string[]> = {};
      for (const cut of [false, true]) {
        if (cut) await addSection(page);
        await bare(page);
        await idle(page);
        for (const name of ["window", "freehand", "paint"] as const) {
          await tool(name);
          await drag(page, gestures[name]);
          await page.waitForTimeout(100);
          taken[`${name}${cut ? " cut" : ""}`] = await selection(page);
        }
      }
      for (const name of ["window", "freehand", "paint"] as const) {
        expect(taken[name], `${name} without a section`).toEqual(expect.arrayContaining(gone));
        for (const face of gone) expect(taken[`${name} cut`], `${name} with the section`).not.toContain(face);
      }
      // The faces that are left are still taken.
      expect(taken["window cut"]!.length).toBeGreaterThan(3);
    });

    test("the arrow moves the plane live and stores one undo step; Esc and the right button put it back; the value can be typed", async ({ app }) => {
      const { page } = app;
      await addSection(page);
      await areaRows(page);
      await idle(page);
      const field = page.getByTestId("section-value").locator("input");
      const stored = async () => (await sections(page))[0]!.offset;
      const camera = await page.evaluate(() => JSON.stringify((window as unknown as Hooks).__halfcube.viewport.getView()));
      const a = await arrow(page);

      // Away from the arrow's tip: the plane goes to the back, the picture and the value follow, the document does not yet.
      const pull = async (px: number) => {
        await page.mouse.move(a.at.x, a.at.y, { steps: 2 });
        await page.mouse.down();
        const to = beyond(a, px);
        await page.mouse.move(to.x, to.y, { steps: 8 });
        await expect.poll(async () => Math.sign(Number(await field.inputValue()))).toBe(Math.sign(px));
      };
      await pull(-45);
      expect(await stored()).toBe(0);
      const live = Number(await field.inputValue());
      // The perspective makes the way in mm only roughly the way in px.
      expect(Math.abs(live)).toBeGreaterThan((45 / a.pxPerMm) * 0.7);
      expect(Math.abs(live)).toBeLessThan((45 / a.pxPerMm) * 1.5);
      // Through the cavity the cut is the same, so the place of the cut itself tells: a point of it under the pointer.
      const onCut = (await surfaceAt(page, await clientOf(page, [-5, -live, 6])))!;
      expect(onCut.point[1]).toBeCloseTo(-live, 2);
      await page.mouse.up();
      await expect.poll(stored).toBeCloseTo(live, 6);
      // The exact area at the new place, once the arrow is let go: y = -offset lies inside the block's depth.
      const y = -live;
      const chord = (r: number) => 2 * Math.sqrt(Math.max(0, r * r - y * y));
      await expect.poll(async () => (await areaRows(page)).at(-1)!).toBeCloseTo(60 * 30 - 30 * chord(8) - (Math.abs(y) < 10 ? 144 : 0) + 40 * chord(8) + 400, 0);

      // One step back is the whole drag, and the section itself is still there.
      await page.keyboard.press("Control+z");
      await expect.poll(stored).toBe(0);
      await expect(field).toHaveValue("0");

      // Esc and the right button while the button is held.
      await idle(page);
      await pull(-40);
      await page.keyboard.press("Escape");
      await expect(field).toHaveValue("0");
      await page.mouse.up();
      expect(await stored()).toBe(0);
      await pull(30);
      await page.mouse.down({ button: "right" });
      await page.mouse.up({ button: "right" });
      await expect(field).toHaveValue("0");
      await page.mouse.up();
      await expect(field).toHaveValue("0");
      expect(await stored()).toBe(0);
      expect(await page.evaluate(() => JSON.stringify((window as unknown as Hooks).__halfcube.viewport.getView())), "the camera stood still").toBe(camera);
      // None of the two was a step: the drag that was undone before can still be done again.
      await page.keyboard.press("Control+y");
      await expect.poll(stored).toBeCloseTo(live, 6);

      // Typed into the field in the view: the picture follows, Enter stores, Esc goes back.
      await patch(page, { offset: 0 });
      await field.click();
      await field.fill("-7");
      expect(await stored()).toBe(0);
      await page.keyboard.press("Enter");
      await expect.poll(stored).toBe(-7);
      await expect(page.getByTestId("analysis-section-offset")).toHaveValue("-7");
      await field.click();
      await field.fill("3");
      await page.keyboard.press("Escape");
      await expect(field).toHaveValue("-7");
      expect(await stored()).toBe(-7);
    });

    test("one section is shown at a time, and each view can turn it off for itself", async ({ app }) => {
      const { page } = app;
      await addSection(page);
      await addSection(page);
      const visible = async () => (await sections(page)).map((s) => s.visible);
      expect(await visible()).toEqual([false, true]);
      const [one] = await sections(page);
      const ok = await page.evaluate(async (id) => (await (window as unknown as Hooks).__halfcube.model.commands.run("analysis.setVisible", { id, visible: true })).ok, one!.id);
      expect(ok).toBe(true);
      await expect.poll(visible).toEqual([true, false]);
      await page.keyboard.press("Control+z");
      await expect.poll(visible).toEqual([false, true]);

      // Four views: all are cut, the header of one turns it off there only, and the document knows nothing of it.
      const doc = JSON.stringify(await sections(page));
      await page.getByTestId("nav-views").click();
      await page.getByTestId("nav-layout-four").click();
      for (const slot of [0, 1, 2, 3]) await expect(page.getByTestId(`view-section-${slot}`)).toHaveAttribute("aria-pressed", "true");
      const cut = () => page.evaluate(() => [0, 1, 2, 3].map((s) => (window as unknown as Hooks).__halfcube.viewport.paneViewport(s)?.analysisInfo().section !== null));
      await expect.poll(cut).toEqual([true, true, true, true]);
      await expect(page.getByTestId("section-value")).toBeVisible();
      await page.getByTestId("view-section-1").click();
      await expect(page.getByTestId("view-section-1")).toHaveAttribute("aria-pressed", "false");
      await expect.poll(cut).toEqual([true, false, true, true]);
      await expect(page.getByTestId("section-value"), "no arrow in this view, so no value either").toHaveCount(0);
      const inPane = (slot: number) => page.evaluate((s) => (window as unknown as Hooks).__halfcube.viewport.paneViewport(s)!.worldToClient([-20, -20, 8]), slot);
      expect((await surfaceAt(page, (await inPane(1))!, 1))!.point[1], "the whole body in this view").toBeCloseTo(-20, 3);
      expect((await surfaceAt(page, (await inPane(2))!, 2))?.point[1] ?? 0, "the cut body in the others").toBeGreaterThan(-1e-3);
      expect(JSON.stringify(await sections(page))).toBe(doc);
      await page.getByTestId("view-section-1").click();
      await expect.poll(cut).toEqual([true, true, true, true]);
    });

    test("the plane can be a flat face clicked in the view, a construction plane or a plane of a coordinate system", async ({ app }) => {
      const { page } = app;
      const total = async () => (await areaRows(page)).at(-1)!;
      const hole = Math.PI * 64;
      await addSection(page);
      await page.getByTestId("analysis-pick-plane").click();
      const top = await clientOf(page, [42, 12, 20]);
      await page.mouse.move(top.x, top.y, { steps: 3 });
      await page.mouse.click(top.x, top.y);
      await expect.poll(async () => (await sections(page))[0]!.plane.kind).toBe("bodyFace");
      await patch(page, { offset: -5 });
      // z = 15: the block without hole and cavity, the pin, the second block.
      await expect.poll(total).toBeCloseTo(2400 - hole - 240 + hole + 800, 0);
      await page.mouse.move(2, 2);
      await bare(page);
      await idle(page);
      expect((await surfaceAt(page, await clientOf(page, [-5, 5, 15])))!.point[2]).toBeCloseTo(15, 2);

      // z = 5, below the cavity.
      await patch(page, { plane: { kind: "construction", step: "f6" }, offset: 0 });
      await expect.poll(total).toBeCloseTo(2400 - hole + hole + 800, 0);
      // x = 0: only the block is met.
      await patch(page, { plane: { kind: "coordinateSystem", step: "f7", part: "xy" }, offset: 0 });
      await expect.poll(() => areaRows(page)).toEqual([1200]);
      await bare(page);
      await idle(page);
      expect((await surfaceAt(page, await clientOf(page, [0, 5, 12])))!.point[0]).toBeCloseTo(0, 2);
    });

    test("the section is saved with the document and cuts the view again when it is opened", async ({ app, files }) => {
      const { page } = app;
      await addSection(page);
      await patch(page, { offset: -4, flip: false });
      const before = await sections(page);
      const target = files.path("section.hcube");
      await saveAs(page, files, target);
      await page.getByTestId("file-menu-button").click();
      await page.getByTestId("file-menu-new").click();
      await expect.poll(async () => (await sections(page)).length).toBe(0);
      await expect.poll(() => cutInfo(page)).toBeNull();
      await files.answerOpen(target);
      await page.keyboard.press("Control+o");
      await expect.poll(() => sections(page)).toEqual(before);
      await expect.poll(async () => (await cutInfo(page))?.triangles ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
      await bare(page);
      expect((await surfaceAt(page, await clientOf(page, [-20, -20, 8])))?.point[1] ?? 4).toBeGreaterThan(4 - 1e-3);
    });
  });
}

const BODIES = 8;
// How long the frames take while the plane is dragged through a large mesh. Numbers for the log, no limit: HALFCUBE_SECTION_TIMES=1 npm run test:e2e -- section.spec
for (const renderer of ["auto", "webgl2"] as const) {
  test(`frame times while the plane moves: ${label(renderer)}`, async ({ app }) => {
    test.skip(!process.env.HALFCUBE_SECTION_TIMES, "only when HALFCUBE_SECTION_TIMES is set");
    test.setTimeout(300_000);
    const { page } = app;
    const cdp = await page.context().newCDPSession(page);
    await openWithScene(app, cdp, toriScene(BODIES), BODIES, { renderer, set: { displayAccuracy: "veryFine" } });
    const triangles = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.getModelView().bodies.reduce((sum, b) => sum + b.mesh.indices.length / 3, 0));
    for (const plane of ["xz", "xy"] as const) {
      if (plane === "xz") await addSection(page);
      await patch(page, plane === "xz" ? { plane: { kind: "originPlane", plane }, offset: 20 } : { plane: { kind: "originPlane", plane }, offset: 4 });
      await idle(page);
      const grip = await page.evaluate(([kind, middle]) => {
        const { viewport: vp } = (window as unknown as Hooks).__halfcube;
        const n: V3 = kind === "xz" ? [0, -1, 0] : [0, 0, 1];
        const c: V3 = kind === "xz" ? [middle, -20, 0] : [middle, 0, 4];
        const from = vp.worldToClient(c)!, to = vp.worldToClient([c[0] + n[0], c[1] + n[1], c[2] + n[2]])!;
        const l = Math.hypot(to.x - from.x, to.y - from.y);
        const d = { x: (to.x - from.x) / l, y: (to.y - from.y) / l };
        const start = { x: from.x + d.x * 60, y: from.y + d.y * 60 };
        return { start, d };
      }, [plane, (BODIES - 1) * 30] as const);
      await page.mouse.move(grip.start.x, grip.start.y, { steps: 2 });
      await page.mouse.down();
      await page.evaluate(() => {
        const w = window as unknown as Hooks & { __long: number[]; __cuts: Set<string> };
        w.__halfcube.viewport.resetFrameStats();
        w.__long = [];
        w.__cuts = new Set();
        let last = performance.now();
        const tick = (now: number) => {
          w.__long.push(now - last);
          last = now;
          // What the view holds in this frame: a plane that does not really move gives one entry only.
          const p = document.querySelector<HTMLInputElement>('[data-testid="section-value"] input')?.value;
          w.__cuts.add(`${p} ${JSON.stringify(w.__halfcube.viewport.analysisInfo().section)}`);
          if (w.__long.length < 2000) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const reach = plane === "xz" ? 60 : 10;
      for (let i = 0; i <= 240; i++) {
        const s = Math.sin((i / 240) * Math.PI * 4) * reach;
        await page.mouse.move(grip.start.x + grip.d.x * s, grip.start.y + grip.d.y * s);
      }
      const stats = await page.evaluate(() => {
        const w = window as unknown as Hooks & { __long: number[]; __cuts: Set<string> };
        const t = w.__long.slice(1).sort((a, b) => a - b);
        return { cuts: w.__cuts.size, pieces: new Set([...w.__cuts].map((c) => c.slice(c.indexOf(" ")))).size, view: w.__halfcube.viewport.frameStats(), cut: w.__halfcube.viewport.analysisInfo().section, page: { frames: t.length, median: t[t.length >> 1], p95: t[Math.floor(t.length * 0.95)], max: t.at(-1) } };
      });
      await page.mouse.up();
      console.log(`[section] ${label(renderer)} ${plane}: ${triangles} triangles, ${stats.cuts} places of the plane with ${stats.pieces} different cuts, cut ${JSON.stringify(stats.cut)}, view ${JSON.stringify(stats.view)}, page ${JSON.stringify(stats.page)}`);
      expect(stats.cuts, "the plane moved").toBeGreaterThan(30);
      expect(stats.pieces, "the cut followed").toBeGreaterThan(10);
    }
    expect(app.errors).toEqual([]);
  });
}
