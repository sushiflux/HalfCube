// Scenes made by hand for the tests of the PDF writer: the sheet of the worktop from its stored answers (three views at 1:10, a few dimensions, a table and a title
// block), and the pictures such a sheet may carry. The layout here is fixed by hand; it is not the one the program makes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { repoRoot } from "../../../../config/build-info.ts";
import type { FlatCurve, FlatPoint } from "../../../../app/src/drawing/curves.ts";
import type { PdfInput, SceneMark, SceneText, SheetScene } from "../../../../app/src/drawing/types.ts";
import { drawingAnswers } from "../../../fixtures/drawing/drawing-answers.ts";

export const fontBytes = new Uint8Array(readFileSync(join(repoRoot, "app", "src", "assets", "fonts", "Geist-Variable.woff2")));
export const fonts = { regular: fontBytes, bold: fontBytes };

export function emptyScene(marks: SceneMark[], width = 420, height = 297): SheetScene {
  return { width, height, scale: { paper: 1, model: 10 }, marks, views: new Map(), dimensions: new Map(), fields: new Map(), warnings: [], pending: false };
}

export const pdfInput = (scene: SheetScene, more: Partial<PdfInput> = {}): PdfInput => ({ scene, title: "Küchenplatte", fonts, picture: () => undefined, ...more });

const frame = { kind: "frame" } as const;
export const line = (x0: number, y0: number, x1: number, y1: number): FlatCurve => ({ kind: "line", start: { x: x0, y: y0 }, end: { x: x1, y: y1 } });
export const stroke = (curves: FlatCurve[], width = 0.25, dash?: number[]): SceneMark => ({ kind: "stroke", owner: frame, curves, width, ...(dash ? { dash } : {}) });
export const text = (value: string, x: number, y: number, more: Partial<Omit<SceneText, "kind" | "owner" | "text" | "at">> = {}): SceneText => ({
  kind: "text",
  owner: frame,
  text: value,
  at: { x, y },
  height: 3.5,
  anchor: "start",
  bold: false,
  ...more,
});

/** A view of the engine (x right, y up, mm of the model) put on the sheet at 1:`scale` with its upper left corner at (left, top). */
function view(kind: "top" | "front" | "left", left: number, top: number, scale: number, hidden: boolean): SceneMark[] {
  const lines = drawingAnswers("worktop").view(kind);
  const box = lines.box!;
  const at = (p: FlatPoint): FlatPoint => ({ x: left + (p.x - box.minU) / scale, y: top + (box.maxV - p.y) / scale });
  const place = (c: FlatCurve): FlatCurve => {
    switch (c.kind) {
      case "point":
        return { kind: "point", at: at(c.at) };
      case "line":
        return { kind: "line", start: at(c.start), end: at(c.end) };
      case "circle":
        return { kind: "circle", center: at(c.center), radius: c.radius / scale };
      case "arc":
        return { kind: "arc", center: at(c.center), radius: c.radius / scale, start: at(c.start), end: at(c.end) };
      case "ellipse":
      case "ellipseArc": {
        const major = { x: c.major.x, y: -c.major.y };
        const common = { center: at(c.center), major, longRadius: c.longRadius / scale, shortRadius: c.shortRadius / scale };
        return c.kind === "ellipse" ? { kind: "ellipse", ...common } : { kind: "ellipseArc", ...common, start: at(c.start), end: at(c.end) };
      }
      case "spline":
        return { ...c, poles: c.poles.map(at) };
    }
  };
  return lines.lines
    .filter((l) => l.class !== "smooth" && (l.visible || hidden))
    .map((l): SceneMark => ({ kind: "stroke", owner: { kind: "line", view: kind, entry: l.entry, name: l.name, outline: l.class === "outline" }, curves: [place(l.curve)], width: l.visible ? 0.5 : 0.25, ...(l.visible ? {} : { dash: [2.4, 1.2] }) }));
}

const arrow = (x: number, y: number, dx: number, dy: number): SceneMark => ({
  kind: "fill",
  owner: frame,
  points: [
    { x, y },
    { x: x + 2.5 * dx - 0.42 * dy, y: y + 2.5 * dy + 0.42 * dx },
    { x: x + 2.5 * dx + 0.42 * dy, y: y + 2.5 * dy - 0.42 * dx },
  ],
});

/** A horizontal dimension from x0 to x1 at y, with extension lines from `from`. */
function across(x0: number, x1: number, y: number, from: number, value: string): SceneMark[] {
  const under = y > from ? 1.5 : -1.5;
  return [stroke([line(x0, from, x0, y + under)]), stroke([line(x1, from, x1, y + under)]), stroke([line(x0, y, x1, y)]), arrow(x0, y, 1, 0), arrow(x1, y, -1, 0), text(value, (x0 + x1) / 2, y - 1, { anchor: "middle" })];
}

