// Several values applied together (parameters/value-changes.ts): what "Berechnen" does with the queue of "Automatische Berechnung" off.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { applyValueChanges, changeFailureMessage, simulateChanges } from "../../../app/src/parameters/value-changes.ts";

function start() {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-changes" }));
  const a = addParameter(store, "A", "10 mm");
  const b = addParameter(store, "B", "2 * A");
  if (!a.ok || !b.ok) throw new Error("setup failed");
  return { store, a: a.parameter.id, b: b.parameter.id };
}
const valueOf = (store: DocumentStore, id: string) => store.getSnapshot().parameters.find((p) => p.id === id)?.value.value;
const depth = (store: DocumentStore) => {
  let n = 0;
  while (store.undo()) n++;
  for (let i = 0; i < n; i++) store.redo();
  return n;
};

describe("simulateChanges", () => {
  it("applies the changes in order on a copy and says per change whether it worked and whether it made a difference", () => {
    const { store, a, b } = start();
    const sim = simulateChanges(store.getSnapshot(), [
      { kind: "parameter", id: a, text: "20 mm" },
      { kind: "parameter", id: b, text: "2 * A" },
      { kind: "parameter", id: "q99", text: "1 mm" },
      { kind: "parameter", id: a, text: "2 +" },
    ]);
    expect(sim.results.map((r) => r.ok && r.changed)).toEqual([true, false, false, false]);
    expect(sim.results[2]).toMatchObject({ ok: false, failure: { field: "id" } });
    expect(sim.results[3]).toMatchObject({ ok: false, failure: { field: "value" } });
    expect(sim.doc.parameters.find((p) => p.id === b)?.value.value).toBe(40);
    expect(valueOf(store, a)).toBe(10);
  });

  it("marks the change that fails only together with the others (two formulas that would use each other)", () => {
    const { store, a, b } = start();
    const sim = simulateChanges(store.getSnapshot(), [
      { kind: "parameter", id: a, text: "B / 2" },
      { kind: "parameter", id: b, text: "A * 2" },
    ]);
    expect(sim.results[0]?.ok).toBe(false);
  });
});

describe("applyValueChanges", () => {
  it("sets all values as ONE undo step", () => {
    const { store, a, b } = start();
    const before = depth(store);
    const r = applyValueChanges(store, [
      { kind: "parameter", id: a, text: "20 mm" },
      { kind: "parameter", id: b, text: "3 * A" },
    ]);
    expect(r).toEqual({ ok: true, changed: 2 });
    expect([valueOf(store, a), valueOf(store, b)]).toEqual([20, 60]);
    expect(depth(store)).toBe(before + 1);
    store.undo();
    expect([valueOf(store, a), valueOf(store, b)]).toEqual([10, 20]);
  });

  it("is all or nothing: when one change is refused nothing is committed, and the failure names the change", () => {
    const { store, a, b } = start();
    const snapshot = store.getSnapshot();
    const changes = [
      { kind: "parameter" as const, id: a, text: "20 mm" },
      { kind: "parameter" as const, id: b, text: "nonsense (" },
    ];
    const r = applyValueChanges(store, changes);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.failures.map((f) => f.index)).toEqual([1]);
    expect(store.getSnapshot()).toBe(snapshot);
    expect(!r.ok && changeFailureMessage(changes[1]!, r.failures[0]!.failure)).toContain("cannot be read");
  });

  it("commits nothing when every text is the one the parameter has", () => {
    const { store, a } = start();
    const snapshot = store.getSnapshot();
    expect(applyValueChanges(store, [{ kind: "parameter", id: a, text: "10 mm" }])).toEqual({ ok: true, changed: 0 });
    expect(store.getSnapshot()).toBe(snapshot);
  });
});
