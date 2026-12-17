// Bodies in several components against the real engine (release build). One step makes several bodies and gives its k-th result to the k-th of them, so a
// body that moves to another component must never come back with the shape of another one: a pattern whose count changes, a mirror, a move with copies
// and a split, each with a body in another component, edited afterwards, and every body keeps its name, its volume and its place. And what does not
// change the geometry is not built again: after naming, nesting, colouring, hiding a component or moving bodies every step comes from the engine's cache.
// Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { bodiesOfStep, componentOfBody } from "../../../app/src/document/components.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult } from "../commands/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";

const SLOW = 60_000;
const mm = (value: number) => ({ value, unit: "mm" as const });

describeUnless(skipUnlessNativeRelease, "bodies in several components against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  async function open(doc: HalfCubeDocument) {
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-components-engine" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.load(doc);
    await build();
  }
  async function build(): Promise<{ cached: boolean; state: string }[]> {
    const done = await m.sync.refresh();
    if (done.kind !== "done") throw new Error(`The model was not built: ${JSON.stringify(done)} ${done.kind === "failed" ? String(done.error) : ""}`);
    return done.value.message.steps;
  }
  const run = async <R>(id: string, params: unknown) => okResult<R>(await m.commands.run(id, params));
  const doc = () => m.document.getSnapshot();
  const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

  /** Every body by its id: its name, its volume and where it lies. */
  async function facts(): Promise<Record<string, { name: string; volume: number; min: number[] }>> {
    const steps = await build();
    expect(steps.map((s) => s.state).filter((s) => s !== "ok")).toEqual([]);
    expect(documentProblems(doc())).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);
    const names = new Map(doc().components.flatMap((c) => c.bodies.map((b) => [b.id, b.name] as const)));
    return Object.fromEntries(
      m.getModelView().bodies.map((b) => [b.id, { name: names.get(b.id)!, volume: round(b.volume), min: [b.bbox.min.x, b.bbox.min.y, b.bbox.min.z].map(round) }]),
    );
  }
  const home = (body: string) => componentOfBody(doc(), body)!.id;
  const order = (step: string) => bodiesOfStep(doc().components, step).map((b) => b.id);

  it("a pattern with a copy in another component keeps every copy where it was when the count goes to 6 and back to 4", async () => {
    await open(withCurrentFormat(document(rectangle(3))));
    // The size grows from copy to copy, so every body has a volume of its own and a swap cannot hide.
    const made = await run<{ feature: string; bodies: string[] }>("pattern.create", {
      objects: ["b1"], direction1: { kind: "originAxis", axis: "x" }, count1: 5, spacing1: mm(100), sizeStart: 100, sizeEnd: 60,
    });
    const [first, second, third, fourth] = made.bodies as [string, string, string, string];
    for (const [i, id] of made.bodies.entries()) await run("body.rename", { body: id, name: `Kopie ${i + 1}` });
    const before = await facts();
    expect(new Set(made.bodies.map((id) => before[id]!.volume)).size).toBe(4);

    const target = (await run<{ component: string }>("component.create", { name: "Halter" })).component;
    await run("component.moveBodies", { bodies: [second], component: target });
    expect([home(first), home(second)]).toEqual(["root", target]);
    expect(order(made.feature)).toEqual([first, second, third, fourth]);
    expect(await facts()).toEqual(before);

    // Two more at the end, and the sizes as spread as before for the first four places.
    await run("pattern.edit", { feature: made.feature, count1: 7, sizeEnd: 40 });
    const longer = await facts();
    expect(Object.keys(longer)).toHaveLength(7);
    expect(Object.fromEntries(Object.keys(before).map((id) => [id, longer[id]]))).toEqual(before);
    expect(home(second)).toBe(target);
    // New copies belong to the component of the step, not to the active one.
    for (const id of order(made.feature).slice(4)) expect(home(id)).toBe("root");

    await run("pattern.edit", { feature: made.feature, count1: 5, sizeEnd: 60 });
    expect(await facts()).toEqual(before);
    expect(home(second)).toBe(target);

    // The other way round: all but one move.
    await run("component.moveBodies", { bodies: [first, third, fourth], component: target });
    await run("component.moveBodies", { bodies: [second], component: "root" });
    expect(order(made.feature)).toEqual([first, second, third, fourth]);
    expect(await facts()).toEqual(before);

    // And the file keeps it.
    const files = createFileEngine(() => engine.client);
    const reopened = (await files.unpack(await files.pack(doc()))).doc;
    expect(reopened).toEqual(doc());
    m.document.load(reopened);
    expect(await facts()).toEqual(before);
  }, SLOW);

  it("a mirror, a move with copies and a split keep their bodies apart too", async () => {
    // b1 is 60 x 40 x 10, b2 another box.
    await open(KIND_SAMPLES.box());
    const target = (await run<{ component: string }>("component.create", { name: "Halter" })).component;
    await run("component.activate", { component: "root" });

    const mirror = await run<{ feature: string; bodies: string[] }>("mirror.create", { objects: ["b1", "b2"], plane: { kind: "originPlane", plane: "xz" } });
    const copy = await run<{ feature: string; bodies: string[] }>("move.create", { objects: ["b1", "b2"], copy: true, z: mm(200) });
    const before = await facts();
    expect(mirror.bodies).toHaveLength(2);
    expect(copy.bodies).toHaveLength(2);
    await run("component.moveBodies", { bodies: [mirror.bodies[0], copy.bodies[0]], component: target });
    expect(order(mirror.feature)).toEqual(mirror.bodies);
    expect(order(copy.feature)).toEqual(copy.bodies);
    expect(await facts()).toEqual(before);

    // An edit of each, there and back.
    await run("mirror.edit", { feature: mirror.feature, plane: { kind: "originPlane", plane: "yz" } });
    await run("move.edit", { feature: copy.feature, z: mm(300) });
    const edited = await facts();
    for (const id of [...mirror.bodies, ...copy.bodies]) {
      expect(edited[id]!.volume).toBe(before[id]!.volume);
      expect(edited[id]!.name).toBe(before[id]!.name);
    }
    // The second box stands in the middle, so its mirror image is the same on either plane; the others have moved.
    for (const id of [mirror.bodies[0]!, ...copy.bodies]) expect(edited[id]!.min).not.toEqual(before[id]!.min);
    await run("mirror.edit", { feature: mirror.feature, plane: { kind: "originPlane", plane: "xz" } });
    await run("move.edit", { feature: copy.feature, z: mm(200) });
    expect(await facts()).toEqual(before);
    expect([home(mirror.bodies[0]!), home(copy.bodies[0]!)]).toEqual([target, target]);

    // A split of b1 in three pieces of different size, its second piece in the other component.
    const planes: string[] = [];
    for (const distance of [10, 30]) {
      const made = await run<{ feature: string }>("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(distance) });
      planes.push(made.feature);
    }
    const tool = (step: string) => ({ kind: "plane", plane: { kind: "construction", step } });
    const split = await run<{ feature: string; pieces: string[] }>("splitBody.create", { body: "b1", tools: planes.map(tool) });
    const pieces = await facts();
    expect(split.pieces).toHaveLength(3);
    expect(new Set(split.pieces.map((id) => pieces[id]!.volume)).size).toBe(3);
    await run("component.moveBodies", { bodies: [split.pieces[1]], component: target });
    expect(await facts()).toEqual(pieces);
    // The pieces are ordered along the normal of the planes. With the second cut at x = 45 the first two change their size, each its own one.
    await run("constructionPlane.edit", { feature: planes[1], distance: mm(45) });
    const recut = await facts();
    expect(split.pieces.map((id) => round(recut[id]!.volume / 400))).toEqual([15, 35, 10]);
    expect(split.pieces.map((id) => recut[id]!.name)).toEqual(split.pieces.map((id) => pieces[id]!.name));
    await run("constructionPlane.edit", { feature: planes[1], distance: mm(30) });
    expect(await facts()).toEqual(pieces);
    expect(home(split.pieces[1]!)).toBe(target);
  }, SLOW);

  it("naming, nesting, colouring and hiding a component and moving bodies build no step again", async () => {
    await open(KIND_SAMPLES.box());
    const requests = () => m.getModelView().revision;
    const before = await facts();
    const a = (await run<{ component: string }>("component.create", { name: "A" })).component;
    const b = (await run<{ component: string }>("component.create", { name: "B", parent: "root" })).component;
    const revision = requests();
    await run("component.rename", { component: a, name: "Halter" });
    await run("component.rename", { component: "root", name: "Drucker" });
    await run("component.setParent", { component: b, parent: a });
    await run("component.setColor", { component: b, color: 7 });
    await run("component.setVisible", { components: [b], visible: false });
    await run("component.moveBodies", { bodies: ["b2"], component: b });
    await new Promise((resolve) => setTimeout(resolve, 300));
    // Nothing was even asked: the shown result is still the one from before.
    expect(requests()).toBe(revision);
    const steps = await build();
    expect(steps.every((s) => s.cached)).toBe(true);
    expect(await facts()).toEqual(before);
  }, SLOW);

  it("new steps and their bodies belong to the active component, a sketch, a body and construction geometry alike", async () => {
    await open(KIND_SAMPLES.box());
    const active = (await run<{ component: string }>("component.create", { name: "Aktiv" })).component;
    const box = await run<{ feature: string; body: string }>("box.create", { plane: "xy" });
    const steps = [
      box.feature,
      (await run<{ feature: string }>("pattern.create", { objects: ["b1"], direction1: { kind: "originAxis", axis: "y" }, count1: 2, spacing1: mm(100) })).feature,
      (await run<{ feature: string }>("mirror.create", { objects: ["b1"], plane: { kind: "originPlane", plane: "xz" } })).feature,
      (await run<{ feature: string }>("move.create", { objects: ["b1"], copy: true, z: mm(50) })).feature,
      (await run<{ feature: string }>("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(5) })).feature,
    ];
    const made = doc().timeline.filter((f) => steps.includes(f.id));
    expect(made.map((f) => f.component)).toEqual(steps.map(() => active));
    expect(doc().components.find((c) => c.id === active)!.bodies.map((b) => b.createdBy)).toEqual(steps.slice(0, 4));
    // b1 was changed by none of them and stays where it was.
    expect(home("b1")).toBe("root");
  }, SLOW);
});
