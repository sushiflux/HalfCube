// What a newer state of a file takes from the lamps of the document around it: the lamps that had their place or their target before and have not after.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, Lamp } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { planTakeOver } from "../../../app/src/files/link-project.ts";
import { takeOverReport, type Built } from "../../../app/src/files/link-report.ts";
import type { TakeOverLoss } from "../../../app/src/files/link-types.ts";
import { lampFault } from "../../../app/src/lights/light-list.ts";
import type { BodyView, ModelView } from "../../../app/src/model/editors.ts";
import { linkedDocument, partFile } from "../../fixtures/links/linked-document.ts";
import { newer, planOptions, sourceOf, withoutStep } from "../../fixtures/links/source.ts";
import { lampBox } from "../lights/helpers.ts";

/** Every body as a block with the faces `<step>:side0` to 5 and the edge `<step>:edge`. `form` changes what was built of one of them. */
const built = (doc: HalfCubeDocument, form: (view: BodyView) => BodyView = (v) => v): Built => {
  const bodies = doc.components.flatMap((c) => c.bodies).map((b) => form(lampBox(b.id, [0, 0, 0], [10, 10, 10], b.createdBy)));
  return { doc, view: { bodies, steps: doc.timeline.map((f) => ({ featureId: f.id, state: "ok" })) } as unknown as ModelView };
};

/** A lamp "in" the document: `path` leads to the place of its body. */
const onFace = (id: string, path: string[], body: string, face: string): Lamp => ({ id, name: `Licht ${id}`, kind: "bulb", in: "root", color: "#ffffff", strength: 5, size: 2, seat: { path, body, face, at: { x: 5, y: 5, z: 10 }, normal: { x: 0, y: 0, z: 1 }, middle: { x: 5, y: 5, z: 10 } } });
const onEdge = (id: string, path: string[], body: string, edge: string): Lamp => ({ id, name: `Licht ${id}`, kind: "strip", in: "root", color: "#ffffff", strength: 5, edge: { path, body, edge } });
/** A spot on the board of the document, aimed at a body. */
const aimed = (id: string, path: string[], body: string): Lamp => {
  const lamp = onFace(id, [], "b4", "f4:side0") as Extract<Lamp, { kind: "bulb" }>;
  const { size: _size, ...rest } = lamp;
  return { ...rest, kind: "spot", cone: 60, target: { path, body, at: { x: 1, y: 2, z: 3 } } };
};

const { doc: linked, part, places, id } = linkedDocument();
const way = [places[0]];

const withLamps = (...lamps: Lamp[]): HalfCubeDocument => {
  const doc = withCurrentFormat({ ...linked, lamps });
  expect(documentProblems(doc)).toEqual([]);
  return doc;
};

interface Taken {
  lamps: { kind: string; name: string }[];
  doc: HalfCubeDocument;
}

/** Takes `file` over and reports on it; `form` changes the bodies as the new state builds them. */
function taken(doc: HalfCubeDocument, file: HalfCubeDocument, form?: (view: BodyView) => BodyView): Taken {
  const store = new DocumentStore(doc);
  const plan = planTakeOver(doc, part, sourceOf(file), planOptions(store));
  if (!plan.ok || plan.state === "same") throw new Error(JSON.stringify(plan));
  const report = takeOverReport({ state: plan.state, component: { before: part, after: plan.component }, other: plan.other, file: "Bein.hcube", formerFile: "Bein.hcube", before: built(doc), after: built(plan.doc, form), failing: [] });
  store.commit(plan.doc, plan.permit);
  const of = report.losses.filter((l): l is Extract<TakeOverLoss, { lamp: string }> => "lamp" in l);
  return { lamps: of.map(({ kind, name }) => ({ kind, name })), doc: store.getSnapshot() };
}

const changed = (view: BodyView, change: Partial<BodyView>): BodyView => (view.id === id("b1") ? { ...view, ...change } : view);
const withoutTop = (view: BodyView): BodyView => changed(view, { faces: view.faces.filter((f) => !f.name.endsWith(":side0")) });
const withoutEdge = (view: BodyView): BodyView => changed(view, { edges: [] });

