// Lamps and light groups on every way something is copied, taken apart, put in from a file or deleted: they come along, or go, in the same undo step.
import { describe, expect, it } from "vitest";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { giveOwnSpace } from "../../../app/src/document/occurrences.ts";
import { markOf } from "../../../app/src/document/id-number.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Feature, HalfCubeDocument, Lamp } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { withoutComponents } from "../../../app/src/document/components.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { planLink, planTakeOver } from "../../../app/src/files/link-project.ts";
import { lampFault, lightList } from "../../../app/src/lights/light-list.ts";
import { worldLights } from "../../../app/src/lights/world-lights.ts";
import type { LightChange } from "../../../app/src/lights/light-edit.ts";
import { deleteComponent, dissolveComponent, moveBodies } from "../../../app/src/model/component-edit.ts";
import { copyIndependent, makeIndependent, placeAgain } from "../../../app/src/model/occurrence-edit.ts";
import { deleteSteps } from "../../../app/src/model/timeline-edit.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { hostDocument, linkedDocument, litPartFile } from "../../fixtures/links/linked-document.ts";
import { newer, planOptions, sourceOf } from "../../fixtures/links/source.ts";
import { changed, lampBox, mapOf, movedBox, xyz } from "./helpers.ts";

const bodies = mapOf(lampBox("b1", [0, 0, 0], [10, 10, 10]), lampBox("b2", [20, 0, 0], [10, 10, 10], "f2"), lampBox("b4", [50, 0, 0], [10, 10, 10], "f4"), lampBox("b5", [80, 0, 0], [10, 10, 10], "f5"));
const seatOn = (body: string, face: string, at?: string) => ({ body, face: `${face}:side0`, point: xyz(0, 0, 10), ...(at === undefined ? {} : { at }) });

/** The document with these changes in a store of its own, without undo steps. */
function open(doc: HalfCubeDocument, ...changes: LightChange[]) {
  const made: string[] = [];
  let now = withCurrentFormat({ ...doc, nextId: 2000 });
  for (const change of changes) {
    const edit = changed(now, bodies, change);
    now = edit.doc;
    if (edit.id !== undefined) made.push(edit.id);
  }
  const store = new DocumentStore(now), before = store.getSnapshot();
  return {
    store, made, before,
    now: () => store.getSnapshot(),
    /** Everything is sound, and one undo takes back all of it. */
    oneStep: () => {
      expect(documentProblems(store.getSnapshot())).toEqual([]);
      store.undo();
      expect(store.canUndo).toBe(false);
      expect(store.getSnapshot()).toEqual(before);
    },
  };
}
const lamp = (body: string, step: string, more: object = {}): LightChange => ({ command: "lamp.create", params: { kind: "spot", name: "Strahler", seat: seatOn(body, step), ...more } });
const lamps = (doc: HalfCubeDocument): readonly Lamp[] => doc.lamps ?? [];
const moveStep = (over: object = {}): Feature => ({ id: "f1000", type: "move", name: "Kopie", component: "root", objects: ["b5"], transform: { kind: "translate", vector: { x: { value: 0, unit: "mm" }, y: { value: 50, unit: "mm" }, z: { value: 0, unit: "mm" } } }, copy: true, ...over }) as unknown as Feature;
const withBody = (doc: HalfCubeDocument, step: Feature, component: string, id: string): HalfCubeDocument => ({
  ...doc,
  timeline: [...doc.timeline, step],
  components: doc.components.map((c) => (c.id === component ? { ...c, bodies: [...c.bodies, { id, name: id, createdBy: step.id, visible: true }] } : c)),
});

