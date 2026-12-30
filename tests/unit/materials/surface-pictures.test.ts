// Files that are chosen for a surface: what they are is read from the header by the rules of the engine, limits are asked before anything is decoded, and what a camera
// wrote beside the picture stays out of the project.
import { describe, expect, it, vi } from "vitest";
import { MAX_SURFACE_PICTURE_BYTES, MAX_SURFACE_PICTURE_SIDE } from "../../../app/src/engine/generated/protocol.ts";
import { isEndless, jpegOrientation, MAX_JPEG_SCANS, pictureHeader, withoutMetadata } from "../../../app/src/materials/picture-file.ts";
import { SurfacePictures, type DecodePicture, type EncodePicture } from "../../../app/src/materials/surface-pictures.ts";
import { turnedPixels, type SurfacePixels } from "../../../app/src/materials/surface-pixels.ts";
import { asFile, checker, exifOrientation, noise, stripes } from "../../fixtures/surfaces/patterns.ts";

const segment = (marker: number, body: number[]): number[] => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const jpeg = (width: number, height: number, { frame = 0xc0, before = [] as number[] } = {}): Uint8Array =>
  new Uint8Array([0xff, 0xd8, ...before, ...segment(frame, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]), ...segment(0xda, [1, 2, 3]), 9, 9, 9, 0xff, 0xd9]);
const exif = segment(0xe1, [...Buffer.from("Exif\0\0GPS 52.5 13.4")]);

function pngChunk(name: string, data: number[]): number[] {
  return [data.length >>> 24, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255, ...Buffer.from(name), ...data, 0, 0, 0, 0];
}

/** Files as model/meshes.ts keeps them. */
function files() {
  const kept = new Map<string, Uint8Array>(), told = new Set<(c: string) => void>(), held: string[] = [];
  return {
    kept, held,
    bytesOf: (c: string) => kept.get(c),
    add: (c: string, b: Uint8Array) => (kept.set(c, b), told.forEach((f) => f(c))),
    hold: (c: string) => (held.push(c), () => void held.splice(held.indexOf(c), 1)),
    onAdded: (f: (c: string) => void) => (told.add(f), () => void told.delete(f)),
  };
}
const flat = ({ width, height }: { width: number; height: number }): SurfacePixels => ({ width, height, rgba: new Uint8Array(width * height * 4) });

describe("the header of a picture file", () => {
  it("PNG and JPEG tell their size; anything else, a broken header and rare kinds of JPEG are no picture", async () => {
    expect(pictureHeader((await asFile(stripes(64))).bytes)).toEqual({ type: "png", width: 64, height: 64 });
    for (const frame of [0xc0, 0xc1, 0xc2]) expect(pictureHeader(jpeg(1200, 300, { frame, before: exif }))).toEqual({ type: "jpeg", width: 1200, height: 300 });
    for (const bad of [new Uint8Array(), new Uint8Array(Buffer.from("GIF89a....")), jpeg(10, 10, { frame: 0xc3 }), jpeg(0, 10), jpeg(10, 10).slice(0, 12), (await asFile(stripes(8))).bytes.slice(0, 20)]) expect(pictureHeader(bad)).toBeNull();
  });

  it("the place and time of a photograph are taken out, the picture stays byte for byte", async () => {
    const plain = jpeg(40, 30);
    expect(withoutMetadata(plain)).toBe(plain);
    expect([...withoutMetadata(jpeg(40, 30, { before: exif }))]).toEqual([...plain]);
    const { bytes } = await asFile(checker(8));
    const more = new Uint8Array([...bytes.slice(0, 33), ...pngChunk("eXIf", [1, 2, 3]), ...pngChunk("tEXt", [4]), ...bytes.slice(33)]);
    expect([...withoutMetadata(more)]).toEqual([...bytes]);
  });
});

