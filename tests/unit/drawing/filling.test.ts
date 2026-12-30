// The filling of a view in every output: it lies under the lines, the places where nothing lies stay clear, a page of a tiled print holds only its own points, the
// DXF leaves it out, and no file is ever written without a filling its sheet has.
import { unzlibSync } from "fflate";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { writeSheetDxf } from "../../../app/src/drawing/dxf/sheet/write.ts";
import { textMeasure } from "../../../app/src/drawing/pdf/font.ts";
import { writePdfInWorker } from "../../../app/src/drawing/pdf/job.ts";
import { readPicture } from "../../../app/src/drawing/pdf/picture.ts";
import type { PdfRequest } from "../../../app/src/drawing/pdf/pdf.worker.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { packRows, whiteClearPng } from "../../../app/src/drawing/png/encode.ts";
import { rasterAddress, rasterPoints, shadesOf } from "../../../app/src/drawing/png/filling.ts";
import { makeSheetPng } from "../../../app/src/drawing/png/png.worker.ts";
import type { PaintEnv } from "../../../app/src/drawing/png/raster.ts";
import { reduceSheet } from "../../../app/src/drawing/reduce.ts";
import { checkSheetSvg } from "../../../app/src/drawing/svg/check.ts";
import { writeSheetSvg } from "../../../app/src/drawing/svg/write.ts";
import { TILE_MARGIN_MM, tileArea, tileSheet } from "../../../app/src/drawing/tiles.ts";
import type { SceneMark, SceneRaster, ShadePicture, SheetScene } from "../../../app/src/drawing/types.ts";
import type { SheetPens } from "../../../app/src/screens/main/drawing/sheet-pens.ts";
import { Mark } from "../../../app/src/screens/main/drawing/SheetSvg.tsx";
import { readObjects, readPages } from "./pdf/read.ts";
import { emptyScene, fonts, line, pdfInput, stroke } from "./pdf/scene.ts";

/** Colours that tell every point apart, and white in a block in the middle. */
function picture(columns: number, rows: number, key = "k"): ShadePicture {
  const rgb = new Uint8Array(columns * rows * 3);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const clear = x > columns / 4 && x < columns / 2 && y > rows / 4 && y < rows / 2;
      rgb.set(clear ? [255, 255, 255] : [(x * 7) % 251, (y * 5) % 251, (x + y * 3) % 251], (y * columns + x) * 3);
    }
  }
  return { key, columns, rows, rgb };
}

const rasterOf = (p: ShadePicture, x: number, y: number, width: number, height: number): SceneRaster => ({ kind: "raster", owner: { kind: "view", id: "v" }, key: p.key, columns: p.columns, rows: p.rows, x, y, width, height });

/** The pixels of a PNG and which of them are clear. */
function read(png: Uint8Array): { columns: number; rows: number; rgb: Uint8Array; alpha: Uint8Array } {
  const got = readPicture(png)!;
  return { columns: got.width, rows: got.height, rgb: unzlibSync(got.data), alpha: got.alpha ? unzlibSync(got.alpha) : new Uint8Array(got.width * got.height).fill(255) };
}

