// In the real program (demo page ?demo=viewport): bodies that are drawn fainter for the moment (Viewport.setLiveFades). One that is gone looks and is picked as if
// it were not there, a share multiplies the opacity of the body, and all of it is back afterwards, in chunks too. Nothing is uploaded on the way. The cost of a
// frame in which many parts move and fade is reported, and asserted on a real graphics card. With WebGPU and with WebGL2.
import type { Page } from "@playwright/test";
import { graphicsForQuality } from "../../../app/src/viewport/graphics.ts";
import { expect, test } from "../support/fixtures.ts";
import { rasterOf, takeUploads, watchUploads, type Part } from "../support/placed-parts.ts";
import { decodePng, type Image } from "../support/png.ts";
import { backendOf, demo, idle, openDemo, setView } from "../support/viewport.ts";

const set = async (page: Page, parts: readonly Part[]): Promise<void> => {
  await demo<void>(page, "parts.set", [parts, "placed"]);
  await idle(page);
};
interface Faded {
  setLiveFades(fades: Map<string, number> | null): void;
}
const fade = async (page: Page, fades: Record<string, number> | null): Promise<void> => {
  await page.evaluate((f) => (window as unknown as { __viewportDemo: { viewport: Faded } }).__viewportDemo.viewport.setLiveFades(f && new Map(Object.entries(f))), fades);
  await idle(page);
};
const picture = async (page: Page): Promise<Image> => {
  await idle(page);
  await page.waitForFunction(() => {
    const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean } } }).__viewportDemo.restInfo();
    return !i.moving && !i.waiting;
  });
  return decodePng(Buffer.from((await demo<{ png: string }>(page, "canvasPng")).png, "base64"));
};
/** The number of pixels with a channel that differs by more than 12 levels. */
function strong(a: Image, b: Image): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(a.data[i + k]! - b.data[i + k]!) > 12)) n++;
  return n;
}

