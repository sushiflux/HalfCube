// The model limits (owner, 2026-11-29): every length and coordinate at most 500 m, at most 10000 constraints and 10000 points,
// lines and circles per sketch. The document check names them, the typed value fields refuse beyond them with a text that
// names the limit in the document unit, and a file over a limit is refused with the limit (HC-FILE-006).
import { describe, expect, it, vi } from "vitest";
import { formatLengthLimit, parseQuantity } from "../../../app/src/document/quantity.ts";
import {
  MAX_MODEL_EXTENT_MM,
  MAX_SKETCH_CONSTRAINTS,
  MAX_SKETCH_GEOMETRY,
  lengthUnitOfDocument,
  modelLimitFindings,
  sketchLimitFindings,
  withinModelExtent,
} from "../../../app/src/document/model-limits.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, LengthUnit, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DocumentCheckFailure, createFileEngine } from "../../../app/src/files/file-engine.ts";
import { problemFromDocumentCheck, problemText as fileProblemText } from "../../../app/src/files/problem.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText, quantityErrorText } from "../../../app/src/model/texts.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "../model/solve-link.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const deg = (value: number) => ({ value, unit: "deg" as const });

const square: SketchData = {
  points: [
    { id: "p1", x: 0, y: 0 },
    { id: "p2", x: 10, y: 0 },
    { id: "p3", x: 10, y: 10 },
    { id: "p4", x: 0, y: 10 },
  ],
  lines: [
    { id: "l1", p1: "p1", p2: "p2", construction: false },
    { id: "l2", p1: "p2", p2: "p3", construction: false },
    { id: "l3", p1: "p3", p2: "p4", construction: false },
    { id: "l4", p1: "p4", p2: "p1", construction: false },
  ],
  circles: [],
  constraints: [],
};

const withSketch = (s: SketchData, extrude: Parameters<typeof document>[1] = {}): HalfCubeDocument => document(structuredClone(s), extrude);
const pointAt = (x: number): SketchData => ({ ...structuredClone(square), points: square.points.map((p) => (p.id === "p2" ? { ...p, x } : p)) });

describe("the limit constants", () => {
  it("are the owner's decision of 2026-11-29, from the protocol", () => {
    expect(MAX_MODEL_EXTENT_MM).toBe(500_000);
    expect(MAX_SKETCH_CONSTRAINTS).toBe(10_000);
    expect(MAX_SKETCH_GEOMETRY).toBe(10_000);
    expect(withinModelExtent(500_000)).toBe(true);
    expect(withinModelExtent(-500_000)).toBe(true);
    expect(withinModelExtent(500_000.001)).toBe(false);
    expect(withinModelExtent(Number.POSITIVE_INFINITY)).toBe(false);
    expect(withinModelExtent(Number.NaN)).toBe(false);
  });
});

