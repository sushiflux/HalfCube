// The fillet step as the app writes it, against the real engine (release build): the steps the dialog and the commands make are taken, the body is
// changed in place under its own id with the volume the formula gives, the edges the fillet did not touch keep their names, the faces it makes carry
// the names the describer of "Drücken/Ziehen" reads, a preview of the same document gives the same answer as OK, and a radius that is too large is a
// problem the dialog can word with its set. The geometry itself is tested in engine/tests/unit/features/fillet_test.cpp; this holds the app's document
// to it. Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { BodyEdgeRef } from "../../../app/src/document/types.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { filletSetOfFace } from "../../../app/src/steps/fillet/describe.ts";
import { filletFeature, withFillet, type FilletSetDraft } from "../../../app/src/steps/fillet/feature.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const mm = (value: number) => ({ value, unit: "mm" as const });
/** The vertical edge at the first corner of the box b1 (60 x 40 x 10 from the origin): 10 mm long, between the sides l4 and l1. */
const lateral: BodyEdgeRef = { body: "b1", edge: "f2:lateral:p1" };
/** The two top edges that meet the vertical edge at the top of that corner. */
const topL1: BodyEdgeRef = { body: "b1", edge: "f2:end:l1" };
const topL4: BodyEdgeRef = { body: "b1", edge: "f2:end:l4" };
/** The cross-section a fillet of radius r takes off a right-angled edge. */
const corner = (r: number) => r * r * (1 - Math.PI / 4);

describeUnless(skipUnlessNativeRelease, "the fillet step against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The box b1 and the box b2 of the samples, with a fillet step f11 after them. */
  const documentWith = (...sets: FilletSetDraft[]) => withFillet(KIND_SAMPLES.box(), filletFeature({ id: "f11", name: "Abrunden1", sets }, { component: "root" }));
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

  it("rounds an edge: the body keeps its id, loses r^2 (1 - pi/4) along the edge, and every edge it did not touch keeps its name", async () => {
    const before = await sync(KIND_SAMPLES.box());
    const after = await sync(documentWith({ edges: [lateral], radius: mm(2) }));
    expect(after.outcome).toBe("ok");
    expect(after.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    expect(body(after, "b1").volume).toBeCloseTo(body(before, "b1").volume - corner(2) * 10, 6);
    const kept = edgeNames(before, "b1").filter((n) => n !== lateral.edge);
    expect(kept).toHaveLength(11);
    expect(edgeNames(after, "b1")).toEqual(expect.arrayContaining(kept));
    expect(edgeNames(after, "b1")).not.toContain(lateral.edge);
    expect(faceNames(after, "b1")).toContain("f11:fillet:f2:lateral:p1");
    // The body the step did not name is as it was.
    expect(body(after, "b2").meshKey).toBe(body(before, "b2").meshKey);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("takes a linear course and support points: a flat course is the constant fillet, a real one lies between its two radii", async () => {
    const v = async (set: FilletSetDraft) => {
      const r = await sync(documentWith(set));
      expect(r.outcome).toBe("ok");
      return body(r, "b1").volume;
    };
    const constant = await v({ edges: [lateral], radius: mm(2) });
    expect(await v({ edges: [lateral], radius: mm(2), variable: { kind: "linear", end: mm(2) } })).toBeCloseTo(constant, 6);
    expect(await v({ edges: [lateral], radius: mm(2), variable: { kind: "points", points: [{ at: 0.5, radius: mm(2) }] } })).toBeCloseTo(constant, 6);
    const small = await v({ edges: [lateral], radius: mm(1) });
    const large = await v({ edges: [lateral], radius: mm(3) });
    const linear = await v({ edges: [lateral], radius: mm(1), variable: { kind: "linear", end: mm(3) } });
    expect(linear).toBeLessThan(small);
    expect(linear).toBeGreaterThan(large);
    const swelling = await v({ edges: [lateral], radius: mm(1), variable: { kind: "points", points: [{ at: 0.5, radius: mm(3) }] } });
    expect(swelling).toBeLessThan(small);
    expect(swelling).toBeGreaterThan(large);
  });

  it("previews exactly what OK builds", async () => {
    const doc = documentWith({ edges: [lateral], radius: mm(2) }, { edges: [topL1], radius: mm(1), variable: { kind: "linear", end: mm(2) } });
    const committed = await sync(doc);
    const preview = await sync(doc, "preview", ["f11"]);
    expect(preview.outcome).toBe("ok");
    expect(body(preview, "b1").volume).toBeCloseTo(body(committed, "b1").volume, 9);
    expect(faceNames(preview, "b1")).toEqual(faceNames(committed, "b1"));
    expect(body(preview, "b1").preview).toBe(true);
    expect(body(committed, "b1").preview).toBe(false);
  });

  it("names the faces so the describer finds their step and set, a corner face included", async () => {
    const doc = documentWith({ edges: [lateral], radius: mm(2) }, { edges: [topL1, topL4], radius: mm(2) });
    const r = await sync(doc);
    expect(r.outcome).toBe("ok");
    const faces = faceNames(r, "b1");
    expect(filletSetOfFace(doc, "f11:fillet:f2:lateral:p1")).toMatchObject({ featureId: "f11", set: 0 });
    expect(faces).toEqual(expect.arrayContaining(["f11:fillet:f2:lateral:p1", "f11:fillet:f2:end:l1", "f11:fillet:f2:end:l4"]));
    for (const name of faces.filter((n) => n.startsWith("f11:fillet:"))) expect(filletSetOfFace(doc, name)?.set).not.toBeNull();
    const corners = faces.filter((n) => n.startsWith("f11:corner:"));
    expect(corners).toHaveLength(1);
    expect(filletSetOfFace(doc, corners[0]!)).toMatchObject({ featureId: "f11", set: null, edge: null });
  });

  it("answers a radius too large for the body with fillet_failed naming the set, which the dialog words, and leaves the body as it was", async () => {
    const before = await sync(KIND_SAMPLES.box());
    const r = await sync(documentWith({ edges: [lateral], radius: mm(1) }, { edges: [topL1], radius: mm(45) }));
    const s = r.steps.find((x) => x.featureId === "f11")!;
    expect(s).toMatchObject({ state: "error", problem: { code: "fillet_failed", values: { set: 2, radius: 45 } } });
    expect(body(r, "b1").volume).toBeCloseTo(body(before, "b1").volume, 9);
    // The cause is known: the box has nowhere 45 mm of room next to the edge, which is the first one of the second set.
    expect(s.problem).toMatchObject({ reason: "fillet_narrow", values: { edge: 1, reach: expect.closeTo(45, 9) } });
    expect(problemText(de, s.problem!)).toMatch(/^Die 1\. gewählte Kante in Satz 2 .* lässt sich mit diesem Radius nicht abrunden/);
  });
});
