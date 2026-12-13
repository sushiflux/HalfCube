// "What is still missing" for splines, conics and texts (screens/sketch/missing-curves.ts, missing-model.ts): the facts read from the states of their
// points, the entries (label, sentence in both languages, the elements a click centres) and the count of the chip. The list as a component is in
// missing-uncovered.test.ts; the click that centres is in tests/e2e/specs/sketch-constraints-diagnosis.spec.ts.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import type { SketchView } from "../../../app/src/model/index.ts";
import { curveFacts, othersUnanalysed } from "../../../app/src/screens/sketch/missing-curves.ts";
import { chipState, missingEntries, missingList } from "../../../app/src/screens/sketch/missing-model.ts";
import { FakeEditor } from "./fakes.ts";

type State = "under" | "full" | "over";

/** A view with points p1..p5 (states by the argument) and no curve; the curves are added by each test. */
function base(states: Record<string, State> = {}, extra: Partial<SketchView> = {}): SketchView {
  const editor = new FakeEditor();
  editor.seed({ points: [["p1", 0, 0], ["p2", 10, 0], ["p3", 10, 10], ["p4", 0, 10], ["p5", 5, 5]] });
  const points = editor.view.points.map((p) => ({ ...p, state: states[p.id] ?? "under" }));
  return { ...editor.view, points, dof: 4, freedom: [], ...extra };
}

const spline = (poles: string[], fit: string[] | null, state: State = "under"): SketchView["splines"][number] =>
  ({ id: "n1", degree: 3, poles, knots: [0, 1], mults: [4, 4], ...(fit ? { fit: fit.map((point, i) => ({ point, knot: i })) } : {}), construction: false, state });
const conic = (state: State = "under"): SketchView["conics"][number] => ({ id: "o1", start: "p1", apex: "p5", end: "p2", rho: { value: 0.5 }, construction: false, state });
const text = (state: State = "under"): SketchView["texts"][number] => ({ id: "t1", text: "A", anchor: "p1", direction: "p2", construction: false, state }) as unknown as SketchView["texts"][number];

const shapes = (kind: "spline" | "conic" | "text", id: string, members: string[]) => ({ shapes: [{ id: `s-${id}`, kind, number: 1, members: [id, ...members] }], forms: [] });
const t = (lang: "de" | "en") => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[lang], key), params);

describe("the facts about splines, conics and texts", () => {
  it("a spline: the free ones of its fit points (the poles of a control point spline)", () => {
    const control = base({ p3: "full" }, { splines: [spline(["p1", "p2", "p3", "p4"], null)] });
    expect(curveFacts(control)).toEqual([{ kind: "splinePoints", curve: "n1", free: ["p1", "p2", "p4"], total: 4 }]);
    // A fit point spline is told by its fit points; its poles are inner points nobody sees.
    const fit = base({ p5: "full" }, { splines: [spline(["p1", "p5", "p2"], ["p1", "p3", "p2"])] });
    expect(curveFacts(fit)).toEqual([{ kind: "splinePoints", curve: "n1", free: ["p1", "p3", "p2"], total: 3 }]);
  });

  it("a spline that is determined has no fact; one that is not but has no free point has a fact about its shape", () => {
    expect(curveFacts(base({}, { splines: [spline(["p1", "p2"], null, "full")] }))).toEqual([]);
    expect(curveFacts(base({ p1: "full", p2: "full" }, { splines: [spline(["p1", "p2"], null)] }))).toEqual([{ kind: "splineShape", curve: "n1" }]);
  });

  it("a conic: the free ones of start, apex and end, by role", () => {
    expect(curveFacts(base({ p5: "full" }, { conics: [conic()] }))).toEqual([{ kind: "conicPoints", curve: "o1", free: ["p1", "p2"], roles: ["start", "end"] }]);
    expect(curveFacts(base({ p1: "full", p5: "full", p2: "full" }, { conics: [conic()] }))).toEqual([]);
  });

  it("a text: position while its anchor can move, rotation while its direction point can; its height is no unknown and never listed", () => {
    expect(curveFacts(base({}, { texts: [text()] }))).toEqual([
      { kind: "textPosition", curve: "t1", free: ["p1"] },
      { kind: "textRotation", curve: "t1", free: ["p2"] },
    ]);
    expect(curveFacts(base({ p1: "full" }, { texts: [text()] }))).toEqual([{ kind: "textRotation", curve: "t1", free: ["p2"] }]);
    expect(curveFacts(base({ p1: "full", p2: "full" }, { texts: [text("full")] }))).toEqual([]);
  });

  it("a sketch without these curves has none", () => {
    expect(curveFacts(base())).toEqual([]);
  });
});