describe("the document check names the model limits", () => {
  it("a point at 500000 mm passes, 500000.001 mm and 1e170 mm are refused by the schema with the limit", () => {
    expect(documentProblems(withSketch(pointAt(500_000)))).toEqual([]);
    const over = documentProblems(withSketch(pointAt(500_000.001)));
    expect(over).toEqual(["document.timeline[0].sketch.points[1].x must be at most 500000, got 500000.001."]);
    expect(documentProblems(withSketch(pointAt(-1e170)))[0]).toContain("must be at least -500000");
  });

  it("a radius beyond the limit is refused", () => {
    const s: SketchData = { ...structuredClone(square), circles: [{ id: "c1", center: "p1", radius: 500_000.001, construction: false }] };
    expect(documentProblems(withSketch(s))).toEqual(["document.timeline[0].sketch.circles[0].radius must be at most 500000, got 500000.001."]);
  });

  it("a length dimension and an extrusion distance beyond the limit are refused, an angle is not a length", () => {
    const dim = (value: ReturnType<typeof mm> | ReturnType<typeof deg>, kind: "distance" | "angle" = "distance"): SketchData => ({
      ...structuredClone(square),
      constraints: [{ id: "d1", kind, refs: kind === "angle" ? ["l1", "l2"] : ["l1"], value, driving: true, label: { x: 0, y: 0 } }],
    });
    expect(documentProblems(withSketch(dim(mm(500_000))))).toEqual([]);
    expect(documentProblems(withSketch(dim(mm(-500_000.001))))).toEqual([
      "document.timeline[0].sketch.constraints[0].value.value is 500000.001 mm in absolute value; every length and coordinate may be at most 500000 mm (500 m).",
    ]);
    expect(documentProblems(withSketch(dim(deg(600_000), "angle")))).toEqual([]);
    expect(documentProblems(withSketch(square, { distance: 500_000 }))).toEqual([]);
    expect(documentProblems(withSketch(square, { distance: 500_000.001 }))).toEqual([
      "document.timeline[1].distance.value is 500000.001 mm in absolute value; every length and coordinate may be at most 500000 mm (500 m).",
    ]);
  });

  it("10000 constraints pass, 10001 are refused; the same for points, lines and circles", () => {
    const constraints = (n: number): SketchData => ({
      ...structuredClone(square),
      constraints: Array.from({ length: n }, (_, i) => ({ id: `k${i + 1}`, kind: "horizontal" as const, refs: ["l1"] })),
    });
    expect(sketchLimitFindings(constraints(10_000), "sketch")).toEqual([]);
    expect(sketchLimitFindings(constraints(10_001), "sketch")).toEqual([
      { what: "sketchConstraints", path: "sketch.constraints", actual: 10_001, allowed: 10_000, inSchema: false },
    ]);
    const points = (n: number): SketchData => ({ points: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, x: i, y: 0 })), lines: [], circles: [], constraints: [] });
    expect(sketchLimitFindings(points(10_000), "sketch")).toEqual([]);
    expect(documentProblems(withSketch(points(10_001)))).toContain(
      "document.timeline[0].sketch has 10001 points, lines and circles; a sketch may have at most 10000.",
    );
  });

  it("the walk is tolerant: garbage gives no findings and no exception, the unit defaults to mm", () => {
    for (const junk of [null, 3, "x", [], { timeline: 7 }, { timeline: [{ type: "sketch", sketch: { points: [null, { x: "a" }] } }] }]) {
      expect(modelLimitFindings(junk)).toEqual([]);
    }
    expect(lengthUnitOfDocument({ settings: { lengthUnit: "ft" } })).toBe("ft");
    expect(lengthUnitOfDocument({ settings: { lengthUnit: "yd" } })).toBe("mm");
    expect(lengthUnitOfDocument(null)).toBe("mm");
  });

  it("the document store refuses a document beyond a limit", () => {
    const store = new DocumentStore(withSketch(square));
    expect(() => store.load(withSketch(pointAt(600_000)))).toThrow(/must be at most 500000/);
  });
});

describe("typed values in the value fields", () => {
  const t = makeState("de").t;
  const en = makeState("en").t;
  const len = (s: string, unit: LengthUnit = "mm") => parseQuantity(s, "length", { settings: { lengthUnit: unit } });

  it("500 m passes, 500.001 m is refused live in every unit, also an extrusion distance with its sign", () => {
    expect(len("500000")).toMatchObject({ ok: true, value: mm(500_000) });
    expect(len("-500 m")).toMatchObject({ ok: true, value: mm(-500_000) });
    expect(len("500000.001")).toMatchObject({ ok: false, error: "tooLarge" });
    expect(len("50000.0001", "cm")).toMatchObject({ ok: false, error: "tooLarge", limitUnit: "cm" });
    expect(len("19685.04", "in")).toMatchObject({ ok: false, error: "tooLarge", limitUnit: "in" });
    expect(len("19685.039", "in")).toMatchObject({ ok: true });
    expect(parseQuantity("-500001", "length", { sign: "nonZero" })).toMatchObject({ ok: false, error: "tooLarge" });
  });

  it("the text names the limit in the document unit, in German and English", () => {
    const fail = (s: string, unit: LengthUnit) => {
      const r = len(s, unit);
      if (r.ok) throw new Error("expected a refusal");
      return r;
    };
    expect(quantityErrorText(t, fail("600", "m"), "length", true)).toBe("Der Wert ist zu groß. Längen sind bis 500 m möglich, Winkel bis 3600°.");
    expect(quantityErrorText(t, fail("600000", "mm"), "length", true)).toBe("Der Wert ist zu groß. Längen sind bis 500000 mm möglich, Winkel bis 3600°.");
    expect(quantityErrorText(t, fail("2000", "ft"), "length", true)).toBe("Der Wert ist zu groß. Längen sind bis 1640,419 ft möglich, Winkel bis 3600°.");
    expect(quantityErrorText(en, fail("20000", "in"), "length")).toBe("The value is too large. Lengths up to 19685.039 in and angles up to 3600° are possible.");
    expect(quantityErrorText(en, fail("60000", "cm"), "length")).toBe("The value is too large. Lengths up to 50000 cm and angles up to 3600° are possible.");
  });

  it("formatLengthLimit rounds down, so the text never names more than is allowed", () => {
    expect(formatLengthLimit(500_000, "mm")).toBe("500000 mm");
    expect(formatLengthLimit(500_000, "cm")).toBe("50000 cm");
    expect(formatLengthLimit(500_000, "m")).toBe("500 m");
    expect(formatLengthLimit(500_000, "in")).toBe("19685.039 in");
    expect(formatLengthLimit(500_000, "ft", true)).toBe("1640,419 ft");
  });
});

