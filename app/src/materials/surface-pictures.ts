// The pictures of surfaces, from file to pixels. The files lie with the other files of the document (model/meshes.ts); this takes over new ones and decodes them
// for the 3D view and for a rendered picture.
//
// Decoding happens here, in the page: its decoder runs in the browser's own sandbox and is kept up to date with it. The engine and the picture program contain no
// decoder and only ever get facts or raw pixels, and the view and the rendered picture show the very same numbers.
import { surfaceLimit } from "../document/surface.ts";
import type { SurfacePicture } from "../document/types.ts";
import { MAX_SURFACE_PICTURE_BYTES, type LimitDetail } from "../engine/generated/protocol.ts";
import { sha256Hex } from "../files/plain-pack.ts";
import type { ModelMeshes } from "../model/meshes.ts";
import { isEndless, jpegOrientation, pictureHeader, withoutMetadata, type PictureHeader } from "./picture-file.ts";
import { averageBlueOf, averageOf, turnedPixels, type SurfacePixels, type SurfacePixelSource } from "./surface-pixels.ts";

/** What can be wrong with a file that is chosen as a picture (files.surfacePicture.*). */
export const SURFACE_PICTURE_CODES = { notAPicture: "HC-SURFACE-001", limit: "HC-SURFACE-002", damaged: "HC-SURFACE-003" } as const;

export type PictureTaken =
  /** `release`: call it when the document names the picture, or will not: until then the file is kept. */
  | { ok: true; picture: SurfacePicture; release: () => void }
  | { ok: false; code: (typeof SURFACE_PICTURE_CODES)["notAPicture" | "damaged"] }
  | { ok: false; code: (typeof SURFACE_PICTURE_CODES)["limit"]; limit: LimitDetail };

/** Decodes a file to pixels; rejects when it cannot. */
export type DecodePicture = (file: Uint8Array, header: { type: "png" | "jpeg"; width: number; height: number }) => Promise<SurfacePixels>;

/** Encodes pixels as a JPEG file of this quality (0 to 1). */
export type EncodePicture = (pixels: SurfacePixels, quality: number) => Promise<Uint8Array>;

/** The quality a photograph is stored with that had to be turned, and the one for a file that would be too large with it. */
const TURNED_QUALITY = [0.95, 0.85] as const;

/** So many decoded pixels are kept at hand (four bytes each); the 3D view has its own copy on the graphics card. */
const KEEP_PIXELS = 32 * 1024 * 1024;

export class SurfacePictures implements SurfacePixelSource {
  private readonly files: Pick<ModelMeshes, "bytesOf" | "add" | "hold" | "onAdded">;
  private readonly decode: DecodePicture;
  private readonly encode: EncodePicture;
  private readonly log: (line: string) => void;
  /** Decoded pictures, the one used last at the end. */
  private readonly decoded = new Map<string, SurfacePixels>();
  private readonly running = new Map<string, Promise<SurfacePixels | null>>();
  /** Files no decoder reads: not tried again until the file comes anew. */
  private readonly broken = new Set<string>();
  /** Those get() was asked for while they were not there: who asked is told. */
  private readonly wanted = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;

  constructor(files: Pick<ModelMeshes, "bytesOf" | "add" | "hold" | "onAdded">, options: { decode?: DecodePicture; encode?: EncodePicture; log?: (line: string) => void } = {}) {
    this.files = files;
    this.decode = options.decode ?? decodeInPage;
    this.encode = options.encode ?? encodeInPage;
    this.log = options.log ?? (() => undefined);
    this.off = files.onAdded((checksum) => {
      this.broken.delete(checksum);
      this.tell();
    });
  }

  dispose(): void {
    this.off();
    this.listeners.clear();
    this.decoded.clear();
  }

  /**
   * Takes over a file the user chose for a surface. Refused: what is no PNG or JPEG, what is beyond a limit by itself, and what cannot be decoded. Whether the
   * pictures of a document fit together is seen when the surface is put on (surface-edit.ts): what it takes the place of makes room. What a camera wrote beside the
   * picture is left out; where it says that a photograph has to be turned, the picture is stored turned.
   */
  async take(file: Uint8Array): Promise<PictureTaken> {
    const checked = this.checked(file);
    if (!checked.ok) return checked;
    let { header, bytes } = checked;
    const orientation = jpegOrientation(file);
    if (orientation !== 1) {
      try {
        bytes = await this.turned(bytes, header, orientation);
        header = pictureHeader(bytes)!;
      } catch (error) {
        return this.damaged(error);
      }
    }
    const picture: SurfacePicture = { checksum: await sha256Hex(bytes), ...header, bytes: bytes.byteLength };
    const limit = surfaceLimit([picture]);
    if (limit) return { ok: false, code: SURFACE_PICTURE_CODES.limit, limit };
    let pixels: SurfacePixels;
    try {
      pixels = this.decoded.get(picture.checksum) ?? (await this.decode(bytes, header));
    } catch (error) {
      return this.damaged(error);
    }
    const release = this.files.hold(picture.checksum);
    this.keep(picture.checksum, pixels);
    this.files.add(picture.checksum, bytes);
    return { ok: true, picture, release };
  }

  /** The average of a picture that is not kept: how bright it is, or how much blue it has (0 to 1, as the numbers in the file say). The same files are refused as by take(). */
  async averageIn(file: Uint8Array, of: "grey" | "blue"): Promise<{ ok: true; value: number } | Extract<PictureTaken, { ok: false }>> {
    const checked = this.checked(file);
    if (!checked.ok) return checked;
    try {
      const pixels = await this.decode(checked.bytes, checked.header);
      return { ok: true, value: of === "grey" ? averageOf(pixels).value : averageBlueOf(pixels) };
    } catch (error) {
      return this.damaged(error);
    }
  }

