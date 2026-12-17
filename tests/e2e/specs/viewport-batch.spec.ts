// In the real program (demo page ?demo=viewport): the bodies of a large model are drawn in chunks (app/src/viewport/three-batch.ts). The picture has to be the one the
// same bodies give one by one, whatever the display style, the colours, the transparency or the section, and pointing has to find the same bodies. The comparison
// switches the chunks off and on again (setBatchFrom) over the same scene. With WebGPU and with WebGL2.
import { graphicsForQuality } from "../../../app/src/viewport/graphics.ts";
import { expect, test } from "../support/fixtures.ts";
import { decodePng, differenceOf, type Image } from "../support/png.ts";
import { backendOf, demo, idle, openDemo } from "../support/viewport.ts";
import type { Page } from "@playwright/test";

type Info = { chunks: number; bodies: number; faces: number; edges: number; outlines: number };
interface Batching { batchInfo(): Info; setBatchFrom(bodies: number): void }

const info = (page: Page): Promise<Info> => demo<Info>(page, "viewport.batchInfo");
const batching = async (page: Page, on: boolean): Promise<Info> => {
  await page.evaluate((from) => (window as unknown as { __viewportDemo: { viewport: Batching } }).__viewportDemo.viewport.setBatchFrom(from ?? Infinity), on ? 64 : null);
  await idle(page);
  return info(page);
};
const picture = async (page: Page): Promise<Image> => {
  await idle(page);
  await page.waitForFunction(() => {
    const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean } } }).__viewportDemo.restInfo();
    return !i.moving && !i.waiting;
  });
  return decodePng(Buffer.from((await demo<{ png: string }>(page, "canvasPng")).png, "base64"));
};

/** 96 bodies, every second one round, in colours of their own; every eighth one far out, where it has an anchor of its own. */
async function fill(page: Page): Promise<void> {
  await page.evaluate(() => {
    const d = (window as unknown as { __viewportDemo: { scene: { bodies: { id: string; positions: Float32Array; edges?: { positions: Float32Array } }[] }; viewport: Record<string, (...a: unknown[]) => void> } }).__viewportDemo;
    const [box, drum] = d.scene.bodies;
    const colours = ["#c0392b", "#2255aa", "#e8e8e4", "#1b1d21", "#4a9f5a"];
    const moved = (p: Float32Array, by: number[]) => p.map((v, i) => v + by[i % 3]!);
    const looks = new Map<string, unknown>();
    const bodies = Array.from({ length: 96 }, (_, i) => {
      const from = i % 2 === 0 ? box! : drum!;
      const by = [(i % 12) * 110 - 600 - (i % 2) * 75 + (i % 8 === 7 ? 1500 : 0), Math.floor(i / 12) * 80 - 280, (i % 3) * 15];
      const look = { color: colours[i % 5]!, metalness: i % 7 === 0 ? 1 : 0, roughness: 0.1 + 0.1 * (i % 8) };
      // Some have a face that looks different.
      looks.set(`b${i}`, { body: look, faces: new Map(i % 6 === 0 ? [[1, { ...look, color: "#f0c020" }]] : []) });
      return { ...from, id: `b${i}`, positions: moved(from.positions, by), ...(from.edges ? { edges: { ...from.edges, positions: moved(from.edges.positions, by) } } : {}) };
    });
    d.viewport.setGridVisible!(false);
    d.viewport.setOriginVisible!(false);
    d.viewport.setSketches!([]);
    d.viewport.setPreview!(null);
    d.viewport.setBodies!(bodies);
    d.viewport.setBodyLooks!(looks);
    d.viewport.setView!({ target: [60, 20, 10], azimuth: 0.5, elevation: 0.6, distance: 1900, projection: "perspective" }, false);
  });
  await idle(page);
}

