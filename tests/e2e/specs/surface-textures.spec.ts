// A picture on a body through the whole program: a file is taken over and decoded by the decoder of the page, the 3D view shows it, the project file holds it once and
// without what a camera wrote into it, opening the file brings it back, and the picture program (the real one, when it is built) draws it. Broken files are refused
// with their code. There is no user interface for it yet: the test uses the model as a dialog will.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import type { Appearance, SurfacePicture } from "../../../app/src/document/types.ts";
import { asFile, checker, exifOrientation } from "../../fixtures/surfaces/patterns.ts";
import { engineExecutable } from "../support/electron-app.ts";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, readDocument, test } from "../support/files.ts";
import { decodePng, differenceOf, type Image } from "../support/png.ts";
import { projectEntryBytes } from "../support/project-file.ts";

type Taken = { ok: boolean; code?: string; picture?: SurfacePicture };
type Doc = { format: number; appearances?: Appearance[]; components: { bodies: { id: string; appearance?: string }[] }[] };
type Target = { kind: "bodies"; targets: { bodies: string[] } };
interface Hooks {
  __halfcube: {
    model: {
      commands: { run(id: string, p?: object): Promise<{ ok: boolean; result?: unknown }> };
      surfacePictures: { take(file: Uint8Array): Promise<Taken & { release?: () => void }>; all(checksums: string[]): Promise<Map<string, { width: number; height: number; rgba: Uint8Array }>> };
      surfaceEditor: {
        useOwnPicture(target: Target, file: Uint8Array, name: string, settings: object): Promise<unknown>;
        preview(target: Target, settings: object): unknown;
        commit(): Promise<unknown>;
      };
      document: { getSnapshot(): Doc; undo(): boolean };
      render: { getState(): { phase: string; job: unknown; failure: unknown }; open(): void };
    };
  };
}

const run = (page: Page, id: string, params: object = {}): Promise<{ ok: boolean; result?: unknown }> => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const take = (page: Page, file: Uint8Array): Promise<Taken> =>
  page.evaluate(async (text) => {
    const { release: _release, ...taken } = await (window as unknown as Hooks).__halfcube.model.surfacePictures.take(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
    return taken;
  }, Buffer.from(file).toString("base64"));

const documentOf = (page: Page): Promise<Doc> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());

/** How many pixels are strongly red, green, blue or yellow: the four colours of the checker. */
function colours({ data }: Image): number[] {
  const n = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (Math.max(r, g, b) - Math.min(r, g, b) < 90) continue;
    if (r > 140 && g > 140) n[3]!++;
    else if (r > g && r > b) n[0]!++;
    else if (g > b) n[1]!++;
    else n[2]!++;
  }
  return n;
}
const shown = async (page: Page): Promise<number[]> => colours(decodePng(await page.getByTestId("viewport-host").screenshot()));

/** A JPEG file with a note of a camera in it, made by the page from the pixels. */
async function jpegOf(page: Page, pixels: { width: number; height: number; rgba: Uint8Array }): Promise<Buffer> {
  const text = await page.evaluate(async ({ width, height, rgba }) => {
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")!.putImageData(new ImageData(Uint8ClampedArray.from(atob(rgba), (c) => c.charCodeAt(0)), width, height), 0, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  }, { width: pixels.width, height: pixels.height, rgba: Buffer.from(pixels.rgba).toString("base64") });
  const plain = Buffer.from(text, "base64"), note = Buffer.from("Exif\0\0taken at a secret place");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(note.length + 2);
  return Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, note, plain.subarray(2)]);
}

