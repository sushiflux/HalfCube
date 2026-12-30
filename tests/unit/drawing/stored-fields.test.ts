// Sheets whose document says more than is drawn of it: a sheet is made of them all the same, on every paper, and what is not known is said and not made up.
import { describe, expect, it } from "vitest";
import type { DrawingSheet, DrawingView } from "../../../app/src/document/types.ts";
import { frameOf, paperSize } from "../../../app/src/drawing/paper.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { DOCUMENT_SCHEMA } from "../../../app/src/document/generated/document-schema.ts";
import { FONTS, inputFor, storedSheet, worktopAsShown } from "./sheet-helpers.ts";

const { sheet } = storedSheet("worktop", "base", worktopAsShown);
const none = { shown: [], omitted: [], sight: [] };
const at = { body: "b900" };
const top = sheet.views.find((v) => v.kind === "top")!, front = sheet.views.find((v) => v.kind === "front")!;
const edge = { kind: "edge" as const, at, edge: "f2:end:l110" };
const mark = { view: top.id, spot: { kind: "edge" as const, at, edge: "f2:end:l110" }, share: 0.5, to: { x: 5, y: -5 } };
const picture = { checksum: "cd".repeat(32), type: "png" as const, width: 30, height: 20, bytes: 999 };

const slanted: DrawingView = { ...none, id: "z500", kind: "auxiliary", from: front.id, letter: "C", facing: { face: { kind: "face", at, face: "f2:end" }, last: { x: 0, y: -0.6, z: 0.8 } } };
const everything: DrawingSheet = {
  ...sheet,
  zones: true,
  title: { ...sheet.title, number: "1", revision: "A", mass: true },
  views: [
    ...sheet.views.map((v) => (v === top ? { ...v, noThreads: true as const, brokenOut: [{ outline: [{ u: 0, v: 0 }, { u: 100, v: 0 }, { u: 0, v: 100 }], depth: 1 }] } : v === front ? { ...v, shorten: { axis: "horizontal" as const, low: 200, high: 200, keep: [{ from: 900, to: 1000 }] } } : v)),
    slanted,
    { ...none, id: "z501", kind: "detail", from: "z500", letter: "D", circle: { u: 0, v: 0, radius: 5 }, scale: { paper: 1, model: 1 } },
    { ...none, id: "z502", kind: "pictorial", explode: { amount: 1, guides: true, noGuide: [at] }, scale: { paper: 1, model: 20 } },
  ],
  dimensions: [
    ...sheet.dimensions.map((d, i) => (i === 0 ? { ...d, decimals: 2, tolerance: { kind: "even" as const, value: 0.5 } } : i === 1 ? { ...d, exact: true as const } : d)),
    { id: "z503", view: front.id, kind: "chamfer", a: { kind: "face", at, face: "f2:end" }, place: { kind: "leader", to: { x: 5, y: -5 } }, was: 2, wasAngle: 45 },
    { id: "z504", view: "z500", kind: "distance", a: edge, b: edge, place: { kind: "row", side: "below", row: 0 }, was: 5 },
  ],
  centres: [{ id: "z505", view: top.id, a: edge }],
  shapes: [{ id: "z506", kind: "circle", centre: { x: 50, y: 50 }, radius: 5 }, { id: "z507", kind: "line", a: { x: 1, y: 1 }, b: { x: 9, y: 9 } }],
  pictures: [{ id: "z508", picture, at: { x: 30, y: 30 }, width: 20 }],
  symbols: [{ id: "z509", kind: "datum", ...mark, letter: "A" }, { id: "z510", kind: "surface", ...mark, process: "any", text: "x" }, { id: "z511", kind: "frame", ...mark, sign: "flatness", value: 0.1 }],
};

describe("a sheet with everything its document can say", () => {
  const scene = buildScene(inputFor("worktop", everything));

  it("is made and can be written, and what has no answer is said", () => {
    expect(scene.marks.length).toBeGreaterThan(100);
    expect(scene.dimensions.get("z503")).toMatchObject({ state: "pending", value: 2 });
    expect(scene.dimensions.get("z504")?.state ?? "unknown").not.toBe("ok");
    expect(scene.marks.every((m) => m.kind !== "text" || !/NaN|undefined/.test(m.text))).toBe(true);
    // Views nobody has calculated are still pending here, and nothing that is pending is written.
    const pdf = writeSheetPdf({ scene: { ...scene, pending: false }, title: "x", fonts: FONTS, picture: () => undefined });
    expect(pdf.bytes.length).toBeGreaterThan(1000);
  });

  it("the plain views and their dimensions are measured as before", () => {
    const plain = buildScene(inputFor("worktop", sheet));
    const values = (s: typeof scene) => sheet.dimensions.map((d) => [s.dimensions.get(d.id)!.state, s.dimensions.get(d.id)!.value]);
    expect(values(scene)).toEqual(values(plain));
    // On the paper only those that measure something, each at the value the sheet shows.
    expect(plain.measures!.map((m) => [m.dimension, m.value])).toEqual(sheet.dimensions.map((d) => [d.id, plain.dimensions.get(d.id)!.value]));
  });
});

describe("the papers", () => {
  const papers = DOCUMENT_SCHEMA.$defs.DrawingSheet.properties.paper.enum as readonly DrawingSheet["paper"][];

  it.each(papers)("a sheet on %s is made both ways", (paper) => {
    for (const landscape of [true, false]) {
      const { width, height } = paperSize(paper, landscape), frame = frameOf(paper, landscape);
      expect(landscape ? width > height : height > width).toBe(true);
      expect(frame.width > 100 && frame.height > 100).toBe(true);
      const scene = buildScene(inputFor("worktop", { ...sheet, paper, landscape }));
      expect([scene.width, scene.height]).toEqual([width, height]);
    }
  });

  it("have the sizes of their standards, and one of its own lies as it says", () => {
    expect(paperSize("A0", false)).toEqual({ width: 841, height: 1189 });
    expect(paperSize("ansiA", false)).toEqual({ width: expect.closeTo(215.9, 9), height: expect.closeTo(279.4, 9) });
    expect(paperSize("archE1", true)).toEqual({ width: expect.closeTo(1066.8, 9), height: expect.closeTo(762, 9) });
    expect(paperSize("custom", true, { width: 700, height: 250 })).toEqual({ width: 700, height: 250 });
    expect(frameOf("custom", true, { width: 700, height: 250 })).toEqual({ x: 20, y: 10, width: 670, height: 230 });
  });
});
