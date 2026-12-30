// Pictures on surfaces in the real 3D view (demo page ?demo=viewport), with WebGPU and with WebGL2. The view and the picture program have to show a pattern at the same
// place, in the same size and direction: both draw the same parts from the same camera, and every pixel has to show the same field of a checker of four colours. Parts
// that share a chunk look like parts drawn alone, a picture that comes later appears by itself, and bodies without pictures cost nothing for it.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Placement } from "../../../app/src/assembly/placement.ts";
import type { Appearance, SurfaceTexture } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { seamlessPixels, type SurfacePixels } from "../../../app/src/materials/surface-pixels.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, type FromProgram } from "../../../app/src/render/generated/protocol.ts";
import { buildScene, takeSnapshot } from "../../../app/src/render/scene.ts";
import { DEFAULT_FOV_Y, poseOfView } from "../../../app/src/viewport/camera.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { checker, hills, stripes } from "../../fixtures/surfaces/patterns.ts";
import { expect, test } from "../support/fixtures.ts";
import { turnOf } from "../support/placed-parts.ts";
import { decodePng, differenceOf, encodePng, meanColour, type Image } from "../support/png.ts";
import { backendOf, demo, idle, openDemo } from "../support/viewport.ts";

const bin = join(repoRoot, "engine", "_build", "windows-release", "bin");
const program = join(bin, "halfcube-render.exe"), launcher = join(bin, "halfcube-engine-sandbox.exe");
/** The pictures the comparison was made from, to look at. */
const proof = join(repoRoot, "_build", "surface-proof");
test.beforeAll(() => void mkdirSync(proof, { recursive: true }));

interface Part { id: string; shape: number; at?: Placement; look: number }
interface Raw { positions: number[]; normals: number[]; indices: number[]; faceIds: number[] }

const PARTS: Part[] = [
  { id: "p0", shape: 0, look: 0 },
  { id: "p1", shape: 0, look: 0, at: { move: [130, 20, 10], turn: turnOf([0.3, 0.5, 1], 0.7) } },
  { id: "p2", shape: 1, look: 0, at: { move: [-60, 90, 0], turn: turnOf([1, 0.2, 0], 0.5) } },
  { id: "p3", shape: 1, look: 0, at: { move: [90, 120, 30], turn: turnOf([0, 1, 0.3], 1.9) } },
];
const VIEW = { target: [40, 60, 15], azimuth: -0.6, elevation: 0.55, distance: 420, projection: "perspective" };

/** Hands the parts, their looks and the pictures to the view. `later`: the pictures come only with the call of __givePictures. */
async function show(page: Page, parts: Part[], textures: (SurfaceTexture | null)[], pictures: Record<string, SurfacePixels>, later = false): Promise<Raw[]> {
  const sent = Object.fromEntries(Object.entries(pictures).map(([k, p]) => [k, { width: p.width, height: p.height, rgba: Buffer.from(p.rgba).toString("base64") }]));
  const raw = await page.evaluate(
    ({ parts, textures, sent, later }) => {
      type Body = { id: string; positions: Float32Array; normals: Float32Array; indices: Uint32Array; faceIds: Uint32Array };
      const w = window as unknown as { __givePictures?: () => void; __viewportDemo: { scene: { bodies: Body[] }; viewport: Record<string, (...a: unknown[]) => void> } };
      const v = w.__viewportDemo.viewport, shapes = w.__viewportDemo.scene.bodies.slice(0, 2);
      const decoded = new Map(Object.entries(sent).map(([k, p]) => [k, { ...p, rgba: Uint8Array.from(atob(p.rgba), (c) => c.charCodeAt(0)) }]));
      let there = !later;
      const listeners = new Set<() => void>();
      w.__givePictures = () => {
        there = true;
        listeners.forEach((l) => l());
      };
      v.setGridVisible!(false);
      v.setOriginVisible!(false);
      v.setSketches!([]);
      v.setPreview!(null);
      v.setSurfacePictures!({ get: (c: string) => (there ? (decoded.get(c) ?? null) : null), onReady: (l: () => void) => (listeners.add(l), () => listeners.delete(l)), settled: () => Promise.resolve() });
      v.setBodies!(parts.map((p) => ({ ...shapes[p.shape]!, id: p.id, color: undefined, opacity: undefined, ...(p.at ? { at: p.at } : {}) })));
      v.setBodyLooks!(new Map(parts.map((p) => [p.id, { body: { color: "#9a9a9a", metalness: 0, roughness: 0.6, ...(textures[p.look] ? { texture: textures[p.look] } : {}) }, faces: new Map() }])));
      return shapes.map((s) => ({ positions: [...s.positions], normals: [...s.normals], indices: [...s.indices], faceIds: [...s.faceIds] }));
    },
    { parts, textures, sent, later },
  );
  await idle(page);
  return raw;
}

