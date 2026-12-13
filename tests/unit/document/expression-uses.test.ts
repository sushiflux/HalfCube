// "Who uses what" (document/expression-bindings.ts, buildUsageIndex): the values whose own formulas name a value (direct), the ones that use it only through another
// formula (indirect, in groups), the reverse direction (which values a formula uses), a value nothing uses, a rename that changes the formulas but not the uses,
// and that the refusal of a removal names the very same values in the same order as the panel does.
import { describe, expect, it } from "vitest";
import { buildUsageIndex, dimensionSlotId, parameterSlotId, removalRefusal } from "../../../app/src/document/expression-bindings.ts";
import { renameParameter } from "../../../app/src/document/parameters.ts";
import { usageFixture } from "./usage-fixture.ts";

const names = (uses: readonly { where: { kind: string; name?: string; feature?: string; field?: string } }[]): string[] =>
  uses.map((u) => (u.where.kind === "field" ? `${u.where.feature}.${u.where.field}` : (u.where.name ?? "")));

describe("direct uses", () => {
  it("lists the dimensions, then the fields of steps, then the formulas of other parameters, each in the order of the document", () => {
    const { doc, id } = usageFixture();
    const index = buildUsageIndex(doc);
    const direct = index.direct(parameterSlotId(id.Breite));
    expect(direct.map((u) => u.place.kind)).toEqual(["dimension", "dimension", "parameter", "parameter"]);
    expect(names(direct)).toEqual(["d5", "d9", "Innen", "Loch"]);
    // Wand is used by a field of a step, a formula of a parameter: the field comes first.
    const wand = index.direct(parameterSlotId(id.Wand));
    expect(wand.map((u) => u.place.kind)).toEqual(["field", "parameter"]);
    expect(names(wand)).toEqual(["Extrusion1.distance", "Innen"]);
  });

  it("says where each use sits, enough to show it: the sketch step and the dimension, the step of a field, the parameter", () => {
    const { doc, id } = usageFixture();
    const direct = buildUsageIndex(doc).direct(parameterSlotId(id.Breite));
    expect(direct[0]!.place).toEqual({ kind: "dimension", sketch: "f1", constraint: "c1" });
    expect(direct[2]!.place).toEqual({ kind: "parameter", id: id.Innen });
    expect(buildUsageIndex(doc).direct(parameterSlotId(id.Wand))[0]!.place).toEqual({ kind: "field", step: "f2" });
  });

  it("carries the formula, the value and the kind of each use", () => {
    const { doc, id } = usageFixture();
    const innen = buildUsageIndex(doc).direct(parameterSlotId(id.Breite)).find((u) => u.name === "Innen")!;
    expect(innen).toMatchObject({ expression: "Breite - 2 * Wand", value: 32, kind: "length", where: { kind: "parameter", name: "Innen" } });
  });

  it("a dimension that is named in a formula has uses too", () => {
    const { doc } = usageFixture();
    const d5 = dimensionSlotId("f1", "c1");
    expect(names(buildUsageIndex(doc).direct(d5))).toEqual(["d8"]);
  });

  it("is the very set and order that makes the removal refuse", () => {
    const { doc, id } = usageFixture();
    const refusal = removalRefusal(doc, [parameterSlotId(id.Breite)]);
    const direct = buildUsageIndex(doc).direct(parameterSlotId(id.Breite));
    expect(refusal).toEqual({ kind: "inUse", what: { kind: "parameter", name: "Breite" }, users: direct.map((u) => u.where) });
  });
});

