// The cosmetic threads of the shown model as the 3D view draws them: which steps give threads and what each carries.
import { describe, expect, it } from "vitest";
import { cosmeticThreadsOf } from "../../../app/src/screens/main/cosmetic-threads.ts";
import { scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { placedThreads } from "../../../app/src/viewport/placed-content.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import type { Feature } from "../../../app/src/document/types.ts";
import type { StepStatus, ThreadGeometry } from "../../../app/src/engine/generated/protocol.ts";

const geometry = (extra: Partial<ThreadGeometry> = {}): ThreadGeometry => ({
  face: { body: "b1", face: "f1" },
  origin: { x: 1, y: 2, z: 3 },
  direction: { x: 0, y: 0, z: 1 },
  length: 12,
  faceDiameter: 8,
  majorDiameter: 8,
  minorDiameter: 6.4,
  pitch: 1.25,
  internal: false,
  ...extra,
});
const status = (id: string, extra: Partial<StepStatus> = {}): StepStatus => ({ featureId: id, state: "ok", cached: false, ms: 1, threads: [geometry()], ...extra });
const thread = (id: string, modelled: boolean): Feature => ({ id, type: "thread", modelled } as unknown as Feature);
const doc = (...timeline: Feature[]) => ({ timeline });

describe("cosmeticThreadsOf", () => {
  it("gives one item per thread of a cosmetic thread step, in the engine's units and order", () => {
    const items = cosmeticThreadsOf(doc(thread("t1", false)), [status("t1", { threads: [geometry(), geometry({ internal: true, length: 5 })] })]);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ stepId: "t1", origin: [1, 2, 3], direction: [0, 0, 1], length: 12, majorDiameter: 8, minorDiameter: 6.4, internal: false, bodyId: "b1" });
    expect(items[1]).toMatchObject({ internal: true, length: 5 });
  });

  it("leaves out a modelled thread: its groove is in the body", () => {
    expect(cosmeticThreadsOf(doc(thread("t1", true)), [status("t1")])).toEqual([]);
  });

  it("leaves out the threads on bodies the view does not show (an eye or an isolation hides them) and keeps the others of the same step", () => {
    const features = doc(thread("t1", false));
    const steps = [status("t1", { threads: [geometry(), geometry({ face: { body: "b2", face: "f1" }, length: 5 }), geometry({ face: { body: "b3", face: "f1" } })] })];
    expect(cosmeticThreadsOf(features, steps, new Set(["b2"])).map((i) => i.bodyId)).toEqual(["b1", "b3"]);
    expect(cosmeticThreadsOf(features, steps, new Set(["b1", "b2", "b3"]))).toEqual([]);
    expect(cosmeticThreadsOf(features, steps)).toHaveLength(3);
  });

  it("takes a step of another kind that reports threads (a hole with a cosmetic thread)", () => {
    expect(cosmeticThreadsOf(doc({ id: "h1", type: "hole" } as unknown as Feature), [status("h1")])).toHaveLength(1);
  });

  it("draws the threads where the engine says they are now, and none when it says that none is left", () => {
    const moved = geometry({ face: { body: "b2", face: "f1" }, origin: { x: 1, y: 2, z: 8 } });
    const [item, ...more] = cosmeticThreadsOf(doc(thread("t1", false)), [status("t1", { threadsNow: [moved] })]);
    expect(item).toMatchObject({ stepId: "t1", bodyId: "b2", origin: [1, 2, 8] });
    expect(more).toEqual([]);
    expect(cosmeticThreadsOf(doc(thread("t1", false)), [status("t1", { threadsNow: [] })])).toEqual([]);
    // The eye that counts is the one of the body it is on now.
    expect(cosmeticThreadsOf(doc(thread("t1", false)), [status("t1", { threadsNow: [moved] })], new Set(["b1"]))).toHaveLength(1);
    expect(cosmeticThreadsOf(doc(thread("t1", false)), [status("t1", { threadsNow: [moved] })], new Set(["b2"]))).toEqual([]);
  });

  it("gives a thread of a component to every place of it, turned and moved like the body there", () => {
    // f1 makes b1 in h1, which is at i1 where it was built and in h3 at i2 (a quarter about Z, moved by 10, 0, -5); h3 is at i3 and i4 (100 along X).
    const base = occurrenceBase();
    // Its eye is off at i4 in this document.
    for (const o of base.occurrences!) delete o.hidden;
    const items = cosmeticThreadsOf(doc({ id: "f1", type: "hole" } as unknown as Feature, { id: "f5", type: "hole" } as unknown as Feature), [
      status("f1", { threads: [geometry({ direction: { x: 1, y: 0, z: 0 } })] }),
      status("f5", { threads: [geometry({ face: { body: "b5", face: "f1" } })] }),
    ]);
    const placed = placedThreads(items, scenePlaces(base))!;
    const at = Object.fromEntries(placed.map((t) => [t.bodyId, [t.origin, t.direction].map((v) => v.map((n) => Math.round(n * 1e9) / 1e9 + 0))]));
    expect(at).toEqual({
      "b1@i1": [[1, 2, 3], [1, 0, 0]],
      "b1@i3/i2": [[8, 1, -2], [0, 1, 0]],
      "b1@i4/i2": [[108, 1, -2], [0, 1, 0]],
      b5: [[1, 2, 3], [0, 0, 1]],
    });
    expect(placed.map((t) => t.stepId)).toEqual(["f1@i1", "f1@i3/i2", "f1@i4/i2", "f5"]);
    expect(placedThreads(items, scenePlaces(occurrenceBase()))!.map((t) => t.bodyId)).toEqual(["b1@i1", "b1@i3/i2", "b5"]);
    // Without places there is nothing to multiply.
    expect(placedThreads(items, scenePlaces({ ...base, occurrences: [] }))).toEqual(items);
  });

  it("leaves out failed, suppressed, skipped and rolled-back steps, steps without threads, and steps the document does not have", () => {
    const features = doc(thread("a", false), thread("b", false), thread("c", false), thread("d", false), thread("e", false));
    const steps = [
      status("a", { state: "error" }),
      status("b", { state: "suppressed" }),
      status("c", { state: "rolledBack" }),
      status("d", { threads: undefined }),
      status("gone"),
      status("e", { state: "warning" }),
    ];
    expect(cosmeticThreadsOf(features, steps).map((i) => i.stepId)).toEqual(["e"]);
  });
});
