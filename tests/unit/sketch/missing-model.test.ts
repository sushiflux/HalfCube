// "What is still missing": the engine's facts in plain words, German and English, complete sentences that name the shapes, with the
// elements to light up; and the state of the collapsed chip.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import type { SketchView } from "../../../app/src/model/index.ts";
import { chipState, missingList, MISSING_SHOWN } from "../../../app/src/screens/sketch/missing-model.ts";
import { shapeName } from "../../../app/src/screens/sketch/shape-name.ts";
import { FakeEditor } from "./fakes.ts";

const translate = (language: "de" | "en") => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key), params);

type ShapeSeed = Omit<SketchView["shapes"][number], "id"> & { id?: string };
/** The shapes get the ids s0, s1 ... in order (so forms can name them) unless they have one. */
function viewWith(freedom: SketchView["freedom"], seed?: Parameters<FakeEditor["seed"]>[0], shapes: ShapeSeed[] = [], patch: Partial<SketchView> = {}): SketchView {
  const editor = new FakeEditor();
  editor.seed(seed ?? {});
  return { ...editor.view, freedom, shapes: shapes.map((x, i) => ({ id: x.id ?? `s${i}`, ...x })), ...patch };
}

// A 12 x 55 rectangle (the owner's), l1 and l3 horizontal, l2 and l4 vertical.
const rectangle: Parameters<FakeEditor["seed"]>[0] = {
  points: [["p1", 5, 5], ["p2", 17, 5], ["p3", 17, 60], ["p4", 5, 60]],
  lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"], ["l3", "p3", "p4"], ["l4", "p4", "p1"]],
};
const rect1: ShapeSeed = { kind: "rectangle", number: 1, members: ["p1", "p2", "p3", "p4", "l1", "l2", "l3", "l4"] };