test("a picture on a body: taken over, shown, saved, opened again and rendered", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 60, 40);
  await extrudeWithDialog(page, "30");

  expect(await take(page, Buffer.from("no picture at all"))).toMatchObject({ ok: false, code: "HC-SURFACE-001" });
  const png = (await asFile(checker(64))).bytes, damaged = Uint8Array.from(png);
  damaged.fill(7, 60, damaged.length - 12);
  expect(await take(page, damaged)).toMatchObject({ ok: false, code: "HC-SURFACE-003" });
  const unused = await take(page, png);
  expect(unused).toMatchObject({ ok: true, picture: { type: "png", width: 64, height: 64 } });

  const before = await shown(page), body = (await documentOf(page)).components[0]!.bodies[0]!.id;
  const jpeg = Buffer.from(await jpegOf(page, checker(64))).toString("base64");
  const own = await page.evaluate(async ([text, id]) => {
    const { surfaceEditor } = (window as unknown as Hooks).__halfcube.model;
    return surfaceEditor.useOwnPicture({ kind: "bodies", targets: { bodies: [id!] } }, Uint8Array.from(atob(text!), (c) => c.charCodeAt(0)), "Pattern", { size: 30 });
  }, [jpeg, body]);
  expect(own).toMatchObject({ taken: null, result: { ok: true } });
  const [pattern] = (await documentOf(page)).appearances!, taken = pattern!.texture!.color!;
  expect(pattern).toMatchObject({ name: "Pattern", texture: { tileWidth: 30, tileHeight: 30, color: { type: "jpeg", width: 64, height: 64 } } });
  // The axes and the selection have a few such pixels of their own.
  const plain = Math.min(...before);
  await expect.poll(async () => Math.min(...(await shown(page))), { timeout: 20_000 }).toBeGreaterThan(plain + 1000);
  console.log(`[textures] pixels of the rarest colour: plain ${plain}, with the picture ${Math.min(...(await shown(page)))}`);

  const target = files.path("pattern.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
  const entry = projectEntryBytes(target, `textures/${taken.checksum}.jpg`);
  expect(entry.byteLength).toBe(taken.bytes);
  expect(entry.includes("secret place")).toBe(false);
  // The first picture was taken over and is not used: it is not in the file.
  expect(() => projectEntryBytes(target, `textures/${unused.picture!.checksum}.png`)).toThrow();

  await run(page, "document.new");
  await expect.poll(async () => Math.min(...(await shown(page)))).toBeLessThan(plain + 200);
  await files.answerOpen(target);
  await run(page, "document.open");
  await expect.poll(async () => Math.min(...(await shown(page))), { timeout: 20_000 }).toBeGreaterThan(plain + 1000);

  const real = join(dirname(engineExecutable()), "halfcube-render.exe");
  if (!existsSync(real)) return;
  const standIn = await app.electron.evaluate((_, exe) => {
    const old = process.env.HALFCUBE_RENDER_EXE ?? "";
    process.env.HALFCUBE_RENDER_EXE = exe;
    return old;
  }, real);
  try {
    const state = () => page.evaluate(() => {
      const { phase, job, failure } = (window as unknown as Hooks).__halfcube.model.render.getState();
      return { phase, busy: job !== null, failure };
    });
    await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.open());
    await expect.poll(async () => (await state()).phase, { timeout: 30_000 }).toBe("idle");
    expect(await run(page, "render.start", { quality: "draft", size: "small" })).toMatchObject({ ok: true });
    await expect.poll(async () => (await state()).busy, { timeout: 180_000 }).toBe(false);
    expect((await state()).failure).toBeNull();
    const [made] = ((await run(page, "render.image.list")).result as { images: { image: string }[] }).images;
    await page.keyboard.press("Control+s");
    await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
    expect(Math.min(...colours(decodePng(projectEntryBytes(target, `pictures/${made!.image}.png`))))).toBeGreaterThan(1000);
  } finally {
    await app.electron.evaluate((_, exe) => {
      process.env.HALFCUBE_RENDER_EXE = exe;
    }, standIn);
  }
});

test("a body that changes its shape with a picture on it throws its shadow without an error", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 60, 40);
  await extrudeWithDialog(page, "30");
  const body = (await documentOf(page)).components[0]!.bodies[0]!.id, before = Math.min(...(await shown(page)));
  await page.evaluate(async ([text, id]) => {
    const { surfaceEditor } = (window as unknown as Hooks).__halfcube.model;
    await surfaceEditor.useOwnPicture({ kind: "bodies", targets: { bodies: [id!] } }, Uint8Array.from(atob(text!), (c) => c.charCodeAt(0)), "Pattern", { size: 30 });
  }, [Buffer.from((await asFile(checker(64))).bytes).toString("base64"), body]);
  await expect.poll(async () => Math.min(...(await shown(page))), { timeout: 20_000 }).toBeGreaterThan(before + 1000);
  // Only now is the shader made that draws the shadow of a body with a picture.
  await makeSketchWithRectangle(page, 20, 10);
  await extrudeWithDialog(page, "50");
  await page.waitForTimeout(1500);
  expect(app.errors).toEqual([]);
});