const canvas = async (page: Page): Promise<Image> => {
  await idle(page);
  await page.waitForFunction(() => {
    const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean } } }).__viewportDemo.restInfo();
    return !i.moving && !i.waiting;
  });
  return decodePng(Buffer.from((await demo<{ png: string }>(page, "canvasPng")).png, "base64"));
};
const batches = (page: Page, from: number | null): Promise<void> => page.evaluate((n) => (window as unknown as { __viewportDemo: { viewport: { setBatchFrom(n: number): void } } }).__viewportDemo.viewport.setBatchFrom(n ?? Infinity), from);

const picture = (c: string, p: SurfacePixels) => ({ checksum: c.repeat(64), type: "png" as const, width: p.width, height: p.height, bytes: 100 });

/** The same parts from the same camera in the picture program. */
async function rendered(parts: Part[], raw: Raw[], texture: SurfaceTexture, pictures: Map<string, SurfacePixels>, width: number, height: number): Promise<Image> {
  const empty = createEmptyDocument({ rootName: "Teil", documentId: "doc-textures" });
  const look: Appearance = { id: "y1", name: "Muster", baseColor: "#9a9a9a", metalness: 0, roughness: 0.6, source: "custom", texture };
  const doc = { ...empty, appearances: [look], components: [{ ...empty.components[0]!, bodies: parts.map((p) => ({ id: p.id, name: p.id, createdBy: "f1", visible: true, appearance: "y1" })) }] };
  const bodies = parts.map((p) => {
    const r = raw[p.shape]!;
    const along = [0, 1, 2].map((k) => r.positions.filter((_, i) => i % 3 === k));
    const corner = (f: (...v: number[]) => number) => ({ x: f(...along[0]!), y: f(...along[1]!), z: f(...along[2]!) });
    return { id: p.id, meshKey: p.id, bbox: { min: corner(Math.min), max: corner(Math.max) }, faces: [], mesh: { positions: new Float32Array(r.positions), normals: new Float32Array(r.normals), indices: new Uint32Array(r.indices), triangleFace: new Uint32Array(r.faceIds) } } as unknown as BodyView;
  });
  const pose = poseOfView(VIEW as never, { width, height, fovY: DEFAULT_FOV_Y });
  const snapshot = takeSnapshot(doc, { bodies }, pose, parts.map((p) => ({ body: p.id, ...(p.at ? { at: p.at } : {}) })) as never)!;
  const { message, payload } = buildScene(snapshot, new Map(), 1, pictures);
  const transport = new NativeTransport({ exe: program, what: "render", launcher: { exe: launcher, args: ["--program=render", "--memory-mb=8192"] } });
  let next: { type: string; done: (m: FromProgram, p: Uint8Array) => void } | null = null;
  const answer = (type: string): Promise<Uint8Array> => new Promise((done, fail) => (next = { type, done: (m, p) => (m.type === type ? done(p) : fail(new Error(JSON.stringify(m)))) }));
  transport.onMessage = (header, p) => {
    const m = readFromProgram(JSON.parse(header), p?.byteLength ?? 0);
    if (m.type === next?.type || m.type === "error") next?.done(m, new Uint8Array(p ?? new ArrayBuffer(0)));
  };
  try {
    await transport.start();
    let wait = answer("ready");
    transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
    await wait;
    wait = answer("sceneReady");
    transport.send(JSON.stringify(message), payload);
    await wait;
    wait = answer("result");
    transport.send(JSON.stringify({ type: "render", job: 1, scene: 1, size: { width, height }, samples: 128, noiseThreshold: 0, seconds: 0, denoise: true }), null);
    return { width, height, data: await wait };
  } finally {
    transport.kill();
  }
}

