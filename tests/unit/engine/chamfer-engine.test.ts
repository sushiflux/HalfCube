// The chamfer step as the app writes it, against the real engine (release build): the steps the dialog and the commands make are taken, the body is
// changed in place under its own id with the volume the formula gives, the edges the chamfer did not touch keep their names, a preview of the same
// document gives the same answer as OK, and a distance that is too large is a problem the dialog can word. The geometry itself is tested in
// engine/tests/unit/features/chamfer_test.cpp; this holds the app's document to it.
// Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import type { BodyEdgeRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { chamferFeature, withChamfer, type ChamferSetDraft } from "../../../app/src/steps/chamfer/feature.ts";
import { defaultSetDraft } from "../../../app/src/steps/chamfer/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const deg = (value: number) => ({ value, unit: "deg" as const });
/** The vertical edge at the first corner of the box b1 (60 x 40 x 10 from the origin): 10 mm long, between the sides l4 and l1. */
const lateral: BodyEdgeRef = { body: "b1", edge: "f2:lateral:p1" };
const top: BodyEdgeRef = { body: "b1", edge: "f2:end:l1" };

describeUnless(skipUnlessNativeRelease, "the chamfer step against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The box b1 and the box b2 of the samples, with a chamfer step f11 after them. */
  const documentWith = (...sets: ChamferSetDraft[]) => withChamfer(KIND_SAMPLES.box(), chamferFeature({ id: "f11", name: "Fase1", sets }, { component: "root" }));
  const sync = async (document: unknown, purpose: "commit" | "preview" = "commit", previewFeatures?: string[]): Promise<ModelResult> => {
    const reply = await engine.client.request({
      type: "model.sync",
      revision: revision++,
      document: document as never,
      purpose,
      noCache: true,
      ...(previewFeatures ? { previewFeatures } : {}),
    }).reply;
    return reply.message;
  };
  const body = (r: ModelResult, id: string) => r.bodies.find((b) => b.bodyId === id)!;
  const edgeNames = (r: ModelResult, id: string) => body(r, id).edges.map((e) => e.name).sort();
  const faceNames = (r: ModelResult, id: string) => body(r, id).faces.map((f) => f.name).sort();
  const set = (edges: BodyEdgeRef[], change: Partial<ChamferSetDraft> = {}): ChamferSetDraft => ({ ...defaultSetDraft(edges), ...change });

  it("chamfers an edge equally: the body keeps its id, loses the formula's volume, and every edge it did not touch keeps its name", async () => {
    const before = await sync(KIND_SAMPLES.box());
    const after = await sync(documentWith(set([lateral], { distance: mm(2) })));
    expect(after.outcome).toBe("ok");
    expect(after.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    // A triangle of 2 x 2 mm along the 10 mm edge.
    expect(body(after, "b1").volume).toBeCloseTo(body(before, "b1").volume - (2 * 2 * 0.5 * 10), 6);
    // The chamfered edge is gone, the other eleven are the same edges (their names), and the chamfer face has the name of its edge.
    const kept = edgeNames(before, "b1").filter((n) => n !== lateral.edge);
    expect(kept).toHaveLength(11);
    expect(edgeNames(after, "b1")).toEqual(expect.arrayContaining(kept));
    expect(edgeNames(after, "b1")).not.toContain(lateral.edge);
    expect(faceNames(after, "b1")).toContain("f11:chamfer:f2:lateral:p1");
    // The body the step did not name is as it was.
    expect(body(after, "b2").meshKey).toBe(body(before, "b2").meshKey);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("chamfers with two distances and with a distance and an angle, flipped or not, by the formulas", async () => {
    const v0 = body(await sync(KIND_SAMPLES.box()), "b1").volume;
    for (const flip of [false, true]) {
      const two = await sync(documentWith(set([lateral], { kind: "twoDistances", distance: mm(2), distance2: mm(4), flip })));
      expect(two.outcome).toBe("ok");
      expect(body(two, "b1").volume).toBeCloseTo(v0 - (2 * 4 * 0.5 * 10), 6);
      const angled = await sync(documentWith(set([lateral], { kind: "distanceAngle", distance: mm(3), angle: deg(30), flip })));
      expect(angled.outcome).toBe("ok");
      // The distance on the first face, the other leg is distance * tan(angle).
      expect(body(angled, "b1").volume).toBeCloseTo(v0 - (3 * 3 * Math.tan((30 * Math.PI) / 180) * 0.5 * 10), 6);
    }
  });

  it("flips the side of the first distance: the two chamfers are not the same body", async () => {
    const plain = body(await sync(documentWith(set([lateral], { kind: "twoDistances", distance: mm(2), distance2: mm(5) }))), "b1");
    const flipped = body(await sync(documentWith(set([lateral], { kind: "twoDistances", distance: mm(2), distance2: mm(5), flip: true }))), "b1");
    expect(flipped.volume).toBeCloseTo(plain.volume, 6);
    expect(flipped.meshKey).not.toBe(plain.meshKey);
  });

  it("takes sets with their own kinds in one step, each edge in one set", async () => {
    const before = await sync(KIND_SAMPLES.box());
    const r = await sync(documentWith(set([lateral], { distance: mm(1) }), set([top], { kind: "twoDistances", distance: mm(2), distance2: mm(3) })));
    expect(r.outcome).toBe("ok");
    expect(body(r, "b1").volume).toBeLessThan(body(before, "b1").volume);
    expect(faceNames(r, "b1")).toEqual(expect.arrayContaining(["f11:chamfer:f2:lateral:p1", "f11:chamfer:f2:end:l1"]));
  });

  it("answers a preview of the same document like OK", async () => {
    const doc = documentWith(set([lateral], { distance: mm(3) }));
    const committed = await sync(doc);
    const preview = await sync(doc, "preview", ["f11"]);
    expect(preview.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    expect(body(preview, "b1").volume).toBeCloseTo(body(committed, "b1").volume, 9);
    expect(edgeNames(preview, "b1")).toEqual(edgeNames(committed, "b1"));
    expect(body(preview, "b1").preview).toBe(true);
  });

  it("refuses a distance beyond the faces with a problem the dialog can word, names the set, and keeps the body as it was", async () => {
    const before = await sync(KIND_SAMPLES.box());
    const result = await sync(documentWith(set([lateral]), set([top], { distance: mm(45) })));
    const step = result.steps.find((s) => s.featureId === "f11")!;
    expect(step.state).toBe("error");
    expect(step.problem?.code).toBe("chamfer_failed");
    expect(step.problem?.values).toMatchObject({ set: 2, distance: 45 });
    const words = problemText(makeState("de").t, step.problem!, (id) => id, { decimalComma: true });
    expect(words).toContain("45");
    expect(body(result, "b1").meshKey).toBe(body(before, "b1").meshKey);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("refuses an edge that is no edge of the body at this place of the timeline as a lost reference naming the set", async () => {
    const result = await sync(documentWith(set([lateral]), set([{ body: "b1", edge: "f2:end:l9" }])));
    const step = result.steps.find((s) => s.featureId === "f11")!;
    expect(step.state).toBe("error");
    expect(step.problem?.code).toBe("reference_lost");
    expect(step.problem?.reference?.field).toBe("sets[1].edges[0]");
  });
});