describe("what is still missing, in words", () => {
  it("the owner's rectangle: only the position is free - said first, then the three ways to fix it, with the shape's name (German)", () => {
    const view = viewWith([{ kind: "position", shape: "rectangle", moves: 2, elements: ["l1", "l2", "l3", "l4"] }], rectangle, [rect1]);
    const list = missingList(translate("de"), view);
    expect(list.onlyPosition).toBe(true);
    expect(translate("de")("sketch.missing.onlyPosition")).toBe("Form und Größe sind vollständig bestimmt, nur die Lage ist noch frei.");
    expect(list.entries).toHaveLength(1);
    expect(list.entries[0]).toMatchObject({
      label: "Lage frei",
      text: "Rechteck 1 lässt sich noch verschieben. Einen Punkt mit „Fest“ festsetzen, an den Ursprung legen oder den Abstand zum Ursprung bemaßen.",
      elements: ["l1", "l2", "l3", "l4"],
    });
  });

  it("the same in English", () => {
    const view = viewWith([{ kind: "position", shape: "rectangle", moves: 2, elements: ["l1", "l2", "l3", "l4"] }], rectangle, [rect1]);
    expect(translate("en")("sketch.missing.onlyPosition")).toBe("Shape and size are fully determined, only the position is still free.");
    expect(missingList(translate("en"), view).entries[0]).toMatchObject({
      label: "Position free",
      text: "Rectangle 1 can still be moved. Fix a point with Fix, put it on the origin or dimension the distance to the origin.",
    });
  });

  it("two rectangles and two circles are told apart by their names", () => {
    const view = viewWith(
      [
        { kind: "position", shape: "rectangle", moves: 2, elements: ["l1", "l2", "l3", "l4"] },
        { kind: "position", shape: "rectangle", moves: 2, elements: ["l5", "l6", "l7", "l8"] },
        { kind: "radius", shape: "circle", elements: ["c1"] },
        { kind: "radius", shape: "circle", elements: ["c2"] },
      ],
      undefined,
      [
        rect1,
        { kind: "rectangle", number: 2, members: ["l5", "l6", "l7", "l8"] },
        { kind: "circle", number: 1, members: ["c1"] },
        { kind: "circle", number: 2, members: ["c2"] },
      ],
    );
    const texts = missingList(translate("de"), view).entries.map((e) => e.text);
    expect(texts[0]).toMatch(/^Rechteck 1 lässt sich noch verschieben\./);
    expect(texts[1]).toMatch(/^Rechteck 2 lässt sich noch verschieben\./);
    expect(texts[2]).toBe("Kreis 1 hat noch keinen festen Durchmesser. Den Durchmesser bemaßen.");
    expect(texts[3]).toBe("Kreis 2 hat noch keinen festen Durchmesser. Den Durchmesser bemaßen.");
    expect(missingList(translate("en"), view).entries[3]!.text).toBe("Circle 2 has no fixed diameter yet. Dimension the diameter.");
  });

  it("a group of connected shapes is called Form N, whatever tools made it; no numbered shape falls back to the bare kind", () => {
    const parts: ShapeSeed[] = [1, 2, 3, 4].map((n) => ({ kind: "line", number: n, members: [`l${n}`] }));
    const form = [{ number: 2, shapes: ["s0", "s1", "s2", "s3"] }];
    const fact = (ids: string[]): SketchView["freedom"] => [{ kind: "position", shape: "shape", moves: 2, elements: ids }];
    for (const ids of [["l1", "l2"], ["l1", "l2", "l3"], ["l1", "l2", "l3", "l4"]]) {
      expect(missingList(translate("de"), viewWith(fact(ids), undefined, parts, { forms: form })).entries[0]!.text).toMatch(/^Form 2 lässt sich noch verschieben./);
      expect(missingList(translate("en"), viewWith(fact(ids), undefined, parts, { forms: form })).entries[0]!.text).toMatch(/^Shape 2 can still be moved./);
    }
    // One shape of the group by itself keeps its kind's name; elements of no numbered shape are named by the kind the engine found.
    expect(missingList(translate("de"), viewWith(fact(["l3"]), undefined, parts, { forms: form })).entries[0]!.text).toMatch(/^Linie 3 lässt sich/);
    expect(missingList(translate("de"), viewWith(fact(["l9"]), undefined, parts)).entries[0]!.text).toMatch(/^Form lässt sich noch verschieben/);
  });

  it("a free rectangle: the position, then the width and the height by the direction of their sides", () => {
    const view = viewWith(
      [
        { kind: "position", shape: "rectangle", moves: 2, elements: ["l1", "l2", "l3", "l4"] },
        { kind: "length", shape: "rectangle", elements: ["l1", "l3"] },
        { kind: "length", shape: "rectangle", elements: ["l2", "l4"] },
      ],
      rectangle,
      [rect1],
    );
    const list = missingList(translate("de"), view);
    expect(list.onlyPosition).toBe(false);
    expect(list.entries.map((e) => e.label)).toEqual(["Lage frei", "Breite frei", "Höhe frei"]);
    expect(list.entries[1]!.text).toBe("Die Breite von Rechteck 1 ist noch nicht festgelegt. Eine waagerechte Seite bemaßen.");
    expect(list.entries[2]!.elements).toEqual(["l2", "l4"]);
  });

  it("a rectangle that is turned has a side length, not a width", () => {
    const turned: Parameters<FakeEditor["seed"]>[0] = { ...rectangle, points: [["p1", 0, 0], ["p2", 10, 5], ["p3", 6, 13], ["p4", -4, 8]] };
    const view = viewWith([{ kind: "length", shape: "rectangle", elements: ["l1", "l3"] }], turned, [rect1]);
    expect(missingList(translate("de"), view).entries[0]!.label).toBe("Seitenlänge frei");
  });

  it("circles, lines, points: one sentence each, with the name, and a count when several change together", () => {
    const view = viewWith(
      [
        { kind: "radius", shape: "circle", elements: ["c1"] },
        { kind: "direction", shape: "line", elements: ["l1"] },
        { kind: "length", shape: "line", elements: ["l1", "l2", "l3"] },
        { kind: "rotation", shape: "line", elements: ["l1"] },
        { kind: "point", shape: "shape", elements: ["pc"] },
        { kind: "point", shape: "shape", elements: ["px"] },
      ],
      { points: [["pc", 1, 1], ["px", 9, 9]], circles: [["c1", "pc", 3]] },
      [{ kind: "circle", number: 1, members: ["pc", "c1"] }, { kind: "line", number: 1, members: ["l1"] }, { kind: "line", number: 2, members: ["l2"] }, { kind: "line", number: 3, members: ["l3"] }],
      { forms: [{ number: 1, shapes: ["s1", "s2", "s3"] }] },
    );
    const texts = missingList(translate("de"), view).entries.map((e) => `${e.label}: ${e.text}`);
    expect(texts).toEqual([
      "Durchmesser frei: Kreis 1 hat noch keinen festen Durchmesser. Den Durchmesser bemaßen.",
      "Winkel frei: Die Richtung von Linie 1 ist noch frei. Einen Winkel bemaßen oder die Linie waagerecht oder senkrecht machen.",
      "Länge frei: Die Länge von 3 Linien von Form 1 ist noch nicht festgelegt. Die Länge einer davon bemaßen.",
      "Drehung frei: Linie 1 lässt sich noch drehen. Eine Linie waagerecht oder senkrecht machen oder einen Winkel bemaßen.",
      "Mittelpunkt frei: Der Mittelpunkt von Kreis 1 lässt sich noch verschieben. Seinen Abstand zu einer Linie oder einem Punkt bemaßen.",
      "Punkt frei: Der Punkt lässt sich noch gegen den Rest von Form bemaßen. Ihn bemaßen oder mit einer Abhängigkeit festlegen.".replace("gegen den Rest von Form bemaßen", "gegen den Rest von Form verschieben"),
    ]);
  });

  it("movement along one direction only; only position and rotation free counts as only the position", () => {
    const shapes: ShapeSeed[] = [{ kind: "circle", number: 2, members: ["c1"] }];
    const one = viewWith([{ kind: "position", shape: "circle", moves: 1, elements: ["c1"] }, { kind: "rotation", shape: "circle", elements: ["c1"] }], undefined, shapes);
    const list = missingList(translate("en"), one);
    expect(list.onlyPosition).toBe(true);
    expect(list.entries[0]!.text).toBe("Circle 2 can still be moved in one direction. Fix a point with Fix, put it on an axis or dimension another distance from the origin.");
    expect(missingList(translate("en"), viewWith([{ kind: "position", shape: "circle", moves: 2, elements: ["c1"] }, { kind: "radius", shape: "circle", elements: ["c1"] }], undefined, shapes)).onlyPosition).toBe(false);
  });

  it("nothing free, nothing listed; every entry is a complete sentence in both languages", () => {
    expect(missingList(translate("de"), viewWith([])).entries).toEqual([]);
    expect(missingList(translate("de"), viewWith([])).onlyPosition).toBe(false);
    for (const language of ["de", "en"] as const) {
      const all = viewWith(
        ["position", "rotation", "length", "direction", "radius", "point"].flatMap((kind) =>
          ["point", "line", "circle", "rectangle", "shape"].map((shape) => ({ kind, shape, moves: 2, elements: ["x", "y"] }) as SketchView["freedom"][number]),
        ),
      );
      for (const e of missingList(translate(language), all).entries) {
        expect(e.text).toMatch(/[.]$/);
        expect(e.text).not.toMatch(/\{|undefined/);
      }
    }
    expect(MISSING_SHOWN).toBeGreaterThanOrEqual(3);
  });

  it("shape names: the word of the kind and the stored number, in both languages", () => {
    expect(shapeName(translate("de"), { kind: "rectangle", number: 1 })).toBe("Rechteck 1");
    expect(shapeName(translate("de"), { kind: "circle", number: 12 })).toBe("Kreis 12");
    expect(shapeName(translate("de"), { kind: "line", number: 3 })).toBe("Linie 3");
    expect(shapeName(translate("en"), { kind: "rectangle", number: 1 })).toBe("Rectangle 1");
    expect(shapeName(translate("en"), { kind: "circle", number: 2 })).toBe("Circle 2");
    expect(shapeName(translate("en"), { kind: "line", number: 3 })).toBe("Line 3");
    expect(shapeName(translate("de"), { kind: "arc", number: 1 })).toBe("Bogen 1");
    expect(shapeName(translate("en"), { kind: "spline", number: 1 })).toBe("Spline 1");
  });
});

describe("the chip of the collapsed list", () => {
  const drawn: Parameters<FakeEditor["seed"]>[0] = { points: [["p1", 0, 0], ["p2", 5, 0]], lines: [["l1", "p1", "p2"]] };
  it("nothing drawn: no chip", () => {
    expect(chipState(viewWith([]))).toEqual({ kind: "none" });
  });
  it("something free: a neutral count of the open entries - position free is no error", () => {
    const view = viewWith([{ kind: "position", shape: "line", moves: 2, elements: ["l1"] }, { kind: "length", shape: "line", elements: ["l1"] }], drawn, [], { dof: 3 });
    expect(chipState(view)).toEqual({ kind: "open", count: 2 });
  });
  it("an engine without the facts still counts the degrees of freedom", () => {
    expect(chipState(viewWith([], drawn, [], { dof: 5 }))).toEqual({ kind: "open", count: 5 });
  });
  it("everything determined: a check", () => {
    expect(chipState(viewWith([], drawn, [], { dof: 0 }))).toEqual({ kind: "full" });
  });
  it("a warning only for a real problem: contradicting, repeated or not solvable", () => {
    for (const status of ["conflicting", "redundant", "failed"] as const) expect(chipState(viewWith([], drawn, [], { status, dof: 2 }))).toEqual({ kind: "problem" });
  });
});

describe("what is still missing for arcs, ellipses and elliptical arcs", () => {
  const arcSeed: Parameters<FakeEditor["seed"]>[0] = { points: [["pc", 0, 0], ["ps", 10, 0], ["pe", 0, 10]], arcs: [["r1", "pc", "ps", "pe"]] };
  const arcShape: ShapeSeed = { kind: "arc", number: 1, members: ["pc", "ps", "pe", "r1"] };
  const ellipseSeed: Parameters<FakeEditor["seed"]>[0] = { points: [["pc", 0, 0], ["pa", 20, 0], ["pb", 0, 8]], ellipses: [["e1", "pc", "pa", "pb"]] };
  const ellipseShape: ShapeSeed = { kind: "ellipse", number: 1, members: ["pc", "pa", "pb", "e1"] };
  const ellipseArcSeed: Parameters<FakeEditor["seed"]>[0] = {
    points: [["pc", 0, 0], ["pa", 20, 0], ["pb", 0, 8], ["ps", 20, 0], ["pe", 0, 8]],
    ellipseArcs: [["a1", "pc", "pa", "pb", "ps", "pe"]],
  };
  const ellipseArcShape: ShapeSeed = { kind: "ellipseArc", number: 1, members: ["pc", "pa", "pb", "ps", "pe", "a1"] };

  const text = (language: "de" | "en", view: SketchView) => missingList(translate(language), view).entries.map((e) => `${e.label}: ${e.text}`);

  it("an arc: position, radius, length and place along its circle are told with the arc's name (German)", () => {
    const view = viewWith(
      [
        { kind: "position", shape: "arc", moves: 2, elements: ["r1"] },
        { kind: "radius", shape: "arc", elements: ["r1"] },
        { kind: "arcLength", shape: "arc", elements: ["r1"] },
        { kind: "slide", shape: "arc", elements: ["r1"] },
      ],
      arcSeed,
      [arcShape],
    );
    expect(text("de", view)).toEqual([
      "Lage frei: Bogen 1 lässt sich noch verschieben. Den Mittelpunkt mit „Fest“ festsetzen, an den Ursprung legen oder seinen Abstand zum Ursprung bemaßen.",
      "Radius frei: Bogen 1 hat noch keinen festen Radius. Den Radius bemaßen.",
      "Bogenlänge frei: Die Länge von Bogen 1 ist noch nicht festgelegt. Die Bogenlänge bemaßen oder einen Endpunkt des Bogens festlegen.",
      "Bogenlage frei: Bogen 1 lässt sich noch auf seinem Kreis entlangdrehen. Einen Endpunkt des Bogens festlegen oder mit einem anderen Element verbinden.",
    ]);
  });

  it("an arc in English, several arcs with a count, and circles with arcs together", () => {
    const one = viewWith([{ kind: "radius", shape: "arc", elements: ["r1"] }, { kind: "slide", shape: "arc", elements: ["r1"] }], arcSeed, [arcShape]);
    expect(text("en", one)).toEqual([
      expect.stringMatching(/^Radius free: Arc 1 has no fixed radius yet\./),
      expect.stringMatching(/^Arc position free: Arc 1 can still turn along its circle\./),
    ]);
    const two = viewWith(
      [{ kind: "radius", shape: "arc", elements: ["r1", "r2"] }, { kind: "radius", shape: "shape", elements: ["r1", "c1"] }],
      { ...arcSeed, arcs: [...(arcSeed.arcs ?? []), ["r2", "pc", "ps", "pe"]], circles: [["c1", "pc", 3]] },
      [arcShape],
    );
    const texts = missingList(translate("de"), two).entries.map((e) => e.text);
    expect(texts[0]).toContain("2 Bögen");
    expect(texts[1]).toContain("2 Kreise und Bögen");
  });

  it("an arc with the turn free: the words name what turns it, not a line to make horizontal", () => {
    const view = viewWith([{ kind: "rotation", shape: "arc", elements: ["r1"] }], arcSeed, [arcShape]);
    expect(text("de", view)).toEqual(["Drehung frei: Bogen 1 lässt sich noch drehen. Einen Endpunkt des Bogens mit „Fest“ festsetzen oder mit einem anderen Element verbinden."]);
    expect(missingList(translate("de"), view).onlyPosition).toBe(true);
  });

  it("an ellipse: major radius, minor radius, direction of the major axis (German and English)", () => {
    const view = viewWith(
      [
        { kind: "majorRadius", shape: "ellipse", elements: ["e1"] },
        { kind: "minorRadius", shape: "ellipse", elements: ["e1"] },
        { kind: "direction", shape: "ellipse", elements: ["e1"] },
      ],
      ellipseSeed,
      [ellipseShape],
    );
    expect(text("de", view)).toEqual([
      "Hauptradius frei: Der Hauptradius von Ellipse 1 ist noch nicht festgelegt. Den Hauptradius bemaßen.",
      "Nebenradius frei: Der Nebenradius von Ellipse 1 ist noch nicht festgelegt. Den Nebenradius bemaßen.",
      "Winkel frei: Die Richtung der Hauptachse von Ellipse 1 ist noch frei. Das Ende der Hauptachse mit „Fest“ festsetzen oder mit einem anderen Element verbinden.",
    ]);
    const english = text("en", view);
    expect(english[0]).toMatch(/^Major radius free: .*Ellipse 1/);
    expect(english[1]).toMatch(/^Minor radius free: .*Ellipse 1/);
    expect(english[2]).toMatch(/Ellipse 1/);
  });

  it("an elliptical arc: its extent and its place along the ellipse are told in their own words, never as an arc length", () => {
    const view = viewWith(
      [
        { kind: "arcLength", shape: "ellipse", elements: ["a1"] },
        { kind: "slide", shape: "ellipse", elements: ["a1"] },
      ],
      ellipseArcSeed,
      [ellipseArcShape],
    );
    const de = text("de", view);
    expect(de[0]).toMatch(/^Länge frei: Wie weit .* um die Ellipse reicht, ist noch nicht festgelegt\./);
    expect(de[1]).toMatch(/^Lage frei: .* lässt sich noch entlang seiner Ellipse verschieben\./);
    expect(de.join(" ")).not.toContain("Bogenlänge");
  });

  it("the centre of an arc, an ellipse or an elliptical arc is named as a centre", () => {
    for (const [seed, shape] of [[arcSeed, arcShape], [ellipseSeed, ellipseShape]] as const) {
      const view = viewWith([{ kind: "point", shape: "shape", elements: ["pc"] }], seed, [shape]);
      expect(missingList(translate("de"), view).entries[0]!.label).toBe("Mittelpunkt frei");
    }
    const view = viewWith([{ kind: "point", shape: "shape", elements: ["pc"] }], ellipseArcSeed, [ellipseArcShape]);
    expect(missingList(translate("de"), view).entries[0]!.label).toBe("Mittelpunkt frei");
  });

  it("a slot or a polygon is lines, arcs and circles to the engine: its entries name the single pieces", () => {
    const view = viewWith(
      [
        { kind: "position", shape: "shape", moves: 2, elements: ["l1", "r1"] },
        { kind: "length", shape: "line", elements: ["l1"] },
        { kind: "radius", shape: "arc", elements: ["r1"] },
      ],
      { ...arcSeed, points: [...(arcSeed.points ?? []), ["pa", 10, 5], ["pb", 20, 5]], lines: [["l1", "pa", "pb"]] },
      [{ kind: "slot", number: 1, members: ["pa", "pb", "l1", "r1"] }],
    );
    const entries = missingList(translate("de"), view).entries;
    expect(entries.map((e) => e.label)).toEqual(["Lage frei", "Länge frei", "Radius frei"]);
    expect(entries[0]!.text).toContain("Langloch 1");
    expect(entries[1]!.elements).toEqual(["l1"]);
    expect(entries[2]!.elements).toEqual(["r1"]);
  });

  it("every new sentence is complete in both languages and has no open placeholder", () => {
    const kinds = ["position", "rotation", "length", "direction", "radius", "majorRadius", "minorRadius", "arcLength", "slide", "point"] as const;
    const shapes = ["arc", "ellipse"] as const;
    for (const language of ["de", "en"] as const) {
      for (const [seed, shape] of [[arcSeed, arcShape], [ellipseSeed, ellipseShape], [ellipseArcSeed, ellipseArcShape]] as const) {
        const id = shape === arcShape ? "r1" : shape === ellipseShape ? "e1" : "a1";
        const facts = kinds.flatMap((kind) => shapes.map((s) => ({ kind, shape: s, moves: 2, elements: [id] })));
        // Plural forms too: two curves of the same kind.
        const many = kinds.map((kind) => ({ kind, shape: "arc" as const, moves: 2, elements: [id, id] }));
        for (const e of missingList(translate(language), viewWith([...facts, ...many], seed, [shape])).entries) {
          expect(e.text).toMatch(/[.]$/);
          expect(e.text).not.toMatch(/\{|undefined/);
          expect(e.label).not.toMatch(/\{|undefined/);
        }
      }
    }
  });
});