/** Undoes the PNG predictor of a PDF image stream. */
function unpredicted(data: Uint8Array, columns: number, rows: number): Uint8Array {
  const line3 = columns * 3;
  const out = new Uint8Array(line3 * rows);
  for (let y = 0; y < rows; y++) {
    expect(data[y * (line3 + 1)]).toBe(4);
    for (let x = 0; x < line3; x++) {
      const a = x >= 3 ? out[y * line3 + x - 3]! : 0;
      const b = y > 0 ? out[(y - 1) * line3 + x]! : 0;
      const c = x >= 3 && y > 0 ? out[(y - 1) * line3 + x - 3]! : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      out[y * line3 + x] = data[y * (line3 + 1) + 1 + x]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
  }
  return out;
}

const images = (pdf: Uint8Array) => [...readObjects(pdf).objects.values()].filter((o) => o.dictionary.includes("/Subtype /Image"));
const plain = { checkMark: false } as const;
const view: SceneMark = stroke([line(20, 20, 120, 20), line(120, 20, 120, 80)], 0.5);

describe("the packed rows", () => {
  it("give back every point, and white is clear in the PNG", () => {
    for (const [columns, rows] of [[1, 1], [2, 5], [61, 37]] as const) {
      const p = picture(columns, rows);
      expect(unpredicted(unzlibSync(packRows(p.rgb, columns, rows)), columns, rows)).toEqual(p.rgb);
      const got = read(whiteClearPng(columns, rows, packRows(p.rgb, columns, rows)));
      expect(got.rgb).toEqual(p.rgb);
      const wrong = [...got.alpha].filter((value, i) => (value === 0) !== (p.rgb[3 * i] === 255 && p.rgb[3 * i + 1] === 255 && p.rgb[3 * i + 2] === 255));
      expect(wrong).toEqual([]);
    }
  });
});

describe("PDF", () => {
  const p = picture(120, 80);
  const scene = emptyScene([rasterOf(p, 20, 20, 100, 60), view]);
  const input = pdfInput(scene, { shade: () => p });

  it("holds the points without loss, in an image where white is masked, under the lines", () => {
    const { bytes } = writeSheetPdf(input, plain);
    const [image] = images(bytes);
    expect(image!.dictionary).toContain("/Width 120 /Height 80 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Mask [255 255 255 255 255 255]");
    expect(image!.dictionary).toContain("/Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 120");
    expect(unpredicted(image!.stream!, 120, 80)).toEqual(p.rgb);
    const page = readPages(bytes)[0]!;
    expect(page.images).toEqual([{ name: "Fi1", matrix: [100, 0, 0, -60, 20, 80] }]);
    expect(page.content.indexOf("/Fi1 Do")).toBeGreaterThan(0);
    expect(page.content.indexOf("/Fi1 Do")).toBeLessThan(page.content.search(/^S$/m));
    expect(writeSheetPdf(input, plain).bytes).toEqual(bytes);
  });

  it("holds one image for two places of the same filling", () => {
    const { bytes } = writeSheetPdf(pdfInput(emptyScene([rasterOf(p, 0, 0, 50, 30), rasterOf(p, 100, 100, 50, 30)]), { shade: () => p }), plain);
    expect(images(bytes)).toHaveLength(1);
    expect(readPages(bytes)[0]!.images.map((i) => i.name)).toEqual(["Fi1", "Fi1"]);
  });

  it("is not written without the filling, or with one that does not fit", () => {
    expect(() => writeSheetPdf(pdfInput(scene), plain)).toThrow(expect.objectContaining({ code: "pending" }));
    expect(() => writeSheetPdf(pdfInput(scene, { shade: () => undefined }), plain)).toThrow(expect.objectContaining({ code: "pending" }));
    for (const wrong of [picture(119, 80), { ...p, rgb: p.rgb.subarray(3) }]) {
      expect(() => writeSheetPdf(pdfInput(scene, { shade: () => wrong }), plain)).toThrow(expect.objectContaining({ code: "badScene" }));
      expect(() => writeSheetSvg(pdfInput(scene, { shade: () => wrong }), plain)).toThrow(expect.objectContaining({ code: "badScene" }));
    }
    expect(() => writeSheetSvg(pdfInput(scene), plain)).toThrow(expect.objectContaining({ code: "pending" }));
    expect(() => rasterPoints({ ...rasterOf(p, 0, 0, 10, 10), part: { left: 100, top: 0, columns: 21, rows: 1 } }, () => p)).toThrow(/outside/);
  });

  it("gets the fillings across to its worker", async () => {
    let request: PdfRequest | undefined;
    const worker = {
      listeners: new Map<string, (event: unknown) => void>(),
      addEventListener(type: string, listener: (event: unknown) => void) {
        this.listeners.set(type, listener);
      },
      postMessage(sent: PdfRequest) {
        request = structuredClone(sent);
        const result = writeSheetPdf({ ...request.input, picture: () => undefined, shade: (key) => request!.shades?.get(key) }, request.options);
        queueMicrotask(() => this.listeners.get("message")!({ data: { ok: true, result } }));
      },
      terminate() {},
    };
    const made = await writePdfInWorker(input, plain, () => worker as unknown as Worker);
    expect(images(made.bytes)).toHaveLength(1);
    expect([...request!.shades!.keys()]).toEqual(["k"]);
    expect([...shadesOf([scene, emptyScene([{ ...rasterOf(picture(2, 2, "other"), 0, 0, 1, 1), screenOnly: true }])], () => p).keys()]).toEqual(["k"]);
  });
});

describe("SVG and PNG", () => {
  const p = picture(60, 40);
  const scene = emptyScene([rasterOf(p, 20, 20, 100, 60), view]);
  const input = pdfInput(scene, { shade: () => p });

  it("puts the filling into the SVG file as a picture with clear places, under the lines", () => {
    const { bytes } = writeSheetSvg(input, plain);
    checkSheetSvg(bytes);
    const text = Buffer.from(bytes).toString("latin1");
    const found = /<image x="20" y="20" width="100" height="60" preserveAspectRatio="none" href="data:image\/png;base64,([^"]+)"\/>/.exec(text)!;
    expect(read(new Uint8Array(Buffer.from(found[1]!, "base64"))).rgb).toEqual(p.rgb);
    expect(found.index).toBeLessThan(text.indexOf("<path"));
    expect(writeSheetSvg(input, plain).bytes).toEqual(bytes);
  });

  it("paints it in colour onto the PNG, before the lines", async () => {
    const calls: string[] = [];
    const env = {
      canvas: () => ({
        setTransform: () => undefined,
        setLineDash: () => undefined,
        fillRect: () => undefined,
        fill: () => calls.push("fill"),
        stroke: () => calls.push("stroke"),
        drawImage: (_image: unknown, x: number, y: number, width: number, height: number) => calls.push(`image ${x} ${y} ${width} ${height}`),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      }),
      path: (d: string) => d,
      picture: async () => "picture",
    } as unknown as PaintEnv<Path2D, ImageBitmap>;
    const made = await makeSheetPng({ scene, fonts, pictures: new Map(), shades: new Map([["k", p]]), dpi: 150, options: plain }, env);
    expect(calls).toEqual(["image 20 20 100 60", "stroke"]);
    // Colour type 2: red, green and blue.
    expect(made.bytes[25]).toBe(2);
    await expect(makeSheetPng({ scene, fonts, pictures: new Map(), dpi: 150, options: plain }, env)).rejects.toThrow(/filling/);
  });
});

