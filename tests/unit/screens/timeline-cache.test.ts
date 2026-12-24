// The timeline is listed again after every change. The inner steps of a sketch that did not change are kept (steps/sketch/sub-steps.ts); these
// tests hold that nothing old is shown: a change that reaches a sketch through a parameter or through a value of another step, another language,
// other document units. And that a rebuild answer which says the same about the steps does not build the list again (timeline-model.ts).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { buildTimeline, keepTimelineStatuses, type TimelineStep } from "../../../app/src/screens/main/timeline-model.ts";
import { createTimelineText } from "../../../app/src/screens/main/timeline-text.ts";

const translate = (language: "de" | "en"): Translate => (key, params) => formatMessage(lookup(catalogues[language], key), params);

const sketch = (id: string, name: string, dimension: Dimension): SketchFeature => ({
  id,
  type: "sketch",
  name,
  component: "root",
  visible: true,
  plane: { kind: "originPlane", plane: "xy" },
  sketch: {
    points: [
      { id: `p${id}1`, x: 0, y: 0 },
      { id: `p${id}2`, x: 40, y: 0 },
    ],
    lines: [{ id: dimension.refs[0]!, p1: `p${id}1`, p2: `p${id}2`, construction: false }],
    circles: [],
    constraints: [dimension],
    steps: [
      { id: `s${id}1`, kind: "line", number: 1, members: [dimension.refs[0]!] },
      { id: `s${id}2`, kind: "dimension", members: [dimension.id] },
    ],
  },
});
const dimension = (id: string, line: string, number: number, value: number, expression?: string): Dimension => ({
  id,
  kind: "distance",
  refs: [line],
  value: { value, unit: "mm", ...(expression !== undefined ? { expression } : {}) },
  driving: true,
  number,
  label: { x: 0, y: 0 },
});

/** Three sketches: one dimension follows the parameter "Breite", one follows that dimension (of another step), one stands alone. */
function make(): { store: DocumentStore; parameter: string } {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc" });
  const store = new DocumentStore({
    ...base,
    nextId: 100,
    nextParameter: 10,
    timeline: [sketch("f1", "Skizze1", dimension("d1", "l1", 1, 40)), sketch("f2", "Skizze2", dimension("d2", "l2", 2, 40)), sketch("f3", "Skizze3", dimension("d3", "l3", 3, 15))],
  });
  const added = addParameter(store, "Breite", "40");
  if (!("parameter" in added)) throw new Error("no parameter");
  store.commit((doc) => ({
    ...doc,
    timeline: doc.timeline.map((f) => {
      if (f.type !== "sketch") return f;
      const formula = f.id === "f1" ? "Breite" : f.id === "f2" ? "d1 / 2" : undefined;
      if (formula === undefined) return f;
      return { ...f, sketch: { ...f.sketch, constraints: f.sketch.constraints.map((c) => ({ ...c, value: { ...(c as Dimension).value, expression: formula } })) } };
    }),
  }));
  return { store, parameter: added.parameter.id };
}

const textOf = (doc: HalfCubeDocument, language: "de" | "en" = "de") => createTimelineText(translate(language), language === "de", doc.settings);
const labels = (steps: TimelineStep[]) => steps.map((s) => s.subSteps.map((x) => x.label));
/** The list as it is built when nothing was kept. */
const fresh = (doc: HalfCubeDocument, language: "de" | "en" = "de") => labels(buildTimeline(structuredClone(doc), [], textOf(doc, language)));