describe("copying bodies", () => {
  it("a copied body gets the lamps and the group of its original, at the same point of it", () => {
    const s = open(occurrenceBase(), lamp("b5", "f5"));
    const group = changed(s.now(), bodies, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: s.made[0]! }, { kind: "body", body: "b5" }] } });
    const g = open(group.doc);
    g.store.commit((d) => withBody(d, moveStep(), "root", "b1000"));
    const [old, copy, ...more] = lamps(g.now());
    expect(more).toEqual([]);
    expect(copy).toMatchObject({ name: "Strahler 2", seat: { body: "b1000", face: "f5:side0@f1000" } });
    expect(copy!.id).not.toBe(old!.id);
    expect(g.now().lightGroups![0]!.members).toEqual([{ kind: "lamp", lamp: old!.id }, { kind: "body", body: "b5" }, { kind: "body", body: "b1000" }, { kind: "lamp", lamp: copy!.id }]);
    // The copy stands 50 further: so does its lamp.
    const twin = movedBox(lampBox("b1000", [80, 0, 0], [10, 10, 10], "f5", "@f1000"), ([x, y, z]) => [x, y + 50, z]);
    const [first, second] = worldLights({ doc: g.now(), bodies: mapOf(bodies.get("b5")!, twin), places: [{ body: "b5", path: "", at: undefined }, { body: "b1000", path: "", at: undefined }], radius: 50 });
    expect(second!.position[1] - first!.position[1]).toBeCloseTo(50, 6);
    expect(second!.position[0]).toBeCloseTo(first!.position[0], 6);
    g.oneStep();
  });

  it("moving without a copy leaves the lamp what it is", () => {
    const s = open(occurrenceBase(), lamp("b5", "f5"));
    s.store.commit((d) => ({ ...d, timeline: [...d.timeline, moveStep({ copy: false })] }));
    expect(s.now().lamps).toEqual(s.before.lamps);
  });
});

describe("parts", () => {
  it("put in once more: the lamp is at the new place too, the list stays", () => {
    const s = open(occurrenceBase(), lamp("b1", "f1"));
    placeAgain(s.store, { component: "h1", in: "root" });
    expect(s.now().lamps).toEqual(s.before.lamps);
    s.oneStep();
  });

  it("an independent copy has lamps of its own, in the group of the original", () => {
    const s = open(occurrenceBase(), lamp("b1", "f1", { target: { body: "b2", point: xyz(20, 0, 10) } }));
    const g = open(changed(s.now(), bodies, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: s.made[0]! }, { kind: "component", component: "h1" }] } }).doc);
    const made = copyIndependent(g.store, { component: "h1", in: "root", name: "Kopie" });
    if (!made.ok) throw new Error(JSON.stringify(made));
    const copy = lamps(g.now())[1]! as Extract<Lamp, { kind: "spot" }>, own = new Map(g.now().components.flatMap((c) => c.bodies.map((b) => [b.id, c.id])));
    expect(copy).toMatchObject({ in: made.component, name: "Strahler 2" });
    expect(own.get(copy.seat.body)).toBe(made.component);
    expect(copy.target!.body).not.toBe("b2");
    expect(g.now().lightGroups![0]!.members).toHaveLength(4);
    expect(lampFault(g.now(), null, copy)).toBeNull();
    g.oneStep();
  });

  it("a face in a group: its copy joins too", () => {
    const g = open(occurrenceBase(), { command: "lightGroup.create", params: { members: [{ kind: "face", body: "b1", face: "f1:side0" }] } });
    const made = copyIndependent(g.store, { component: "h1", in: "root", name: "Kopie" });
    if (!made.ok) throw new Error(JSON.stringify(made));
    const [, copy] = g.now().lightGroups![0]!.members;
    expect(copy).toMatchObject({ kind: "face" });
    expect((copy as { face: string }).face).toMatch(/^f[a-y]+z1:side0$/);
    g.oneStep();
  });

  it("a copy of a linked part does not change the group of that part but gets one like it", () => {
    const l = linkedDocument(litPartFile()), store = new DocumentStore(l.doc);
    const made = copyIndependent(store, { component: l.id("h3"), in: "root", name: "Kopie" });
    if (!made.ok) throw new Error(JSON.stringify(made));
    const [theirs, own, ...more] = store.getSnapshot().lightGroups!;
    expect(more).toEqual([]);
    expect(theirs).toEqual(l.doc.lightGroups![0]);
    expect(own).toMatchObject({ name: "Lichter 2", members: [{ kind: "lamp", lamp: store.getSnapshot().lamps![1]!.id }] });
  });

  it("one place made independent: a lamp of what is around it that stands there goes over to the copy", () => {
    const s = open(occurrenceBase(), lamp("b1", "f1", { seat: seatOn("b1", "f1", "i1"), onlyHere: true }), lamp("b1", "f1", { seat: seatOn("b1", "f1", "i3/i2"), onlyHere: true }), lamp("b4", "f4", { target: { body: "b1", at: "i1", point: xyz(0, 0, 10) } }));
    const made = makeIndependent(s.store, "i1", (name) => `${name} 2`);
    if (!made.ok) throw new Error(JSON.stringify(made));
    const [here, there, aimed] = lamps(s.now()) as Extract<Lamp, { kind: "spot" }>[];
    const mine = s.now().components.find((c) => c.id === made.component)!.bodies[0]!.id;
    expect(here).toMatchObject({ id: s.made[0], in: "root", seat: { path: ["i1"], body: mine } });
    expect(here!.seat.face).not.toBe("f1:side0");
    expect(there).toEqual(s.before.lamps![1]);
    expect(aimed).toMatchObject({ seat: { body: "b4" }, target: { path: ["i1"], body: mine } });
    for (const l of lamps(s.now())) expect(lampFault(s.now(), null, l)).toBeNull();
    s.oneStep();
  });

  it("a part gets places of its own: the lamp on it goes in, one that shines at it follows it", () => {
    const s = open(occurrenceBase(), lamp("b4", "f4"), lamp("b5", "f5", { target: { body: "b4", point: xyz(50, 0, 10) } }));
    s.store.commit((d) => {
      const own = giveOwnSpace(d, "h4", "i1500");
      if (!own.ok) throw new Error("no space");
      return own.doc;
    });
    expect(lamps(s.now())).toMatchObject([{ in: "h4", seat: { path: [] } }, { in: "root", seat: { path: [] }, target: { path: ["i1500"], body: "b4" } }]);
    for (const l of lamps(s.now())) expect(lampFault(s.now(), null, l)).toBeNull();
    s.oneStep();
  });

  it("taken apart: the lamps of it stay on their bodies, and its content takes its place in the group", () => {
    const s = open(occurrenceBase(), lamp("b4", "f4"));
    const g = open(changed({ ...s.now(), lamps: s.now().lamps!.map((l) => ({ ...l, in: "h4" })) }, bodies, { command: "lightGroup.create", params: { members: [{ kind: "component", component: "h4" }] } }).doc);
    expect(dissolveComponent(g.store, "h4")).toMatchObject({ ok: true });
    expect(lamps(g.now())).toMatchObject([{ in: "root", seat: { path: [], body: "b4" } }]);
    expect(g.now().lightGroups![0]!.members).toEqual([{ kind: "body", body: "b4" }]);
    expect(lampFault(g.now(), null, lamps(g.now())[0]!)).toBeNull();
    g.oneStep();
  });

  it("a body moved into another part of the same space keeps its lamp", () => {
    const s = open(occurrenceBase(), lamp("b5", "f5"));
    expect(moveBodies(s.store, ["b5"], "h4")).toMatchObject({ ok: true });
    expect(lampFault(s.now(), null, lamps(s.now())[0]!)).toBeNull();
    s.oneStep();
  });
});