for (const renderer of ["auto", "webgl2"] as const) {
  test(`a model with many bodies looks the same in chunks as body by body, and pointing finds the same (${renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"})`, async ({ app }) => {
    test.setTimeout(600_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    const backend = await backendOf(page);
    await fill(page);
    const same = async (what: string): Promise<Info> => {
      const joined = await batching(page, true), chunked = await picture(page);
      const alone = await batching(page, false), single = await picture(page);
      expect(alone.chunks, `${what}: the comparison is body by body`).toBe(0);
      const d = differenceOf(chunked, single);
      const strong = countOver(chunked, single, 8);
      console.log(`[batch] ${backend} ${what}: ${JSON.stringify(joined)}, ${JSON.stringify(d)}, pixels off by more than 8 levels: ${strong}`);
      // Where lines cross, their soft rims are laid over each other in another order: single pixels differ by a few levels.
      expect(strong, `${what}: the picture is the same`).toBeLessThanOrEqual(chunked.width * chunked.height * 0.00005);
      await batching(page, true);
      return joined;
    };
    for (const quality of ["standard", "maximum"] as const) {
      await demo<void>(page, "viewport.setGraphics", [{ ...graphicsForQuality(quality), resolutionScale: 1, restSamples: 16 }]);
      for (const mode of ["light", "dark"] as const) {
        await demo<void>(page, "setTheme", ["praezision", mode]);
        for (const style of ["shadedEdges", "shaded"] as const) {
          await demo<void>(page, "viewport.setDisplayStyle", [style]);
          const n = await same(`${quality} ${mode} ${style}`);
          expect(n.chunks, "few chunks").toBeLessThan(20);
          expect(n.faces, "nearly every body is in a chunk").toBeGreaterThan(80);
          expect(n.edges).toBe(96);
        }
      }
    }
    await demo<void>(page, "setTheme", ["praezision", "light"]);
    for (const style of ["shadedHidden", "wireframe", "wireframeHidden", "wireframeVisible"] as const) {
      await demo<void>(page, "viewport.setDisplayStyle", [style]);
      await same(style);
    }
    await demo<void>(page, "viewport.setDisplayStyle", ["shadedEdges"]);
    await demo<void>(page, "viewport.setSeeThrough", [true]);
    await same("seen through, with faces in a colour of their own");
    await demo<void>(page, "viewport.setSeeThrough", [false]);

    // A section through a third of the bodies: the cut ones share chunks of their own under its clipping plane.
    const cutBodies = Array.from({ length: 32 }, (_, i) => `b${i + 36}`);
    const section = (on: boolean) => demo<void>(page, "viewport.setAnalysis", [on ? { surfaces: [], combs: [], sections: [{ key: "s", bodies: cutBodies, point: [60, 0, 12], normal: [0, 0, 1], showCap: true }] } : null]);
    await section(true);
    expect((await same("a section")).faces, "cut bodies are in chunks too").toBeGreaterThan(80);
    await demo<void>(page, "viewport.setSeeThrough", [true]);
    await same("a section, seen through");
    await demo<void>(page, "viewport.setSeeThrough", [false]);
    await section(false);
    await same("the section is gone");

    // Pointing: the same body under every point of a raster.
    const picks = () => page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { canvas: HTMLCanvasElement; pick(x: number, y: number): { ref: unknown } | null } } }).__viewportDemo.viewport;
      const r = v.canvas.getBoundingClientRect(), out: string[] = [];
      for (let i = 1; i < 30; i++) for (let k = 1; k < 20; k++) out.push(JSON.stringify(v.pick(r.left + (r.width * i) / 30, r.top + (r.height * k) / 20)?.ref ?? null));
      return out;
    });
    const inChunks = await picks();
    expect(inChunks.filter((p) => p !== "null").length, "the raster meets bodies").toBeGreaterThan(50);
    await batching(page, false);
    expect(await picks()).toEqual(inChunks);
    await batching(page, true);

    // A change is drawn at once and takes only the bodies it concerns out of the chunks.
    const before = await info(page);
    await page.evaluate(() => (window as unknown as { __viewportDemo: { viewport: { setBodyOpacity(id: string, v: number): void } } }).__viewportDemo.viewport.setBodyOpacity("b40", 0.4));
    await same("one body translucent");
    expect((await info(page)).faces).toBe(before.faces - 1);
    await page.evaluate(() => (window as unknown as { __viewportDemo: { viewport: { setBodyOpacity(id: string, v: number): void } } }).__viewportDemo.viewport.setBodyOpacity("b40", 1));
    await idle(page);
    expect((await info(page)).faces, "solid again, it joins again").toBe(before.faces);
    await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setBodyLooks(m: Map<string, unknown>): void } } }).__viewportDemo.viewport;
      v.setBodyLooks(new Map(Array.from({ length: 96 }, (_, i) => [`b${i}`, { body: { color: i % 2 ? "#109050" : "#d08010", metalness: 0, roughness: 0.4 }, faces: new Map() }])));
    });
    const recoloured = await same("every body in a new colour");
    expect(recoloured.faces, "bodies without a face of another kind are all in chunks").toBe(96);
    await demo<void>(page, "viewport.setSeeThrough", [true]);
    await same("seen through");
    await demo<void>(page, "viewport.setSeeThrough", [false]);
    await same("solid again");
  });
}