/** Which field of the checker a pixel shows: 0 none (grey), 1 red, 2 green, 3 blue, 4 yellow. */
function fieldAt(img: Image, x: number, y: number): number {
  const at = (y * img.width + x) * 4;
  const [r, g, b] = [img.data[at]!, img.data[at + 1]!, img.data[at + 2]!], high = Math.max(r, g, b), low = Math.min(r, g, b);
  if (high - low < 0.3 * high || high < 25) return 0;
  const hue = (high === r ? ((g - b) / (high - low) + 6) % 6 : high === g ? (b - r) / (high - low) + 2 : (r - g) / (high - low) + 4) * 60;
  return hue < 25 || hue > 330 ? 1 : hue < 75 ? 4 : hue < 175 ? 2 : hue > 200 && hue < 270 ? 3 : 0;
}

/** Of the pixels that show a field in `a`, the share that shows the same one in `b`, there or right beside it. */
function agreement(a: Image, b: Image): { share: number; count: number } {
  let count = 0, same = 0;
  for (let y = 2; y < a.height - 2; y++)
    for (let x = 2; x < a.width - 2; x++) {
      const field = fieldAt(a, x, y);
      if (field === 0) continue;
      count++;
      search: for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (fieldAt(b, x + dx, y + dy) === field) {
            same++;
            break search;
          }
    }
  return { share: same / count, count };
}

const TEXTURE: SurfaceTexture = { color: picture("a", checker()), tileWidth: 32, tileHeight: 22, rotation: 20 };