test("a photograph is stored the way the browser shows it, in all eight orientations", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  // Four fields of different colours in a picture that is wider than high: every turn and every mirroring looks different.
  const width = 48, height = 32, rgba = new Uint8Array(width * height * 4), fields = [[220, 30, 30], [30, 170, 60], [40, 70, 210], [235, 205, 40]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([...fields[(x < 32 ? 0 : 1) + (y < 16 ? 0 : 2)]!, 255], (y * width + x) * 4);
  const plain = await jpegOf(page, { width, height, rgba });
  for (let n = 1; n <= 8; n++) {
    // The orientation comes first, before the note of jpegOf.
    const file = Buffer.concat([plain.subarray(0, 2), Buffer.from(exifOrientation(n)), plain.subarray(2)]);
    const seen = await page.evaluate(async (text) => {
      const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      const { surfacePictures: pictures } = (window as unknown as Hooks).__halfcube.model;
      const taken = await pictures.take(bytes);
      const own = (await pictures.all([taken.picture!.checksum])).get(taken.picture!.checksum)!;
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }), { imageOrientation: "from-image", colorSpaceConversion: "none" });
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let off = 0;
      // Beside the borders of the fields both files have their own small errors of the compression.
      for (let i = 0; i < data.length; i++) off += Math.abs(data[i]! - own.rgba[i]!);
      taken.release?.();
      return { size: [bitmap.width, bitmap.height], stored: [taken.picture!.width, taken.picture!.height], own: [own.width, own.height], off: off / data.length };
    }, file.toString("base64"));
    const size = n >= 5 ? [height, width] : [width, height];
    expect(seen, `orientation ${n}`).toMatchObject({ size, stored: size, own: size });
    expect(seen.off, `orientation ${n}`).toBeLessThan(n === 1 ? 0.01 : 4);
  }
});

test("a shipped surface: its pictures come from the program into the project, a slider shows at once and is one step, and the project keeps them", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 60, 40);
  await extrudeWithDialog(page, "30");
  const body = (await documentOf(page)).components[0]!.bodies[0]!.id, target: Target = { kind: "bodies", targets: { bodies: [body] } };
  const canvas = async (): Promise<Image> => decodePng(await page.getByTestId("viewport-host").screenshot());
  // The resting picture is finished (its edges are smoothed over several frames), however busy the computer is; then it is on the screen.
  const rested = async (): Promise<void> => {
    await page.waitForTimeout(300);
    await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { whenIdle(): Promise<void> } } }).__halfcube.viewport.whenIdle());
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  const plain = await canvas();
  expect(await run(page, "body.setSurface", { bodies: [body], surface: "oaknatural", size: 120 })).toMatchObject({ ok: true });
  const oak = await documentOf(page);
  expect(oak).toMatchObject({ format: 11, appearances: [{ name: "Oak, natural", libraryId: "surface/oaknatural", texture: { tileWidth: 120 } }] });
  await expect.poll(async () => differenceOf(plain, await canvas()).pixels, { timeout: 20_000 }).toBeGreaterThan(5000);
  await rested();

  // While it is dragged only the view follows.
  const wood = await canvas();
  await page.evaluate((t) => {
    const { surfaceEditor } = (window as unknown as Hooks).__halfcube.model;
    for (const size of [100, 60, 30]) surfaceEditor.preview(t, { size, rotation: 90 });
  }, target);
  await expect.poll(async () => differenceOf(wood, await canvas()).pixels, { timeout: 20_000 }).toBeGreaterThan(3000);
  expect(await documentOf(page)).toEqual(oak);
  await rested();
  const dragged = await canvas();
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.surfaceEditor.commit());
  expect((await documentOf(page)).appearances![0]!.texture).toMatchObject({ tileWidth: 30, rotation: 90 });
  await rested();
  expect(differenceOf(dragged, await canvas()).largest, "nothing jumps when it is stored").toBeLessThanOrEqual(2);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
  expect((await documentOf(page)).appearances).toEqual(oak.appearances);

  const target2 = files.path("oak.hcube");
  await files.answerSave(target2);
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
  for (const role of ["color", "roughness", "height"] as const) {
    const { checksum, bytes } = oak.appearances![0]!.texture![role]!;
    expect(projectEntryBytes(target2, `textures/${checksum}.jpg`).byteLength, role).toBe(bytes);
  }
});