  /** The file without what a camera wrote, when it is a picture within the limits. */
  private checked(file: Uint8Array): { ok: true; header: PictureHeader; bytes: Uint8Array<ArrayBuffer> } | Extract<PictureTaken, { ok: false }> {
    const header = pictureHeader(file);
    if (!header) return { ok: false, code: SURFACE_PICTURE_CODES.notAPicture };
    const bytes = new Uint8Array(withoutMetadata(file));
    // Before anything is worked through: a file that is far too large is not.
    const alone = surfaceLimit([{ ...header, checksum: "", bytes: bytes.byteLength }]);
    if (alone) return { ok: false, code: SURFACE_PICTURE_CODES.limit, limit: alone };
    return isEndless(bytes) ? this.damaged(new Error("it has too many scans")) : { ok: true, header, bytes };
  }

  private damaged(error: unknown): Extract<PictureTaken, { ok: false }> {
    this.log(`Bild einer Oberfläche nicht lesbar: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, code: SURFACE_PICTURE_CODES.damaged };
  }

  /** The file of a photograph with its pixels the right way up. */
  private async turned(file: Uint8Array, header: PictureHeader, orientation: number): Promise<Uint8Array<ArrayBuffer>> {
    const pixels = turnedPixels(await this.decode(file, header), orientation);
    let out = new Uint8Array(0);
    for (const quality of TURNED_QUALITY) {
      out = new Uint8Array(withoutMetadata(await this.encode(pixels, quality)));
      if (out.byteLength <= MAX_SURFACE_PICTURE_BYTES) break;
    }
    const made = pictureHeader(out);
    if (made?.type !== "jpeg" || made.width !== pixels.width || made.height !== pixels.height) throw new Error("the turned picture was not encoded");
    return out;
  }

  /** What a document says about a picture whose file is there; null: there is no such picture. */
  factsOf(checksum: string): SurfacePicture | null {
    const file = this.files.bytesOf(checksum), header = file && pictureHeader(file);
    return file && header ? { checksum, ...header, bytes: file.byteLength } : null;
  }

  /** Keeps the file of a picture until the returned function is called, whether the document names it or not. */
  hold(checksum: string): () => void {
    return this.files.hold(checksum);
  }

  get(checksum: string): SurfacePixels | null {
    const known = this.decoded.get(checksum);
    if (known) {
      this.keep(checksum, known);
      return known;
    }
    // Without a file there is nothing to wait for: its arrival is told by itself.
    if (!this.files.bytesOf(checksum) || this.broken.has(checksum)) return null;
    this.wanted.add(checksum);
    void this.pixels(checksum);
    return null;
  }

  /** The pixels of these pictures by checksum. One that is not there or cannot be decoded is left out: its surface shows its plain values, as in the 3D view. */
  async all(checksums: Iterable<string>): Promise<Map<string, SurfacePixels>> {
    const out = new Map<string, SurfacePixels>();
    for (const checksum of new Set(checksums)) {
      const pixels = this.decoded.get(checksum) ?? (await this.pixels(checksum));
      if (pixels) out.set(checksum, pixels);
    }
    return out;
  }

  onReady(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  async settled(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running.values());
  }

  private pixels(checksum: string): Promise<SurfacePixels | null> {
    const running = this.running.get(checksum);
    if (running) return running;
    const work = this.read(checksum).then((found) => {
      this.running.delete(checksum);
      if (this.wanted.delete(checksum) && found) this.tell();
      return found;
    });
    this.running.set(checksum, work);
    return work;
  }

  private async read(checksum: string): Promise<SurfacePixels | null> {
    const file = this.files.bytesOf(checksum);
    if (!file || this.broken.has(checksum)) return null;
    try {
      const header = pictureHeader(file);
      if (!header) throw new Error("no picture");
      if (isEndless(file)) throw new Error("it has too many scans");
      const pixels = await this.decode(withoutMetadata(file), header);
      this.keep(checksum, pixels);
      return pixels;
    } catch (error) {
      this.broken.add(checksum);
      this.log(`Bild ${checksum.slice(0, 8)} einer Oberfläche nicht lesbar: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  /** Puts the picture at the end of the row and lets go of the ones that were not used for the longest time. */
  private keep(checksum: string, pixels: SurfacePixels): void {
    this.decoded.delete(checksum);
    this.decoded.set(checksum, pixels);
    let total = 0;
    for (const p of this.decoded.values()) total += p.width * p.height;
    for (const [old, p] of this.decoded) {
      if (total <= KEEP_PIXELS || old === checksum) break;
      this.decoded.delete(old);
      total -= p.width * p.height;
    }
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Decodes with the decoder of the page. No colour profile is applied, and what is transparent becomes white. */
const decodeInPage: DecodePicture = async (file, { type, width, height }) => {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(file)], { type: `image/${type}` }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  try {
    if (bitmap.width !== width || bitmap.height !== height) throw new Error(`is ${bitmap.width} x ${bitmap.height} pixels large, its header says ${width} x ${height}`);
    const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    return { width, height, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  } finally {
    bitmap.close();
  }
};

const encodeInPage: EncodePicture = async ({ width, height, rgba }, quality) => {
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const file = await canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Uint8Array(await file.arrayBuffer());
};
