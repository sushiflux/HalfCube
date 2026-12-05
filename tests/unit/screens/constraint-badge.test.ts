// The look of the constraint symbols at the geometry (mockup round 2 variant A, decision E116): which state a symbol is in, that every
// state can be told apart WITHOUT colour, which things the pointer lights both ways, and the contrast of the accent and of every rim in all seven themes.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BADGE_CORNER_CLASSES,
  badgeClasses,
  badgeCues,
  badgeLabel,
  badgeLook,
  constraintIdOfAnchor,
  hotIds,
  isLitByHover,
  symbolsOperable,
  type BadgeLook,
} from "../../../app/src/screens/sketch/constraint-badge.ts";
import { constraintGlyph } from "../../../app/src/steps/sketch/sub-steps.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { glyphData } from "../../../app/src/ui/glyph-data.ts";
import type { ConstraintKind } from "../../../app/src/document/types.ts";
import type { ConstraintState } from "../../../app/src/model/editors.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { rectangleView } from "../viewport/sketch-fixtures.ts";

const looks: BadgeLook[] = ["ok", "partial", "conflict"];

describe("the state of a symbol", () => {
  it("ok is calm, partially repeated is a notice, everything the engine refuses is an error", () => {
    const table: Record<ConstraintState, BadgeLook> = { ok: "ok", partiallyRedundant: "partial", conflicting: "conflict", redundant: "conflict", lost: "conflict" };
    for (const [state, look] of Object.entries(table) as [ConstraintState, BadgeLook][]) expect(badgeLook(state), `state ${state}`).toBe(look);
  });
});

describe("every state can be told apart without colour", () => {
  it("the three looks differ in their rim and corner: solid thin, dashed, heavy with a corner mark", () => {
    const sig = (l: BadgeLook) => {
      const c = badgeCues(l, false, false);
      return JSON.stringify([c.dashed, c.heavy, c.corner]);
    };
    expect(new Set(looks.map(sig)).size).toBe(3);
    expect(badgeCues("partial", false, false)).toMatchObject({ dashed: true, heavy: false, corner: false });
    expect(badgeCues("conflict", false, false)).toMatchObject({ dashed: false, heavy: true, corner: true });
    expect(badgeCues("ok", false, false)).toMatchObject({ dashed: false, heavy: false, corner: false, ring: false, dark: false });
  });

  it("selected is a ring and lit is a dark rim, for every look, and each shows only when it is true", () => {
    for (const l of looks) {
      expect(badgeCues(l, true, false)).toMatchObject({ ring: true, dark: false });
      expect(badgeCues(l, false, true)).toMatchObject({ ring: false, dark: true });
      expect(badgeCues(l, true, true)).toMatchObject({ ring: true, dark: true });
    }
  });

  it("all twelve combinations of look, selection and lit have different classes", () => {
    const seen = new Map<string, string>();
    for (const l of looks) for (const sel of [false, true]) for (const lit of [false, true]) {
      const classes = badgeClasses(l, sel, lit);
      const name = `${l}${sel ? "+selected" : ""}${lit ? "+lit" : ""}`;
      expect(seen.get(classes), `${name} equals ${seen.get(classes)}`).toBeUndefined();
      seen.set(classes, name);
    }
    expect(seen.size).toBe(12);
  });

  it("the classes carry the cues: dashed only when partial, a 2 px rim only when conflicting, the ring only when selected", () => {
    for (const sel of [false, true]) for (const lit of [false, true]) {
      expect(badgeClasses("partial", sel, lit)).toContain("border-dashed");
      expect(badgeClasses("ok", sel, lit)).not.toContain("border-dashed");
      expect(badgeClasses("conflict", sel, lit)).not.toContain("border-dashed");
      expect(badgeClasses("conflict", sel, lit)).toContain("border-2");
      expect(badgeClasses("partial", sel, lit)).not.toContain("border-2");
      expect(badgeClasses("ok", sel, lit)).not.toContain("border-2");
    }
    for (const l of looks) for (const lit of [false, true]) {
      expect(badgeClasses(l, true, lit)).toContain("var(--c-selection)");
      expect(badgeClasses(l, false, lit)).not.toContain("var(--c-selection)");
    }
  });

  it("a notice or an error recolours the accent part of the glyph through the custom property, ok does not touch it", () => {
    expect(badgeClasses("ok", false, false)).not.toContain("--c-constraint-accent");
    expect(badgeClasses("partial", false, false)).toContain("[--c-constraint-accent:var(--c-hover)]");
    expect(badgeClasses("conflict", false, false)).toContain("[--c-constraint-accent:var(--c-error)]");
    // Also when lit: the dark rim never takes the colour of the state away from the glyph.
    expect(badgeClasses("conflict", false, true)).toContain("[--c-constraint-accent:var(--c-error)]");
  });

  it("a lit symbol and one the pointer is about to touch use the same dark rim", () => {
    const lit = badgeClasses("ok", false, true);
    const unlit = badgeClasses("ok", false, false);
    expect(lit).toContain("border-fg");
    expect(unlit).not.toMatch(/(^| )border-fg/);
    expect(unlit).toContain("hover:border-fg");
    expect(unlit).toContain("focus-visible:border-fg");
  });

  it("the corner mark is a triangle on the outer corner, never in the way of a click", () => {
    expect(BADGE_CORNER_CLASSES).toContain("border-t-error");
    expect(BADGE_CORNER_CLASSES).toContain("pointer-events-none");
  });
});

