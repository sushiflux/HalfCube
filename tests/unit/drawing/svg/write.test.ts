// The SVG of a sheet (app/src/drawing/svg): true size, the same lines as the PDF, letters as outlines, pictures inside the file, the same bytes for the same input,
// and nothing a text of the drawing could do to the file. The check the desktop program applies accepts what is written and nothing beyond it.
import { describe, expect, it } from "vitest";
import type { FlatCurve } from "../../../../app/src/drawing/curves.ts";
import { textMeasure } from "../../../../app/src/drawing/pdf/font.ts";
import { writeSheetPdf } from "../../../../app/src/drawing/pdf/write.ts";
import { checkSheetSvg, MAX_SVG_BYTES } from "../../../../app/src/drawing/svg/check.ts";
import { PdfError, sheetShapes } from "../../../../app/src/drawing/svg/shapes.ts";
import { writeSheetSvg } from "../../../../app/src/drawing/svg/write.ts";
import { readPages, type Segment } from "../pdf/read.ts";
import { discLogo, emptyScene, fonts, line, pdfInput, pngOf, stroke, text, worktopScene } from "../pdf/scene.ts";
import { readSvg } from "./read.ts";

const plain = { checkMark: false } as const;
const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("latin1");
const svgOf = (scene: ReturnType<typeof emptyScene>, options: { checkMark?: boolean } = plain, picture: (checksum: string) => Uint8Array | undefined = () => undefined) =>
  writeSheetSvg(pdfInput(scene, { picture }), options);

const curves: FlatCurve[] = [
  line(10, 10, 60, 10),
  { kind: "arc", center: { x: 60, y: 30 }, radius: 20, start: { x: 60, y: 10 }, end: { x: 80, y: 30 }, clockwise: true },
  { kind: "circle", center: { x: 120, y: 60 }, radius: 25 },
  { kind: "ellipse", center: { x: 200, y: 80 }, major: { x: 0.6, y: 0.8 }, longRadius: 40, shortRadius: 15 },
  { kind: "ellipseArc", center: { x: 200, y: 160 }, major: { x: 1, y: 0 }, longRadius: 30, shortRadius: 10, start: { x: 230, y: 160 }, end: { x: 170, y: 160 } },
  { kind: "spline", degree: 3, periodic: false, poles: [{ x: 20, y: 200 }, { x: 40, y: 150 }, { x: 70, y: 250 }, { x: 90, y: 200 }], weights: [1, 2, 1, 1], knots: [0, 1], multiplicities: [4, 4] },
];

const near = (a: Segment, b: Segment): boolean =>
  [a.from, ...a.controls, a.to].length === [b.from, ...b.controls, b.to].length &&
  [a.from, ...a.controls, a.to].every((p, i) => Math.hypot(p[0] - [b.from, ...b.controls, b.to][i]![0], p[1] - [b.from, ...b.controls, b.to][i]![1]) < 2e-5);
const same = (a: readonly Segment[], b: readonly Segment[]): boolean => a.length === b.length && a.every((s, i) => near(s, b[i]!));

describe("SVG: size and lines", () => {
  it("says the paper in mm and counts in mm", () => {
    for (const [width, height] of [[297, 210], [841, 1189], [279.4, 215.9]] as const) {
      const { bytes } = svgOf(emptyScene([], width, height));
      expect(latin1(bytes)).toContain(`width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}"`);
      expect(checkSheetSvg(bytes)).toEqual({ width, height });
    }
  });

  it("draws every line exactly where the PDF draws it, with its width and dashes", () => {
    const scene = emptyScene([stroke(curves, 0.5), stroke([line(0, 0, 5, 0)], 0.25, [2.4, 1.2]), { kind: "fill", owner: { kind: "frame" }, points: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 3 }] }]);
    const painted = readPages(writeSheetPdf(pdfInput(scene), plain).bytes)[0]!.painted;
    const { paths } = readSvg(svgOf(scene).bytes);
    expect(paths).toHaveLength(painted.length);
    expect(painted.filter((one, i) => !same(paths[i]!.segments, one.segments))).toEqual([]);
    expect(paths.map((p) => (p.fill ? "f" : "S"))).toEqual(painted.map((p) => p.op));
    expect(paths.filter((p) => !p.fill).map((p) => [p.width, p.dash])).toEqual(painted.filter((p) => p.op === "S").map((p) => [p.width, p.dash]));
  });

  it("draws every line of a whole sheet like the PDF, the line of 50 mm included", () => {
    const logo = discLogo(40, 20);
    const scene = worktopScene({ checksum: "a".repeat(64), type: "png", width: 40, height: 20, bytes: logo.length });
    const painted = readPages(writeSheetPdf(pdfInput(scene, { picture: () => logo })).bytes)[0]!.painted;
    const paths = readSvg(svgOf(scene, {}, () => logo).bytes).paths;
    const left = [...paths];
    const notFound = painted.filter((one) => {
      const at = left.findIndex((p) => same(p.segments, one.segments));
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
    expect(notFound).toEqual([]);
    // What is left are the letters.
    expect(left.every((p) => p.fill)).toBe(true);
    expect(left.length).toBeGreaterThan(200);
  });

  it("makes a round dot of a point and leaves out what is only for the screen", () => {
    const hint = { ...text("nur hier", 10, 10), screenOnly: true as const };
    const { paths } = readSvg(svgOf(emptyScene([hint, stroke([{ kind: "point", at: { x: 7, y: 8 } }], 0.5)])).bytes);
    expect(paths).toHaveLength(1);
    const points = paths[0]!.segments.map((s) => s.to);
    expect(Math.max(...points.map(([x, y]) => Math.abs(Math.hypot(x - 7, y - 8) - 0.25)))).toBeLessThan(1e-3);
  });
});

