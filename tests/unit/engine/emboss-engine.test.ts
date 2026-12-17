// The emboss step as the app writes it (steps/emboss/feature.ts), against the real engine (release build): the regions the engine finds for a
// ring and the disc inside it share the inner circle, as a letter and its counter do, and picked together they raise or sink one whole disc. Each
// region alone always built; together they failed with result_invalid until the engine cut and joined touching solids of one tool as their union.
// The geometry itself is tested in engine/tests/unit/features/emboss_test.cpp; this holds the app's document to it.
// Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { embossFeature, withEmboss } from "../../../app/src/steps/emboss/feature.ts";
import type { EmbossMode } from "../../../app/src/steps/emboss/spec.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const plane = { kind: "originPlane", plane: "xy" } as const;

/** A ring of radius 8 around (30, 20) with the disc of radius 4 inside it, the centre fixed: regions "c1|c2" (the ring) and "c2" (the disc). */
const ringAndDisc: SketchData = {
  points: [{ id: "m", x: 30, y: 20 }],
  lines: [],
  circles: [
    { id: "c1", center: "m", radius: 8, construction: false },
    { id: "c2", center: "m", radius: 4, construction: false },
  ],
  constraints: [
    { id: "km", kind: "fix", refs: ["m"] },
    { id: "dc1", kind: "radius", refs: ["c1"], value: mmQ(8), driving: true, label: { x: 0, y: 0 } },
    { id: "dc2", kind: "radius", refs: ["c2"], value: mmQ(4), driving: true, label: { x: 0, y: 0 } },
  ],
};

describeUnless(skipUnlessNativeRelease, "the emboss step against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const sync = async (doc: HalfCubeDocument): Promise<ModelResult> =>
    (await engine.client.request({ type: "model.sync", revision: revision++, document: doc as never, purpose: "commit", noCache: true }).reply).message;

  /** The box of document(rectangle(3)) (60 x 40 x 10, body b1), the sketch f3 on the xy plane and the emboss f4 of these regions on its top face. */
  const documentWith = (regions: readonly string[], mode: EmbossMode): HalfCubeDocument => {
    const base = document(rectangle(3));
    const sketch = { id: "f3", type: "sketch", name: "Skizze2", component: "root", visible: true, plane, sketch: ringAndDisc } as const;
    return withEmboss(
      { ...base, timeline: [...base.timeline, sketch] },
      embossFeature({
        id: "f4",
        name: "Prägen1",
        profiles: regions.map((region) => ({ sketch: "f3", region })),
        faces: [{ body: "b1", face: "f2:end" }],
        depth: mmQ(0.6),
        mode,
        direction: null,
      }, { component: "root" }),
    );
  };

  /** The regions as sketch mode asks the engine for them. */
  const regionKeys = async (): Promise<string[]> => {
    const solved = (await engine.client.request({ type: "sketch.solve", sketch: ringAndDisc as never, plane, profiles: true }).reply).message;
    expect(solved.status).toBe("solved");
    return solved.profiles.map((p) => p.key).sort();
  };

  it("finds the ring and the disc inside it as two regions that share the inner circle", async () => {
    expect(await regionKeys()).toEqual(["c1|c2", "c2"]);
  });

  it.each(["engrave", "emboss"] as const)("%s: the ring and its inner disc together sink or rise as one disc of radius 8", async (mode) => {
    const r = await sync(documentWith(await regionKeys(), mode));
    expect(r.steps.find((s) => s.featureId === "f4")).toMatchObject({ state: "ok" });
    expect(r.outcome).toBe("ok");
    const disc = Math.PI * 64 * 0.6;
    const b1 = r.bodies.find((b) => b.bodyId === "b1")!;
    expect(b1.volume / (60 * 40 * 10 + (mode === "engrave" ? -disc : disc))).toBeCloseTo(1, 9);
    // The outer circle makes the wall; the inner circle the two regions share leaves none.
    const faces = b1.faces.map((f) => f.name);
    expect(faces).toContain("f4:wall:c1");
    expect(faces.filter((n) => n.startsWith("f4:wall:c2"))).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);
  });
});
