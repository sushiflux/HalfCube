// A pitch that is a formula, whose parameter grows after the dialog accepted it, against the real engine: the thread and the hole for a thread say that the
// pitch leaves no core, with the numbers of the dialog's own limit, and are there again when the parameter is smaller. Skipped, with the reason in the
// name, when the engine build is missing.
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { maxPitch } from "../../../app/src/steps/common/metric-pitches.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { okResult } from "../commands/helpers.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "a pitch whose parameter grows, against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  let pitch: string;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    // A bolt of 12 mm (b1, 30 mm high); the centre of its circle is the place of the hole.
    const sketch: SketchData = { points: [{ id: "p1", x: 0, y: 0 }], lines: [], circles: [{ id: "c1", center: "p1", radius: 6, construction: false }], constraints: [] };
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-pitch" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.load(withCurrentFormat(document(sketch, { distance: 30, region: "c1" })));
    await m.sync.refresh();
    pitch = okResult<{ parameter: { id: string } }>(await m.commands.run("parameter.add", { name: "Steigung", value: "1.25" })).parameter.id;
  }, 60_000);
  afterEach(() => engine.client.stop());

  const result = async (feature: string) => {
    const out = await m.sync.refresh();
    if (out.kind !== "done") throw new Error(out.kind);
    return { step: out.value.message.steps.find((s) => s.featureId === feature)!, volume: out.value.message.bodies[0]!.volume };
  };

  it.each([
    ["a cosmetic thread", 12, "thread.create", { body: "b1", face: "f2:side:c1", internal: false, size: "M12", pitch: "Steigung" }],
    ["a modelled thread", 12, "thread.create", { body: "b1", face: "f2:side:c1", internal: false, size: "M12", pitch: "Steigung", modelled: true }],
    ["a hole for a thread", 6, "hole.create", { points: [{ sketch: "f1", curve: "c1" }], body: "b1", size: "M6", threaded: true, pitch: "Steigung * 0.5", depth: "10" }],
  ])("%s", async (_name, nominal, command, params) => {
    const factor = command === "hole.create" ? 0.5 : 1;
    const { feature } = okResult<{ feature: string }>(await m.commands.run(command, params));
    const before = await result(feature);
    expect(before.step).toMatchObject({ state: "ok" });

    okResult(await m.commands.run("parameter.set", { id: pitch, value: "11.5" }));
    const { step } = await result(feature);
    expect(step).toMatchObject({ state: "error", problem: { code: "thread_size_mismatch", refs: [feature] } });
    expect(step.problem!.values!["pitch"]).toBeCloseTo(11.5 * factor, 9);
    expect(step.problem!.values!["majorDiameter"]).toBe(nominal);
    expect(step.problem!.values!["allowed"]).toBeCloseTo(maxPitch(nominal), 9);
    expect(problemText(makeState("de").t, step.problem!, undefined, { decimalComma: true })).toContain("Es bliebe kein Kern stehen");

    okResult(await m.commands.run("parameter.set", { id: pitch, value: "1.25" }));
    const after = await result(feature);
    expect(after.step).toMatchObject({ state: "ok" });
    expect(after.volume).toBeCloseTo(before.volume, 6);
    expect(engine.schemaErrors).toEqual([]);
  }, 60_000);
});
