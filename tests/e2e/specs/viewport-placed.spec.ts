// In the real program (demo page ?demo=viewport): a part at several places is drawn from one mesh with a placement each (app/src/viewport/placed-frame.ts,
// three-mesh-share.ts). The measure is the same scene with every point moved by the processor beforehand: the picture has to be the same in every display style,
// with a section and in chunks, pointing and frames have to find the same, also far from the origin and in whatever order the parts are. While a part
// is moved, nothing of its mesh may go to the graphics card again. With WebGPU and with WebGL2.
import type { Page } from "@playwright/test";
import { graphicsForQuality } from "../../../app/src/viewport/graphics.ts";
import { expect, test } from "../support/fixtures.ts";
import { rasterOf, takeUploads, turnOf, watchUploads, type Part } from "../support/placed-parts.ts";
import { decodePng, differenceOf, type Image } from "../support/png.ts";
import { backendOf, demo, idle, openDemo, setView } from "../support/viewport.ts";

type Way = "placed" | "baked";
type V3 = [number, number, number];

const set = async (page: Page, parts: readonly Part[], way: Way): Promise<void> => {
  await demo<void>(page, "parts.set", [parts, way]);
  await idle(page);
};
const live = async (page: Page, places: readonly Pick<Part, "id" | "move" | "turn">[] | null): Promise<void> => {
  await demo<void>(page, "parts.live", [places]);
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
const batchFrom = async (page: Page, bodies: number | null): Promise<void> => {
  await page.evaluate((n) => (window as unknown as { __viewportDemo: { viewport: { setBatchFrom(n: number): void } } }).__viewportDemo.viewport.setBatchFrom(n ?? Infinity), bodies);
  await idle(page);
};

/** The number of pixels with a channel that differs by more than `levels`. */
function countOver(a: Image, b: Image, levels: number): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.max(Math.abs(a.data[i]! - b.data[i]!), Math.abs(a.data[i + 1]! - b.data[i + 1]!), Math.abs(a.data[i + 2]! - b.data[i + 2]!)) > levels) n++;
  return n;
}

/** The pick under every point of a raster, with the point it names. */
const picks = (page: Page): Promise<{ ref: string; point: V3 | null }[]> =>
  page.evaluate(() => {
    const v = (window as unknown as { __viewportDemo: { viewport: { canvas: HTMLCanvasElement; pick(x: number, y: number): { ref: unknown; point: [number, number, number] } | null } } }).__viewportDemo.viewport;
    const r = v.canvas.getBoundingClientRect(), out: { ref: string; point: [number, number, number] | null }[] = [];
    for (let i = 1; i < 40; i++) for (let k = 1; k < 26; k++) {
      const hit = v.pick(r.left + (r.width * i) / 40, r.top + (r.height * k) / 26);
      out.push({ ref: JSON.stringify(hit?.ref ?? null), point: hit ? [...hit.point] : null });
    }
    return out;
  });
const region = (page: Page, mode: "inside" | "touching"): Promise<string[]> =>
  page.evaluate((m) => {
    const v = (window as unknown as { __viewportDemo: { viewport: { canvas: HTMLCanvasElement; selectRegion(r: unknown): unknown[] } } }).__viewportDemo.viewport;
    const r = v.canvas.getBoundingClientRect();
    return v.selectRegion({ kind: "rect", minX: r.width * 0.2, minY: r.height * 0.2, maxX: r.width * 0.75, maxY: r.height * 0.8, mode: m }).map((x) => JSON.stringify(x)).sort();
  }, mode);

async function quiet(page: Page): Promise<void> {
  await demo<void>(page, "viewport.setGridVisible", [false]);
  await demo<void>(page, "viewport.setOriginVisible", [false]);
  await demo<void>(page, "viewport.setSketches", [[]]);
  await demo<void>(page, "viewport.setPreview", [null]);
  await demo<void>(page, "viewport.setGraphics", [{ ...graphicsForQuality("standard"), resolutionScale: 1, restSamples: 16 }]);
}

const shapes = ["box", "drum", "ring", "screw"];
const scene = (at: V3 = [0, 0, 0]): Part[] =>
  rasterOf(14, (i) => shapes[i % 4]!).map((p, i) => ({ ...p, move: p.move.map((v, k) => v + at[k]!) as V3, ...(i === 5 ? { opacity: 0.5 } : {}) }));
/** The normal of the section, a unit vector. */
const TILT: V3 = [0.36, 0.48, 0.8];
const viewAt = (at: V3) => ({ target: at, azimuth: 0.55, elevation: 0.5, distance: 560 });

