// The three split steps as the app writes them, against the real engine (release build): a split body with the body records the app lists (and the
// piece count the engine answers when they do not fit, worded by the app), a face split and a silhouette split that keep the body one solid with its
// volume, and the refusals the dialogs word. The geometry itself is tested in engine/tests/unit/features/split_*_test.cpp; this holds the app's
// documents to it. Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Body, Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { piecesOf } from "../../../app/src/steps/split-common/editor.ts";
import { splitBodyFeature, withSplitBody } from "../../../app/src/steps/splitBody/feature.ts";
import { defaultDraft as bodyDraft } from "../../../app/src/steps/splitBody/start.ts";
import { splitFaceFeature, withSplitFace } from "../../../app/src/steps/splitFace/feature.ts";
import { defaultDraft as faceDraft } from "../../../app/src/steps/splitFace/start.ts";
import { splitSilhouetteFeature, withSplitSilhouette } from "../../../app/src/steps/splitSilhouette/feature.ts";
import { defaultDraft as silhouetteDraft } from "../../../app/src/steps/splitSilhouette/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "the split steps against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const sync = async (document: unknown): Promise<ModelResult> =>
    (await engine.client.request({ type: "model.sync", revision: revision++, document: document as never, purpose: "commit", noCache: true }).reply).message;
  const body = (r: ModelResult, id: string) => r.bodies.find((b) => b.bodyId === id);
  const step = (r: ModelResult, id: string) => r.steps.find((s) => s.featureId === id);
  const record = (id: string, step = "f11"): Body => ({ id, name: `Körper ${id}`, createdBy: step, visible: true });

  /** The box b1 (60 x 40 x 10 from the origin) with a construction plane f9 at x = 30 after it. */
  const boxWithPlane = (): HalfCubeDocument => {
    const doc = KIND_SAMPLES.box();
    const plane = { id: "f9", type: "constructionPlane", name: "Ebene1", component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: { value: 30, unit: "mm" } } } as Feature;
    return { ...doc, timeline: [...doc.timeline.slice(0, 2), plane, ...doc.timeline.slice(2)] };
  };
  const middle = { kind: "plane", plane: { kind: "construction", step: "f9" } } as const;

  it("splits a body in two: the first piece keeps the id, the record the app lists is the second, the volume is kept", async () => {
    const before = await sync(boxWithPlane());
    const doc = withSplitBody(boxWithPlane(), splitBodyFeature("f11", "Körper teilen1", { ...bodyDraft("b1"), tools: [middle] }, { component: "root" }), [record("b3")]);
    const r = await sync(doc);
    expect(step(r, "f11")).toMatchObject({ state: "ok" });
    expect(body(r, "b1")!.volume + body(r, "b3")!.volume).toBeCloseTo(body(before, "b1")!.volume, 6);
    expect(body(r, "b1")!.volume).toBeCloseTo(body(before, "b1")!.volume / 2, 6);
    // The piece on the plus side of the plane comes first: the plane's normal is +X, so b1 is the half from x = 30 on.
    expect(body(r, "b1")!.bbox.min.x).toBeCloseTo(30, 6);
  });

  it("answers a record count that does not fit with the piece count, which the app reads and words", async () => {
    const doc = withSplitBody(boxWithPlane(), splitBodyFeature("f11", "Körper teilen1", { ...bodyDraft("b1"), tools: [middle] }, { component: "root" }), [record("b3"), record("b4")]);
    const r = await sync(doc);
    const status = step(r, "f11")!;
    expect(status).toMatchObject({ state: "error", problem: { code: "split_pieces_changed" } });
    expect(piecesOf(status)).toBe(2);
    for (const language of ["de", "en"] as const) {
      const { t } = makeState(language);
      expect(problemText(t, status.problem!, (id) => id, { settings: doc.settings, decimalComma: language === "de" })).toMatch(language === "de" ? /bestätige/ : /confirm/);
    }
  });

  it("splits a face of a body in place: one face more, one solid, the same volume", async () => {
    const before = await sync(boxWithPlane());
    const doc = withSplitFace(boxWithPlane(), splitFaceFeature("f11", "Fläche teilen1", { ...faceDraft([{ body: "b1", face: "f2:end" }]), surface: middle }, { component: "root" }));
    const r = await sync(doc);
    expect(step(r, "f11")).toMatchObject({ state: "ok" });
    expect(body(r, "b1")!.faces.length).toBe(body(before, "b1")!.faces.length + 1);
    expect(body(r, "b1")!.volume).toBeCloseTo(body(before, "b1")!.volume, 6);
    expect(body(r, "b1")!.faces.map((f) => f.name)).toEqual(expect.arrayContaining(["f2:end#1", "f2:end#2"]));
  });

  it("refuses a face tool that ends inside the face with split_misses", async () => {
    // The side face of box b2 stands at x = 5 and reaches only z = 5: it never crosses the top face of b1 at z = 10.
    const plain = await sync(KIND_SAMPLES.box());
    const side = body(plain, "b2")!.faces.find((f) => f.plane && Math.abs(f.plane.normal.x - 1) < 1e-9)!.name;
    const doc = withSplitFace(KIND_SAMPLES.box(), splitFaceFeature("f11", "Fläche teilen1", { ...faceDraft([{ body: "b1", face: "f2:end" }]), surface: { kind: "face", face: { body: "b2", face: side } } }, { component: "root" }));
    expect(step(await sync(doc), "f11")).toMatchObject({ state: "error", problem: { code: "split_misses" } });
  });

  it("splits the side of a cylinder along its silhouette, and says when a box has none", async () => {
    const plain = await sync(KIND_SAMPLES.cylinder());
    const side = body(plain, "b2")!.faces.find((f) => f.surface === "cylinder")!.name;
    const doc = withSplitSilhouette(KIND_SAMPLES.cylinder(), splitSilhouetteFeature("f11", "Silhouette teilen1", { ...silhouetteDraft([{ body: "b2", face: side }]), direction: { kind: "originAxis", axis: "x" } }, { component: "root" }));
    const r = await sync(doc);
    expect(step(r, "f11")).toMatchObject({ state: "ok" });
    // The side is cut along its two outline lines; the seam of the closed surface may bound a piece too, so it gives two or three pieces.
    const pieces = body(r, "b2")!.faces.filter((f) => f.name.startsWith(`${side}#`));
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    expect(body(r, "b2")!.faces.length).toBe(body(plain, "b2")!.faces.length - 1 + pieces.length);
    expect(body(r, "b2")!.volume).toBeCloseTo(body(plain, "b2")!.volume, 6);
    const box = withSplitSilhouette(KIND_SAMPLES.box(), splitSilhouetteFeature("f11", "S", { scope: "body", faces: [], body: "b1", direction: { kind: "originPlane", plane: "xy" } }, { component: "root" }));
    expect(step(await sync(box), "f11")).toMatchObject({ state: "error", problem: { code: "silhouette_none" } });
  });
});
