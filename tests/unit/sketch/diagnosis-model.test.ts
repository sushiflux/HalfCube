// The findings of the solver in the app: the status of a sketch whose degrees of freedom count is zero or below, the palette
// line for constraints that are partly fixed already, and the dialog of a refusal that comes with the other constraints that take part (explained).
// The engine delivers `explained` only from a newer version on; these tests use stand-in data of the shape the protocol describes.
import { describe, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { buildErrorText } from "../../../app/src/ui/errorText.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import type { Rejection } from "../../../app/src/screens/sketch/session.ts";
import { explainedEntries, partlyFixedHint, partlyFixedIds, sketchStatus } from "../../../app/src/screens/sketch/status-model.ts";
import { FakeEditor } from "./fakes.ts";

const base = new FakeEditor().getView();
const solved = {
  ...base,
  points: [{ id: "p1", x: 0, y: 0, state: "full" as const }],
  shapes: [{ id: "s1", kind: "rectangle" as const, number: 1, members: ["p1", "l1", "l2"] }],
  constraints: [
    { id: "k1", kind: "fix" as const, refs: ["p1"], state: "ok" as const },
    { id: "k2", kind: "vertical" as const, refs: ["l2"], state: "partiallyRedundant" as const },
  ],
  dimensions: [{ id: "d3", kind: "distance" as const, refs: ["l1"], number: 3, value: { value: 60, unit: "mm" as const }, driving: true, label: { x: 0, y: 0 }, state: "partiallyRedundant" as const }],
  status: "solved" as const,
};

describe("status of a sketch with a degrees-of-freedom count of zero or below", () => {
  it("a count below zero without conflict or redundancy is fully determined, never under-defined -1", () => {
    expect(sketchStatus({ ...solved, dof: -1 }, false)).toEqual({ kind: "full", dof: 0 });
    expect(sketchStatus({ ...solved, dof: 0 }, false)).toEqual({ kind: "full", dof: 0 });
    expect(sketchStatus({ ...solved, dof: 1 }, false)).toEqual({ kind: "under", dof: 1 });
  });
  it("a conflict or redundancy still wins over the count", () => {
    expect(sketchStatus({ ...solved, dof: -1, status: "conflicting" }, false).kind).toBe("over");
    expect(sketchStatus({ ...solved, dof: -1, status: "redundant" }, false).kind).toBe("over");
    expect(sketchStatus({ ...solved, dof: -1, status: "failed" }, false).kind).toBe("failed");
  });
});

describe("the palette line for partly redundant constraints", () => {
  it("lists the constraints first, then the dimensions, each in the order of the sketch, only while the sketch is solved", () => {
    expect(partlyFixedIds(solved)).toEqual(["k2", "d3"]);
    expect(partlyFixedIds({ ...solved, status: "redundant" })).toEqual([]);
    expect(partlyFixedIds({ ...solved, constraints: [], dimensions: [] })).toEqual([]);
  });
  it("says it in both languages with the names of the sketch, never ids", () => {
    const de = partlyFixedHint(makeState("de").t, solved, true);
    expect(de).toBe("Zum Teil schon festgelegt: Vertikal: Rechteck 1; d3 · 60 mm. Die Skizze wird trotzdem gelöst.");
    expect(de).not.toMatch(/\b[lkpc]\d+\b/);
    expect(partlyFixedHint(makeState("en").t, solved, false)).toBe("Partly determined already: Vertical: Rectangle 1; d3 · 60 mm. The sketch is still solved.");
  });
  it("has no line when nothing is partly redundant", () => {
    expect(partlyFixedHint(makeState("de").t, { ...solved, constraints: [solved.constraints[0]!], dimensions: [] }, true)).toBeNull();
  });
});

describe("the note for a kept constraint that the sketch fixes already (explained)", () => {
  const view = {
    ...solved,
    constraints: [
      { id: "k1", kind: "fix" as const, refs: ["p1"], state: "ok" as const },
      { id: "k2", kind: "fix" as const, refs: ["p1"], state: "ok" as const },
      { id: "k3", kind: "vertical" as const, refs: ["l2"], state: "ok" as const },
    ],
  };
  it("names the constraints in the words of the sketch, equal words once with their number, each entry with the ids it stands for", () => {
    const entries = explainedEntries(makeState("en").t, view, ["k1", "k2", "k3"], false);
    expect(entries.map((e) => e.ids)).toEqual([["k1", "k2"], ["k3"]]);
    expect(entries[0]!.label).toMatch(/\(2×\)$/);
    expect(entries.map((e) => e.label).join(" ")).not.toMatch(/\bk\d+\b/);
  });
  it("leaves out ids the sketch does not know (a constraint removed since)", () => {
    expect(explainedEntries(makeState("de").t, view, ["k3", "k99"], true).map((e) => e.ids)).toEqual([["k3"]]);
    expect(explainedEntries(makeState("de").t, view, [], true)).toEqual([]);
  });
});

describe("the dialog of a refusal with explained", () => {
  const view = {
    ...solved,
    constraints: [
      { id: "k1", kind: "fix" as const, refs: ["p1"], state: "ok" as const },
      { id: "k2", kind: "fix" as const, refs: ["p2"], state: "ok" as const },
    ],
    dimensions: [],
    points: [
      { id: "p1", x: 0, y: 0, state: "full" as const },
      { id: "p2", x: 5, y: 0, state: "full" as const },
    ],
    shapes: [],
  };
  const rejection = (code: "sketch_redundant" | "sketch_conflicting" | "sketch_unsolvable", extra: Record<string, unknown>): Rejection =>
    ({
      action: { kind: "constraint", constraint: { kind: "horizontal", refs: ["l1"] } },
      outcome: { ok: false, reason: "rejected", problem: { code, message: "The sketch was not solved." }, conflicting: [], redundant: [], ...extra },
      view,
    }) as unknown as Rejection;
  const textOf = (r: Rejection, lang: "de" | "en" = "de") =>
    rejectText(makeState(lang).t, r, lang === "de")
      .blocks.map((b) => b.text)
      .join("\n");

  it("redundant: names the other constraints that already say it, complete and in the engine's order", () => {
    const text = textOf(rejection("sketch_redundant", { redundant: ["k9"], explained: ["k1", "k2"] }));
    // Two fixes that read the same are said once, with their number: no entry repeats another.
    expect(text).toContain("Schon festgelegt durch: Fixiert: Punkt (2×)");
    // The engine named no refs of its own: the sentence says the explained ones, not an empty list.
    expect(text).not.toContain("unter anderem: .");
    expect(text).not.toMatch(/\b[lkpc]\d+\b/);
    // The engine's own list of the new constraint is not said a second time.
    expect(text.match(/Schon festgelegt durch/g)).toHaveLength(1);
  });
  it("both ends of one line fixed: the entry is told once with its number, in both languages", () => {
    const lineView = { ...view, shapes: [{ id: "s1", kind: "line" as const, number: 1, members: ["p1", "p2", "l1"] }] };
    const asked = { ...rejection("sketch_redundant", { explained: ["k1", "k2"] }), view: lineView } as Rejection;
    expect(textOf(asked)).toContain("Schon festgelegt durch: Fixiert: Linie 1 (2×)");
    expect(textOf(asked)).not.toContain("Fixiert: Linie 1; Fixiert: Linie 1");
    expect(textOf(asked, "en")).toContain("Already determined by: Fixed: Line 1 (2×)");
    // Different entries stay separate, in the order of the engine.
    const two = [
      { id: "s1", kind: "line" as const, number: 1, members: ["p1", "l1"] },
      { id: "s2", kind: "line" as const, number: 2, members: ["p2", "l2"] },
    ];
    const mixed = { ...asked, view: { ...lineView, shapes: two } } as Rejection;
    expect(textOf(mixed)).toContain("Schon festgelegt durch: Fixiert: Linie 1; Fixiert: Linie 2");
  });
  it("the engine's own English sentence is not in the dialog, only in the copied text (German and English)", () => {
    for (const lang of ["de", "en"] as const) {
      const text = rejectText(makeState(lang).t, rejection("sketch_conflicting", { conflicting: ["k9"], explained: ["k1"] }), lang === "de");
      const shown = text.blocks.filter((b) => !b.copyOnly).map((b) => b.text).join("\n");
      expect(shown).not.toContain("The sketch was not solved.");
      expect(shown).not.toContain("Engine:");
      const copied = buildErrorText({ headline: text.title, code: text.code, blocks: text.blocks, version: "v", environment: "e", time: "t" });
      expect(copied).toContain("Engine: The sketch was not solved.");
    }
  });
  it("conflicting: the same, with the words of a contradiction; English too", () => {
    const text = textOf(rejection("sketch_conflicting", { conflicting: ["k9"], explained: ["k1", "k2"] }));
    expect(text).toContain("Widerspricht: ");
    expect(text.match(/Widerspricht/g)).toHaveLength(1);
    expect(textOf(rejection("sketch_redundant", { explained: ["k1", "k2"] }), "en")).toContain("Already determined by: ");
  });
  it("without explained the behaviour is as before: the twin of the same kind is named", () => {
    const text = textOf(rejection("sketch_redundant", { redundant: ["k9"] }));
    expect(text).toContain("Schon festgelegt durch: ");
    expect(text).toContain("diese Abhängigkeit");
  });
  it("ids the sketch does not know are left out of explained", () => {
    const text = textOf(rejection("sketch_redundant", { redundant: ["k9"], explained: ["k77"] }));
    expect(text).not.toContain("k77");
  });
  it("a conflict or redundancy that names nothing says so instead of an empty list; an unsolvable sketch keeps its own sentence", () => {
    expect(textOf(rejection("sketch_conflicting", {}))).toContain("Die Skizze ist unlösbar. Die Engine hat nicht gemeldet");
    expect(textOf(rejection("sketch_unsolvable", {}))).toContain("Die Skizze ist mit diesen Maßen und Abhängigkeiten nicht lösbar.");
  });
});