describe("indirect uses", () => {
  it("are grouped under the formula they go through, never repeated, never also direct", () => {
    const { doc, id } = usageFixture();
    const usage = buildUsageIndex(doc).usage(parameterSlotId(id.Breite));
    expect(usage.direct).toHaveLength(4);
    // d6 uses Innen (which uses Breite): a group "über Innen". d9 uses Innen too, but it is direct already and stays out. d7 goes through Loch, d8 through d5.
    expect(usage.indirect.map((g) => [g.via.name, names(g.uses)])).toEqual([
      ["d5", ["d8"]],
      ["Innen", ["d6"]],
      ["Loch", ["d7"]],
    ]);
    const direct = new Set(usage.direct.map((u) => u.slot));
    const seen = new Set<string>();
    for (const g of usage.indirect) {
      for (const u of g.uses) {
        expect(direct.has(u.slot)).toBe(false);
        expect(seen.has(u.slot)).toBe(false);
        seen.add(u.slot);
      }
    }
  });

  it("follow a chain through several formulas", () => {
    const { doc, id } = usageFixture();
    // Wand -> Innen -> d6 and d9, and d9 is not named by anything else.
    const usage = buildUsageIndex(doc).usage(parameterSlotId(id.Wand));
    expect(names(usage.direct)).toEqual(["Extrusion1.distance", "Innen"]);
    expect(usage.indirect.map((g) => [g.via.name, names(g.uses)])).toEqual([["Innen", ["d6", "d9"]]]);
  });
});

describe("a value nothing uses", () => {
  it("has no uses at all, direct or indirect", () => {
    const { doc, id } = usageFixture();
    expect(buildUsageIndex(doc).usage(parameterSlotId(id.Reserve))).toEqual({ direct: [], indirect: [] });
    expect(removalRefusal(doc, [parameterSlotId(id.Reserve)])).toBeNull();
  });

  it("a document without any formula has none either, and still knows its parameters", () => {
    const { store, id } = usageFixture();
    const plain = { ...store.getSnapshot(), timeline: [], parameters: store.getSnapshot().parameters.filter((p) => p.name === "Breite" || p.name === "Reserve") };
    const index = buildUsageIndex(plain);
    expect(index.usage(parameterSlotId(id.Breite))).toEqual({ direct: [], indirect: [] });
    expect(index.valueOf(parameterSlotId(id.Breite))).toMatchObject({ name: "Breite", value: 40 });
    expect(index.valueOf("parameter:nope")).toBeUndefined();
  });
});

describe("the reverse direction: what a value uses", () => {
  it("lists the values its own formula names, in the order they are named", () => {
    const { doc, id } = usageFixture();
    const index = buildUsageIndex(doc);
    expect(names(index.references(parameterSlotId(id.Innen)))).toEqual(["Breite", "Wand"]);
    expect(names(index.references(dimensionSlotId("f1", "c3")))).toEqual(["Breite", "Innen"]);
    expect(names(index.references(dimensionSlotId("f3", "c5")))).toEqual(["d5"]);
  });

  it("is empty for a value that is a plain number", () => {
    const { doc, id } = usageFixture();
    expect(buildUsageIndex(doc).references(parameterSlotId(id.Breite))).toEqual([]);
  });
});

describe("renaming a parameter", () => {
  it("changes the formulas that use it and keeps every use", () => {
    const { store, id } = usageFixture();
    const before = buildUsageIndex(store.getSnapshot()).usage(parameterSlotId(id.Breite));
    expect(renameParameter(store, id.Breite, "Weite")).toMatchObject({ ok: true });
    const after = buildUsageIndex(store.getSnapshot()).usage(parameterSlotId(id.Breite));
    expect(after.direct.map((u) => u.slot)).toEqual(before.direct.map((u) => u.slot));
    expect(after.indirect.map((g) => [g.via.slot, g.uses.map((u) => u.slot)])).toEqual(before.indirect.map((g) => [g.via.slot, g.uses.map((u) => u.slot)]));
    expect(after.direct.map((u) => u.expression)).toEqual(["Weite", "Weite + Innen", "Weite - 2 * Wand", "Weite - 20 mm"]);
    expect(buildUsageIndex(store.getSnapshot()).valueOf(parameterSlotId(id.Breite))?.name).toBe("Weite");
  });
});
