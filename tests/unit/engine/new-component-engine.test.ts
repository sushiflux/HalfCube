// "As a new component" in every function that makes a new body, against the real engine (release build): the body, the step and the component come as one undo
// step, the component lies below the active one, the active one stays active, an edit of the step later moves nothing, and a result that is no new body
// refuses the wish. Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { bodiesOfStep, componentOf, parentOf } from "../../../app/src/document/components.ts";
import type { Feature, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { okResult } from "../commands/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";

const region = { sketch: "f1", region: "l1,l2,l3,l4" };
const up = { kind: "sketchCurve", sketch: "f3", curve: "m1" };
const yz = { kind: "originPlane", plane: "yz" };
const top = { body: "b1", face: "f2:end" };

/** A box 60 x 40 x 10 (b1) and a sketch across it with a line straight up from the origin. */
function base(): HalfCubeDocument {
  const doc = withCurrentFormat(document(rectangle(3)));
  const path: SketchData = { points: [{ id: "q1", x: 0, y: 0 }, { id: "q2", x: 0, y: 60 }], lines: [{ id: "m1", p1: "q1", p2: "q2", construction: false }], circles: [], constraints: [] };
  const sketch: Feature = { id: "f3", type: "sketch", name: "Weg", component: "root", visible: true, plane: { kind: "originPlane", plane: "xz" }, sketch: path };
  return { ...doc, timeline: [...doc.timeline, sketch] };
}

/** Every command that can make a new body: what it needs, and how many bodies go to the new component. */
const MAKERS: [string, Record<string, unknown>, number][] = [
  ["extrude.create", { ...region, distance: "15", operation: "newBody" }, 1],
  ["extrude.create", { face: top, distance: "6", operation: "newBody" }, 1],
  ["revolve.create", { profiles: [region], axis: { kind: "originAxis", axis: "y" } }, 1],
  ["sweep.create", { profiles: [region], path: [up] }, 1],
  ["loft.create", { sections: [{ profile: region }, { point: { kind: "sketchPoint", sketch: "f3", point: "q2" } }] }, 1],
  ["pipe.create", { path: [up] }, 1],
  ["coil.create", { plane: "xy", diameter: "20", revolutions: 4, height: "16" }, 1],
  ["box.create", { plane: "xy" }, 1],
  ["cylinder.create", { plane: "xy" }, 1],
  ["sphere.create", { plane: "xy" }, 1],
  ["torus.create", { plane: "xy", majorDiameter: "30", minorDiameter: "6" }, 1],
  ["thicken.create", { faces: [top] }, 1],
  ["pattern.create", { objects: ["b1"], direction1: { kind: "originAxis", axis: "x" }, count1: 4, spacing1: "100" }, 3],
  ["mirror.create", { objects: ["b1"], plane: yz }, 1],
  ["move.create", { objects: ["b1"], copy: true, z: "50" }, 1],
  ["align.create", { objects: ["b1"], copy: true, from: { kind: "bodyFace", face: top }, to: { kind: "originPlane", plane: "xy" } }, 1],
  ["splitBody.create", { body: "b1", tools: [{ kind: "plane", plane: { kind: "originPlane", plane: "yz" } }] }, 1],
];

describeUnless(skipUnlessNativeRelease, "a new component from a function, against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  let active: string;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-new-component" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.load(base());
    await m.sync.refresh();
    active = okResult<{ component: string }>(await m.commands.run("component.create", { name: "Aktiv" })).component;
  }, 60_000);
  afterEach(async () => {
    await engine.client.stop();
  });
  const doc = () => m.document.getSnapshot();

  it.each(MAKERS)("%s %j", async (id, given, count) => {
    // The split body has to reach over the plane it is cut with.
    const params = id === "splitBody.create" ? { ...given, tools: [{ kind: "plane", plane: { kind: "originPlane", plane: "xy" } }], body: "b7" } : given;
    if (id === "splitBody.create") {
      const made = okResult<{ body: string }>(await m.commands.run("box.create", { plane: "xy", symmetric: true }));
      params.body = made.body;
    }
    const before = doc();
    const made = okResult<{ feature: string; component?: string }>(await m.commands.run(id, { ...params, newComponent: "Eigene" }));
    const after = doc();
    expect(documentProblems(after)).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);

    const component = componentOf(after, made.component!)!;
    expect(component.name).toBe("Eigene");
    expect(parentOf(doc(), component)).toBe(active);
    expect(component.bodies).toHaveLength(count);
    const step = after.timeline.find((f) => f.id === made.feature)!;
    expect(bodiesOfStep(after.components, step.id).map((b) => b.id)).toEqual(component.bodies.map((b) => b.id));
    // A split stays with the body it cuts; only the pieces that come off go to the new component.
    expect(step.component).toBe(id === "splitBody.create" ? active : component.id);
    expect(m.document.activeComponent).toBe(active);
    const states = await m.sync.refresh();
    expect(states.kind === "done" && states.value.message.steps.map((s) => s.state).filter((s) => s !== "ok")).toEqual([]);

    // One undo step takes back the step, the body and the component together, and one redo brings them back.
    expect(m.document.undo()).toBeTruthy();
    expect(doc().components).toEqual(before.components);
    expect(doc().timeline).toEqual(before.timeline);
    m.document.redo();
    expect(doc().components).toEqual(after.components);
  }, 60_000);

  it("leaves everything in the active component without the wish", async () => {
    const made = okResult<{ feature: string; component?: string }>(await m.commands.run("box.create", { plane: "xy" }));
    expect(made.component).toBeUndefined();
    expect(doc().components.map((c) => [c.name, c.bodies.length])).toEqual([["Teil", 1], ["Aktiv", 1]]);
  });

  it("moves nothing when the step is edited", async () => {
    const made = okResult<{ feature: string; component: string }>(await m.commands.run("box.create", { plane: "xy", newComponent: "Eigene" }));
    const before = doc().components;
    okResult(await m.commands.run("box.edit", { feature: made.feature, width: "33" }));
    expect(doc().components).toEqual(before);
    expect(await m.commands.run("box.edit", { feature: made.feature, newComponent: "Andere" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("refuses it for a result that is no new body, and for a name that is taken or empty, and changes nothing", async () => {
    const before = doc();
    for (const params of [{ plane: "xy", operation: "join", targets: ["b1"], newComponent: "X" }, { plane: "xy", newComponent: " " }]) {
      expect(await m.commands.run("box.create", params)).toMatchObject({ ok: false });
      expect(doc()).toBe(before);
    }
    expect(await m.commands.run("move.create", { objects: ["b1"], z: "5", newComponent: "X" })).toMatchObject({ ok: false });
    expect(doc()).toBe(before);
    okResult(await m.commands.run("box.create", { plane: "xy", newComponent: "Doppelt" }));
    const taken = doc();
    expect(await m.commands.run("box.create", { plane: "xy", newComponent: "doppelt" })).toMatchObject({ ok: false });
    expect(doc()).toBe(taken);
  });
});