/** A vertical dimension from y0 to y1 at x, with extension lines from `from`. */
function down(y0: number, y1: number, x: number, from: number, value: string): SceneMark[] {
  const beyond = x > from ? 1.5 : -1.5;
  return [stroke([line(from, y0, x + beyond, y0)]), stroke([line(from, y1, x + beyond, y1)]), stroke([line(x, y0, x, y1)]), arrow(x, y0, 0, 1), arrow(x, y1, 0, -1), text(value, x - 1, (y0 + y1) / 2, { anchor: "middle", upright: true })];
}

export function worktopScene(logo?: { checksum: string; type: "png" | "jpeg"; width: number; height: number; bytes: number }): SheetScene {
  // Top view 246 x 60 mm at (40, 55), front view 246 x 3.8 mm above it (third side up), left view 60 x 3.8 mm beside the top view.
  const marks: SceneMark[] = [stroke([line(20, 10, 410, 10), line(410, 10, 410, 287), line(410, 287, 20, 287), line(20, 287, 20, 10)], 0.7)];
  marks.push(...view("top", 45, 50, 10, false), ...view("front", 45, 145, 10, true), ...view("left", 320, 145, 10, true));
  marks.push(...across(45, 291, 122, 110, "2460"), ...down(50, 110, 33, 45, "600"), ...across(45, 65, 40, 50, "200"), ...across(65, 149, 40, 50, "840"), ...down(56, 104, 302, 291, "480"), ...across(320, 380, 160, 148.8, "600"));
  marks.push(
    text("Draufsicht", 45, 33, { height: 3.5, bold: true }),
    text("4× R10", 105, 80, { anchor: "middle", height: 3.5 }),
    text("⌀ 35  Ø 35  □ 60  ±0,5  90°", 45, 135),
    text("Вид сверху: столешница кухонная, ёж Щука", 45, 170),
    text("Vista superior · Vue de dessus · Vista dall’alto · ¿Año? «cœur»", 45, 177),
  );
  // Table of openings.
  const rows = [
    ["Nr.", "Ausschnitt, durchgehend", "ab links", "ab vorn", "Breite", "Tiefe", "Ecken"],
    ["1", "Spüle", "200", "60", "840", "480", "R10"],
    ["2", "Kochfeld", "1400", "55", "560", "490", "R5"],
  ];
  const columns = [45, 57, 105, 127, 149, 171, 193, 215];
  rows.forEach((row, i) => row.forEach((cell, k) => marks.push(text(cell, columns[k]! + 2, 200 + 7 * i - 1.75, { height: 2.5, bold: i === 0 }))));
  for (let i = 0; i <= rows.length; i++) marks.push(stroke([line(45, 193 + 7 * i, 215, 193 + 7 * i)]));
  for (const x of columns) marks.push(stroke([line(x, 193, x, 214)]));
  // Title block, 180 x 44 mm at the lower right.
  marks.push(stroke([line(230, 243, 410, 243), line(410, 243, 410, 287), line(410, 287, 230, 287), line(230, 287, 230, 243)], 0.5), stroke([line(230, 258, 410, 258), line(230, 272, 410, 272)]), stroke([line(340, 258, 340, 287)]));
  marks.push(
    text("Benennung", 233, 247, { height: 1.8 }),
    text("Küchenplatte, geölt", 233, 255, { height: 7, bold: true }),
    text("Material", 233, 262, { height: 1.8 }),
    text("Eiche, 38 mm – Kanten ringsum 2 mm gefast", 233, 269),
    text("Maßstab 1:10 · Blatt 1/1 · A3 quer · Maße in mm", 233, 281),
    text("Änderung Ärger Öl Über Füße", 343, 266, { height: 2.5 }),
    text("HalfCube", 405, 281, { anchor: "end", height: 5, bold: true }),
  );
  if (logo) marks.push({ kind: "image", owner: { kind: "title", id: "logo" }, picture: logo, x: 372, y: 246, width: 34, height: 9 });
  marks.push({ kind: "text", owner: frame, text: "nur am Bildschirm", at: { x: 200, y: 20 }, height: 5, anchor: "middle", bold: false, screenOnly: true });
  return emptyScene(marks);
}

// ------------------------------------------------------------------------------------------------ pictures

const chunk = (name: string, data: Uint8Array): Uint8Array => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(name, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};

/** A PNG from the raw lines of its pixels (each already with its filter byte in front). */
export function pngOf(width: number, height: number, depth: number, type: number, raw: Uint8Array, more: { name: string; data: Uint8Array }[] = [], interlace = 0): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, type, 0, 0, interlace], 8);
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), ...more.map((m) => chunk(m.name, m.data)), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]),
  );
}

/** A logo with soft edges: a disc on a clear ground (RGBA). */
export function discLogo(width: number, height: number): Uint8Array {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const inside = Math.hypot(x - width / 2, y - height / 2) < height * 0.45;
      const bar = x > width * 0.72 && y > height * 0.3 && y < height * 0.7;
      raw.set(inside ? [204, 34, 68, 255] : bar ? [30, 40, 50, 160] : [255, 255, 255, 0], y * (1 + width * 4) + 1 + x * 4);
    }
  return pngOf(width, height, 8, 6, raw);
}