describe("tiled and reduced", () => {
  // 1000 x 700 points over 500 x 350 mm on an A2 sheet: two points to a millimetre.
  const p = picture(1000, 700);
  const raster = rasterOf(p, 40, 30, 500, 350);
  const sheet: SheetScene = emptyScene([raster, stroke([line(5, 5, 589, 5), line(589, 5, 589, 415), line(589, 415, 5, 415), line(5, 415, 5, 5)], 0.7)], 594, 420);

  it("cuts the filling on every page to the points that lie there, at their places", () => {
    const tiled = tileSheet(sheet, "A4", textMeasure(fonts));
    const seen = new Uint8Array(p.columns * p.rows);
    let pages = 0;
    tiled.pages.forEach((page, i) => {
      const name = tiled.names[i]!;
      const area = tileArea(tiled.plan, Number(name.slice(1)) - 1, name.charCodeAt(0) - 65);
      for (const mark of page.marks) {
        if (mark.kind !== "raster") continue;
        pages++;
        const part = mark.part ?? { left: 0, top: 0, columns: p.columns, rows: p.rows };
        // Back on the sheet every point lies where it lay.
        expect(mark.x - TILE_MARGIN_MM + area.x).toBeCloseTo(40 + part.left / 2, 6);
        expect(mark.y - TILE_MARGIN_MM + area.y).toBeCloseTo(30 + part.top / 2, 6);
        expect(mark.width).toBeCloseTo(part.columns / 2, 6);
        expect(mark.height).toBeCloseTo(part.rows / 2, 6);
        // It reaches beyond the part of the page by less than one point.
        for (const [over, end] of [[TILE_MARGIN_MM - mark.x, mark.x], [TILE_MARGIN_MM - mark.y, mark.y]]) expect(over, `${end}`).toBeLessThan(0.5);
        expect(mark.x + mark.width - TILE_MARGIN_MM - area.width).toBeLessThan(0.5);
        expect(mark.y + mark.height - TILE_MARGIN_MM - area.height).toBeLessThan(0.5);
        for (let y = part.top; y < part.top + part.rows; y++) seen.fill(1, y * p.columns + part.left, y * p.columns + part.left + part.columns);
        const got = rasterPoints(mark, () => p);
        expect([got.columns, got.rows]).toEqual([part.columns, part.rows]);
        for (const [x, y] of [[0, 0], [part.columns - 1, part.rows - 1]] as const) {
          const from = ((part.top + y) * p.columns + part.left + x) * 3;
          expect([...got.rgb.subarray((y * part.columns + x) * 3, (y * part.columns + x) * 3 + 3)]).toEqual([...p.rgb.subarray(from, from + 3)]);
        }
      }
    });
    expect(pages).toBeGreaterThan(3);
    // Together the pages show every point.
    expect(seen.every((v) => v === 1)).toBe(true);
    const input = pdfInput(tiled.pages[0]!, { shade: () => p });
    const pdf = writeSheetPdf(input, { furtherSheets: tiled.pages.slice(1) }).bytes;
    expect(images(pdf)).toHaveLength(pages);
    for (const page of tiled.pages) checkSheetSvg(writeSheetSvg(pdfInput(page, { shade: () => p })).bytes);
  });

  it("shrinks its place with the sheet and keeps all its points", () => {
    const small = reduceSheet(sheet, "A4", (percent) => `${percent} %`, textMeasure(fonts));
    const [mark] = small.marks.filter((m): m is SceneRaster => m.kind === "raster");
    const factor = mark!.width / 500;
    expect(factor).toBeLessThan(0.6);
    expect(mark!.height).toBeCloseTo(350 * factor, 9);
    expect([mark!.columns, mark!.rows, mark!.part]).toEqual([1000, 700, undefined]);
    expect(images(writeSheetPdf(pdfInput(small, { shade: () => p })).bytes)).toHaveLength(1);
  });
});