for (const renderer of ["auto", "webgl2"] as const) {
  const name = renderer === "auto" ? "WebGPU when available" : "WebGL2 forced";

  test(`faded bodies are drawn and picked by how much of them is there, and come back whole (${name})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await demo<void>(page, "viewport.setGridVisible", [false]);
    await demo<void>(page, "viewport.setOriginVisible", [false]);
    await demo<void>(page, "viewport.setSketches", [[]]);
    await demo<void>(page, "viewport.setPreview", [null]);
    await demo<void>(page, "viewport.setGraphics", [{ ...graphicsForQuality("standard"), resolutionScale: 1, restSamples: 16 }]);
    const parts = rasterOf(80, (i) => (i % 4 === 0 ? "drum" : `box${i % 5}`), 46);
    const seen = parts[12]!;
    const others = parts.filter((p) => p.id !== seen.id);
    // The size of the scene decides the shadow and what the view shows, so the part in question lies in the middle of the others.
    await set(page, parts);
    await setView(page, { target: [0, 60, 20], azimuth: 0.55, elevation: 0.6, distance: 900 });
    const info = () => demo<{ faces: number }>(page, "viewport.batchInfo");
    const limit = (i: Image): number => i.width * i.height * 0.00005;

    for (const chunks of [false, true]) {
      const where = chunks ? "in chunks" : "alone";
      await page.evaluate((n) => (window as unknown as { __viewportDemo: { viewport: { setBatchFrom(n: number): void } } }).__viewportDemo.viewport.setBatchFrom(n ?? Infinity), chunks ? 2 : null);
      await set(page, parts);
      if (chunks) expect((await info()).faces).toBe(80);
      const whole = await picture(page);
      const spot = await demo<{ x: number; y: number }>(page, "viewport.worldToClient", [seen.move]);
      const under = async (): Promise<string | null> => (await demo<{ ref: { bodyId?: string } } | null>(page, "viewport.pick", [spot.x, spot.y]))?.ref.bodyId ?? null;
      expect(await under()).toBe(seen.id);

      await fade(page, { [seen.id]: 0.5 });
      if (chunks) expect((await info()).faces, "a faded body is drawn on its own").toBe(79);
      const half = await picture(page);
      expect(strong(whole, half), `${where}: half there`).toBeGreaterThan(100);
      expect(await under()).toBe(seen.id);
      await watchUploads(page);
      // What the scene still had to prepare comes with the first step.
      await fade(page, { [seen.id]: 0.45 });
      await page.waitForTimeout(1000);
      await takeUploads(page);
      for (const f of [0.4, 0.3, 0.2, 0.1]) await fade(page, { [seen.id]: f });
      expect(await takeUploads(page), "vertex and index buffers written while a body fades").toEqual({ count: 0, bytes: 0 });

      await fade(page, { [seen.id]: 0 });
      const gone = await picture(page);
      expect(await under()).not.toBe(seen.id);
      await fade(page, null);
      expect(strong(whole, await picture(page)), `${where}: back as it was`).toBeLessThanOrEqual(limit(whole));
      if (chunks) expect((await info()).faces).toBe(80);
      await set(page, others);
      const without = await picture(page);
      const left = strong(gone, without);
      console.log(`[fades] ${await backendOf(page)} ${where}: gone against not there ${left} pixels, half against whole ${strong(whole, half)}`);
      expect(left, `${where}: gone is not there`).toBeLessThanOrEqual(limit(whole));
      // New bodies come whole.
      await set(page, parts);
      expect(strong(whole, await picture(page))).toBeLessThanOrEqual(limit(whole));

      // Without its lines a body that is half there is one of half the opacity, and its own opacity counts in.
      await demo<void>(page, "viewport.setDisplayStyle", ["shaded"]);
      await set(page, parts.map((p) => (p === seen ? { ...p, opacity: 0.8 } : p)));
      await fade(page, { [seen.id]: 0.5 });
      const both = await picture(page);
      await set(page, parts.map((p) => (p === seen ? { ...p, opacity: 0.4 } : p)));
      expect(strong(both, await picture(page)), `${where}: multiplied`).toBeLessThanOrEqual(limit(whole));
      await demo<void>(page, "viewport.setDisplayStyle", ["shadedEdges"]);
    }
    expect(app.errors, "no console errors").toEqual([]);
  });

  test(`a frame in which all parts move and some fade stays within its time (${name})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    const backend = await backendOf(page);
    for (const count of [60, 419]) {
      const parts = rasterOf(count, (i) => (i % 4 === 0 ? "drum" : `box${i % 5}`), 46);
      await set(page, parts);
      await setView(page, { target: [0, 60, 20], azimuth: 0.55, elevation: 0.6, distance: count > 100 ? 1800 : 900 });
      const cost = await page.evaluate(async (list) => {
        interface Moved extends Faded {
          setLivePlacements(places: Map<string, unknown> | null): void;
          getView(): unknown;
          perfFrames(path: unknown[]): Promise<{ cpuMs: number[]; wallMs: number[] }>;
        }
        const { viewport } = (window as unknown as { __viewportDemo: { viewport: Moved } }).__viewportDemo;
        const out: { handOver: number; cpu: number; frame: number }[] = [];
        for (let i = 0; i < 120; i++) {
          const a = i / 20;
          const places = new Map(list.map((p, k) => [p.id, { move: [p.move[0], p.move[1], p.move[2] + 10 * (1 + Math.sin(a + k))], turn: [0, 0, Math.sin(a / 2), Math.cos(a / 2)] }]));
          const fades = new Map(list.slice(0, 5).map((p) => [p.id, 0.1 + 0.8 * Math.abs(Math.sin(a))]));
          const t = performance.now();
          viewport.setLivePlacements(places);
          viewport.setLiveFades(fades);
          const handOver = performance.now() - t;
          const { cpuMs, wallMs } = await viewport.perfFrames([viewport.getView()]);
          out.push({ handOver, cpu: cpuMs[0]!, frame: wallMs[0]! });
        }
        viewport.setLivePlacements(null);
        viewport.setLiveFades(null);
        // The first frames prepare the programs of the graphics card.
        return out.slice(20);
      }, parts);
      const sums = cost.map((c) => c.handOver + c.frame);
      const mean = (n: number[]): number => n.reduce((x, y) => x + y, 0) / n.length;
      console.log(`[fades] ${backend} ${count} parts moving, 5 fading: hand over ${mean(cost.map((c) => c.handOver)).toFixed(2)} ms, drawing ${mean(cost.map((c) => c.cpu)).toFixed(2)} ms, until the card is done ${mean(sums).toFixed(2)} ms, slowest ${Math.max(...sums).toFixed(2)} ms`);
      // A software renderer says nothing about a graphics card.
      if (!/swiftshader|llvmpipe|basic render/i.test(backend)) expect(mean(sums), `${count} parts`).toBeLessThan(33);
    }
    expect(app.errors, "no console errors").toEqual([]);
  });
}