describe("deleting", () => {
  it("a lamp whose part is gone stays as missing; the part leaves its group; one undo brings all back", () => {
    const s = open(occurrenceBase(), lamp("b4", "f4"), lamp("b5", "f5", { target: { body: "b4", point: xyz(50, 0, 10) } }));
    const g = open(changed(s.now(), bodies, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: s.made[0]! }, { kind: "body", body: "b4" }, { kind: "component", component: "h4" }] } }).doc);
    expect(deleteComponent(g.store, "h4")).toMatchObject({ ok: true });
    expect(lamps(g.now())).toHaveLength(2);
    expect(g.now().lightGroups![0]!.members).toEqual([{ kind: "lamp", lamp: s.made[0] }]);
    const left = mapOf(bodies.get("b5")!);
    expect(lightList(g.now(), left).lights.map((l) => l.missing)).toEqual(["body", null]);
    // The other one shines on, at the point where the part was.
    expect(worldLights({ doc: g.now(), bodies: left, places: [{ body: "b5", path: "", at: undefined }], radius: 50 })).toHaveLength(1);
    g.oneStep();
  });

  it("a step: the same", () => {
    const s = open(occurrenceBase(), lamp("b5", "f5"));
    expect(deleteSteps(s.store, ["f5"])).toMatchObject({ ok: true });
    expect(lightList(s.now(), null).lights).toMatchObject([{ missing: "body", shines: false }]);
    s.oneStep();
  });
});