describe("DXF", () => {
  it("is the file of the sheet without the filling, and says that it left one out", () => {
    const p = picture(4, 4);
    const filled = writeSheetDxf(emptyScene([rasterOf(p, 20, 20, 100, 60), view]));
    const bare = writeSheetDxf(emptyScene([view]));
    if (!filled.ok || !bare.ok) throw new Error("not written");
    expect(filled.bytes).toEqual(bare.bytes);
    expect([filled.shadingLeftOut, filled.picturesLeftOut, bare.shadingLeftOut]).toEqual([1, 0, 0]);
  });
});

describe("the screen", () => {
  const p = picture(20, 10);
  const mark = rasterOf(p, 5, 6, 20, 10);
  const pens = {} as SheetPens;
  const drawn = (shade?: (key: string) => ShadePicture | undefined) =>
    renderToStaticMarkup(createElement("svg", null, createElement(Mark, { mark, pens, picture: () => undefined, ...(shade ? { shade } : {}) })));

  it("shows the filling with its clear places, takes no clicks with it, and shows nothing while there is none", () => {
    const html = drawn(() => p);
    expect(html).toContain('x="5" y="6" width="20" height="10"');
    expect(html).toContain('pointer-events="none"');
    const data = /href="data:image\/png;base64,([^"]+)"/.exec(html)![1]!;
    expect(read(new Uint8Array(Buffer.from(data, "base64"))).rgb).toEqual(p.rgb);
    expect(drawn()).toBe("<svg></svg>");
    expect(drawn(() => undefined)).toBe("<svg></svg>");
    expect(drawn(() => picture(3, 3))).toBe("<svg></svg>");
  });

  it("makes the address of a picture once", () => {
    const first = rasterAddress(mark, () => p);
    expect(rasterAddress(mark, () => p)).toBe(first);
    expect(rasterAddress({ ...mark, part: { left: 0, top: 0, columns: 2, rows: 2 } }, () => p)).not.toBe(first);
  });
});