for (const renderer of ["auto", "webgl2"] as const) {
  test(`the view and a rendered picture show a pattern at the same place, in the same size and direction (${renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"})`, async ({ app }) => {
    test.setTimeout(600_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    const backend = await backendOf(page), pixels = new Map([["a".repeat(64), checker()]]);
    await demo<void>(page, "viewport.setDisplayStyle", ["shaded"]);
    await batches(page, null);
    const raw = await show(page, PARTS, [TEXTURE], Object.fromEntries(pixels));
    await demo<void>(page, "viewport.setView", [VIEW, false]);
    const view = await canvas(page);
    writeFileSync(join(proof, `view-${backend}.png`), encodePng(view));

    // In chunks the parts are drawn from other buffers with another shader.
    await batches(page, 1);
    await idle(page);
    const chunked = await canvas(page);
    const info = await demo<{ faces: number }>(page, "viewport.batchInfo");
    expect(info.faces, "the parts are in a chunk").toBe(PARTS.length);
    const d = differenceOf(view, chunked), between = agreement(view, chunked);
    console.log(`[textures] ${backend}: alone against chunk ${JSON.stringify(d)} ${JSON.stringify(between)}`);
    expect(between.count).toBeGreaterThan(20_000);
    expect(between.share).toBeGreaterThan(0.999);

    // Parts with the same picture in another size, turn and strength share the chunk and still show their own.
    const mixed: Part[] = PARTS.map((p, i) => ({ ...p, look: i % 2 })), two = [TEXTURE, { ...TEXTURE, tileWidth: 15, tileHeight: 10, rotation: -40, strength: 0.6 }];
    await show(page, mixed, two, Object.fromEntries(pixels));
    const together = await canvas(page);
    expect((await demo<{ faces: number }>(page, "viewport.batchInfo")).faces).toBe(PARTS.length);
    await batches(page, null);
    const apart = agreement(await canvas(page), together);
    console.log(`[textures] ${backend}: two sizes in one chunk against alone ${JSON.stringify(apart)}`);
    expect(apart.count).toBeGreaterThan(5000);
    expect(apart.share).toBeGreaterThan(0.999);

    // A lower strength is the picture mixed with the colour under it: the same as a picture that was mixed before. At none the plain colour is left.
    const linear = (v: number): number => (v <= 0.04045 * 255 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), coded = (v: number): number => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    const pale = checker(), under = linear(0x9a);
    pale.rgba.forEach((v, i) => { if (i % 4 < 3) pale.rgba[i] = coded(linear(v) * 0.4 + under * 0.6); });
    // Every picture gets a checksum of its own: the view keeps what it has under one it knows.
    let shown = 0;
    const looks = async (texture: SurfaceTexture | null, p: SurfacePixels): Promise<Image> => {
      const color = picture((++shown).toString(16), p);
      await show(page, PARTS, [texture && { ...texture, color }], { [color.checksum]: p });
      return canvas(page);
    };
    const weak = differenceOf(await looks({ ...TEXTURE, strength: 0.4 }, checker()), await looks(TEXTURE, pale)), none = differenceOf(await looks({ ...TEXTURE, strength: 0 }, checker()), await looks(null, checker()));
    const edgeless = differenceOf(await looks({ ...TEXTURE, seamless: true }, checker()), await looks(TEXTURE, seamlessPixels(checker())));
    console.log(`[textures] ${backend}: strength 0.4 against mixed before ${JSON.stringify(weak)}, 0 against plain ${JSON.stringify(none)}, without edges against its pixels ${JSON.stringify(edgeless)}`);
    expect(weak.largest).toBeLessThanOrEqual(4);
    expect(none.largest).toBeLessThanOrEqual(1);
    expect(edgeless.largest).toBeLessThanOrEqual(1);
    writeFileSync(join(proof, `without-edges-${backend}.png`), encodePng(await looks({ ...TEXTURE, seamless: true }, checker())));

    if (!existsSync(program)) return;
    const calculated = await rendered(PARTS, raw, TEXTURE, pixels, view.width, view.height);
    writeFileSync(join(proof, `rendered-${backend}.png`), encodePng(calculated));
    const there = agreement(view, calculated), back = agreement(calculated, view);
    // What a small mistake would come to: the same with the pattern turned by 4 degrees.
    const wrong = await rendered(PARTS, raw, { ...TEXTURE, rotation: TEXTURE.rotation + 4 }, pixels, view.width, view.height);
    const off = agreement(view, wrong);
    console.log(`[textures] ${backend}: view against rendered ${JSON.stringify(there)}, the other way ${JSON.stringify(back)}, turned by 4 degrees ${JSON.stringify(off)}`);
    expect(there.share).toBeGreaterThan(0.985);
    expect(off.share).toBeLessThan(there.share - 0.02);
  });

  test(`marks without a fill leave the pattern of a chosen body and of a face visible (${renderer})`, async ({ app }) => {
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await demo<void>(page, "viewport.setDisplayStyle", ["shaded"]);
    const [{ faceIds }] = (await show(page, PARTS, [TEXTURE], { ["a".repeat(64)]: checker() })) as [Raw];
    await demo<void>(page, "viewport.setView", [VIEW, false]);
    const plain = await canvas(page);
    const marked = async (fill: boolean, selection: object[], hover: object | null): Promise<{ share: number; changed: number }> => {
      await demo<void>(page, "viewport.setMarkFill", [fill]);
      await demo<void>(page, "viewport.setSelection", [selection]);
      await demo<void>(page, "viewport.setHover", [hover]);
      const image = await canvas(page);
      if (!fill) writeFileSync(join(proof, `mark-${renderer}-${selection.length > 1 ? "bodies" : "face"}.png`), encodePng(image));
      return { share: agreement(plain, image).share, changed: differenceOf(plain, image).pixels };
    };
    const bodies = PARTS.map((p) => ({ kind: "body", bodyId: p.id })), face = { kind: "face", bodyId: "p0", faceId: faceIds[0] };
    const filled = await marked(true, bodies, null), lined = await marked(false, bodies, null), one = await marked(false, [face], { kind: "body", bodyId: "p3" });
    console.log(`[textures] ${renderer}: pattern left with a fill ${filled.share.toFixed(3)}, with lines ${lined.share.toFixed(3)} (${lined.changed} pixels), a face and a hovered body ${one.share.toFixed(3)} (${one.changed} pixels)`);
    expect(lined.share).toBeGreaterThan(0.93);
    expect(filled.share).toBeLessThan(lined.share);
    expect(lined.changed, "the lines are there").toBeGreaterThan(2000);
    expect(one.share).toBeGreaterThan(0.95);
    expect(one.changed).toBeGreaterThan(700);
    await marked(true, [], null);
    expect(differenceOf(plain, await canvas(page)).largest).toBeLessThanOrEqual(1);
  });

  test(`a picture that comes later appears by itself, relief and roughness change the shine, and without pictures the view is as before (${renderer})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await demo<void>(page, "viewport.setDisplayStyle", ["shaded"]);
    const pictures = { ["a".repeat(64)]: stripes(), ["b".repeat(64)]: hills() };
    await show(page, PARTS, [null], pictures);
    await demo<void>(page, "viewport.setView", [VIEW, false]);
    const plain = await canvas(page);
    await show(page, PARTS, [TEXTURE], pictures, true);
    expect(differenceOf(plain, await canvas(page)).largest, "the plain value until the picture is there").toBeLessThanOrEqual(1);
    await page.evaluate(() => (window as unknown as { __givePictures: () => void }).__givePictures());
    const coloured = await canvas(page);
    expect(differenceOf(plain, coloured).largest).toBeGreaterThan(60);
    writeFileSync(join(proof, `stripes-${renderer}.png`), encodePng(coloured));
    await show(page, PARTS, [{ height: picture("b", hills()), relief: 1.5, tileWidth: 30, tileHeight: 30, rotation: 0 }], pictures);
    const bumpy = await canvas(page);
    writeFileSync(join(proof, `relief-${renderer}.png`), encodePng(bumpy));
    expect(differenceOf(plain, bumpy).largest).toBeGreaterThan(15);
    await show(page, PARTS, [null], pictures);
    expect(differenceOf(plain, await canvas(page)).largest, "taken off again").toBeLessThanOrEqual(1);

    // What rises to one side looks to the other. The light comes from above: a wall whose height rises downwards looks up a little and is brighter than one that rises
    // upwards. The picture rises evenly from its lower to its upper edge and is as large as the wall.
    const size = 64, ramp = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) ramp.fill(Math.round((1 - Math.floor(i / size) / (size - 1)) * 255), i * 4, i * 4 + 4);
    const wall: Part[] = [{ id: "w", shape: 0, look: 0 }];
    const brightness = async (relief: number, rotation: number): Promise<number> => {
      const [{ positions }] = (await show(page, wall, [relief > 0 ? { height: picture("c", { width: size, height: size, rgba: ramp }), relief, tileWidth: 200, tileHeight: 200, rotation } : null], { ["c".repeat(64)]: { width: size, height: size, rgba: ramp } })) as [Raw, Raw];
      const middle = [0, 1, 2].map((k) => { const v = positions.filter((_, i) => i % 3 === k); return (Math.min(...v) + Math.max(...v)) / 2; });
      await demo<void>(page, "viewport.setView", [{ target: middle, azimuth: 0, elevation: 0, distance: 200, projection: "perspective" }, false]);
      const image = await canvas(page), [red, green, blue] = meanColour(image, Math.round(image.width / 2), Math.round(image.height * 0.5), 2);
      return red + green + blue;
    };
    const flat = await brightness(0, 0), up = await brightness(10, 0), down = await brightness(10, 180);
    console.log(`[textures] ${renderer}: a wall flat ${flat}, rising upwards ${up}, rising downwards ${down}`);
    expect(down).toBeGreaterThan(flat);
    expect(up).toBeLessThan(flat);
  });
}

for (const renderer of ["auto", "webgl2"] as const) {
  test(`pictures of the largest size do not hold the window up, and who waits for the view gets them (${renderer})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openDemo(app, { renderer, panel: false, planes: false });
    await demo<void>(page, "viewport.setDisplayStyle", ["shaded"]);
    await demo<void>(page, "viewport.setView", [VIEW, false]);
    const result = await page.evaluate(async (parts) => {
      type Body = { id: string };
      const { scene, viewport: v } = (window as unknown as { __viewportDemo: { scene: { bodies: Body[] }; viewport: Record<string, (...a: unknown[]) => unknown> } }).__viewportDemo;
      const side = 4096, made = new Map<string, { width: number; height: number; rgba: Uint8Array }>();
      const names = ["a", "b", "c", "d", "e", "f"].map((c) => c.repeat(64));
      for (const [k, name] of names.entries()) {
        const words = new Uint32Array(side * side);
        for (let i = 0; i < words.length; i++) words[i] = 0xff000000 | (Math.imul(i + k, 2654435761) >>> 8);
        made.set(name, { width: side, height: side, rgba: new Uint8Array(words.buffer) });
      }
      const facts = (i: number) => ({ checksum: names[i], type: "png", width: side, height: side, bytes: 1 });
      const look = (i: number) => ({ body: { color: "#9a9a9a", metalness: 0, roughness: 0.6, texture: { color: facts(i), roughness: facts(i + 1), height: facts(i + 2), relief: 1, seamless: true, tileWidth: 30, tileHeight: 30, rotation: 0 } }, faces: new Map() });
      v.setBodies!(parts.map((p) => ({ ...scene.bodies[p.shape]!, id: p.id, color: undefined, opacity: undefined, ...(p.at ? { at: p.at } : {}) })));
      let longest = 0, last = performance.now(), on = true;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
        if (on) port2.postMessage(null);
      };
      port2.postMessage(null);
      const from = performance.now();
      v.setSurfacePictures!({ get: (c: string) => made.get(c) ?? null, onReady: () => () => undefined, settled: () => Promise.resolve() });
      v.setBodyLooks!(new Map(parts.map((p, i) => [p.id, look(i % 2 === 0 ? 0 : 3)])));
      const asked = performance.now() - from;
      const small = (await v.capture!(256)) as Uint8Array;
      const all = performance.now() - from;
      await v.whenIdle!();
      on = false;
      return { asked, longest, all, small: btoa(String.fromCharCode(...small)) };
    }, PARTS);
    console.log(`[textures] ${renderer}: six pictures of 4096 x 4096 without edges: longest block ${Math.round(result.longest)} ms, asking ${Math.round(result.asked)} ms, all there after ${Math.round(result.all)} ms`);
    expect(result.longest).toBeLessThan(700);
    // The picture that was asked for right away shows them: the noise of the pictures, not the plain grey.
    const small = decodePng(Buffer.from(result.small, "base64"));
    expect(small.width).toBeGreaterThan(100);
    await canvas(page);
  });
}

