// The PNG of a sheet (app/src/drawing/png): a file written row by row with its resolution, the limit of points, the painting strip by strip from the same shapes as
// the SVG, and the worker that does it. The canvas is stood in for; what it paints is the browser's.
import { describe, expect, it } from "vitest";
import { readPicture } from "../../../../app/src/drawing/pdf/picture.ts";
import { channelsOf, pngBytes, PngTooLarge, PngWriter } from "../../../../app/src/drawing/png/encode.ts";
import { PngFailed, writePngInWorker } from "../../../../app/src/drawing/png/job.ts";
import { makeSheetPng, type PngAnswer, type PngRequest } from "../../../../app/src/drawing/png/png.worker.ts";
import { MAX_PNG_PIXELS, paintSheetPng, pngChoices, pngSize, PngRefused, type PaintContext, type PaintEnv } from "../../../../app/src/drawing/png/raster.ts";
import { sheetShapes } from "../../../../app/src/drawing/svg/shapes.ts";
import { unzlibSync } from "fflate";
import { discLogo, emptyScene, fonts, line, pdfInput, stroke } from "../pdf/scene.ts";

const chunks = (png: Uint8Array): { name: string; data: Buffer }[] => {
  const file = Buffer.from(png);
  const out: { name: string; data: Buffer }[] = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    out.push({ name: file.toString("latin1", at + 4, at + 8), data: file.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return out;
};
const pixelsOf = (png: Uint8Array): Uint8Array => unzlibSync(readPicture(png)!.data);

describe("PNG file", () => {
  it("holds the pixels it was given, row by row in any portions, and the resolution", () => {
    for (const colour of ["gray", "rgb"] as const) {
      const [width, height] = [37, 23];
      const channels = channelsOf(colour);
      const data = Uint8Array.from({ length: width * height * channels }, (_, i) => (i * 7 + (i >> 5)) & 0xff);
      const writer = new PngWriter(width, height, colour, { dpi: 300 });
      writer.rows(data.subarray(0, 0));
      let at = 0;
      for (const rows of [1, 5, 10, 7]) {
        writer.rows(data.subarray(at, at + rows * width * channels));
        at += rows * width * channels;
      }
      const png = writer.finish();
      expect(pixelsOf(png)).toEqual(data);
      const phys = chunks(png).find((c) => c.name === "pHYs")!.data;
      expect([phys.readUInt32BE(0), phys.readUInt32BE(4), phys[8]]).toEqual([11811, 11811, 1]);
      expect(chunks(png).at(-1)!.name).toBe("IEND");
    }
  });

  it("has no resolution and no other word without being asked, and checks its rows", () => {
    const png = pngBytes(2, 1, "gray", Uint8Array.of(0, 255));
    expect(chunks(png).map((c) => c.name)).toEqual(["IHDR", "IDAT", "IEND"]);
    const writer = new PngWriter(4, 2, "gray");
    expect(() => writer.rows(new Uint8Array(3))).toThrow(RangeError);
    expect(() => writer.rows(new Uint8Array(12))).toThrow(RangeError);
    writer.rows(new Uint8Array(4));
    expect(() => writer.finish()).toThrow(/rows of the picture are missing/);
    expect(() => new PngWriter(0, 1, "gray")).toThrow(RangeError);
  });

  it("stops a file that would be larger than allowed", () => {
    const noise = Uint8Array.from({ length: 200 * 200 }, (_, i) => (Math.sin(i) * 43758.5453) & 0xff);
    const writer = new PngWriter(200, 200, "gray", { maxBytes: 4000 });
    expect(() => {
      writer.rows(noise);
      writer.finish();
    }).toThrow(PngTooLarge);
  });
});

describe("PNG sizes", () => {
  it("counts the points of a paper at a resolution", () => {
    expect(pngSize(297, 210, 150)).toEqual({ width: 1754, height: 1240 });
    expect(pngSize(1189, 841, 300)).toEqual({ width: 14043, height: 9933 });
  });

  it("offers every resolution and refuses those with too many points, on both sides of the limit", () => {
    expect(pngChoices(297, 210).map((c) => c.refused)).toEqual([undefined, undefined, undefined]);
    expect(pngChoices(1189, 841).map((c) => [c.dpi, c.refused])).toEqual([[150, undefined], [300, undefined], [600, "tooManyPoints"]]);
    const side = (Math.sqrt(MAX_PNG_PIXELS) / 300) * 25.4;
    expect(pngChoices(side - 1, side - 1)[1]!.refused).toBeUndefined();
    expect(pngChoices(side + 1, side + 1)[1]!.refused).toBe("tooManyPoints");
    // A long narrow strip is too wide for a canvas although its points are few.
    expect(pngChoices(2000, 100)[2]!.refused).toBe("tooManyPoints");
  });
});

interface Call {
  readonly op: string;
  readonly path?: string;
  readonly strip: number;
}

/** A canvas that paints nothing: each row it gives back holds the number of its row in the picture, and it notes what was painted into which strip. */
function fakeEnv() {
  const calls: Call[] = [];
  const canvases: [number, number][] = [];
  const pictures: string[] = [];
  let top = 0;
  let strip = -1;
  const env: PaintEnv<string, string> = {
    canvas(width, height) {
      canvases.push([width, height]);
      const context: PaintContext<string, string> = {
        setTransform: (a, _b, _c, _d, _e, f) => {
          top = -f;
          if (a !== 1) strip++;
        },
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 0,
        lineCap: "butt",
        lineJoin: "miter",
        miterLimit: 0,
        setLineDash: () => undefined,
        fillRect: () => undefined,
        fill: (path) => calls.push({ op: "fill", path, strip }),
        stroke: (path) => calls.push({ op: "stroke", path, strip }),
        drawImage: (image) => calls.push({ op: "image", path: image, strip }),
        getImageData: (_x, _y, w, h) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) data.fill((top + y) % 251, y * w * 4, (y + 1) * w * 4);
          return { data };
        },
      };
      return context;
    },
    path: (d) => d,
    picture: async (image) => {
      pictures.push(image.checksum);
      return image.checksum;
    },
  };
  return { env, calls, canvases, pictures };
}