describe("SVG: letters", () => {
  const measure = textMeasure(fonts);
  const boxOf = (scene: ReturnType<typeof emptyScene>) => {
    const shapes = sheetShapes(pdfInput(scene), plain).shapes;
    return { x0: Math.min(...shapes.map((s) => s.box.x0)), y0: Math.min(...shapes.map((s) => s.box.y0)), x1: Math.max(...shapes.map((s) => s.box.x1)), y1: Math.max(...shapes.map((s) => s.box.y1)) };
  };

  it("sets a text as high and as wide as the sheet measures it, from the start, the middle or the end", () => {
    const width = measure("HIHIH", 10, false);
    for (const [anchor, from] of [["start", 0], ["middle", -width / 2], ["end", -width]] as const) {
      const box = boxOf(emptyScene([text("HIHIH", 100, 50, { height: 10, anchor })]));
      expect(box.y0).toBeCloseTo(40, 1);
      expect(box.y1).toBeCloseTo(50, 1);
      expect(box.x0).toBeGreaterThan(100 + from - 0.01);
      expect(box.x1).toBeLessThan(100 + from + width + 0.01);
      expect(box.x1 - box.x0).toBeGreaterThan(width * 0.8);
    }
  });

  it("turns upright text so that it reads from below", () => {
    const width = measure("HIHIH", 10, true);
    const box = boxOf(emptyScene([text("HIHIH", 100, 100, { height: 10, upright: true, bold: true })]));
    expect(box.x0).toBeCloseTo(90, 1);
    expect(box.x1).toBeCloseTo(100, 1);
    expect(box.y1).toBeLessThan(100.01);
    expect(box.y0).toBeGreaterThan(100 - width - 0.01);
    expect(box.y1 - box.y0).toBeGreaterThan(width * 0.8);
  });

  it("draws the signs the font lacks as lines and says which signs no font has", () => {
    const made = svgOf(emptyScene([text("\u2300 8 \u25a1 漢", 10, 10)]));
    expect(made.missingSigns).toEqual(["漢"]);
    expect(latin1(made.bytes)).toContain('stroke-linejoin="miter"');
    checkSheetSvg(made.bytes);
  });
});

