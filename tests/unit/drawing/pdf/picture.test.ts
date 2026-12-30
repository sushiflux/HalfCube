// The pictures of a sheet (app/src/drawing/pdf/picture.ts): PNG unpacked and packed again with its transparency, JPEG without anything but the picture, both into
// the PDF; anything else is left out and named. And the way through the worker (job.ts).
import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { writePdfInWorker } from "../../../../app/src/drawing/pdf/job.ts";
import type { PdfAnswer, PdfRequest } from "../../../../app/src/drawing/pdf/pdf.worker.ts";
import { readPicture } from "../../../../app/src/drawing/pdf/picture.ts";
import { PdfError, writeSheetPdf } from "../../../../app/src/drawing/pdf/write.ts";
import type { SceneMark } from "../../../../app/src/drawing/types.ts";
import { readObjects, readPages } from "./read.ts";
import { discLogo, emptyScene, pdfInput, pngOf } from "./scene.ts";

// 16 x 8 pixels, the left half blue, the right half red. The first carries EXIF (camera and author) and a comment, the second is progressive and has a comment.
const JPEG =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4QBQRXhpZgAATU0AKgAAAAgAAgEPAAIAAAANAAAAJgE7AAIAAAATAAAANAAAAABTZWNyZXRDYW1lcmEAAFNlY3JldCBBdXRob3IgTmFtZQAA//4AEHNlY3JldCBjb21tZW50/9sAQwAGBAUGBQQGBgUGBwcGCAoQCgoJCQoUDg8MEBcUGBgXFBYWGh0lHxobIxwWFiAsICMmJykqKRkfLTAtKDAlKCko/9sAQwEHBwcKCAoTCgoTKBoWGigoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgo/8AAEQgACAAQAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8A8qroKKK93jb/AJcf9vf+2nucDf8AL/8A7d/9uP/Z";
const PROGRESSIVE =
  "/9j/4AAQSkZJRgABAQAAAQABAAD//gAQc2VjcmV0IGNvbW1lbnT/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAIABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAUG/8QAFAEBAAAAAAAAAAAAAAAAAAAABP/aAAwDAQACEAMQAAABylAc7//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAQUCP//EABgRAAIDAAAAAAAAAAAAAAAAAAAFQoHB/9oACAEDAQE/AUc60//EABgRAAIDAAAAAAAAAAAAAAAAAAAFQoHB/9oACAECAQE/AXcLw//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEABj8CP//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAT8hP//aAAwDAQACAAMAAAAQ+//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8QZ//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQIBAT8QJ//EABQQAQAAAAAAAAAAAAAAAAAAABD/2gAIAQEAAT8QP//Z";
const jpegBytes = (base64: string): Uint8Array => new Uint8Array(Buffer.from(base64, "base64"));
const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("latin1");

const image = (checksum: string, type: "png" | "jpeg" = "png"): SceneMark => ({ kind: "image", owner: { kind: "title", id: "logo" }, picture: { checksum, type, width: 1, height: 1, bytes: 1 }, x: 10, y: 20, width: 40, height: 12 });

/** The pixels of a PNG read by the writer. */
function pixels(png: Uint8Array): { color: number[]; alpha: number[] | undefined; space: string } {
  const read = readPicture(png)!;
  return { color: [...unzlibSync(read.data)], alpha: read.alpha && [...unzlibSync(read.alpha)], space: read.colorSpace };
}

