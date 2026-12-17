// Every pitch the thread dialog accepts is one the native engine can build: the fine pitches of the tables, the coarsest pitch the dialog takes
// (metric-pitches.ts maxPitch) and the finest one that stays within 96 turns, outside and inside. Skipped, with the reason in the name, when the
// engine build is missing.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { finePitches, maxPitch } from "../../../app/src/steps/common/metric-pitches.ts";
import { threadFeature, withThread } from "../../../app/src/steps/thread/feature.ts";
import { minorDiameter } from "../../../app/src/steps/thread/standards.ts";
import { document, mmQ } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "modelled threads with a pitch besides the coarse one", () => {
  let engine: TestEngine;
  let revision = 0;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(() => engine.client.stop());

  /** A shaft of the nominal diameter, or a sleeve whose hole has the minor diameter, with a modelled thread over its whole length. */
  async function build(diameter: number, pitch: number, internal: boolean, turns: number) {
    const circle = (id: string, d: number) => ({ id, center: "p1", radius: d / 2, construction: false });
    const sketch: SketchData = {
      points: [{ id: "p1", x: 0, y: 0 }],
      lines: [],
      circles: internal ? [circle("c1", minorDiameter({ diameter, pitch })), circle("c2", 2 * diameter)] : [circle("c1", diameter)],
      constraints: [],
    };
    const base = document(sketch, { distance: turns * pitch, region: internal ? "c2|c1" : "c1" });
    const thread = threadFeature(
      { id: "f9", name: "T", face: { body: "b1", face: "f2:side:c1" }, standard: "isoMetric", size: `M${diameter}`, pitch: mmQ(pitch), diameter: mmQ(diameter), fit: internal ? "6H" : "6g", internal, extent: { full: true }, modelled: true },
      { component: "root" },
    );
    const { message } = await engine.client.request({ type: "model.sync", revision: ++revision, document: withThread(base, thread), purpose: "commit" }).reply;
    const step = message.steps.find((s) => s.featureId === "f9")!;
    return { state: step.state, code: step.problem?.code };
  }
  const OK = { state: "ok", code: undefined };

  it("builds every fine pitch of M3, M12 and M36", async () => {
    for (const d of [3, 12, 36]) for (const p of finePitches(`M${d}`)) for (const internal of [false, true]) expect([d, p, internal, await build(d, p, internal, 8)]).toEqual([d, p, internal, OK]);
  }, 120_000);

  it.each([1.6, 12, 36])("M%d: builds the coarsest pitch the dialog takes", async (d) => {
    for (const internal of [false, true]) expect([internal, await build(d, maxPitch(d), internal, 5)]).toEqual([internal, OK]);
  }, 60_000);

  it("builds 96 turns and refuses more", async () => {
    expect(await build(12, 0.25, false, 96)).toEqual(OK);
    expect(await build(12, 0.25, false, 97)).toEqual({ state: "error", code: "thread_too_long" });
    expect(engine.schemaErrors).toEqual([]);
  }, 60_000);
});