describe("the kept inner steps of a sketch", () => {
  it("are the same list while the sketch is unchanged, also when the step is renamed or another one changes", () => {
    const { store } = make();
    const text = textOf(store.getSnapshot());
    const before = buildTimeline(store.getSnapshot(), [], text);
    store.commit((doc) => ({
      ...doc,
      timeline: doc.timeline.map((f) => (f.id === "f1" ? { ...f, name: "Grundriss" } : f.id === "f3" && f.type === "sketch" ? { ...f, sketch: { ...f.sketch, constraints: [dimension("d3", "l3", 3, 25)] } } : f)),
    }));
    const after = buildTimeline(store.getSnapshot(), [], text);
    expect(after[0]!.label).toBe("Grundriss");
    expect(after[0]!.subSteps).toBe(before[0]!.subSteps);
    expect(after[1]!.subSteps).toBe(before[1]!.subSteps);
    expect(after[2]!.subSteps).not.toBe(before[2]!.subSteps);
    expect(labels(after)[2]).toEqual(["Linie 1", "d3 · 25 mm"]);
  });

  it("follow a parameter, directly and through a value of another step", () => {
    const { store, parameter } = make();
    const text = textOf(store.getSnapshot());
    expect(labels(buildTimeline(store.getSnapshot(), [], text))).toEqual([
      ["Linie 1", "d1 · 40 mm"],
      ["Linie 1", "d2 · 20 mm"],
      ["Linie 1", "d3 · 15 mm"],
    ]);
    expect("parameter" in setParameterValue(store, parameter, "60")).toBe(true);
    const after = labels(buildTimeline(store.getSnapshot(), [], text));
    expect(after).toEqual([
      ["Linie 1", "d1 · 60 mm"],
      ["Linie 1", "d2 · 30 mm"],
      ["Linie 1", "d3 · 15 mm"],
    ]);
    expect(after).toEqual(fresh(store.getSnapshot()));
    store.undo();
    expect(labels(buildTimeline(store.getSnapshot(), [], text))).toEqual(fresh(store.getSnapshot()));
    expect(labels(buildTimeline(store.getSnapshot(), [], text))[1]).toEqual(["Linie 1", "d2 · 20 mm"]);
  });

  it("are listed anew in another language and with other document units", () => {
    const { store } = make();
    const german = textOf(store.getSnapshot(), "de");
    expect(labels(buildTimeline(store.getSnapshot(), [], german))[0]).toEqual(["Linie 1", "d1 · 40 mm"]);
    expect(labels(buildTimeline(store.getSnapshot(), [], textOf(store.getSnapshot(), "en")))[0]).toEqual(["Line 1", "d1 · 40 mm"]);
    store.commit((doc) => ({ ...doc, settings: { ...doc.settings, lengthUnit: "cm" } }));
    const cm = textOf(store.getSnapshot(), "de");
    expect(labels(buildTimeline(store.getSnapshot(), [], cm))[0]![1]).toContain("cm");
    // The list of the earlier words is still theirs.
    expect(labels(buildTimeline(store.getSnapshot(), [], german))[0]).toEqual(["Linie 1", "d1 · 40 mm"]);
  });
});

describe("the step states the timeline is built from", () => {
  const status = (featureId: string, state: StepStatus["state"], more: Partial<StepStatus> = {}): StepStatus => ({ featureId, state, cached: false, ms: 1, ...more });

  it("stay the same list while an answer says the same about them (times and cache do not count)", () => {
    const keep = keepTimelineStatuses();
    const first = [status("f1", "ok"), status("f2", "ok")];
    expect(keep(first)).toBe(first);
    expect(keep([status("f1", "ok", { cached: true, ms: 9 }), status("f2", "ok")])).toBe(first);
  });

  it("are a new list when a state, the steps or what a switched-off step follows differ", () => {
    const keep = keepTimelineStatuses();
    const off = (origin: string) => status("f2", "suppressed", { problem: { code: "upstream_suppressed", message: "m", refs: [origin] } });
    const lists = [
      [status("f1", "ok"), status("f2", "ok")],
      [status("f1", "ok"), status("f2", "error")],
      [status("f1", "ok")],
      [status("f3", "ok")],
      [status("f1", "ok"), off("f1")],
      [status("f1", "ok"), off("f3")],
      [],
    ];
    for (const list of lists) expect(keep(list)).toBe(list);
  });
});