const sheet = (width = 420, height = 297) => emptyScene([stroke([line(10, 10, 100, 10)]), stroke([line(10, height - 10, 100, height - 10)])], width, height);

describe("PNG painting", () => {
  it("paints strip by strip into one small canvas and puts the strips together without a gap", async () => {
    const { env, calls, canvases } = fakeEnv();
    const done: [number, number][] = [];
    const art = sheetShapes(pdfInput(sheet(297, 210)), { checkMark: false });
    const png = await paintSheetPng(art, 600, env, { onProgress: (a, b) => done.push([a, b]) });
    expect(canvases).toEqual([[7016, 570]]);
    const picture = readPicture(pngBytes(1, 1, "gray", Uint8Array.of(0)))!;
    expect(picture.colorSpace).toBe("DeviceGray");
    const header = chunks(png)[0]!.data;
    expect([header.readUInt32BE(0), header.readUInt32BE(4), header[9]]).toEqual([7016, 4961, 0]);
    expect(done.at(-1)).toEqual([9, 9]);
    // Each line only in the strip it lies in.
    expect(calls.map((c) => c.strip)).toEqual([0, 8]);
    // Every row of the picture says its own number: nothing was left out or painted twice.
    const raw = unzlibSync(Buffer.concat(chunks(png).filter((c) => c.name === "IDAT").map((c) => c.data)));
    const row = new Uint8Array(7016);
    for (let y = 0; y < 4961; y++) {
      expect(raw[y * 7017]).toBe(2);
      for (let x = 0; x < 7016; x += 701) row[x] = (row[x]! + raw[y * 7017 + 1 + x]!) & 0xff;
      expect(row[0]).toBe(y % 251);
      expect(row[701]).toBe(y % 251);
    }
  });

  it("paints in colour when the sheet has a picture, each picture read once", async () => {
    const logo = discLogo(8, 4);
    const image = { kind: "image", owner: { kind: "title", id: "logo" }, picture: { checksum: "c".repeat(64), type: "png", width: 8, height: 4, bytes: logo.length }, x: 1, y: 1, width: 8, height: 4 } as const;
    const { env, calls, pictures } = fakeEnv();
    const png = await paintSheetPng(sheetShapes(pdfInput(emptyScene([image, { ...image, x: 20 }]), { picture: () => logo }), { checkMark: false }), 150, env);
    expect(chunks(png)[0]!.data[9]).toBe(2);
    expect(pictures).toEqual(["c".repeat(64)]);
    expect(calls.filter((c) => c.op === "image")).toHaveLength(2);
  });

  it("refuses too many points before anything is made, and a resolution it does not offer", async () => {
    const { env, canvases } = fakeEnv();
    const art = sheetShapes(pdfInput(sheet(1189, 841)), { checkMark: false });
    await expect(paintSheetPng(art, 600, env)).rejects.toThrow(PngRefused);
    await expect(paintSheetPng(art, 1200 as 600, env)).rejects.toThrow(RangeError);
    expect(canvases).toEqual([]);
  });

  it("makes the picture of a request and names what is missing", async () => {
    const { env } = fakeEnv();
    const image = { kind: "image", owner: { kind: "title", id: "logo" }, picture: { checksum: "d".repeat(64), type: "png", width: 8, height: 4, bytes: 10 }, x: 1, y: 1, width: 8, height: 4 } as const;
    const request: PngRequest = { scene: emptyScene([image]), fonts, pictures: new Map(), dpi: 150, options: {} };
    const made = await makeSheetPng(request, env as never);
    expect(made.missingPictures).toEqual(["d".repeat(64)]);
    expect(made.bytes.subarray(1, 4)).toEqual(new Uint8Array(Buffer.from("PNG")));
  });
});