describe("the problem extent_exceeded", () => {
  it("names the reach and the limit in the document unit", () => {
    const problem = { code: "extent_exceeded" as const, message: "engine text", refs: ["p3"], values: { extent: 800_000, allowed: 500_000 } };
    const de = problemText(makeState("de").t, problem, () => "Punkt", { settings: { lengthUnit: "m" }, decimalComma: true });
    expect(de).toBe("Die Geometrie (Punkt) reicht 800 m weit vom Ursprung. Jeder Punkt des Modells darf in jeder Achse höchstens 500 m vom Ursprung entfernt sein.");
    const en = problemText(makeState("en").t, problem, () => "Point");
    expect(en).toBe("The geometry (Point) reaches 800000 mm from the origin. Every point of the model may be at most 500000 mm from the origin in each axis.");
  });
});

describe("the sketch editor refuses geometry beyond the limit before the engine sees it", () => {
  it("a line to 600 m is rejected with extent_exceeded, nothing is committed and no solve is sent", async () => {
    const link = solveLink();
    const request = vi.spyOn(link, "request");
    const store = new DocumentStore(withSketch(square));
    const editor = await SketchEditorImpl.open({ link, store }, "f1", () => undefined);
    const before = store.getSnapshot();
    const sent = request.mock.calls.length;
    const outcome = await editor.addLine({ x: 0, y: 0 }, { x: 600_000, y: 0 });
    expect(outcome).toMatchObject({ ok: false, reason: "rejected", problem: { code: "extent_exceeded", values: { extent: 600_000, allowed: 500_000 } } });
    expect(request.mock.calls.length).toBe(sent);
    expect(store.getSnapshot()).toBe(before);
    // Within the limit it is a normal edit.
    expect(await editor.addLine({ x: 0, y: 0 }, { x: 500_000, y: 0 })).toEqual({ ok: true });
  });
});

describe("a file over a limit is refused with the limit (HC-FILE-006)", () => {
  // A stand-in engine client whose document.unpack hands back the given history text.
  const engineFor = (history: unknown) => {
    const bytes = new TextEncoder().encode(JSON.stringify(history));
    const client = {
      hello: { documentFormat: 1 },
      request: () => ({ id: 1, reply: Promise.resolve({ message: { history: { offset: 0, byteLength: bytes.byteLength } }, payload: bytes.buffer }) }),
    };
    return createFileEngine(() => client as never);
  };

  it("unpack throws a DocumentCheckFailure that carries the first limit and the document unit", async () => {
    const doc = withSketch(pointAt(600_000));
    doc.settings.lengthUnit = "m";
    const error = await engineFor(doc).unpack(new Uint8Array([1, 2, 3])).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DocumentCheckFailure);
    const failure = error as DocumentCheckFailure;
    expect(failure.limit).toEqual({ detail: { what: "modelExtent", actual: 600_000, allowed: 500_000 }, lengthUnit: "m" });
  });

  it("a damaged file without a limit stays HC-FILE-004", async () => {
    const doc = withSketch(square) as unknown as Record<string, unknown>;
    delete doc.timeline;
    const error = (await engineFor(doc).unpack(new Uint8Array([1])).catch((e: unknown) => e)) as DocumentCheckFailure;
    expect(error.limit).toBeUndefined();
    expect(problemFromDocumentCheck(error.problems, "Halter.hcube").code).toBe("HC-FILE-004");
  });

  it("the message names the limit in the document unit, in German and English", () => {
    const problem = problemFromDocumentCheck(["document.timeline[0].sketch.points[1].x must be at most 500000, got 600000."], "Halter.hcube", undefined, {
      detail: { what: "modelExtent", actual: 600_000, allowed: 500_000 },
      lengthUnit: "m",
    });
    expect(problem.code).toBe("HC-FILE-006");
    const de = fileProblemText(makeState("de").t, "de", problem);
    expect(de.headline).toBe("Halter.hcube wurde abgelehnt");
    expect(de.text).toBe(
      "Die Datei überschreitet eine Grenze: Länge oder Koordinate im Modell (Betrag), gefunden 600 m, erlaubt 500 m. Sie wurde nicht geöffnet und bleibt unverändert.",
    );
    const en = fileProblemText(makeState("en").t, "en", { ...problem, lengthUnit: "in" });
    expect(en.text).toContain("length or coordinate of the model (absolute value), found 23622.047 in, allowed 19685.039 in");
    const counts = fileProblemText(makeState("de").t, "de", {
      ...problemFromDocumentCheck([], "Halter.hcube", undefined, { detail: { what: "sketchConstraints", actual: 10_001, allowed: 10_000 }, lengthUnit: "mm" }),
    });
    expect(counts.text).toContain("Anzahl der Abhängigkeiten, Maße und Anordnungsgleichungen einer Skizze, gefunden 10.001, erlaubt 10.000");
  });
});