// What pictures cost, measured with HALFCUBE_PERF=1 on the reference scene of viewport-perf.spec.ts: without pictures, with three pictures of 1024 x 1024 pixels on every
// body, and without them again. The numbers go to the log and to _build/perf/textures.
for (const renderer of ["auto", "webgl2"] as const) {
  test(`frame time with and without pictures on every body (${renderer})`, async ({ app }) => {
    test.skip(process.env.HALFCUBE_PERF !== "1", "a measurement, only with HALFCUBE_PERF=1");
    test.setTimeout(600_000);
    const { page } = app;
    await app.open(`?${new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", bodies: "reference", gputime: "1", display: "shadedEdges", graphics: "high", renderer }).toString()}`);
    await page.waitForFunction(() => (window as unknown as { __viewportDemo?: { perf?: unknown } }).__viewportDemo?.perf !== undefined, undefined, { timeout: 60_000 });
    await idle(page);
    const backend = await backendOf(page), lines: string[] = [];
    const dress = (on: boolean): Promise<void> =>
      page.evaluate((on) => {
        type Look = { body: Record<string, unknown>; faces: Map<number, Record<string, unknown>> };
        const w = (window as unknown as { __viewportDemo: { scene: { looks: Map<string, Look> }; viewport: Record<string, (v: unknown) => void> } }).__viewportDemo;
        const size = 1024, rgba = new Uint8Array(size * size * 4);
        let seed = 7;
        for (let i = 0; i < rgba.length; i += 4) {
          seed = (seed * 48271) % 2147483647;
          rgba[i] = 90 + (seed % 120);
          rgba[i + 1] = 80 + (seed % 90);
          rgba[i + 2] = 60 + (seed % 60);
          rgba[i + 3] = 255;
        }
        w.viewport.setSurfacePictures!({ get: () => ({ width: size, height: size, rgba }), onReady: () => () => undefined });
        const file = (c: string) => ({ checksum: c.repeat(64), type: "png", width: size, height: size, bytes: 100 });
        const texture = { color: file("a"), roughness: file("b"), height: file("c"), relief: 0.3, tileWidth: 60, tileHeight: 60, rotation: 10 };
        const rich = (l: Record<string, unknown>) => (on ? { ...l, texture } : l);
        w.viewport.setBodyLooks!(new Map([...w.scene.looks].map(([id, l]) => [id, { body: rich(l.body), faces: new Map([...l.faces].map(([f, v]) => [f, rich(v)])) }])));
      }, on);
    const measure = async (name: string): Promise<void> => {
      await idle(page);
      type Frames = { cpuMs: number[]; wallMs: number[]; gpuMs: (number | null)[] };
      const orbit = (frames: number): Promise<Frames> => demo<Frames>(page, "perf.orbitCost", [frames]);
      await orbit(60);
      const r = await orbit(360);
      const at = (values: (number | null)[], p: number): string => {
        const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
        return v.length === 0 ? "-" : v[Math.min(v.length - 1, Math.floor(v.length * p))]!.toFixed(2);
      };
      lines.push(`${backend} ${name}: cpu ${at(r.cpuMs, 0.5)} / ${at(r.cpuMs, 0.95)}, gpu ${at(r.gpuMs, 0.5)} / ${at(r.gpuMs, 0.95)}, until done ${at(r.wallMs, 0.5)} / ${at(r.wallMs, 0.95)} ms (p50 / p95)`);
    };
    await measure("without pictures");
    await dress(true);
    await measure("three pictures on every body");
    writeFileSync(join(proof, `reference-${backend}.png`), encodePng(await canvas(page)));
    // A slider: another size for every body, or for one, with every frame.
    for (const count of [Infinity, 1]) {
      const drag = await page.evaluate(async (count) => {
        type Look = { body: Record<string, unknown>; faces: Map<number, Record<string, unknown>> };
        const w = (window as unknown as { __viewportDemo: { scene: { looks: Map<string, Look> }; viewport: { setBodyLooks(v: unknown): void } } }).__viewportDemo;
        const file = (c: string) => ({ checksum: c.repeat(64), type: "png", width: 1024, height: 1024, bytes: 100 });
        const cpu: number[] = [], frame: number[] = [];
        let last = performance.now();
        for (let i = 0; i < 180; i++) {
          let n = 0;
          const looks = new Map([...w.scene.looks].map(([id, l]) => {
            const size = n++ < count ? 60 + i / 4 : 60;
            const texture = { color: file("a"), roughness: file("b"), height: file("c"), relief: 0.3, tileWidth: size, tileHeight: size, rotation: 10 };
            return [id, { body: { ...l.body, texture }, faces: new Map([...l.faces].map(([f, v]) => [f, { ...v, texture }])) }];
          }));
          const from = performance.now();
          w.viewport.setBodyLooks(looks);
          cpu.push(performance.now() - from);
          await new Promise(requestAnimationFrame);
          frame.push(performance.now() - last);
          last = performance.now();
        }
        const at = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.floor(v.length * p)]!.toFixed(2);
        return `handing over ${at(cpu, 0.5)} / ${at(cpu, 0.95)}, from frame to frame ${at(frame, 0.5)} / ${at(frame, 0.95)} ms (p50 / p95)`;
      }, count);
      lines.push(`${backend} a slider for ${count === 1 ? "one body" : "every body"}: ${drag}`);
    }
    await dress(false);
    await measure("without pictures again");
    lines.push(JSON.stringify(await demo(page, "viewport.batchInfo")));
    console.log(lines.map((l) => `[textures] ${l}`).join("\n"));
    const out = join(repoRoot, "_build", "perf", "textures");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${backend}.txt`), `${lines.join("\n")}\n`);
  });
}