test("what chunks draw for the bodies takes no memory of its own on the graphics card, and what the see-through look needs is freed again", async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await openDemo(app, { panel: false, planes: false });
  const buffers = async (): Promise<{ count: number; bytes: number }> => {
    const s = await demo<{ buffers: number; bufferBytes: number }>(page, "viewport.resourceStats");
    return { count: s.buffers, bytes: s.bufferBytes };
  };
  await fill(page);
  // As above: without the samples of the resting picture the soft rims where lines cross differ between chunks and single bodies, also in the solid look.
  await demo<void>(page, "viewport.setGraphics", [{ ...graphicsForQuality("standard"), resolutionScale: 1, restSamples: 16 }]);
  await demo<void>(page, "viewport.setDisplayStyle", ["shadedEdges"]);
  await idle(page);
  const { chunks } = await info(page);
  // Many bodies that come at once are merged before they are first drawn.
  const atOnce = await buffers();
  expect(atOnce.count, "buffers for the chunks, not for every body").toBeLessThan(96);
  const before = await picture(page);
  await demo<void>(page, "viewport.setSeeThrough", [true]);
  const seen = await picture(page);
  const during = await buffers();
  expect(during.count, "the see-through look draws from the chunks").toBeLessThan(130);
  await demo<void>(page, "viewport.setSeeThrough", [false]);
  expect(countOver(before, await picture(page), 8), "the picture is back").toBeLessThanOrEqual(20);
  const bytes = async (): Promise<number> => (await buffers()).bytes;
  await expect.poll(bytes, { message: "what it needed is freed after a while", timeout: 20_000, intervals: [500] }).toBeLessThanOrEqual(atOnce.bytes * 1.02);
  expect(countOver(before, await picture(page), 8), "freeing it changes nothing").toBeLessThanOrEqual(20);
  await demo<void>(page, "viewport.setSeeThrough", [true]);
  const limit = seen.width * seen.height * 0.00005;
  expect(countOver(seen, await picture(page), 8), "the look is the same the second time").toBeLessThanOrEqual(limit);
  await batching(page, false);
  expect(countOver(seen, await picture(page), 8), "and body by body").toBeLessThanOrEqual(limit);
  const alone = await buffers();
  console.log(`[batch] buffers on the card for 96 bodies in ${chunks} chunks: ${JSON.stringify({ atOnce, during, alone })}`);
  expect(alone.count, "body by body every body has buffers of its own").toBeGreaterThan(300);
});

/** The number of pixels with a channel that differs by more than `levels`. */
function countOver(a: Image, b: Image, levels: number): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.max(Math.abs(a.data[i]! - b.data[i]!), Math.abs(a.data[i + 1]! - b.data[i + 1]!), Math.abs(a.data[i + 2]! - b.data[i + 2]!)) > levels) n++;
  return n;
}
