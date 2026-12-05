// The engine is sent numbers, never formulas: a quantity loses its `expression`, a parameter keeps its own text, a document without
// formulas goes out as the very same object, and the link to the engine session applies this to what it sends.
import { describe, expect, it } from "vitest";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import { forEngine, withoutFormulas } from "../../../app/src/model/engine-input.ts";
import { linkSession } from "../../../app/src/model/engine-link.ts";
import { document } from "../../fixtures/engine/cases.ts";
import type { EngineSession } from "../../../app/src/engine/session.ts";

const withFormulas = () => {
  const doc = document({ points: [], lines: [], circles: [], constraints: [] }, { distance: 10 });
  return {
    ...doc,
    parameters: [{ id: "q1", name: "A", value: { value: 5, unit: "mm" as const }, expression: "5 mm" }],
    timeline: doc.timeline.map((f) => (f.type === "extrude" ? { ...f, distance: { value: 10, unit: "mm" as const, expression: "A * 2" } } : f)),
  };
};

describe("withoutFormulas", () => {
  it("takes the formula out of a quantity and out of nothing else", () => {
    const doc = withFormulas();
    const out = withoutFormulas(doc);
    expect(out.timeline.find((f) => f.type === "extrude")).toMatchObject({ distance: { value: 10, unit: "mm" } });
    expect("expression" in (out.timeline.find((f) => f.type === "extrude") as { distance: object }).distance).toBe(false);
    // The parameter's own text stays: its value is an object, and the engine has always read the field.
    expect(out.parameters[0]).toEqual({ id: "q1", name: "A", value: { value: 5, unit: "mm" }, expression: "5 mm" });
    // The input is not changed.
    expect((doc.timeline.find((f) => f.type === "extrude") as { distance: { expression?: string } }).distance.expression).toBe("A * 2");
  });
  it("hands back the very same object when there is nothing to take out, and shares what it did not change", () => {
    const plain = document({ points: [], lines: [], circles: [], constraints: [] });
    expect(withoutFormulas(plain)).toBe(plain);
    const doc = withFormulas();
    const out = withoutFormulas(doc);
    expect(out.components).toBe(doc.components);
    expect(out.timeline[0]).toBe(doc.timeline[0]);
  });
});

describe("forEngine", () => {
  it("cleans model.sync and sketch.solve, leaves every other command alone", () => {
    const doc = withFormulas();
    const sync = forEngine({ type: "model.sync", revision: 1, document: doc, purpose: "commit" });
    expect(JSON.stringify(sync)).not.toContain("A * 2");
    const solve = forEngine({ type: "sketch.solve", sketch: { points: [], lines: [], circles: [], constraints: [{ id: "d1", kind: "radius", refs: ["c1"], value: { value: 2, unit: "mm", expression: "d0 / 2" }, driving: true, label: { x: 0, y: 0 } }] }, plane: { kind: "originPlane", plane: "xy" } });
    expect(JSON.stringify(solve)).not.toContain("d0 / 2");
    const ping: CommandInput = { type: "ping" };
    expect(forEngine(ping)).toBe(ping);
  });
  it("is what the link to the engine session sends", () => {
    const sent: unknown[] = [];
    const session = {
      getStatus: () => ({ phase: "ready" }),
      subscribe: () => () => undefined,
      client: { request: (c: unknown) => (sent.push(c), { id: 1, reply: Promise.resolve() }), cancel: () => ({ reply: Promise.resolve() }), refusal: (c: unknown) => (sent.push(c), null) },
    } as unknown as EngineSession;
    const link = linkSession(session);
    link.request({ type: "model.sync", revision: 1, document: withFormulas(), purpose: "commit" });
    link.refusal?.({ type: "model.sync", revision: 1, document: withFormulas(), purpose: "commit" });
    expect(sent.map((c) => JSON.stringify(c).includes("A * 2"))).toEqual([false, false]);
  });
});
