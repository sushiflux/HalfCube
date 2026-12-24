// The bodies a step may use count a body as ended only by a step the engine really builds: a step that is switched off, or that needs a step
// which is, ends nothing (engine/src/model/model.cpp builds neither and never settles what they end). Held here so the list the dialogs offer
// matches the browser tree, which shows the engine's own answer.
import { describe, expect, it } from "vitest";
import { bodiesBefore, endedBeforeStep } from "../../../app/src/document/extrude-input.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { twoBodies } from "../model/crash-fixture.ts";

/** b1 (f2) and b2 (f4) plus the step f5 that ends b2: a combine without keepTools, or a remove. */
const withEnder = (ender: Feature): HalfCubeDocument => {
  const doc = twoBodies();
  return { ...doc, timeline: [...doc.timeline, ender] };
};
const combine = (over: Partial<Feature> = {}): Feature => ({ id: "f5", type: "combine", name: "Kombinieren1", component: "root", target: "b1", tools: ["b2"], operation: "join", keepTools: false, ...over }) as Feature;
const remove = (over: Partial<Feature> = {}): Feature => ({ id: "f5", type: "remove", name: "Entfernen1", component: "root", bodies: ["b2"], ...over }) as Feature;

describe("bodies a step switched off does not end", () => {
  it("a combine that is on uses its tool up, one that is off leaves it", () => {
    expect(bodiesBefore(withEnder(combine()), null, null)).toEqual(["b1"]);
    expect(bodiesBefore(withEnder(combine({ suppressed: true })), null, null)).toEqual(["b1", "b2"]);
  });

  it("a remove that is on takes its body out, one that is off leaves it", () => {
    expect(bodiesBefore(withEnder(remove()), null, null)).toEqual(["b1"]);
    expect(bodiesBefore(withEnder(remove({ suppressed: true })), null, null)).toEqual(["b1", "b2"]);
  });

  it("a step that needs a switched-off step is not built either, so what it would end stays", () => {
    const doc = twoBodies();
    // f6 needs f4 (it makes its tool b2) and f2: built, it ends b2.
    const built = { ...doc, timeline: [...doc.timeline, combine({ id: "f6", name: "Kombinieren2" })] };
    expect(bodiesBefore(built, null, null)).toEqual(["b1"]);
    // With f4 switched off f6 is not built, so it ends nothing.
    const upstream = { ...built, timeline: built.timeline.map((f) => (f.id === "f4" ? { ...f, suppressed: true as const } : f)) };
    expect(bodiesBefore(upstream, null, null)).toEqual(["b1", "b2"]);
  });

  it("names the step that ended a body only when that step is built", () => {
    expect(endedBeforeStep(withEnder(combine()), null, "b2")).toBe("f5");
    expect(endedBeforeStep(withEnder(combine({ suppressed: true })), null, "b2")).toBeUndefined();
    expect(endedBeforeStep(withEnder(remove()), "f5", "b2")).toBeUndefined();
  });
});