for (const renderer of ["auto", "webgl2"] as const) {
  const name = renderer === "auto" ? "WebGPU when available" : "WebGL2 forced";

  test(`placed parts look the same and are picked the same as parts with moved points (${name})`, async ({ app }) => {
    test.setTimeout(600_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    const backend = await backendOf(page);
    if (renderer === "webgl2") expect(backend).toContain("WebGL2");
    await quiet(page);

    let cutNear: Image | null = null;
    for (const [where, at] of [["near the origin", [0, 0, 0]], ["400 m out", [400_000, -300_000, 0]]] as [string, V3][]) {
      const parts = scene(at);
      await set(page, parts, "placed");
      await setView(page, viewAt(at));
      const compare = async (what: string, limit = 0.0001): Promise<void> => {
        await set(page, parts, "placed");
        const placed = await picture(page);
        await set(page, parts, "baked");
        const baked = await picture(page);
        const strong = countOver(placed, baked, 12);
        console.log(`[placed] ${backend} ${where}, ${what}: ${JSON.stringify(differenceOf(placed, baked))}, pixels off by more than 12 levels: ${strong}`);
        if (strong > placed.width * placed.height * limit) await test.info().attach(`${where}-${what}`, { body: Buffer.from(JSON.stringify({ strong })), contentType: "application/json" });
        expect.soft(strong, `${where}, ${what}`).toBeLessThanOrEqual(placed.width * placed.height * limit);
      };
      for (const style of ["shadedEdges", "shadedHidden", "wireframe", "wireframeHidden", "wireframeVisible"] as const) {
        await demo<void>(page, "viewport.setDisplayStyle", [style]);
        await compare(style);
      }
      await demo<void>(page, "viewport.setDisplayStyle", ["shadedEdges"]);
      await batchFrom(page, 2);
      await compare("in chunks");
      await demo<void>(page, "viewport.setSeeThrough", [true]);
      await compare("in chunks, seen through");
      await demo<void>(page, "viewport.setSeeThrough", [false]);
      await batchFrom(page, null);
      await demo<void>(page, "viewport.setSelection", [[{ kind: "body", bodyId: "p3" }, { kind: "face", bodyId: "p4", faceId: 1 }, { kind: "edge", bodyId: "p8", edgeId: 4 }]]);
      await compare("with marks");
      await demo<void>(page, "viewport.setSelection", [[]]);
      const section = (on: boolean, showCap = true) =>
        demo<void>(page, "viewport.setAnalysis", [on ? { surfaces: [], combs: [], sections: [{ key: "s", bodies: parts.map((p) => p.id), point: [at[0], at[1], at[2] + 30], normal: TILT, showCap }] } : null]);
      await section(true);
      // Far out, the section keeps a wider distance from its plane, as wide as the digits of a mesh there (section-clip.ts, cutTolerance): where the plane only
      // grazes a part, a few pixels differ, both from the moved points and from the same scene at the origin. The second comparison leaves the closed cuts
      // out, because their hatching starts at the origin of the document.
      await compare("a section", at[0] === 0 ? 0.0001 : 0.0002);
      await section(true, false);
      await set(page, parts, "placed");
      const cutHere = await picture(page);
      await section(true);
      if (cutNear === null) cutNear = cutHere;
      else {
        const strong = countOver(cutNear, cutHere, 12);
        console.log(`[placed] ${backend} the section ${where} against the one near the origin: pixels off by more than 12 levels: ${strong}`);
        expect(strong).toBeLessThanOrEqual(cutHere.width * cutHere.height * 0.0002);
      }
      const cut: { ref: string; point: V3 | null }[][] = [];
      for (const way of ["placed", "baked"] as const) {
        await set(page, parts, way);
        cut.push(await picks(page));
      }
      expect(cut[0]!.map((p) => p.ref), "pointing at cut parts").toEqual(cut[1]!.map((p) => p.ref));
      await section(false);

      const found: { picks: { ref: string; point: V3 | null }[]; inside: string[]; touching: string[]; box: { min: V3; max: V3 } }[] = [];
      for (const [way, list] of [["placed", parts], ["baked", parts], ["placed", [...parts].reverse()]] as [Way, Part[]][]) {
        await set(page, list, way);
        found.push({ picks: await picks(page), inside: await region(page, "inside"), touching: await region(page, "touching"), box: await demo(page, "viewport.contentBounds") });
      }
      const [placed, baked, reversed] = found as [(typeof found)[0], (typeof found)[0], (typeof found)[0]];
      expect(placed.picks.filter((p) => p.point !== null).length, "the raster meets parts").toBeGreaterThan(60);
      for (const other of [baked, reversed]) {
        expect(placed.picks.map((p) => p.ref)).toEqual(other.picks.map((p) => p.ref));
        placed.picks.forEach((p, i) => p.point?.forEach((v, k) => expect(Math.abs(v - other.picks[i]!.point![k]!)).toBeLessThan(at[0] === 0 ? 0.01 : 0.1)));
        expect(placed.inside).toEqual(other.inside);
        expect(placed.touching).toEqual(other.touching);
        for (const end of ["min", "max"] as const) placed.box[end].forEach((v, k) => expect(Math.abs(v - other.box[end][k]!)).toBeLessThan(at[0] === 0 ? 1e-3 : 0.1));
      }
      expect(placed.inside.length).toBeGreaterThan(3);
      expect(placed.touching.length).toBeGreaterThan(placed.inside.length);
    }
    expect(app.errors, "no console errors").toEqual([]);
  });

  test(`a part that is moved uploads nothing, leaves its chunk and joins again (${name})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await quiet(page);
    const parts = rasterOf(80, (i) => (i % 4 === 0 ? "screw" : `box${i % 5}`), 46);
    await set(page, parts, "placed");
    await setView(page, { target: [0, 60, 20], azimuth: 0.55, elevation: 0.6, distance: 900 });
    await batchFrom(page, 2);
    const info = () => demo<{ chunks: number; faces: number }>(page, "viewport.batchInfo");
    expect((await info()).faces).toBe(80);
    const before = await picture(page);
    const moved = (id: string, k: number) => {
      const p = parts.find((x) => x.id === id)!;
      return { id, move: [p.move[0] + 6 * k, p.move[1] + 3 * k, p.move[2] + 4 * k] as V3, turn: turnOf([1, 2, 3], 0.2 * k) };
    };

    await watchUploads(page);
    await live(page, [moved("p12", 1)]);
    expect((await info()).faces, "the moved part is drawn on its own").toBe(79);
    const start = await takeUploads(page);
    for (let k = 2; k <= 12; k++) await live(page, [moved("p12", k)]);
    const during = await takeUploads(page);
    console.log(`[placed] ${await backendOf(page)} uploads when the move begins ${JSON.stringify(start)}, during 11 more steps ${JSON.stringify(during)}`);
    expect(during, "vertex and index buffers written while the part moves").toEqual({ count: 0, bytes: 0 });

    // The picture of the move is that of a document with the part there.
    const there = await picture(page);
    expect(countOver(before, there, 12), "it did move").toBeGreaterThan(200);
    const hit = await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [moved("p12", 12).move]);
    expect(hit).not.toBeNull();
    await live(page, null);
    expect((await info()).faces, "at rest it joins again").toBe(80);
    const limit = before.width * before.height * 0.00005;
    expect(countOver(before, await picture(page), 12), "back where it was").toBeLessThanOrEqual(limit);
    const placedThere = parts.map((p) => (p.id === "p12" ? { ...p, ...moved("p12", 12) } : p));
    await set(page, placedThere, "placed");
    expect(countOver(there, await picture(page), 12), "the same as placed there").toBeLessThanOrEqual(limit);
    expect((await info()).faces).toBe(80);

    // Marks, a section with its closed cuts and the outline go along as well.
    await set(page, parts, "placed");
    await demo<void>(page, "viewport.setSelection", [[{ kind: "body", bodyId: "p12" }, { kind: "face", bodyId: "p13", faceId: 1 }]]);
    await demo<void>(page, "viewport.setAnalysis", [{ surfaces: [], combs: [], sections: [{ key: "s", bodies: ["p12", "p13", "p14"], point: moved("p12", 6).move, normal: TILT, showCap: true }] }]);
    await live(page, [moved("p12", 3)]);
    await live(page, [moved("p12", 6), moved("p13", 2)]);
    const cutLive = await picture(page);
    await live(page, null);
    await set(page, parts.map((p) => (p.id === "p12" ? { ...p, ...moved("p12", 6) } : p.id === "p13" ? { ...p, ...moved("p13", 2) } : p)), "placed");
    expect(countOver(cutLive, await picture(page), 12), "marks and section as if placed there").toBeLessThanOrEqual(limit);
    expect(app.errors, "no console errors").toEqual([]);
  });

  test(`parts of one mesh take its memory once, and all of it is freed (${name})`, async ({ app }) => {
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await quiet(page);
    await setView(page, viewAt([0, 0, 0]));
    await batchFrom(page, null);
    const bytes = async (): Promise<number> => (await demo<{ bufferBytes: number }>(page, "viewport.resourceStats")).bufferBytes;
    await set(page, [], "placed");
    await picture(page);
    const empty = await bytes();
    const parts = rasterOf(20, () => "screw", 46);
    const used: Record<string, number> = {};
    for (const [what, list, way] of [["one", parts.slice(0, 1), "placed"], ["placed", parts, "placed"], ["baked", parts, "baked"]] as [string, Part[], Way][]) {
      await set(page, list, way);
      await picture(page);
      used[what] = (await bytes()) - empty;
    }
    console.log(`[placed] ${await backendOf(page)} bytes on the card for 20 screws: ${JSON.stringify(used)}`);
    expect(used.placed!).toBeLessThan(used.one! * 1.6);
    expect(used.baked!).toBeGreaterThan(used.placed! * 8);
    // Parts go one by one: what the others still draw stays.
    await set(page, parts, "placed");
    const all = await picture(page);
    await set(page, parts.slice(0, 19), "placed");
    await set(page, parts, "placed");
    expect(countOver(all, await picture(page), 12)).toBeLessThanOrEqual(all.width * all.height * 0.00005);
    await set(page, [], "placed");
    await picture(page);
    expect((await bytes()) - empty, "nothing is left behind").toBeLessThan(used.one! * 0.1);
  });
}