class FakeWorker {
  readonly posted: PngRequest[] = [];
  terminated = false;
  private readonly listeners = new Map<string, (event: unknown) => void>();
  private readonly answers: PngAnswer[];
  constructor(answers: PngAnswer[]) {
    this.answers = answers;
  }
  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, listener);
  }
  postMessage(request: PngRequest): void {
    this.posted.push(request);
    queueMicrotask(() => this.answers.forEach((data) => this.listeners.get("message")!({ data })));
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe("PNG worker", () => {
  const input = pdfInput(sheet());
  const start = (worker: FakeWorker) => () => worker as unknown as Worker;

  it("hands over the sheet, passes on how far it is and ends the worker", async () => {
    const result = { bytes: Uint8Array.of(1), missingSigns: [], missingPictures: [] };
    const worker = new FakeWorker([{ kind: "progress", done: 1, total: 2 }, { kind: "done", result }]);
    const seen: number[] = [];
    await expect(writePngInWorker(input, 300, { start: start(worker), onProgress: (done) => seen.push(done), checkMark: false })).resolves.toBe(result);
    expect(seen).toEqual([1]);
    expect(worker.posted[0]).toMatchObject({ dpi: 300, options: { checkMark: false } });
    expect(worker.terminated).toBe(true);
  });

  it("ends the worker on a refusal, a cancel and when it takes too long", async () => {
    const refused = new FakeWorker([{ kind: "error", code: "refused", error: "too large" }]);
    await expect(writePngInWorker(input, 600, { start: start(refused) })).rejects.toMatchObject({ code: "refused" });
    const cancel = new AbortController();
    const slow = new FakeWorker([]);
    const running = writePngInWorker(input, 150, { start: start(slow), signal: cancel.signal });
    cancel.abort();
    await expect(running).rejects.toMatchObject({ code: "cancelled" });
    const late = new FakeWorker([]);
    await expect(writePngInWorker(input, 150, { start: start(late), timeout: 5 })).rejects.toThrow(PngFailed);
    expect([refused.terminated, slow.terminated, late.terminated]).toEqual([true, true, true]);
    const gone = new AbortController();
    gone.abort();
    await expect(writePngInWorker(input, 150, { start: () => new FakeWorker([]) as unknown as Worker, signal: gone.signal })).rejects.toMatchObject({ code: "cancelled" });
  });
});
