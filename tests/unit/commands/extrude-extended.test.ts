// extrude.create and extrude.edit with the extended values: the taper, the second side, the offset, the object, further regions and
// the operations cut and intersect with several bodies. The same rules as the document check (kinds/extrude.ts) and the engine, answered with
// the structured command errors.
import { describe, expect, it } from "vitest";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult } from "./helpers.ts";

function setup(doc: HalfCubeDocument = faceJoinDocument()) {
  const engine = fakeEngine({});
  const model = new HalfCubeModelImpl(engine.link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  return { commands: model.commands, store: model.document };
}

const last = (doc: HalfCubeDocument) => doc.timeline.at(-1) as ExtrudeFeature;
const step = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as ExtrudeFeature;
const deg = (value: number) => ({ value, unit: "deg" as const });
const REGION = "l1,l2,l3,l4";
const issue = (path: string, code: string) => ({ ok: false, error: { code: "invalid_params", details: { issues: [{ path, code }] } } });

describe("extrude.create with the extended values", () => {
  it("makes a tapered extrusion with an offset", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("extrude.create", { sketch: "f1", region: REGION, distance: "8", taper: "5 deg", startOffset: "2" }));
    expect(last(store.getSnapshot())).toMatchObject({ profile: { sketch: "f1", region: REGION }, extent: "oneSide", distance: mmQ(8), taper: deg(5), startOffset: mmQ(2) });
  });

  it("takes 10 mm for the second side of two sides when none is given", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("extrude.create", { sketch: "f1", region: REGION, distance: "4", extent: "twoSides", taper2: "3 deg" }));
    expect(last(store.getSnapshot())).toMatchObject({ extent: "twoSides", distance: mmQ(4), distance2: mmQ(10), taper2: deg(3) });
  });

  it("runs up to an object", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("extrude.create", { sketch: "f1", region: REGION, extent: "toObject", toObject: { kind: "originPlane", plane: "xy" } }));
    expect(last(store.getSnapshot())).toMatchObject({ extent: "toObject", toObject: { kind: "originPlane", plane: "xy" } });
  });

  it("cuts a sketch region from bodies", async () => {
    const { commands, store } = setup();
    const r = okResult<{ body: string }>(await commands.run("extrude.create", { sketch: "f1", region: REGION, operation: "cut", target: "b1", distance: "2" }));
    expect(r.body).toBe("b1");
    expect(last(store.getSnapshot())).toMatchObject({ operation: "cut", body: "b1" });
  });

  it("refuses values that do not belong together, with the path", async () => {
    const { commands } = setup();
    const run = (p: Record<string, unknown>) => commands.run("extrude.create", { sketch: "f1", region: REGION, ...p });
    expect(await run({ taper: "95 deg" })).toMatchObject(issue("taper", "outOfRange"));
    expect(await run({ distance2: "3" })).toMatchObject(issue("distance2", "notAllowed"));
    expect(await run({ taper2: "3 deg" })).toMatchObject(issue("taper2", "notAllowed"));
    expect(await run({ extent: "toObject" })).toMatchObject(issue("toObject", "required"));
    expect(await run({ toObject: { kind: "originPlane", plane: "xy" } })).toMatchObject(issue("toObject", "notAllowed"));
    expect(await run({ operation: "cut" })).toMatchObject(issue("target", "required"));
    expect(await run({ operation: "join", target: "b1", moreTargets: ["b1"] })).toMatchObject(issue("moreTargets", "notAllowed"));
    expect(await run({ operation: "cut", target: "b1", moreTargets: ["b1"] })).toMatchObject(issue("moreTargets[0]", "duplicate"));
    expect(await run({ extent: "twoSides", distance: "-3" })).toMatchObject(issue("distance", "notPositive"));
  });

  it("refuses the extended values on a face input", async () => {
    const { commands } = setup();
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f3:end" }, taper: "3 deg" })).toMatchObject(issue("taper", "notAllowed"));
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f3:end" }, extent: "twoSides" })).toMatchObject(issue("extent", "notAllowed"));
  });
});

describe("extrude.edit with the extended values", () => {
  it("changes the taper and gives the step the second side it needs", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("extrude.edit", { feature: "f2", taper: "4 deg" }));
    expect(step(store.getSnapshot(), "f2")).toMatchObject({ taper: deg(4) });
    okResult(await commands.run("extrude.edit", { feature: "f2", extent: "twoSides" }));
    expect(step(store.getSnapshot(), "f2")).toMatchObject({ extent: "twoSides", distance2: mmQ(10), taper: deg(4) });
  });

  it("turns a new-body extrusion that later steps use into a cut only when nothing uses its body", async () => {
    const { commands, store } = setup();
    const r = await commands.run("extrude.edit", { feature: "f2", operation: "cut", target: "b1" });
    expect(r).toMatchObject({ ok: false });
    expect(step(store.getSnapshot(), "f2").operation).toBe("newBody");
  });
});
