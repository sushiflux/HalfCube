// The body records of a mirror that makes new bodies belong to their object, not to their position in the list: taking an object out of the
// middle or adding one never hands the name, the visibility, the transparency or a later step's use of one image to another (kinds/mirror.ts
// mirrorCopyKeys, kinds/reconcile.ts, steps/mirror/mirror-editor.ts); and a record never leaves the component it lies in.
import { describe, expect, it } from "vitest";
import { bodiesOfStep } from "../../../app/src/document/components.ts";
import { kindRules } from "../../../app/src/document/kinds/index.ts";
import { mirrorCopyKeys } from "../../../app/src/document/kinds/mirror.ts";
import type { Body, HalfCubeDocument, MirrorFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { withMirror } from "../../../app/src/steps/mirror/mirror-feature.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup } from "../commands/helpers.ts";

const yz = { kind: "originPlane", plane: "yz" } as const;
const xz = { kind: "originPlane", plane: "xz" } as const;
const xy = { kind: "originPlane", plane: "xy" } as const;
const bodies = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies);
const madeBy = (doc: HalfCubeDocument, id: string) => bodies(doc).filter((b) => b.createdBy === id);
const stepOf = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f): f is MirrorFeature => f.id === id && f.type === "mirror")!;
const withBodyPatch = (doc: HalfCubeDocument, id: string, patch: Partial<Body>): HalfCubeDocument => ({
  ...doc,
  components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.id === id ? { ...b, ...patch } : b)) })),
});

/** b1 and two mirror images of it (A, B), and the mirror M of all three about xy, whose images are m1, m2, m3. */
async function threeImages() {
  const { commands, store } = setup();
  store.commit(faceJoinDocument());
  const a = okResult<{ bodies: string[] }>(await commands.run("mirror.create", { objects: ["b1"], plane: yz })).bodies[0]!;
  const b = okResult<{ bodies: string[] }>(await commands.run("mirror.create", { objects: ["b1"], plane: xz })).bodies[0]!;
  const m = okResult<{ feature: string; bodies: string[] }>(await commands.run("mirror.create", { objects: ["b1", a, b], plane: xy }));
  return { commands, store, a, b, m: m.feature, images: m.bodies as [string, string, string] };
}

describe("the keys of the images", () => {
  it("are one per object, in the order of the objects", () => {
    expect(mirrorCopyKeys({ objects: ["b1", "b4", "f3"] })).toEqual(["m:b1", "m:b4", "m:f3"]);
  });
});

describe("an object taken out of the middle", () => {
  it("keeps the other images' records (id, name, hidden, transparency), and a later step on one of them stays valid", async () => {
    const { commands, store, a, b, m, images } = await threeImages();
    const [m1, m2, m3] = images;
    store.commit(withBodyPatch(store.getSnapshot(), m3, { name: "Rechts", visible: false, transparency: 40 }));
    const later = okResult<{ feature: string }>(await commands.run("mirror.create", { objects: [m3], plane: yz }));

    okResult(await commands.run("mirror.edit", { feature: m, objects: ["b1", b] }));
    let doc = store.getSnapshot();
    expect(madeBy(doc, m).map((x) => x.id)).toEqual([m1, m3]);
    expect(bodies(doc).find((x) => x.id === m3)).toMatchObject({ name: "Rechts", visible: false, transparency: 40 });
    expect(bodies(doc).some((x) => x.id === m2)).toBe(false);
    expect(stepOf(doc, later.feature).objects).toEqual([m3]);
    expect(documentProblems(doc)).toEqual([]);

    // Added again in the middle: a record of its own, the others keep theirs.
    okResult(await commands.run("mirror.edit", { feature: m, objects: ["b1", a, b] }));
    doc = store.getSnapshot();
    const ids = madeBy(doc, m).map((x) => x.id);
    expect([ids[0], ids[2]]).toEqual([m1, m3]);
    expect(ids[1]).not.toBe(m2);
    expect(documentProblems(doc)).toEqual([]);
  });

  it("the first object taken out moves `body` to the next image, and only an image that goes is refused for a later step", async () => {
    const { commands, store, a, b, m, images } = await threeImages();
    okResult(await commands.run("mirror.create", { objects: [images[2]], plane: yz }));
    okResult(await commands.run("mirror.edit", { feature: m, objects: [a, b] }));
    const doc = store.getSnapshot();
    expect(madeBy(doc, m).map((x) => x.id)).toEqual([images[1], images[2]]);
    expect(stepOf(doc, m).body).toBe(images[1]);
    // B's image is used later: taking B out is refused, nothing changes.
    expect(await commands.run("mirror.edit", { feature: m, objects: [a] })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(doc);
  });
});

describe("records in several components", () => {
  it("each stays in its component, a new one goes to the component of the step, and the places say the order", () => {
    const base = faceJoinDocument();
    const feature: MirrorFeature = { id: "f40", type: "mirror", name: "Spiegeln1", component: "root", source: "bodies", objects: ["b1", "b2"], plane: yz, operation: "newBody", body: "b41" };
    const rec = (id: string): Body => ({ id, name: `Körper${id.slice(1)}`, createdBy: "f40", visible: true });
    const root = base.components[0]!;
    const doc: HalfCubeDocument = {
      ...base,
      timeline: [...base.timeline, feature],
      components: [
        { ...root, bodies: [...root.bodies, { ...rec("b41"), place: 0 }] },
        { id: "c2", name: "Teil2", bodies: [{ ...rec("b42"), visible: false, place: 1 }] },
      ],
    };
    const next = withMirror(doc, { ...feature, objects: ["b1", "b2", "b3"] }, [rec("b41"), rec("b42"), rec("b43")]);
    expect(bodiesOfStep(next.components, "f40").map((x) => [x.id, x.place])).toEqual([["b41", 0], ["b42", 1], ["b43", 2]]);
    expect(next.components.map((c) => c.bodies.map((x) => x.id))).toEqual([["b1", "b41", "b43"], ["b42"]]);
    // The record keeps what it carried.
    expect(bodies(next).find((x) => x.id === "b42")?.visible).toBe(false);
  });
});

describe("the kind's reconcileBodies", () => {
  it("follows the objects by key outside the editor, and leaves join, cut and intersect alone", async () => {
    const { store, a, b, m, images } = await threeImages();
    const doc = store.getSnapshot();
    const before = stepOf(doc, m);
    const changed: MirrorFeature = { ...before, objects: [a, "b1", b] };
    const placed = { ...doc, timeline: doc.timeline.map((f) => (f.id === m ? changed : f)) };
    const next = kindRules("mirror")!.reconcileBodies!(placed, changed, () => "b99", before);
    expect(madeBy(next, m).map((x) => x.id)).toEqual([images[1], images[0], images[2]]);
    expect(stepOf(next, m).body).toBe(images[1]);
    const join: MirrorFeature = { ...before, operation: "join", body: "b1" };
    expect(kindRules("mirror")!.reconcileBodies!(placed, join, () => "b99", before)).toBe(placed);
  });
});