describe("SVG: what a drawing says can do nothing to the file", () => {
  const attacks = ['</svg><script>alert(1)</script>', '"/><image href="https://example.com/x.png"/>', "<!DOCTYPE x [<!ENTITY a SYSTEM \"file:///c:/\">]>&a;", "a\nb\r\nc\u0000\u0007", "{\\f}^%% \u202e gnp.exe", "onload=alert(1) javascript:x", "]]><![CDATA[", "-->"];

  it("writes letters as outlines only: no character of a text is in the file", () => {
    const made = svgOf(emptyScene(attacks.map((value, i) => text(value, 10, 10 + 8 * i))));
    const file = latin1(made.bytes);
    for (const word of ["script", "alert", "onload", "javascript", "example.com", "DOCTYPE", "ENTITY", "CDATA", "file:", "gnp.exe", "-->"]) expect(file).not.toContain(word);
    expect(file.match(/<\/svg>/g)).toHaveLength(1);
    expect(checkSheetSvg(made.bytes)).toEqual({ width: 420, height: 297 });
  });

  const sound = latin1(svgOf(emptyScene([stroke([line(1, 1, 2, 2)])])).bytes);
  const bytes = (value: string): Uint8Array => new Uint8Array(Buffer.from(value, "latin1"));
  const inserted = (element: string): Uint8Array => bytes(sound.replace("</g>\n</svg>", `${element}\n</g>\n</svg>`));

  it("the check refuses everything that is not one of the written elements", () => {
    checkSheetSvg(bytes(sound));
    for (const element of [
      "<script>alert(1)</script>",
      '<path fill="#000" stroke="none" d="M0 0" onload="alert(1)"/>',
      '<path fill="url(https://example.com/a)" stroke="none" d="M0 0"/>',
      '<path fill="#000" stroke="none" d="M0 0" style="x"/>',
      '<image x="0" y="0" width="1" height="1" preserveAspectRatio="none" href="https://example.com/a.png"/>',
      '<image x="0" y="0" width="1" height="1" preserveAspectRatio="none" href="data:image/svg+xml;base64,AAAA"/>',
      '<image x="0" y="0" width="1" height="1" preserveAspectRatio="none" href="data:text/html;base64,AAAA"/>',
      '<image x="0" y="0" width="1" height="1" preserveAspectRatio="none" xlink:href="data:image/png;base64,AAAA"/>',
      '<use href="#a"/>',
      "<foreignObject/>",
      '<a href="javascript:alert(1)">',
      "<style>@import url(https://example.com/a.css);</style>",
      "<!-- a -->",
      "<![CDATA[x]]>",
      "text",
      '<path fill="#000" stroke="none" d="M0 0&#x3c;"/>',
      "</g>",
    ]) {
      expect(() => checkSheetSvg(inserted(element))).toThrow(TypeError);
    }
  });

  it("the check refuses a doctype, a foreign start, a tail and bytes beyond plain text", () => {
    for (const file of [
      `<!DOCTYPE svg>\n${sound}`,
      sound.replace("<svg ", '<svg onload="alert(1)" '),
      sound.replace('viewBox="0 0 420 297">', 'viewBox="0 0 420 297"><script/>'),
      `${sound}<script>alert(1)</script>\n`,
      sound.replace("</svg>\n", "</svg>"),
      sound.replace("</g>\n", "</g>\n<script/>\n"),
      sound.replace('d="M', 'd="\u00ffM'),
      sound.replace('d="M', 'd="\tM'),
      sound.replace('width="420mm"', 'width="420000mm"'),
      "<svg/>",
      "",
    ]) {
      expect(() => checkSheetSvg(bytes(file))).toThrow(TypeError);
    }
    expect(() => checkSheetSvg(new Uint8Array(MAX_SVG_BYTES + 1))).toThrow(/more than/);
  });
});

describe("SVG: pictures, sameness and refusals", () => {
  const logo = discLogo(40, 20);
  const scene = () => emptyScene([{ kind: "image", owner: { kind: "title", id: "logo" }, picture: { checksum: "b".repeat(64), type: "png", width: 40, height: 20, bytes: logo.length }, x: 10, y: 20, width: 40, height: 20 }]);

  it("puts a picture into the file as a PNG of its own, without what else the file of the picture held", () => {
    const secret = pngOf(1, 1, 8, 2, Uint8Array.of(0, 1, 2, 3), [{ name: "tEXt", data: new TextEncoder().encode("Comment\0C:/Users/somebody") }]);
    const made = svgOf(scene(), plain, () => secret);
    const data = /href="data:image\/png;base64,([^"]+)"/.exec(latin1(made.bytes))![1]!;
    const png = Buffer.from(data, "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.toString("latin1")).not.toContain("somebody");
    expect(made.missingPictures).toEqual([]);
    checkSheetSvg(made.bytes);
  });

  it("keeps a see-through picture, and names one that is not there", () => {
    const made = svgOf(scene(), plain, () => logo);
    const png = Buffer.from(/base64,([^"]+)"/.exec(latin1(made.bytes))![1]!, "base64");
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([40, 20, 6]);
    expect(svgOf(scene()).missingPictures).toEqual(["b".repeat(64)]);
    expect(latin1(svgOf(scene()).bytes)).not.toContain("<image");
  });

  it("gives the same bytes for the same sheet", () => {
    expect(svgOf(worktopScene(), {}).bytes).toEqual(svgOf(worktopScene(), {}).bytes);
  });

  it("refuses a sheet that is still being calculated, paper that is none and numbers that are none", () => {
    expect(() => svgOf({ ...emptyScene([]), pending: true })).toThrow(PdfError);
    expect(() => svgOf(emptyScene([], 0, 100))).toThrow(PdfError);
    expect(() => svgOf(emptyScene([], 100, 6000))).toThrow(PdfError);
    expect(() => svgOf(emptyScene([stroke([line(0, 0, Number.NaN, 1)])]))).toThrow(PdfError);
    expect(() => svgOf(emptyScene([stroke([line(0, 0, 1, 1)], 0)]))).toThrow(PdfError);
    expect(() => svgOf(emptyScene([{ kind: "fill", owner: { kind: "frame" }, points: [{ x: 0, y: 0 }, { x: 1, y: Infinity }, { x: 2, y: 2 }] }]))).toThrow(PdfError);
  });
});
