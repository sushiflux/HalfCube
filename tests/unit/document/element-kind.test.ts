// The kind of element an id stands for, read from its kind letter: the one table every place uses (texts, reference tools, deletion).
import { describe, expect, it } from "vitest";
import { CURVE_KINDS, ELEMENT_LETTERS, elementIdOfCurve, elementKindOfId, isCurveKind } from "../../../app/src/document/element-kind.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { elementWord } from "../../../app/src/model/texts.ts";
import { refOfId } from "../../../app/src/screens/sketch/constraint-tool.ts";

describe("elementIdOfCurve", () => {
  it("maps the outline of a text to its text and leaves every other id alone", () => {
    expect(elementIdOfCurve("t1.0")).toBe("t1");
    expect(elementIdOfCurve("t12.34")).toBe("t12");
    for (const id of ["l1", "c4", "r7", "t1", "@edge:f1:2", "@vertex:v3", "@center:e1", "@origin"]) expect(elementIdOfCurve(id)).toBe(id);
  });
});

describe("elementKindOfId", () => {
  it.each([
    ["p3", "point"],
    ["l12", "line"],
    ["c4", "circle"],
    ["r7", "arc"],
    ["e2", "ellipse"],
    ["n9", "spline"],
    ["o1", "conic"],
    ["t5", "text"],
    ["m6", "pattern"],
    ["k8", "constraint"],
    ["d10", "dimension"],
    ["f3", "step"],
  ])("%s is a %s", (id, kind) => {
    expect(elementKindOfId(id)).toBe(kind);
  });

  it("knows nothing of the fixed references, projected geometry, or ids of other kinds", () => {
    for (const id of ["@origin", "@axisU", "@axisV", "@edge:f1:2", "@vertex:v3", "@center:e1", "", "s4", "b2", "q1", "v1", "a1", "x9"]) {
      expect([id, elementKindOfId(id)]).toEqual([id, null]);
    }
  });

  it("gives every kind its own letter, and the letters are the ones of IdKind", () => {
    const letters = Object.values(ELEMENT_LETTERS);
    expect(new Set(letters).size).toBe(letters.length);
    for (const [kind, letter] of Object.entries(ELEMENT_LETTERS)) expect(elementKindOfId(`${letter}1`)).toBe(kind);
  });

  it("says which kinds are curves: a text and a pattern are not", () => {
    expect([...CURVE_KINDS].sort()).toEqual(["arc", "circle", "conic", "ellipse", "ellipseArc", "line", "spline"]);
    expect(isCurveKind("arc")).toBe(true);
    expect(isCurveKind("text")).toBe(false);
    expect(isCurveKind("pattern")).toBe(false);
    expect(isCurveKind(null)).toBe(false);
  });
});

describe("the word of an element in the texts", () => {
  const de = (key: MessageKey, params?: Record<string, string | number>) => {
    const text = lookup(catalogues.de, key);
    return params ? text.replace(/\{(\w+)\}/g, (_m, name: string) => String(params[name])) : text;
  };

  it("names the new kinds in German by their letter", () => {
    expect(elementWord(de, "r1")).toBe("Bogen");
    expect(elementWord(de, "e1")).toBe("Ellipse");
    expect(elementWord(de, "n1")).toBe("Spline");
    expect(elementWord(de, "o1")).toBe("Kegelschnitt");
    expect(elementWord(de, "t1")).toBe("Text");
    expect(elementWord(de, "m1")).toBe("Anordnung");
  });

  it("still names the old ones, and what has no letter by what it is", () => {
    expect(elementWord(de, "p1")).toBe("Punkt");
    expect(elementWord(de, "l1")).toBe("Linie");
    expect(elementWord(de, "c1")).toBe("Kreis");
    expect(elementWord(de, "k1")).toBe("Abhängigkeit");
    expect(elementWord(de, "d1")).toBe("Maß");
    expect(elementWord(de, "f1")).toBe("Schritt");
    expect(elementWord(de, "@origin")).toBe("Ursprung");
    expect(elementWord(de, "s1")).toBe("Element der Skizze");
  });
});

describe("the reference tools read the same letters", () => {
  it("makes a reference of every curve kind and of a point; of a constraint or a text none", () => {
    expect(refOfId("p1")).toEqual({ id: "p1", kind: "point" });
    expect(refOfId("l1")).toEqual({ id: "l1", kind: "line" });
    expect(refOfId("c1")).toEqual({ id: "c1", kind: "circle" });
    expect(refOfId("r1")).toEqual({ id: "r1", kind: "arc" });
    expect(refOfId("e1")).toEqual({ id: "e1", kind: "ellipse" });
    expect(refOfId("n1")).toEqual({ id: "n1", kind: "spline" });
    expect(refOfId("o1")).toEqual({ id: "o1", kind: "conic" });
    expect(refOfId("t1")).toBeNull();
    expect(refOfId("k1")).toBeNull();
    expect(refOfId("m1")).toBeNull();
  });

  it("keeps the projected geometry as it was", () => {
    expect(refOfId("@vertex:v1")).toEqual({ id: "@vertex:v1", kind: "point" });
    expect(refOfId("@edge:e1")).toBeNull();
  });
});
