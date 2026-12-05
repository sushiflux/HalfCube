// "Drücken/Ziehen" over the real engine (release build): a click on a face of what the view shows goes where target.ts sends it, the
// dialog starts at 10 mm, OK commits ONE offset face step with the tool "pressPull" whose body has the volume the formula gives (cases
// P1 top out and in, P2 leaning sides that run on, P3 a face with a hole, P4 a cylinder wall), a face next to a fillet that would not move with
// it is refused with offset_face_tangent and its hint (P6), the whole height and a move through the body are offset_face_through before the kernel is
// called (P7, P7b: the engine stays up), and a fillet face opens its fillet step instead. Skipped, with the reason in the name, when the engine build
// is missing (helpers/builds.ts).
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Feature, HalfCubeDocument, OffsetFaceFeature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { faceReferenceOf } from "../../../app/src/screens/main/profile-bridge.ts";
import { takeFilletEditRequest } from "../../../app/src/steps/fillet/describe.ts";
import { hostOf } from "../../../app/src/steps/offsetFace/start.ts";
import { PressPullCommand } from "../../../app/src/steps/press-pull/command.ts";
import { targetOfPick } from "../../../app/src/steps/press-pull/target.ts";
import { degQ, faceDisc, faceSketchDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { testLink, until } from "./helpers/model-contract.ts";

const SLOW = 30_000;
const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);

/** The box b1 (60 x 40 x 10 from the origin) with its sides leaning inward by `deg` (the taper of the extrusion). */
function taperedBox(deg: number): HalfCubeDocument {
  const doc = KIND_SAMPLES.extrude();
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === "f2" ? ({ ...f, taper: degQ(deg) } as Feature) : f)) };
}

/** The volume of the box 60 x 40 whose sides lean inward by an angle with tangent t, up to the height h. */
const taperedVolume = (t: number, h: number) => 2400 * h - 100 * t * h * h + (4 / 3) * t * t * h * h * h;

/** The box b1 with a round hole of radius 5 through it (a circle sketched on the top, cut 12 mm into the material). */
function boxWithHole(): HalfCubeDocument {
  const doc = faceSketchDocument(faceDisc());
  const cut: Feature = { id: "f6", type: "extrude", name: "Extrusion3", component: "root", profile: { sketch: "f5", region: "c5" }, extent: "oneSide", distance: mmQ(-12), operation: "cut", body: "b1" };
  return { ...doc, timeline: [...doc.timeline, cut] };
}

/** The box b1 with its vertical edge at the first corner rounded by 2 mm (step f11). */
function filletedBox(): HalfCubeDocument {
  const doc = KIND_SAMPLES.extrude();
  const fillet: Feature = { id: "f11", type: "fillet", name: "Abrunden1", component: "root", sets: [{ edges: [{ body: "b1", edge: "f2:lateral:p1" }], radius: mmQ(2) }] };
  return { ...doc, timeline: [...doc.timeline, fillet] };
}