describe("files", () => {
  const file = (): HalfCubeDocument => projectToInsert(open(occurrenceBase(), lamp("b1", "f1", { target: { body: "b4", point: xyz(50, 0, 10) }, seat: seatOn("b1", "f1", "i1") }), { command: "lightGroup.create", params: { name: "Licht", members: [{ kind: "component", component: "h1" }] } }).now());

  it("a project put into another brings its lamps and groups, with ids and names of their own", () => {
    const host = withCurrentFormat({ ...hostDocument(), lightGroups: [{ id: "z30", name: "Licht", members: [] }] });
    const plan = planInsertProject(host, { ...file(), documentId: "doc-andere" }, { name: "Lampe", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    const mark = markOf(Number(plan.component.slice(1)));
    expect(documentProblems(plan.doc)).toEqual([]);
    expect(plan.doc.lamps).toMatchObject([{ name: "Strahler", seat: { path: [`i${mark}1`], body: `b${mark}1`, face: `f${mark}1:side0` }, target: { path: [], body: `b${mark}4` } }]);
    expect(plan.doc.lamps![0]!.in).toBe(plan.component);
    expect(plan.doc.lightGroups!.map((g) => g.name)).toEqual(["Licht", "Licht 2"]);
    expect(plan.doc.lightGroups![1]!.members).toEqual([{ kind: "component", component: `h${mark}1` }]);
    expect(lampFault(plan.doc, null, plan.doc.lamps![0]!)).toBeNull();
  });

  it("a linked part brings them too, and they cannot be changed here", () => {
    const l = linkedDocument(litPartFile());
    expect(l.doc.lamps).toMatchObject([{ id: l.id("z14"), in: l.id("h3") }]);
    expect(lampFault(l.doc, null, l.doc.lamps![0]!)).toBeNull();
    const store = new DocumentStore(l.doc);
    expect(() => store.commit((d) => ({ ...d, lamps: d.lamps!.map((x) => ({ ...x, strength: 1 })) }))).toThrow(/comes from a file/);
    expect(() => store.commit((d) => ({ ...d, lightGroups: [] }))).toThrow(/comes from a file/);
    expect(store.getSnapshot()).toBe(l.doc);
  });

  it("putting the same file in as a link keeps the lamps of the document beside it", () => {
    const s = open(hostDocument(), lamp("b4", "f4"));
    const plan = planLink(s.now(), sourceOf(litPartFile()), { ...planOptions(s.store), name: "Bein", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    expect(plan.doc.lamps!.map((x) => x.name)).toEqual(["Strahler", "Licht"]);
  });

  it("a newer state of a linked file brings its lamps as they are now; what the document put on the part stays", () => {
    const l = linkedDocument(litPartFile());
    const own = { ...l.doc.lamps![0]!, id: "z1800", name: "Eigene", in: "root" };
    const host = withCurrentFormat({ ...l.doc, nextId: 2000, lamps: [...l.doc.lamps!, own], lightGroups: [...l.doc.lightGroups!, { id: "z1801", name: "Alles", members: [{ kind: "lamp", lamp: "z1800" }, { kind: "component", component: l.part }] }] });
    const file = newer(litPartFile(), (d) => ({ ...d, lamps: d.lamps!.map((x) => ({ ...x, strength: 77 })) }));
    const taken = (source: HalfCubeDocument) => {
      const plan = planTakeOver(host, l.part, sourceOf(source), planOptions(new DocumentStore(host)));
      if (!plan.ok || plan.state === "same") throw new Error(JSON.stringify(plan));
      expect(documentProblems(plan.doc)).toEqual([]);
      return plan.doc;
    };
    const now = taken(file);
    expect(new Map(now.lamps!.map((x) => [x.id, x.strength]))).toEqual(new Map([[l.id("z14"), 77], ["z1800", 5]]));
    expect(now.lightGroups!.find((g) => g.id === "z1801")).toEqual(host.lightGroups![1]);
    // A state without lights takes only its own away.
    const { lamps: _lamps, lightGroups: _groups, ...dark } = litPartFile();
    const without = taken(newer({ ...dark, nextId: 101 }));
    expect([without.lamps!.map((x) => x.id), without.lightGroups!.map((g) => g.id)]).toEqual([["z1800"], ["z1801"]]);
  });

  it("the engine gets none of it", () => {
    const sent = withoutComponents(open(occurrenceBase(), lamp("b5", "f5"), { command: "lightGroup.create", params: {} }).now());
    expect(sent).not.toHaveProperty("lamps");
    expect(sent).not.toHaveProperty("lightGroups");
  });
});

it("a document without lights is what it was: the same version, the same bytes", () => {
  const doc = occurrenceBase(), store = new DocumentStore(doc);
  store.commit((d) => ({ ...d, components: d.components.map((c) => (c.id === "h4" ? { ...c, name: "Haube" } : c)) }));
  expect(store.getSnapshot().format).toBe(5);
  expect(store.getSnapshot()).not.toHaveProperty("lamps");
  expect(withCurrentFormat({ ...doc, lamps: [], lightGroups: [] })).toEqual(withCurrentFormat(doc));
});
