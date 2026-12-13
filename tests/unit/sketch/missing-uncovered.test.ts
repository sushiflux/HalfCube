// "What is still missing" for a sketch with splines, conics or text: the engine does not analyse these (arcs, ellipses and elliptical arcs it does) and
// leaves a sketch that holds one whole without facts, so their entries are read from the states of their points (missing-curves.ts, tested in
// missing-curves.test.ts) and the list says once, in one plain sentence, that it cannot say what is missing for the other shapes of such a sketch. A sketch that
// is open but without any fact gets the "not analysed" sentence. The list is
// rendered to static markup (no browser in the unit tests); where it sits and that nothing moves is in tests/e2e.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { catalogues } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { SketchView } from "../../../app/src/model/index.ts";
import { chipState, hasUncoveredCurves, isNotAnalysed, needsUncoveredNote } from "../../../app/src/screens/sketch/missing-model.ts";
import { FakeEditor } from "./fakes.ts";

// The component is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { SketchMissing } = await load<{ SketchMissing: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/sketch/SketchMissing.tsx");

const session = { highlightFact: () => undefined, focusFact: () => undefined };

/** A sketch with one line and one extra curve of the given kind, a degree of freedom open, and the engine's facts for the line only. */
function viewWith(extra: Partial<SketchView>, dof = 3): SketchView {
  const editor = new FakeEditor();
  editor.seed({ points: [["p1", 0, 0], ["p2", 10, 0]], lines: [["l1", "p1", "p2"]] });
  return { ...editor.view, dof, freedom: [{ kind: "position", shape: "line", moves: 2, elements: ["l1"] }], ...extra };
}

const arc = { id: "r1", center: "p1", start: "p2", end: "p2", construction: false, state: "under" } as SketchView["arcs"][number];
const ellipse = { id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p2", construction: false, state: "under" } as SketchView["ellipses"][number];
const spline = { id: "n1", degree: 3, poles: ["p1", "p2"], knots: [0, 1], mults: [4, 4], construction: false, state: "under" } as SketchView["splines"][number];
const conic = { id: "o1", start: "p1", apex: "p2", end: "p2", rho: { value: 0.5 }, construction: false, state: "under" } as SketchView["conics"][number];
const text = { id: "t1", anchor: "p1", direction: "p2", construction: false, state: "under" } as unknown as SketchView["texts"][number];

const render = (view: SketchView): string => renderToStaticMarkup(createElement(SketchMissing, { session, view, open: true, onClose: () => undefined }));

describe("a sketch with curves the engine does not analyse", () => {
  beforeAll(() => i18n.setLanguage("de"));

  const kinds: [string, Partial<SketchView>, string][] = [
    ["a spline", { splines: [spline] }, "missing-splinePoints"],
    ["a conic", { conics: [conic] }, "missing-conicPoints"],
    ["a text", { texts: [text] }, "missing-textPosition"],
  ];
  // The line beside the curve is free and the engine named nothing for it (it analyses no sketch with these curves): the list says so, once.
  it.each(kinds)("%s: it has its own entry, and the list says that it cannot name what is missing for the line beside it", (_name, extra, entry) => {
    const view = viewWith({ ...extra, freedom: [] });
    expect(hasUncoveredCurves(view)).toBe(true);
    expect(needsUncoveredNote(view)).toBe(true);
    expect(chipState(view).kind).toBe("open");
    for (const lang of ["de", "en"] as const) {
      i18n.setLanguage(lang);
      const html = render(view);
      expect(html).toContain(`data-testid="${entry}"`);
      expect(html).toContain(catalogues[lang].sketch.missing.uncovered);
    }
    i18n.setLanguage("de");
  });

  it("states a fact, no promise, in both languages", () => {
    expect(catalogues.de.sketch.missing.uncovered).toBe("Für die übrigen Formen dieser Skizze kann die Liste nicht sagen, was fehlt, solange sie Splines, Kegelschnitte oder Text enthält.");
    expect(catalogues.en.sketch.missing.uncovered).toBe("For the other shapes of this sketch the list cannot say what is missing as long as the sketch holds splines, conics or text.");
    expect(catalogues.de.sketch.missing.uncovered).not.toMatch(/noch|bald|später|künftig/i);
    expect(catalogues.en.sketch.missing.uncovered).not.toMatch(/yet|soon|later|future/i);
  });

  it("an only-spline sketch lists the spline and needs no sentence: its entries are complete", () => {
    const view = viewWith({ lines: [], splines: [spline], freedom: [] });
    expect(needsUncoveredNote(view)).toBe(false);
    const html = render(view);
    expect(html).toContain('data-testid="missing-splinePoints"');
    expect(html).not.toContain("missing-uncovered");
  });

  it("is absent for lines, circles, arcs and ellipses, for a fully determined sketch and for a sketch with a problem", () => {
    expect(hasUncoveredCurves(viewWith({}))).toBe(false);
    expect(hasUncoveredCurves(viewWith({ arcs: [arc] }))).toBe(false);
    expect(hasUncoveredCurves(viewWith({ ellipses: [ellipse] }))).toBe(false);
    expect(needsUncoveredNote(viewWith({ arcs: [arc] }))).toBe(false);
    expect(render(viewWith({}))).not.toContain("missing-uncovered");
    // Everything determined: the check mark and its text, the sentence is not needed.
    expect(render(viewWith({ splines: [spline], dof: 0, freedom: [] }))).not.toContain("missing-uncovered");
    expect(render(viewWith({ splines: [spline], status: "conflicting" }))).not.toContain("missing-uncovered");
  });

  it("still lists what the engine reports for the other shapes, above the entries of the spline", () => {
    const html = render(viewWith({ splines: [spline] }));
    expect(html.indexOf('data-testid="missing-position"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="missing-position"')).toBeLessThan(html.indexOf('data-testid="missing-splinePoints"'));
    // The line has a fact, so nothing is left unnamed: no sentence.
    expect(html).not.toContain("missing-uncovered");
  });
});

describe("a sketch the engine reports no fact for", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("says it cannot tell what is missing, with the number of open degrees, in both languages", () => {
    const view = viewWith({ arcs: [arc], freedom: [], dof: 4 });
    expect(isNotAnalysed(view)).toBe(true);
    i18n.setLanguage("de");
    const de = render(view);
    expect(de).toContain('data-testid="missing-not-analysed"');
    expect(de).toContain("4 offen");
    i18n.setLanguage("en");
    expect(render(view)).toContain("(4 open)");
    i18n.setLanguage("de");
  });

  it("is not claimed for a determined sketch, one with a problem, one with facts or one with curves that have their own sentence", () => {
    expect(isNotAnalysed(viewWith({ arcs: [arc], freedom: [], dof: 0 }))).toBe(false);
    expect(isNotAnalysed(viewWith({ arcs: [arc], freedom: [], status: "conflicting" }))).toBe(false);
    expect(isNotAnalysed(viewWith({ arcs: [arc] }))).toBe(false);
    expect(isNotAnalysed(viewWith({ splines: [spline], freedom: [] }))).toBe(false);
  });
});
