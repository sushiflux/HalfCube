// What a closed spline is drawn for, against the real engine: its area carries an extrusion, a revolve, a sweep and a loft, the curve itself carries a
// pipe, and a formula in one of its dimensions reshapes the body. Skipped, with the reason in the name, when the engine build is missing.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import type { Feature, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { okResult } from "../commands/helpers.ts";
import { addClosed, dataOf, EMPTY, seamJump } from "../model/closed-spline-scenarios.ts";
import { openWith, splineOf } from "../model/copy-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "solids from a closed spline, against the real engine", () => {
  let engine: TestEngine;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(() => engine.client.stop());

  /** The closed spline (f1) extruded as b1, and a line straight up (f3) whose upper end is the point the loft ends in. */
  async function modelWith(kind: "fit" | "control") {
    const s = await openWith(EMPTY, realLink(engine));
    const curve = await addClosed(s, kind);
    const region = s.editor.getView().profiles[0]!.key;
    const path: SketchData = { points: [{ id: "q1", x: 0, y: 0 }, { id: "q2", x: 0, y: 60 }], lines: [{ id: "m1", p1: "q1", p2: "q2", construction: false }], circles: [], constraints: [] };
    const up: Feature = { id: "f3", type: "sketch", name: "Weg", component: "root", visible: true, plane: { kind: "originPlane", plane: "xz" }, sketch: path };
    const base = withCurrentFormat(document(s.now(), { region }));
    const m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-closed-spline" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.load({ ...base, nextId: 500, timeline: [...base.timeline, up] });
    const states = async () => {
      const out = await m.sync.refresh();
      return out.kind === "done" ? out.value.message.steps.map((x) => `${x.featureId} ${x.state} ${x.problem?.code ?? ""}`.trim()) : [out.kind];
    };
    return { m, curve, region, states };
  }

  describe.each(["fit", "control"] as const)("%s", (kind) => {
    it.each([
      ["revolve.create", (region: string) => ({ profiles: [{ sketch: "f1", region }], axis: { kind: "originAxis", axis: "y" } })],
      ["sweep.create", (region: string) => ({ profiles: [{ sketch: "f1", region }], path: [{ kind: "sketchCurve", sketch: "f3", curve: "m1" }] })],
      ["loft.create", (region: string) => ({ sections: [{ profile: { sketch: "f1", region } }, { point: { kind: "sketchPoint", sketch: "f3", point: "q2" } }] })],
      ["pipe.create", (_region: string, curve: string) => ({ path: [{ kind: "sketchCurve", sketch: "f1", curve }] })],
    ])("%s", async (command, params) => {
      const { m, curve, region, states } = await modelWith(kind);
      const made = okResult<{ feature: string }>(await m.commands.run(command, params(region, curve)));
      expect(documentProblems(m.document.getSnapshot())).toEqual([]);
      expect(await states()).toEqual(["f1 ok", "f2 ok", "f3 ok", `${made.feature} ok`]);
    }, 60_000);
  });

  it("a formula in a dimension of the closed spline reshapes it when the parameter changes, and the body follows", async () => {
    const { m, curve } = await modelWith("fit");
    const now = () => (m.document.getSnapshot().timeline[0] as Extract<Feature, { type: "sketch" }>).sketch;
    const added = okResult<{ parameter: { id: string } }>(await m.commands.run("parameter.add", { name: "Breite", value: "30" }));
    const [a, b] = splineOf(now(), curve).fit!.map((f) => f.point);
    okResult(await m.commands.run("sketch.edit", { sketch: "f1" }));
    okResult(await m.commands.run("sketch.dimension.add", { kind: "distance", refs: [a, b], value: "Breite * 2" }));
    okResult(await m.commands.run("sketch.finish", {}));
    const apart = () => {
      const at = (id: string) => now().points.find((p) => p.id === id)!;
      return Math.hypot(at(a!).x - at(b!).x, at(a!).y - at(b!).y);
    };
    expect(apart()).toBeCloseTo(60, 5);
    const volume = async () => {
      const out = await m.sync.refresh();
      if (out.kind !== "done") throw new Error(out.kind);
      expect(out.value.message.steps.filter((x) => x.state !== "ok")).toEqual([]);
      return out.value.message.bodies[0]!.volume;
    };
    const wide = await volume();
    okResult(await m.commands.run("parameter.set", { id: added.parameter.id, value: "25" }));
    expect(await volume()).toBeLessThan(wide - 100);
    // The document takes the solved points with the next edit of the sketch.
    okResult(await m.commands.run("sketch.edit", { sketch: "f1" }));
    okResult(await m.commands.run("sketch.line.add", { start: { x: 100, y: 100 }, end: { x: 120, y: 110 } }));
    okResult(await m.commands.run("sketch.finish", {}));
    expect(apart()).toBeCloseTo(50, 5);
    expect(splineOf(now(), curve).periodic).toBe(true);
    expect(seamJump(dataOf(now(), splineOf(now(), curve)))).toBeLessThan(1e-6);
  }, 60_000);
});
