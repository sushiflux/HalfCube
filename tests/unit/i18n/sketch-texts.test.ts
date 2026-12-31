// The texts of the sketch: every kind of dimension, constraint, shape and element has its words in German and English.
import { describe, expect, it } from "vitest";
import { shapeKinds } from "../../../app/src/document/shape-names.ts";
import type { ConstraintKind, DimensionKind } from "../../../app/src/document/types.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { constraintGlyph } from "../../../app/src/steps/sketch/sub-steps.ts";

describe("the texts of the sketch", () => {
  const dimensionKinds = ["distance", "distanceX", "distanceY", "angle", "diameter", "radius", "arcLength", "majorRadius", "minorRadius", "offset"] as const satisfies readonly DimensionKind[];
  // Fails to compile when the protocol gains a dimension kind this list does not name.
  true satisfies [DimensionKind] extends [(typeof dimensionKinds)[number]] ? true : never;
  const constraintKinds = Object.keys(constraintGlyph) as ConstraintKind[];

  it("name every kind of dimension, in both languages", () => {
    for (const kind of dimensionKinds) {
      for (const language of ["de", "en"] as const) expect(lookup(catalogues[language], `sketch.dim.${kind}` as MessageKey), `${language} ${kind}`).not.toBe("");
    }
    expect(lookup(catalogues.de, "sketch.dim.arcLength")).toBe("Bogenlänge");
    expect(lookup(catalogues.en, "sketch.dim.majorRadius")).toBe("Major radius");
  });

  it("name every kind of constraint the timeline can show, in both languages", () => {
    expect(constraintKinds).toHaveLength(15);
    for (const kind of constraintKinds) {
      for (const language of ["de", "en"] as const) expect(lookup(catalogues[language], `main.timeline.constraints.${kind}` as MessageKey), `${language} ${kind}`).not.toBe("");
    }
  });

  it("name every kind of shape with its number, in both languages", () => {
    for (const kind of shapeKinds) {
      for (const language of ["de", "en"] as const) {
        const text = lookup(catalogues[language], `sketch.shape.${kind}` as MessageKey);
        expect(text, `${language} ${kind}`).toContain("{n}");
      }
    }
  });

  it("name every kind of element an id letter stands for", () => {
    for (const key of ["point", "line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic", "text", "pattern", "constraint", "dimension", "step", "unknown"]) {
      for (const language of ["de", "en"] as const) expect(lookup(catalogues[language], `sketch.element.${key}` as MessageKey), `${language} ${key}`).not.toBe("");
    }
  });
});