describeUnless(skipUnlessNativeRelease, "Drücken/Ziehen against the real engine", () => {
  let engine: TestEngine;
  // One engine per test: a model counts its revisions from 1, and the engine refuses a revision that is not higher than the last it accepted.
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    takeFilletEditRequest();
    await engine.client.stop();
  });

  function setupModel(doc: HalfCubeDocument) {
    const m = new HalfCubeModelImpl(testLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-press-pull-engine" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.commit(doc);
    const command = new PressPullCommand(hostOf(m, { step: (n) => `Drücken/Ziehen${n}` }), { decimalComma: false, settings: () => m.document.getSnapshot().settings });
    return { m, command };
  }
  type Setup = ReturnType<typeof setupModel>;
  type View = ReturnType<Setup["m"]["getModelView"]>;
  const committed = (s: Setup, ok: (v: View) => boolean = () => true, what = "the committed model") =>
    until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.purpose === "commit" && v.outcome !== null && !v.pending && ok(v), what, SLOW);
  const body = (v: View, id: string) => v.bodies.find((b) => b.id === id)!;
  const faceNames = (v: View, id: string) => body(v, id).faces.map((f) => f.name).sort();
  const pressPulls = (s: Setup) => s.m.document.getSnapshot().timeline.filter((f): f is OffsetFaceFeature => f.type === "offsetFace");
  /** A click on the face of the shown body with this name (or the first face that `which` picks), where the command waits for one. */
  const click = (s: Setup, v: View, bodyId: string, which: string | ((f: View["bodies"][number]["faces"][number]) => boolean)) => {
    const faceId = body(v, bodyId).faces.findIndex((f) => (typeof which === "string" ? f.name === which : which(f)));
    expect(faceId, `face ${String(which)} of ${bodyId}`).toBeGreaterThanOrEqual(0);
    const target = targetOfPick(s.m.document.getSnapshot(), v.bodies, { kind: "face", bodyId, faceId }, (b, f) => faceReferenceOf(v.bodies, b, f));
    return s.command.pick(target);
  };
  /** Waits until the dialog's preview of the current values has come (or failed). */
  const previewed = (s: Setup) => until(s.command.subscribe, s.command.getState, (st) => st.phase === "dialog" && !st.pending, "the preview", SLOW);

  /** Presses or pulls one face by `text` mm and commits; returns the committed view whose body volume is about `volume`. */
  async function pressPull(s: Setup, bodyId: string, which: Parameters<typeof click>[3], text: string, volume: number): Promise<View> {
    const before = await committed(s);
    s.command.begin({ kind: "pick" });
    expect(click(s, before, bodyId, which)).toEqual({ kind: "dialog" });
    s.command.setText(text);
    await previewed(s);
    expect(s.command.getState().failure).toBeNull();
    await s.command.confirm();
    expect(s.command.getState().phase).toBe("idle");
    return committed(s, (v) => Math.abs(body(v, bodyId).volume - volume) < 1e-6 * Math.max(1, volume), `the body at ${volume} mm³`);
  }

  it("P1: starts at 10 mm out of the material, pulls the top out and presses it in, ONE step each, every face keeping its name", async () => {
    const s = setupModel(KIND_SAMPLES.extrude());
    const before = await committed(s);
    s.command.begin({ kind: "pick" });
    expect(click(s, before, "b1", "f2:end")).toEqual({ kind: "dialog" });
    expect(s.command.getState()).toMatchObject({ name: "Drücken/Ziehen1", form: { text: "10" }, distanceMm: 10 });
    // The preview of the start value: the top 10 mm higher.
    const start = await until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.purpose === "preview" && !v.pending, "the preview", SLOW);
    expect(body(start, "b1").volume).toBeCloseTo(2400 * 20, 6);
    s.command.cancel();
    const out = await pressPull(s, "b1", "f2:end", "5", 2400 * 15);
    expect(body(out, "b1").bbox.max.z).toBeCloseTo(15, 9);
    expect(faceNames(out, "b1")).toEqual(faceNames(before, "b1"));
    const back = await pressPull(s, "b1", "f2:end", "-9", 2400 * 6);
    expect(back.steps.every((st) => st.state === "ok")).toBe(true);
    expect(pressPulls(s)).toMatchObject([
      { name: "Drücken/Ziehen1", faces: [{ body: "b1", face: "f2:end" }], distance: mmQ(5), tool: "pressPull" },
      { name: "Drücken/Ziehen2", faces: [{ body: "b1", face: "f2:end" }], distance: mmQ(-9), tool: "pressPull" },
    ]);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it("P2: the leaning sides run on along their own surface (no step at the old top)", async () => {
    const t = Math.tan((3 * Math.PI) / 180);
    const s = setupModel(taperedBox(3));
    const before = await committed(s);
    expect(body(before, "b1").volume).toBeCloseTo(taperedVolume(t, 10), 6);
    const after = await pressPull(s, "b1", "f2:end", "5", taperedVolume(t, 15));
    expect(body(after, "b1").faces).toHaveLength(6);
  }, SLOW);

  it("P3: a face with a hole moves with its hole; the hole's wall can be pressed itself", async () => {
    const s = setupModel(boxWithHole());
    const before = await committed(s);
    const hole = Math.PI * 25;
    expect(body(before, "b1").volume).toBeCloseTo((2400 - hole) * 10, 6);
    await pressPull(s, "b1", "f2:end", "5", (2400 - hole) * 15);
    // The wall of the hole (the only face that is no plane) moved 1 mm out of the material: the hole narrows to radius 4.
    await pressPull(s, "b1", (f) => f.surface === "cylinder", "1", (2400 - Math.PI * 16) * 15);
  }, SLOW);

  it("P4: the wall of a cylinder grows by the distance (no drag arrow: it is not flat)", async () => {
    const s = setupModel(KIND_SAMPLES.cylinder());
    const before = await committed(s);
    expect(body(before, "b2").volume).toBeCloseTo(Math.PI * 25 * 5, 6);
    s.command.begin({ kind: "pick" });
    expect(click(s, before, "b2", (f) => f.surface === "cylinder")).toEqual({ kind: "dialog" });
    expect(s.command.getState().arrow).toBeNull();
    s.command.cancel();
    await pressPull(s, "b2", (f) => f.surface === "cylinder", "2", Math.PI * 49 * 5);
  }, SLOW);

  it("P6: a side next to a fillet that would stay is refused with offset_face_tangent and its hint; the fillet face itself opens its fillet step", async () => {
    const s = setupModel(filletedBox());
    const before = await committed(s);
    const steps = s.m.document.getSnapshot().timeline.length;
    s.command.begin({ kind: "pick" });
    expect(click(s, before, "b1", "f2:side:l1")).toEqual({ kind: "dialog" });
    s.command.setText("3");
    const refused = await previewed(s);
    expect(refused.failure).toMatchObject({ kind: "preview", problem: { code: "offset_face_tangent" } });
    const problem = refused.failure!.kind === "preview" ? refused.failure!.problem : null;
    expect(problemText(de, problem!)).toContain("Wähle die Nachbarfläche mit oder ändere die Rundung selbst");
    await s.command.confirm();
    expect(s.command.getState().failure).toMatchObject({ kind: "rejected", problem: { code: "offset_face_tangent" } });
    s.command.cancel();
    expect(s.m.document.getSnapshot().timeline).toHaveLength(steps);

    // A click on the rounded face: no offset, the fillet step is asked to open with the set of that face.
    s.command.begin({ kind: "pick" });
    expect(click(s, before, "b1", "f11:fillet:f2:lateral:p1")).toEqual({ kind: "fillet", featureId: "f11", corner: false });
    expect(takeFilletEditRequest()).toEqual({ featureId: "f11", set: 0, edge: "f2:lateral:p1" });
    expect(s.command.getState().phase).toBe("idle");
    expect(s.m.document.getSnapshot().timeline).toHaveLength(steps);
  }, SLOW);

  it("P7, P7b: the whole height and a move through the body are refused before the kernel, with the largest distance; the engine stays up", async () => {
    const s = setupModel(KIND_SAMPLES.extrude());
    const before = await committed(s);
    for (const text of ["-10", "-15"]) {
      s.command.begin({ kind: "pick" });
      expect(click(s, before, "b1", "f2:end")).toEqual({ kind: "dialog" });
      s.command.setText(text);
      const refused = await previewed(s);
      expect(refused.failure).toMatchObject({ kind: "preview", problem: { code: "offset_face_through", values: { allowed: expect.closeTo(9.99, 9) } } });
      await s.command.confirm();
      expect(s.command.getState().failure).toMatchObject({ kind: "rejected", problem: { code: "offset_face_through" } });
      s.command.cancel();
    }
    expect(pressPulls(s)).toHaveLength(0);
    expect(engine.exits).toEqual([]);
    // Still the same engine: a move that fits is built.
    await pressPull(s, "b1", "f2:end", "-9.9", 2400 * 0.1);
  }, SLOW);
});