describe("what the others of such a sketch leave unnamed", () => {
  it("a free line without a fact of the engine, or a lone point nobody uses, is unnamed; a line with a fact is not", () => {
    // p5 is determined here, so only the line is in question.
    const withLine = base({ p5: "full" }, { lines: [{ id: "l1", p1: "p3", p2: "p4", construction: false, state: "under" }], splines: [spline(["p1", "p2"], null)] });
    expect(othersUnanalysed(withLine)).toBe(true);
    expect(othersUnanalysed({ ...withLine, freedom: [{ kind: "position", shape: "line", moves: 2, elements: ["l1"] }] })).toBe(false);
    // p3, p4 and p5 belong to no curve of the sketch and can move: a lone point is unnamed as well.
    const lone = base({}, { splines: [spline(["p1", "p2"], null)] });
    expect(othersUnanalysed(lone)).toBe(true);
    // Everything the curves use is told by the curves' own facts.
    const only = base({ p3: "full", p4: "full", p5: "full" }, { splines: [spline(["p1", "p2"], null)] });
    expect(othersUnanalysed(only)).toBe(false);
  });
});

describe("the entries", () => {
  it.each(["de", "en"] as const)("a spline, a conic and a text in %s: a label, a sentence that names the shape, the curve and its free points to centre on", (lang) => {
    const view = base(
      { p5: "full" },
      {
        splines: [spline(["p1", "p2", "p3"], ["p1", "p3", "p2"])],
        conics: [{ ...conic(), id: "o1", start: "p4", apex: "p5", end: "p3" }],
        texts: [{ ...text(), anchor: "p1" }],
        ...shapes("spline", "n1", ["p1", "p2", "p3"]),
      },
    );
    view.shapes.push({ id: "s-o1", kind: "conic", number: 1, members: ["o1", "p4", "p5", "p3"] }, { id: "s-t1", kind: "text", number: 1, members: ["t1"] });
    const entries = missingEntries(t(lang), view);
    expect(entries.map((e) => e.kind)).toEqual(["splinePoints", "conicPoints", "textPosition", "textRotation"]);
    const [spl, con, pos, rot] = entries;
    const words = catalogues[lang].sketch;
    expect(spl!.label).toBe(words.missing.splinePointsLabel);
    expect(spl!.text).toContain(words.shape.spline.replace("{n}", "1"));
    expect(spl!.text).toContain("3");
    expect(spl!.elements).toEqual(["n1", "p1", "p3", "p2"]);
    expect(con!.text).toContain(words.shape.conic.replace("{n}", "1"));
    expect(con!.text).toContain(words.missing.conicRole.start);
    expect(con!.text).toContain(words.missing.conicRole.end);
    expect(con!.text).not.toContain(words.missing.conicRole.apex);
    expect(con!.elements).toEqual(["o1", "p4", "p3"]);
    expect(pos!.label).toBe(words.missing.textPositionLabel);
    expect(pos!.text).toContain(words.shape.text.replace("{n}", "1"));
    expect(rot!.label).toBe(words.missing.textRotationLabel);
    // No id and no raw placeholder in any sentence.
    for (const e of entries) {
      expect(e.text).not.toMatch(/\{|\bn1\b|\bp\d\b|\bo1\b|\bt1\b/);
      expect(e.key).toBe(`${e.kind}:${e.elements.join(",")}`);
    }
  });

  it("one point, all points, some points of a spline are told apart", () => {
    const view = (states: Record<string, State>) => base(states, { splines: [spline(["p1", "p2", "p3"], null)] });
    const one = missingEntries(t("de"), view({ p2: "full", p3: "full" }))[0]!;
    const some = missingEntries(t("de"), view({ p3: "full" }))[0]!;
    const all = missingEntries(t("de"), view({}))[0]!;
    expect(one.text).toMatch(/^Ein Punkt von/);
    expect(some.text).toMatch(/^2 von 3 Punkten von/);
    expect(all.text).toMatch(/^Alle 3 Punkte von/);
  });

  it("come after the entries of the engine, and the chip counts all of them", () => {
    const view = base({}, {
      lines: [{ id: "l1", p1: "p3", p2: "p4", construction: false, state: "under" }],
      splines: [spline(["p1", "p2"], null)],
      freedom: [{ kind: "position", shape: "line", moves: 2, elements: ["l1"] }],
      dof: 8,
    });
    expect(missingEntries(t("de"), view).map((e) => e.kind)).toEqual(["position", "splinePoints"]);
    expect(chipState(view)).toEqual({ kind: "open", count: 2 });
    // Only the engine's facts decide "only the position is free".
    expect(missingList(t("de"), view).onlyPosition).toBe(true);
  });

  it("an elliptical arc has no arc-length dimension (the engine knows it only for arcs): the list says what to do instead", () => {
    const view = base({}, {
      ellipseArcs: [{ id: "u1", center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p5", construction: false, state: "under" } as unknown as SketchView["ellipseArcs"][number]],
      freedom: [{ kind: "arcLength", shape: "ellipse", elements: ["u1"] }],
    });
    const [entry] = missingEntries(t("de"), view);
    expect(entry!.label).toBe(catalogues.de.sketch.missing.extentEllipseLabel);
    expect(entry!.text).toContain("Anfang und Ende mit anderen Elementen verbinden oder festsetzen");
  });
});