describe("PDF: PNG", () => {
  it("keeps colour and transparency apart, and undoes every line filter", () => {
    // RGBA, 2 x 5, one line per filter; every pixel comes out as (10, 20, 30, 255) or (40, 50, 60, 128).
    const a = [10, 20, 30, 255];
    const b = [40, 50, 60, 128];
    const lines = [a, b];
    const minus = (x: number[], y: number[]) => x.map((v, i) => (v - y[i]!) & 255);
    const raw = [
      [0, ...a, ...b],
      [1, ...a, ...minus(b, a)],
      [2, ...minus(a, a), ...minus(b, b)],
      [3, ...minus(a, a.map((v) => v >> 1)), ...minus(b, a.map((v, i) => (v + b[i]!) >> 1))],
      // Paeth: the left pixel is the guess for the second one here (up and corner are those of the line before).
      [4, ...minus(a, a), ...minus(b, b)],
    ].flat();
    const out = pixels(pngOf(2, 5, 8, 6, new Uint8Array(raw)));
    expect(out.color).toEqual(Array.from({ length: 5 }, () => lines.flatMap((p) => p.slice(0, 3))).flat());
    expect(out.alpha).toEqual(Array.from({ length: 5 }, () => [255, 128]).flat());
  });

  it("reads palettes with clear entries, one bit per pixel, 16 bits, a clear key colour and interlacing", () => {
    const palette = { name: "PLTE", data: new Uint8Array([255, 0, 0, 0, 255, 0]) };
    expect(pixels(pngOf(3, 1, 1, 3, new Uint8Array([0, 0b01000000]), [palette, { name: "tRNS", data: new Uint8Array([0]) }]))).toEqual({
      color: [255, 0, 0, 0, 255, 0, 255, 0, 0],
      alpha: [0, 255, 0],
      space: "DeviceRGB",
    });
    expect(pixels(pngOf(2, 1, 16, 0, new Uint8Array([0, 0x12, 0x34, 0xff, 0xff]), [{ name: "tRNS", data: new Uint8Array([0xff, 0xff]) }]))).toEqual({
      color: [0x12, 0xff],
      alpha: [255, 0],
      space: "DeviceGray",
    });
    // Interlaced 2 x 2: pass 1 holds (0,0), pass 6 (1,0), pass 7 the second line.
    expect(pixels(pngOf(2, 2, 8, 0, new Uint8Array([0, 1, 0, 2, 0, 3, 4]), [], 1)).color).toEqual([1, 2, 3, 4]);
    expect(pixels(pngOf(1, 1, 8, 2, new Uint8Array([0, 1, 2, 3]))).alpha).toBeUndefined();
  });

  it("refuses what is broken, too large or swells beyond its size", () => {
    expect(readPicture(pngOf(2, 2, 8, 0, new Uint8Array([0, 1, 2])))).toBeUndefined();
    expect(readPicture(pngOf(1, 1, 8, 0, new Uint8Array(5_000_000)))).toBeUndefined();
    expect(readPicture(pngOf(5000, 1, 8, 0, new Uint8Array(5001)))).toBeUndefined();
    expect(readPicture(pngOf(1, 1, 8, 0, new Uint8Array([9, 1])))).toBeUndefined();
    expect(readPicture(pngOf(1, 1, 3, 0, new Uint8Array([0, 1])))).toBeUndefined();
    expect(readPicture(pngOf(1, 1, 8, 3, new Uint8Array([0, 1])))).toBeUndefined();
    expect(readPicture(discLogo(8, 8).subarray(0, 40))).toBeUndefined();
    expect(readPicture(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeUndefined();
  });
});

describe("PDF: JPEG", () => {
  it.each([
    ["baseline with EXIF", JPEG],
    ["progressive", PROGRESSIVE],
  ])("takes over a %s picture without recompressing it and without what else the file says", (_name, base64) => {
    const read = readPicture(jpegBytes(base64))!;
    expect(read).toMatchObject({ width: 16, height: 8, colorSpace: "DeviceRGB", filter: "DCTDecode" });
    expect(latin1(read.data)).not.toMatch(/Secret|secret|Exif/);
    expect([...read.data.subarray(0, 2), ...read.data.subarray(-2)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
  });

  it("refuses a cut off file", () => {
    expect(readPicture(jpegBytes(JPEG).subarray(0, 200))).toBeUndefined();
    expect(readPicture(jpegBytes(PROGRESSIVE).subarray(0, -2))).toBeUndefined();
  });
});

describe("PDF: pictures on the sheet", () => {
  it("places them, writes a transparent one with its mask and each picture once", () => {
    const logo = discLogo(40, 12);
    const files: Record<string, Uint8Array> = { a: logo, b: jpegBytes(JPEG) };
    const result = writeSheetPdf(pdfInput(emptyScene([image("a"), image("b", "jpeg"), image("a")]), { picture: (c) => files[c] }), { checkMark: false });
    expect(result.missingPictures).toEqual([]);
    const [page] = readPages(result.bytes);
    expect(page!.images.map((i) => i.name)).toEqual(["Im1", "Im2", "Im1"]);
    // The unit square of the picture: its lower left corner at the bottom of the box, and upwards on the page.
    expect(page!.images[0]!.matrix).toEqual([40, 0, 0, -12, 10, 32]);
    const images = [...readObjects(result.bytes).objects.values()].filter((o) => o.dictionary.includes("/Subtype /Image"));
    expect(images).toHaveLength(3);
    expect(images.filter((o) => o.dictionary.includes("/SMask"))).toHaveLength(1);
  });

  it("writes the sheet without a picture that is missing or unreadable, and says which", () => {
    const result = writeSheetPdf(pdfInput(emptyScene([image("gone"), image("bad")]), { picture: (c) => (c === "bad" ? new Uint8Array(100) : undefined) }));
    expect(result.missingPictures).toEqual(["gone", "bad"]);
    expect(readPages(result.bytes)[0]!.images).toEqual([]);
  });
});

describe("PDF: the worker", () => {
  /** Stands for the worker: runs the real worker file with the message it is sent, after a structured copy as between threads. */
  async function fakeWorker(): Promise<{ worker: Worker; ended: () => boolean }> {
    let ended = false;
    const listeners = new Map<string, (event: unknown) => void>();
    let onRequest: ((event: { data: PdfRequest }) => void) | undefined;
    const scope = globalThis as unknown as Record<string, unknown>;
    scope.addEventListener = (_type: string, listener: (event: { data: PdfRequest }) => void) => (onRequest = listener);
    scope.postMessage = (answer: PdfAnswer) => queueMicrotask(() => listeners.get("message")!({ data: structuredClone(answer) }));
    const { vi } = await import("vitest");
    vi.resetModules();
    await import("../../../../app/src/drawing/pdf/pdf.worker.ts");
    delete scope.addEventListener;
    delete scope.postMessage;
    const worker = {
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      postMessage: (request: PdfRequest) => {
        const data = structuredClone(request);
        queueMicrotask(() => {
          scope.postMessage = (answer: PdfAnswer) => queueMicrotask(() => listeners.get("message")!({ data: answer }));
          onRequest!({ data });
          delete scope.postMessage;
        });
      },
      terminate: () => (ended = true),
    } as unknown as Worker;
    return { worker, ended: () => ended };
  }

  const logo = discLogo(20, 6);

  it("gets the scene and its pictures, answers the same bytes as the direct way, and is ended", async () => {
    const input = pdfInput(emptyScene([image("a")]), { picture: () => logo });
    const { worker, ended } = await fakeWorker();
    const result = await writePdfInWorker(input, { language: "de" }, () => worker);
    expect(Buffer.from(result.bytes).equals(Buffer.from(writeSheetPdf(input, { language: "de" }).bytes))).toBe(true);
    expect(ended()).toBe(true);
  });

  it("passes on why a sheet cannot be written, and writes here where there are no workers", async () => {
    const pending = pdfInput({ ...emptyScene([]), pending: true });
    const { worker } = await fakeWorker();
    await expect(writePdfInWorker(pending, {}, () => worker)).rejects.toMatchObject({ name: "PdfError", code: "pending" });
    await expect(writePdfInWorker(pending, {}, () => null)).rejects.toBeInstanceOf(PdfError);
  });

  it("gives up on a worker that does not answer", async () => {
    let ended = false;
    const silent = { addEventListener: () => undefined, postMessage: () => undefined, terminate: () => (ended = true) } as unknown as Worker;
    await expect(writePdfInWorker(pdfInput(emptyScene([])), {}, () => silent, 20)).rejects.toThrow("not written within");
    expect(ended).toBe(true);
  });
});