describe("what the pointer lights, both ways", () => {
  const view = rectangleView({});
  it("a curve stands for itself; a point also for the curves it ends or centres", () => {
    expect([...hotIds("l1", view)]).toEqual(["l1"]);
    // p1 is an end of l1 and of l4 in the fixture rectangle.
    const hot = hotIds("p1", view);
    expect(hot.has("p1")).toBe(true);
    expect(hot.has("l1")).toBe(true);
    expect(hot.has("l4")).toBe(true);
    expect(hot.has("l2")).toBe(false);
  });

  it("nothing hovered lights nothing", () => {
    expect(hotIds(null, view).size).toBe(0);
    expect(isLitByHover({ refs: ["l1"] }, hotIds(null, view))).toBe(false);
  });

  it("a symbol is lit when one of its references is lit; the origin and the axes match by their ids", () => {
    expect(isLitByHover({ refs: ["l1"] }, hotIds("l1", view))).toBe(true);
    expect(isLitByHover({ refs: ["p3", "l1"] }, hotIds("l1", view))).toBe(true);
    expect(isLitByHover({ refs: ["l2"] }, hotIds("l1", view))).toBe(false);
    expect(isLitByHover({ refs: ["p1", "@origin"] }, hotIds("@origin", view))).toBe(true);
    // Pointing at the end of a line lights the symbols of the line.
    expect(isLitByHover({ refs: ["l1"] }, hotIds("p2", view))).toBe(true);
  });

  it("the second anchor of a constraint belongs to the same constraint", () => {
    expect(constraintIdOfAnchor("k7")).toBe("k7");
    expect(constraintIdOfAnchor("k7#2")).toBe("k7");
  });
});

describe("every kind has a symbol made for the geometry", () => {
  const kinds: ConstraintKind[] = ["coincident", "pointOnCurve", "horizontal", "vertical", "parallel", "perpendicular", "equal", "fix", "tangent", "midpoint", "concentric", "collinear", "symmetric", "curvature", "polygon"];
  it.each(kinds)("%s", (kind) => {
    const name = constraintGlyph[kind];
    expect(name, `symbol of ${kind}`).toBeDefined();
    expect(glyphData[name!], `${kind} -> ${name}`).toBeDefined();
  });
});

describe("contrast of the accent and of every rim against the sketch background (3:1; 4.5:1 in Hoher Kontrast)", () => {
  const combos = themeKeys.flatMap((key) => modes.map((mode) => [key, mode] as const));
  it.each(combos)("%s %s", (key, mode) => {
    const theme = getTheme(key);
    const t = theme.tokens[mode];
    const need = theme.highContrast ? 4.5 : 3;
    const grounds = [t.viewport, t.viewport2];
    const checks: Record<string, string> = {
      "accent part (ok)": t.constraintAccent,
      "neutral part and ok rim": t.constraint,
      "notice colour (accent and dashed rim)": t.hover,
      "error colour (accent, heavy rim, corner mark)": t.error,
      "dark rim of a lit symbol": t.text,
      "selection ring": t.selection,
    };
    for (const [what, colour] of Object.entries(checks)) {
      for (const ground of grounds) expect(contrastRatio(colour, ground), `${what} on ${ground}`).toBeGreaterThanOrEqual(need);
    }
  });
});