describe("what else lies in a picture file", () => {
  const secret = [...Buffer.from("SECRET 52.5 13.4")], has = (file: Uint8Array): boolean => Buffer.from(file).includes("SECRET");
  const plain = jpeg(40, 30), note = (marker: number, start = ""): number[] => segment(marker, [...Buffer.from(start), ...secret]);
  // In front of the end of the file: behind the first scan.
  const inside = (...more: number[]): Uint8Array => new Uint8Array([...plain.slice(0, -2), ...more, 0xff, 0xd9]);

  it.each([
    ["the video of a moving photograph behind the end", new Uint8Array([...plain, 0, 0, 0, 24, ...Buffer.from("ftypmp42"), ...secret])],
    ["a second picture with its own notes behind the end", new Uint8Array([...plain, ...jpeg(9, 9, { before: note(0xe1, "Exif\0\0") })])],
    ["the list of further pictures", jpeg(40, 30, { before: note(0xe2, "MPF\0") })],
    ["notes of a camera in a rare segment", jpeg(40, 30, { before: [...note(0xe4), ...note(0xeb), ...note(0xec), ...note(0xef)] })],
    ["a small picture beside the JFIF header", jpeg(40, 30, { before: note(0xe0, "JFXX\0") })],
    ["notes between two scans", inside(...note(0xe1, "Exif\0\0"), ...segment(0xda, [1, 2, 3]), 7, 0xff, 0, 7)],
    ["notes behind a marker without content", new Uint8Array([...plain.slice(0, 21), 0xff, 0x01, ...note(0xe1, "Exif\0\0"), ...plain.slice(21)])],
    ["notes that are cut off", new Uint8Array([...plain.slice(0, -2), 0xff, 0xe1, 0x40, 0, ...secret])],
  ])("%s: is taken out of a JPEG", (_name, file) => {
    expect(has(file)).toBe(true);
    const left = withoutMetadata(file);
    expect(has(left)).toBe(false);
    expect(pictureHeader(left)).toEqual({ type: "jpeg", width: 40, height: 30 });
  });

  it("the JFIF header, the colour profile and how the colours are stored stay in a JPEG", () => {
    const file = jpeg(40, 30, { before: [...segment(0xe0, [...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...segment(0xe2, [...Buffer.from("ICC_PROFILE\0"), 1, 1, 5]), ...segment(0xee, [...Buffer.from("Adobe"), 0, 100, 0, 0, 0, 0, 1])] });
    expect(withoutMetadata(file)).toBe(file);
  });

  it("a PNG keeps the picture only: no unknown chunk, no animation, nothing behind its end or cut off", async () => {
    const { bytes } = await asFile(checker(8)), head = bytes.slice(0, 33), rest = bytes.slice(33), said = Buffer.from("SECRET");
    for (const file of [[...head, ...pngChunk("caBX", [...said]), ...pngChunk("acTL", [...said]), ...rest], [...bytes, ...said], [...bytes.slice(0, -12), ...pngChunk("prVt", [...said]).slice(0, 14)]].map((b) => new Uint8Array(b))) {
      expect(has(file)).toBe(true);
      expect(has(withoutMetadata(file))).toBe(false);
    }
    expect([...withoutMetadata(new Uint8Array([...bytes, ...said]))]).toEqual([...bytes]);
    const gamma = new Uint8Array([...head, ...pngChunk("gAMA", [0, 0, 177, 143]), ...rest]);
    expect(withoutMetadata(gamma)).toBe(gamma);
  });

  it("a small JPEG made of endless scans is refused before a decoder sees it, chosen or out of a project file", async () => {
    const bomb = (scans: number): Uint8Array => inside(...Array.from({ length: scans - 1 }, () => [...segment(0xda, [1, 1, 0, 1, 63, 0]), 0x7f, 0xff, 0]).flat());
    expect([isEndless(plain), isEndless(bomb(MAX_JPEG_SCANS)), isEndless(bomb(MAX_JPEG_SCANS + 1))]).toEqual([false, false, true]);
    const decode = vi.fn<DecodePicture>((_b, h) => Promise.resolve(flat(h))), f = files(), s = new SurfacePictures(f, { decode });
    expect(await s.take(bomb(5000))).toEqual({ ok: false, code: "HC-SURFACE-003" });
    f.add("c", bomb(5000));
    expect((await s.all(["c"])).size).toBe(0);
    expect(decode).not.toHaveBeenCalled();
  });
});

describe("a photograph that has to be turned", () => {
  const letters = (width: number, text: string): SurfacePixels => ({ width, height: text.length / width, rgba: new Uint8Array(Array.from(Buffer.from(text)).flatMap((c) => [c, 1, 2, 255])) });

  it("all eight orientations show what a viewer shows", () => {
    // Stored: ABC above DEF. The rows a viewer shows, from top to bottom.
    const shown = ["ABC DEF", "CBA FED", "FED CBA", "DEF ABC", "AD BE CF", "DA EB FC", "FC EB DA", "CF BE AD"];
    shown.forEach((rows, i) => expect(turnedPixels(letters(3, "ABCDEF"), i + 1), `orientation ${i + 1}`).toEqual(letters(rows.indexOf(" "), rows.replaceAll(" ", ""))));
  });

  it("the orientation is read in both orders of bytes; whatever is broken or absent counts as upright", () => {
    for (let n = 1; n <= 8; n++) for (const little of [true, false]) expect(jpegOrientation(jpeg(40, 30, { before: exifOrientation(n, { little }) }))).toBe(n);
    for (const before of [[], exif, exifOrientation(0), exifOrientation(9), exifOrientation(6, { type: 4 }), exifOrientation(6, { list: 5000 }), exifOrientation(6).slice(0, 20)]) expect(jpegOrientation(jpeg(40, 30, { before }))).toBe(1);
    expect(jpegOrientation(new Uint8Array())).toBe(1);
  });

  it("is stored turned, without what the camera wrote, and one that lies right stays byte for byte", async () => {
    const f = files(), encode = vi.fn<EncodePicture>(({ width, height }) => Promise.resolve(jpeg(width, height, { before: exif })));
    const s = new SurfacePictures(f, { decode: (_b, h) => Promise.resolve(flat(h)), encode });
    const upright = await s.take(jpeg(40, 30, { before: exifOrientation(1) }));
    if (!upright.ok) throw new Error("refused");
    expect([...f.kept.get(upright.picture.checksum)!]).toEqual([...jpeg(40, 30)]);
    expect(encode).not.toHaveBeenCalled();
    const lying = await s.take(jpeg(40, 30, { before: exifOrientation(6) }));
    expect(lying).toMatchObject({ ok: true, picture: { type: "jpeg", width: 30, height: 40 } });
    expect([...f.kept.values()].map((b) => [...b])).toEqual([[...jpeg(40, 30)], [...jpeg(30, 40)]]);
  });

  it("is stored a little coarser when it would be too large, and refused with the limit when that is not enough", async () => {
    const large = (extra: number) => (_p: SurfacePixels, quality: number) => Promise.resolve(new Uint8Array([...jpeg(30, 40).slice(0, -2), ...(quality > 0.9 || extra ? new Uint8Array(MAX_SURFACE_PICTURE_BYTES) : []), 0xff, 0xd9]));
    const take = (extra: number) => new SurfacePictures(files(), { decode: (_b, h) => Promise.resolve(flat(h)), encode: large(extra) }).take(jpeg(40, 30, { before: exifOrientation(8) }));
    expect(await take(0)).toMatchObject({ ok: true, picture: { bytes: jpeg(30, 40).length } });
    expect(await take(1)).toMatchObject({ ok: false, code: "HC-SURFACE-002", limit: { what: "surfacePictureBytes" } });
  }, 30_000);
});

describe("the pictures of surfaces", () => {
  it("takes a file over: facts for the document, the file held until the caller lets go, the pixels at hand", async () => {
    const f = files(), decode = vi.fn<DecodePicture>((_b, h) => Promise.resolve(flat(h)));
    const s = new SurfacePictures(f, { decode });
    const { bytes, picture } = await asFile(stripes(32));
    const taken = await s.take(bytes);
    expect(taken).toMatchObject({ ok: true, picture });
    expect(f.held).toEqual([picture.checksum]);
    if (taken.ok) taken.release();
    expect(f.held).toEqual([]);
    expect(s.get(picture.checksum)).toMatchObject({ width: 32 });
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it("refuses with a code of its own: no picture, a limit (without decoding), damaged", async () => {
    const decode = vi.fn<DecodePicture>(() => Promise.reject(new Error("broken")));
    const f = files(), s = new SurfacePictures(f, { decode });
    expect(await s.take(new Uint8Array([1, 2, 3]))).toEqual({ ok: false, code: "HC-SURFACE-001" });
    expect(await s.take(jpeg(MAX_SURFACE_PICTURE_SIDE + 1, 10))).toMatchObject({ ok: false, code: "HC-SURFACE-002", limit: { what: "surfacePictureSide" } });
    expect(decode).not.toHaveBeenCalled();
    expect(await s.take(jpeg(10, 10))).toEqual({ ok: false, code: "HC-SURFACE-003" });
    expect(f.kept.size).toBe(0);
    expect(f.held).toEqual([]);
  });

  it("settles when everything that was asked for is there, after the ones who wait were told", async () => {
    const f = files(), s = new SurfacePictures(f, { decode: (_b, h) => new Promise((done) => setTimeout(() => done(flat(h)), 5)) }), told: string[] = [];
    const a = await asFile(noise(16)), b = await asFile(noise(24));
    f.add(a.picture.checksum, a.bytes);
    f.add(b.picture.checksum, b.bytes);
    // Whoever is told about the first asks for the second only then.
    s.onReady(() => void told.push(s.get(b.picture.checksum) ? "both" : "first"));
    await s.settled();
    expect(s.get(a.picture.checksum)).toBeNull();
    await s.settled();
    expect(told).toEqual(["first", "both"]);
  });

  it("who asks for a picture that is being unpacked for someone else is told too", async () => {
    const f = files(), s = new SurfacePictures(f, { decode: (_b, h) => new Promise((done) => setTimeout(() => done(flat(h)), 5)) }), told = vi.fn<() => void>();
    const { bytes, picture } = await asFile(noise(16));
    f.add(picture.checksum, bytes);
    s.onReady(told);
    const other = s.all([picture.checksum]);
    expect(s.get(picture.checksum)).toBeNull();
    await other;
    await s.settled();
    expect(told).toHaveBeenCalledTimes(1);
    expect(s.get(picture.checksum)).not.toBeNull();
  });

  it("decodes once however often it is asked, tells when it is ready, and tries a broken file again only when it comes anew", async () => {
    let works = false;
    const decode = vi.fn<DecodePicture>((_b, h) => (works ? Promise.resolve(flat(h)) : Promise.reject(new Error("broken"))));
    const f = files(), s = new SurfacePictures(f, { decode }), ready = vi.fn<() => void>();
    const { bytes, picture: { checksum } } = await asFile(noise(16));
    s.onReady(ready);
    expect(s.get(checksum)).toBeNull();
    f.add(checksum, bytes);
    ready.mockClear();
    for (let i = 0; i < 3; i++) expect(s.get(checksum)).toBeNull();
    await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(1));
    expect(await s.all([checksum, "unknown"])).toEqual(new Map());
    expect(s.get(checksum)).toBeNull();
    expect(decode).toHaveBeenCalledTimes(1);
    works = true;
    f.add(checksum, bytes);
    expect(s.get(checksum)).toBeNull();
    await vi.waitFor(() => expect(s.get(checksum)).not.toBeNull());
    expect(ready).toHaveBeenCalled();
    expect([...(await s.all([checksum])).keys()]).toEqual([checksum]);
  });
});