describe("the lamps of the document and a newer state of a part", () => {
  const onTop = onFace("z20", way, id("b1"), `${id("f2")}:side0`);
  const strip = onEdge("z21", way, id("b1"), `${id("f2")}:edge`);

  it("names a lamp whose face is gone", () => {
    const { lamps, doc } = taken(withLamps(onTop, strip), newer(partFile()), withoutTop);
    expect(lamps).toEqual([{ kind: "lampSeat", name: "Licht z20" }]);
    // Nothing is deleted or moved.
    expect(doc.lamps).toEqual([onTop, strip]);
  });

  it("names a strip whose edge is gone", () => {
    expect(taken(withLamps(onTop, strip), newer(partFile()), withoutEdge).lamps).toEqual([{ kind: "lampSeat", name: "Licht z21" }]);
  });

  it("names a lamp whose body is gone", () => {
    const lamp = onFace("z22", way, id("b3"), `${id("f13")}:side0`);
    expect(taken(withLamps(lamp), newer(partFile(), (d) => withoutStep(d, "f13"))).lamps).toEqual([{ kind: "lampSeat", name: "Licht z22" }]);
  });

  it("names a lamp whose target is gone, and only for its place when both are", () => {
    const spot = aimed("z23", way, id("b3"));
    // Both on the body that goes: it is told once, as a lamp without its place.
    const on = onFace("z0", way, id("b3"), `${id("f13")}:side0`) as Extract<Lamp, { kind: "bulb" }>;
    const both = { ...(aimed("z24", way, id("b3")) as Extract<Lamp, { kind: "spot" }>), seat: on.seat };
    const { lamps, doc } = taken(withLamps(spot, both), newer(partFile(), (d) => withoutStep(d, "f13")));
    // In the order of the lamps in the document.
    expect(lamps).toEqual([{ kind: "lampTarget", name: "Licht z23" }, { kind: "lampSeat", name: "Licht z24" }]);
    expect(doc.lamps).toHaveLength(2);
  });

  it("does not name a lamp that had nothing to lose", () => {
    const gone = onFace("z25", way, id("b1"), `${id("f2")}:gone`);
    // Aimed at a body that was not there before either.
    const blind = aimed("z26", way, "b999");
    const file = newer(partFile(), (d) => withoutStep(d, "f13"));
    expect(taken(withLamps(gone, blind), file, withoutTop).lamps).toEqual([]);
  });

  it("does not name a lamp that keeps its place and target", () => {
    const own = onFace("z27", [], "b4", "f4:side0");
    const spot = aimed("z28", way, id("b1"));
    expect(taken(withLamps(own, spot, strip), newer(partFile(), (d) => withoutStep(d, "f13"))).lamps).toEqual([]);
  });

  it("does not name a lamp that follows its body into a space of its own", () => {
    const lamp = onFace("z29", way, id("b3"), `${id("f13")}:side0`);
    const file = newer(partFile(), (d) => ({
      ...d,
      components: [...d.components.map((c) => (c.id === "root" ? { ...c, bodies: c.bodies.filter((b) => b.id !== "b3") } : c)), { id: "h40", name: "Neu", bodies: d.components[0]!.bodies.filter((b) => b.id === "b3") }],
      occurrences: [...d.occurrences!, { id: "i41", component: "h40", in: "root" }],
      timeline: d.timeline.map((f) => (f.id === "f13" ? { ...f, component: "h40" } : f)),
      joints: [],
    }));
    const { lamps, doc } = taken(withLamps(lamp), file);
    expect(lamps).toEqual([]);
    // What the report says holds for what was committed.
    const now = doc.lamps![0] as Extract<Lamp, { kind: "bulb" }>;
    expect(now.seat.path).toHaveLength(2);
    expect(lampFault(doc, new Map(built(doc).view.bodies.map((b) => [b.id, b])), now)).toBeNull();
  });

  it("names every lamp on the part when the file is another project", () => {
    const spot = aimed("z30", way, id("b1"));
    const { lamps } = taken(withLamps(onTop, strip, spot), { ...partFile(), documentId: "doc-anderes" });
    expect(lamps).toEqual([{ kind: "lampSeat", name: "Licht z20" }, { kind: "lampSeat", name: "Licht z21" }, { kind: "lampTarget", name: "Licht z30" }]);
  });
});