describe("the accessible name of a symbol", () => {
  const states: ConstraintState[] = ["ok", "partiallyRedundant", "redundant", "conflicting", "lost"];
  it("names the state in words for every state but ok, in both languages (the rim and the corner mark are no use to a screen reader)", () => {
    const de = makeState("de").t;
    const en = makeState("en").t;
    expect(badgeLabel(de, "Vertikal: Linie 1", "ok")).toBe("Vertikal: Linie 1");
    expect(badgeLabel(de, "Vertikal: Linie 1", "partiallyRedundant")).toBe("Vertikal: Linie 1, teilweise schon festgelegt");
    expect(badgeLabel(de, "Vertikal: Linie 1", "conflicting")).toContain("widerspricht");
    expect(badgeLabel(en, "Vertical: Line 1", "partiallyRedundant")).toBe("Vertical: Line 1, partly determined already");
    expect(badgeLabel(en, "Vertical: Line 1", "conflicting")).toContain("contradicts");
    for (const t of [de, en]) {
      const names = states.filter((state) => state !== "ok").map((state) => badgeLabel(t, "X", state));
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) expect(name).not.toMatch(/sketch.badge|{/);
    }
  });
  it("says Abhängigkeiten, never Bedingungen", () => {
    for (const state of states) expect(badgeLabel(makeState("de").t, "X", state)).not.toMatch(/bedingung/i);
  });
});

describe("the symbols take the pointer only while the selecting tool is on", () => {
  it("selecting is the only tool that operates them; every drawing, dimensioning, constraining and modifying tool does not", () => {
    expect(symbolsOperable("select")).toBe(true);
    for (const tool of ["line", "rectangle", "circle", "arc", "dimension", "coincident", "tangent", "auto", "trim", "fillet", "offset", "move"]) expect(symbolsOperable(tool), `${tool}`).toBe(false);
  });
  it("an operable symbol takes the pointer and shows the pointing hand; one that is only drawn lets the pointer through, for every state and selection", () => {
    for (const look of looks) {
      for (const selected of [false, true]) {
        for (const lit of [false, true]) {
          const on = badgeClasses(look, selected, lit).split(" ");
          expect(on, `${look}/${selected}/${lit}`).toContain("pointer-events-auto");
          expect(on).toContain("cursor-pointer");
          expect(on).not.toContain("pointer-events-none");
          const off = badgeClasses(look, selected, lit, false).split(" ");
          expect(off, `${look}/${selected}/${lit} only drawn`).toContain("pointer-events-none");
          expect(off).not.toContain("pointer-events-auto");
          expect(off).not.toContain("cursor-pointer");
        }
      }
    }
  });
  it("the look of a symbol that is only drawn is the same as the one that is operated (same size, rim and colours)", () => {
    for (const look of looks) {
      const strip = (classes: string) => classes.split(" ").filter((c) => !/^(pointer-events-|cursor-pointer)/.test(c)).sort();
      expect(strip(badgeClasses(look, false, false, false))).toEqual(strip(badgeClasses(look, false, false)));
    }
  });
  it("the overlay hands the answer to every symbol, and with it switches the hover highlights off (the quote of the source)", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../app/src/screens/sketch/SketchOverlay.tsx"), "utf8");
    expect(source).toContain("operable={symbolsOperable(state.tool)}");
    expect(source).toContain("badgeClasses(look, selected, lit, operable)");
    // The pointer on a symbol lights nothing in the view, and the pointer on a curve lights no symbol, while another tool is active.
    expect(source).toMatch(/const onConstraint = operable && on !== null/);
    expect(source).toMatch(/const hot = operable \? hotIds\(/);
    expect(source).toMatch(/if \(!operable\) setOn\(null\)/);
  });
});
