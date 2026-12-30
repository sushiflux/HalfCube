// The document an inserted project makes (files/insert-project.ts): one closed component, free names, counters, materials, groups, units, and every limit before
// anything is changed. That the geometry is the same is the engine's test (tests/unit/engine/insert-project-engine.test.ts).
import { describe, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { MAX_COMPONENT_DEPTH, componentOf, subtreeIds } from "../../../app/src/document/components.ts";
import { markOf } from "../../../app/src/document/id-number.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Component, Feature, HalfCubeDocument, Lamp, Parameter } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { MAX_HISTORY_BYTES, MAX_LAMPS, MAX_LIGHT_GROUPS, MAX_MATERIAL_ENTRIES, MAX_PROJECT_ENTRIES } from "../../../app/src/engine/generated/protocol.ts";
import { planInsertProject, projectToInsert, type InsertOptions, type InsertPlan } from "../../../app/src/files/insert-project.ts";
import { MAX_DOCUMENT_MESH_BYTES } from "../../../app/src/model/meshes.ts";
import { lockedPart } from "../../../app/src/document/link-lock.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { hostDocument, linkedDocument, partFile } from "../../fixtures/links/linked-document.ts";

const empty = (): HalfCubeDocument => createEmptyDocument({ rootName: "Haus", documentId: "doc" });
/** A sketch f1, an extrusion f2 making b1 and a box f10 making b2. */
const part = (change: Partial<HalfCubeDocument> = {}): HalfCubeDocument => projectToInsert({ ...withCurrentFormat(KIND_SAMPLES.box()), ...change });
const at = (name = "Teil", parent = "root", more: Partial<InsertOptions> = {}): InsertOptions => ({ name, parent, ...more });

type Done = Extract<InsertPlan, { ok: true }>;
function done(plan: InsertPlan): Done {
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  expect(documentProblems(plan.doc)).toEqual([]);
  return plan;
}
const refusal = (plan: InsertPlan) => (plan.ok ? null : plan.refusal);
const parameter = (id: string, name: string, expression: string, value = 1): Parameter => ({ id, name, value: { value, unit: "mm" }, expression });

describe("what comes in", () => {
  it("is one new component below the chosen one, with everything of the file in it and nothing of it outside", () => {
    const file = part({ components: [{ ...part().components[0]!, hidden: true }, { id: "h3", name: "Innen", color: 4, hidden: true, bodies: [] }, { id: "h4", name: "Tiefer", parent: "h3", bodies: [] }] });
    const base = done(planInsertProject(empty(), part(), at("Erstes")));
    const plan = done(planInsertProject(base.doc, file, at("Zweites", base.component)));
    const mark = markOf(Number(plan.component.slice(1)));
    expect(componentOf(plan.doc, plan.component)).toMatchObject({ name: "Zweites", parent: base.component });
    expect(componentOf(plan.doc, plan.component)).not.toHaveProperty("hidden");
    expect(componentOf(plan.doc, `h${mark}3`)).toMatchObject({ name: "Innen", parent: plan.component, color: 4, hidden: true });
    expect(componentOf(plan.doc, `h${mark}4`)).toMatchObject({ parent: `h${mark}3` });
    const added = plan.doc.components.filter((c) => !componentOf(base.doc, c.id)).map((c) => c.id);
    expect(added.sort()).toEqual(subtreeIds(plan.doc, plan.component).sort());
    // What was there is there unchanged.
    expect(plan.doc.components.slice(0, base.doc.components.length)).toEqual(base.doc.components);
    expect(plan.doc.timeline.slice(0, 3)).toEqual(base.doc.timeline);
    expect(plan.doc.timeline.slice(3).map((f) => [f.id, f.component])).toEqual(["f%1", "f%2", "f%10"].map((id) => [id.replace("%", mark), plan.component]));
    expect(plan.facts).toMatchObject({ components: 3, bodies: 2, steps: 3 });
  });

  it("goes where a new step goes: the end, or the rollback marker, in the middle of a group too", () => {
    const two = done(planInsertProject(empty(), part(), at())).doc;
    const [first, second, third] = two.timeline.map((f) => f.id) as [string, string, string];
    const grouped = { ...two, rollbackBefore: third, stepGroups: [{ id: "g900", name: "Gruppe", steps: [first, second, third] }] };
    const file = part({ stepGroups: [{ id: "g5", name: "Gruppe", steps: ["f1", "f2"] }] });
    const plan = done(planInsertProject(grouped, file, at("Neu")));
    expect(plan.doc.timeline.map((f) => f.id).indexOf(third)).toBe(5);
    expect(plan.doc.rollbackBefore).toBe(third);
    expect(plan.doc.stepGroups).toMatchObject([{ id: "g900", name: "Gruppe", steps: { length: 6 } }]);
    // Outside a group the groups of the file come along, under a free name.
    const end = done(planInsertProject({ ...grouped, rollbackBefore: undefined }, file, at("Neu")));
    expect(end.doc.stepGroups?.map((g) => [g.name, g.steps.length])).toEqual([["Gruppe", 3], ["Gruppe 2", 2]]);
  });

  it("is switched off from the file's own rollback marker on, so the part looks like the file", () => {
    const plan = done(planInsertProject(empty(), part({ rollbackBefore: "f10" }), at()));
    expect(plan.doc.timeline.map((f) => f.suppressed === true)).toEqual([false, false, true]);
    expect(plan.doc).not.toHaveProperty("rollbackBefore");
    expect(plan.facts.rolledBack).toBe(1);
  });

  it("leaves what belongs to the whole document as it is: settings, views, analyses, the origin", () => {
    const file = part({
      settings: { ...part().settings, lengthUnit: "in" },
      analyses: [{ id: "a5", name: "Zebra", visible: true, kind: "zebra", target: { kind: "bodies", bodies: ["b1"] } } as never],
    });
    const base = empty();
    const plan = done(planInsertProject(base, file, at()));
    expect(plan.doc.settings).toEqual(base.settings);
    for (const key of ["views", "analyses", "startView", "originHidden"]) expect(plan.doc).not.toHaveProperty(key);
    expect(plan.facts.analyses).toBe(1);
  });

  it("brings selection sets along, pointing at its own things", () => {
    const file = part({ selectionSets: [{ id: "w9", name: "Satz", members: [{ kind: "component", component: "root" }, { kind: "face", body: "b1", face: "f2:end" }] }] });
    const once = done(planInsertProject(empty(), file, at()));
    const plan = done(planInsertProject(once.doc, file, at("Neu")));
    const mark = markOf(Number(plan.component.slice(1)));
    expect(plan.doc.selectionSets?.[1]).toEqual({ id: `w${mark}9`, name: "Satz 2", members: [{ kind: "component", component: plan.component }, { kind: "face", body: `b${mark}1`, face: `f${mark}2:end` }] });
    const full = { ...once.doc, selectionSets: Array.from({ length: 100 }, (_, i) => ({ id: `w${900 + i}`, name: `S${i}`, members: [] })) };
    expect(done(planInsertProject(full, file, at("Voll"))).facts.setsLeftOut).toBe(true);
  });
});

describe("a file that has linked parts of its own", () => {
  const nested = (): HalfCubeDocument => {
    const { doc } = linkedDocument();
    return { ...doc, links: doc.links!.map((l) => ({ ...l, folder: "Teile" })) };
  };

  it("keeps them linked, without the folder, which was told from where the file is", () => {
    const plan = done(planInsertProject(hostDocument(), projectToInsert(nested()), at("Tisch")));
    const mark = markOf(Number(plan.component.slice(1)));
    const link = nested().links![0]!;
    const { folder: _folder, ...rest } = link;
    expect(plan.doc.links).toEqual([{ ...rest, component: `h${mark}${link.component.slice(1)}` }]);
    expect(plan.doc.format).toBe(9);
    // The part put in is one of the document, the one in it is not.
    expect(lockedPart(plan.doc, plan.component)).toBeNull();
    expect(lockedPart(plan.doc, `f${mark}bpz1`)).toMatchObject({ component: `h${mark}40`, name: "Bein" });
  });

  it("does not share a material or an appearance with a linked part, on either side", () => {
    const first = done(planInsertProject(hostDocument(), projectToInsert(nested()), at("Eins")));
    const second = done(planInsertProject(first.doc, projectToInsert(nested()), at("Zwei")));
    // The steel of the document is used by both, the oak of the linked part comes with each of them.
    expect(second.doc.materials!.filter((m) => m.name === "Stahl")).toHaveLength(1);
    expect(second.doc.materials!.filter((m) => m.name === "Eiche")).toHaveLength(2);
    expect(second.doc.appearances!.filter((a) => a.name === "Holz")).toHaveLength(2);
    const plain = done(planInsertProject(first.doc, partFile(), at("Drei")));
    expect(plain.doc.materials!.filter((m) => m.name === "Eiche")).toHaveLength(2);
  });
});

describe("ids and counters", () => {
  it("never meets an id of the document, one given back by an undo included", () => {
    const store = new DocumentStore(empty());
    const counters = () => ({ nextId: store.nextIdValue, nextParameter: store.nextParameterValue });
    const first = done(planInsertProject(store.getSnapshot(), part(), at("A", "root", counters())));
    store.commit(first.doc);
    store.undo();
    const second = done(planInsertProject(store.getSnapshot(), part(), at("A", "root", counters())));
    expect(second.component).not.toBe(first.component);
    const ids = new Set(first.doc.timeline.map((f) => f.id));
    expect(second.doc.timeline.some((f) => ids.has(f.id))).toBe(false);
  });

  it("raises the counter above every number of the part, so a new element of its sketch has a number of its own", () => {
    const store = new DocumentStore(empty());
    store.commit(done(planInsertProject(store.getSnapshot(), part(), at())).doc);
    expect(store.nextIdValue).toBeGreaterThan(10);
  });

  it("is not pushed out of proportion by a file with absurd numbers", () => {
    const doc = part();
    const odd = { ...doc, nextId: Number.MAX_SAFE_INTEGER, timeline: doc.timeline.map((f) => (f.id === "f10" ? ({ ...f, id: "f99999999999999" }) : f)), components: [{ ...doc.components[0]!, bodies: doc.components[0]!.bodies.map((b) => (b.createdBy === "f10" ? { ...b, createdBy: "f99999999999999" } : b)) }] };
    expect(done(planInsertProject(empty(), odd, at())).doc.nextId).toBeLessThan(1000);
  });

  it("looks for another mark when an id of the document has it already", () => {
    const base = empty();
    const taken = { ...base, components: [...base.components, { id: `h${markOf(base.nextId)}1`, name: "Fremd", bodies: [] }] };
    const plan = done(planInsertProject(taken, part(), at()));
    expect(plan.component).toBe(`h${base.nextId + 1}`);
  });

  it("goes into itself, again and again", () => {
    let doc = part();
    for (let i = 0; i < 4; i++) doc = done(planInsertProject(doc, projectToInsert(doc), at(`Runde ${i}`))).doc;
    expect(doc.timeline).toHaveLength(3 * 16);
    expect(new Set(doc.timeline.map((f) => f.id)).size).toBe(3 * 16);
    expect(new Set(doc.timeline.map((f) => f.name.toLowerCase())).size).toBe(3 * 16);
  });
});

describe("pictures on the surfaces of a part", () => {
  const picture = (n: number, side = 4096) => ({ checksum: n.toString(16).padStart(64, "0"), type: "png" as const, width: side, height: side, bytes: 100 });
  // Each on a face of its own: what nothing shows stays behind.
  const covered = (from: number, count: number, side?: number): HalfCubeDocument["appearances"] =>
    Array.from({ length: count }, (_, i) => ({ id: `y${500 + i}`, name: `Holz ${from + i}`, baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom", texture: { color: picture(from + i, side), tileWidth: 10, tileHeight: 10, rotation: 0 } }));
  const withPictures = (from: number, count: number, side?: number): HalfCubeDocument => {
    const file = part(), appearances = covered(from, count, side)!, [root, ...rest] = file.components, [body, ...bodies] = root!.bodies;
    const faceAppearances = appearances.map((a, i) => ({ face: `f2:side${i}`, appearance: a.id }));
    return projectToInsert(withCurrentFormat({ ...file, nextId: 900, appearances, components: [{ ...root!, bodies: [{ ...body!, faceAppearances }, ...bodies] }, ...rest] }));
  };

  it("come along into a document of an older version, which then has the version they need", () => {
    const base = withCurrentFormat(empty()), plan = done(planInsertProject(base, withPictures(1, 2), at()));
    expect([base.format < 11, plan.doc.format]).toEqual([true, 11]);
    expect(plan.doc.appearances!.map((a) => a.texture!.color)).toEqual([picture(1), picture(2)]);
    // The other way round: an old part in a document with pictures.
    expect(done(planInsertProject(plan.doc, part(), at("Alt"))).doc.format).toBe(11);
  });

  it("count together with those of the document, the same one once; beyond a limit nothing comes in", () => {
    const five = done(planInsertProject(empty(), withPictures(1, 5), at("Eins"))).doc;
    done(planInsertProject(five, withPictures(1, 5), at("Dieselben")));
    expect(refusal(planInsertProject(five, withPictures(6, 5), at("Andere")))).toMatchObject({ reason: "limit", limit: { what: "surfacePixels" } });
    const many = done(planInsertProject(empty(), withPictures(1, 200, 1), at("Viele"))).doc;
    expect(refusal(planInsertProject(many, withPictures(300, 57, 1), at("Mehr")))).toMatchObject({ reason: "limit", limit: { what: "surfacePictures", actual: 257 } });
  });
});

describe("names and formulas", () => {
  const file = (): HalfCubeDocument =>
    part({
      parameters: [parameter("q20", "Breite", "40 mm", 40), parameter("q21", "Breite_2", "7 mm", 7), parameter("q22", "Anzahl", "if(Breite > 30 mm; Breite_2; breite)", 7)],
      timeline: part().timeline.map((f) => (f.type === "box" ? { ...f, width: { value: 47, unit: "mm" as const, expression: "Breite + Anzahl" } } : f)),
    });

  it("gives a parameter whose name is taken a new one that is free in both, and every formula follows", () => {
    const base = { ...empty(), parameters: [parameter("q1", "BREITE", "1 mm")] };
    const plan = done(planInsertProject(base, file(), at()));
    expect(plan.doc.parameters.map((p) => [p.name, p.expression])).toEqual([
      ["BREITE", "1 mm"],
      ["Breite_3", "40 mm"],
      ["Breite_2", "7 mm"],
      ["Anzahl", "if(Breite_3 > 30 mm; Breite_2; Breite_3)"],
    ]);
    expect(plan.facts.renamed).toEqual([{ from: "Breite", to: "Breite_3" }]);
    const box = plan.doc.timeline.find((f) => f.type === "box");
    expect(box?.type === "box" && box.width).toEqual({ value: 47, unit: "mm", expression: "Breite_3 + Anzahl" });
  });

  it("moves the numbers of the dimensions behind those of the document, in the formulas too", () => {
    const tied = (): HalfCubeDocument => {
      const doc = projectToInsert(withCurrentFormat(KIND_SAMPLES.extrude()));
      return { ...doc, timeline: doc.timeline.map((f) => (f.type === "extrude" ? { ...f, distance: { ...f.distance, value: 60, expression: "d0" } } : f)) };
    };
    const numbers = (doc: HalfCubeDocument) => doc.timeline.flatMap((f) => (f.type === "sketch" ? f.sketch.constraints.flatMap((c) => ("number" in c ? [c.number] : [])) : []));
    const doc = tied();
    expect(numbers(doc)).toEqual([0, 1]);
    const settled = projectToInsert(doc);
    const plan = done(planInsertProject(settled, settled, at()));
    expect(numbers(plan.doc)).toEqual([0, 1, 2, 3]);
    expect(plan.doc.nextParameter).toBe(4);
    expect(plan.doc.timeline.flatMap((f) => (f.type === "extrude" ? [f.distance?.expression] : []))).toEqual(["d0", "d2"]);
  });

  it("gives steps free names, counting on where the name ends in a number", () => {
    const named = part({ timeline: part().timeline.map((f, i) => ({ ...f, name: ["Skizze1", "Platte", "Skizze2"][i]! })) });
    const plan = done(planInsertProject(named, named, at()));
    expect(plan.doc.timeline.slice(3).map((f) => f.name)).toEqual(["Skizze3", "Platte 2", "Skizze4"]);
  });

  it("keeps the meaning of numbers without a unit when the document has another length unit", () => {
    const inches = { ...file(), settings: { ...file().settings, lengthUnit: "in" } as HalfCubeDocument["settings"] };
    const bare = projectToInsert({
      ...inches,
      parameters: [parameter("q20", "Breite", "2", 50.8)],
      timeline: inches.timeline.map((f) => (f.type === "box" ? { ...f, width: { value: 76.2, unit: "mm" as const, expression: "Breite + 1" } } : f)),
    });
    const plan = done(planInsertProject(empty(), bare, at()));
    const box = plan.doc.timeline.find((f) => f.type === "box");
    expect(box?.type === "box" && box.width).toEqual({ value: 76.2, unit: "mm", expression: "Breite + 1 in" });
    expect(plan.doc.parameters[0]).toMatchObject({ value: { value: 50.8, unit: "mm" }, expression: "2 in" });
  });
});

describe("materials and appearances", () => {
  const steel = { id: "y5", name: "Stahl", baseColor: "#808080", metalness: 1, roughness: 0.4, source: "custom" as const };
  const metal = { id: "x6", name: "S235", density: 7.85, appearance: "y5", source: "custom" as const };
  const look = (): HalfCubeDocument => {
    const doc = part({ appearances: [steel, { ...steel, id: "y7", name: "Unbenutzt" }], materials: [metal] });
    return { ...doc, components: doc.components.map((c): Component => ({ ...c, bodies: c.bodies.map((b, i) => (i === 0 ? { ...b, material: "x6", faceAppearances: [{ face: "f2:end", appearance: "y5" }] } : b)) })) };
  };

  it("brings those the part uses, and uses an equal one of the document again", () => {
    const once = done(planInsertProject(empty(), look(), at()));
    expect(once.doc.appearances?.map((a) => a.name)).toEqual(["Stahl"]);
    const id = once.doc.appearances![0]!.id;
    expect(once.doc.materials).toMatchObject([{ name: "S235", appearance: id }]);
    const twice = done(planInsertProject(once.doc, look(), at("Neu")));
    expect(twice.doc.appearances).toEqual(once.doc.appearances);
    expect(twice.doc.materials).toEqual(once.doc.materials);
    const body = twice.doc.components.at(-1)!.bodies[0]!;
    expect(body).toMatchObject({ material: once.doc.materials![0]!.id, faceAppearances: [{ face: `f${markOf(Number(twice.component.slice(1)))}2:end`, appearance: id }] });
  });

  it("adds one that only has the same name, and a material whose appearance is another one", () => {
    const once = done(planInsertProject(empty(), look(), at())).doc;
    const other = { ...look(), appearances: [{ ...steel, roughness: 0.9 }] };
    const plan = done(planInsertProject(once, other, at("Neu")));
    expect([plan.doc.appearances?.length, plan.doc.materials?.length]).toEqual([2, 2]);
  });

  it("is refused when the lists would be too long", () => {
    const many = { ...empty(), appearances: Array.from({ length: MAX_MATERIAL_ENTRIES }, (_, i) => ({ ...steel, id: `y${100 + i}`, name: `A${i}` })) };
    expect(refusal(planInsertProject(many, look(), at()))).toEqual({ reason: "appearances", actual: MAX_MATERIAL_ENTRIES + 1, allowed: MAX_MATERIAL_ENTRIES });
  });
});

describe("what is refused, with nothing changed", () => {
  const chain = (levels: number): Component[] => Array.from({ length: levels }, (_, i): Component => ({ id: `h${i + 100}`, name: `E${i}`, bodies: [], ...(i > 0 ? { parent: `h${i + 99}` } : {}) }));

  it("a parent that is gone, a name that is taken or empty", () => {
    const base = done(planInsertProject(empty(), part(), at())).doc;
    expect(refusal(planInsertProject(base, part(), at("Neu", "h77")))).toEqual({ reason: "not_found", id: "h77" });
    expect(refusal(planInsertProject(base, part(), at("teil")))).toMatchObject({ reason: "name", error: "duplicate" });
    expect(refusal(planInsertProject(base, part(), at("  ")))).toMatchObject({ reason: "name", error: "empty" });
  });

  it("components that would lie too deep", () => {
    const file = part({ components: [...part().components, ...chain(MAX_COMPONENT_DEPTH - 1)] });
    done(planInsertProject(empty(), file, at()));
    const base = done(planInsertProject(empty(), part(), at()));
    expect(refusal(planInsertProject(base.doc, file, at("Neu", base.component)))).toEqual({ reason: "depth", actual: MAX_COMPONENT_DEPTH + 1, allowed: MAX_COMPONENT_DEPTH });
  });

  it("more lamps or light groups than a document can have, each by its own name with both numbers", () => {
    const lamp = (i: number): Lamp => ({ id: `z${1000 + i}`, name: `L${i}`, in: "root", kind: "bulb", color: "#ffffff", strength: 5, size: 1, seat: { path: [], body: "b1", face: "f2:side0", at: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, middle: { x: 0, y: 0, z: 0 } } });
    const lit = (lamps: number, groups: number) => withCurrentFormat(part({ lamps: Array.from({ length: lamps }, (_, i) => lamp(i)), lightGroups: Array.from({ length: groups }, (_, i) => ({ id: `z${3000 + i}`, name: `G${i}`, members: [] })) }));
    const base = done(planInsertProject(empty(), lit(MAX_LAMPS - 1, MAX_LIGHT_GROUPS - 1), at())).doc;
    done(planInsertProject(base, lit(1, 1), at("Passt")));
    expect(refusal(planInsertProject(base, lit(2, 1), at("Neu")))).toEqual({ reason: "lamps", actual: MAX_LAMPS + 1, allowed: MAX_LAMPS });
    expect(refusal(planInsertProject(base, lit(1, 2), at("Neu")))).toEqual({ reason: "lightGroups", actual: MAX_LIGHT_GROUPS + 1, allowed: MAX_LIGHT_GROUPS });
  });

  it("a document that would not fit into a project file: its text, the number of its files, their size", () => {
    const wordy = part({ parameters: Array.from({ length: 2600 }, (_, i) => ({ ...parameter(`q${100 + i}`, `P${i}`, "1 mm"), comment: "x".repeat(400) })) });
    const limit = (plan: InsertPlan) => (plan.ok || plan.refusal.reason !== "limit" ? null : plan.refusal.limit);
    let doc = empty();
    let plan = planInsertProject(doc, wordy, at("0"));
    for (let i = 1; plan.ok && i < 20; i++) plan = planInsertProject((doc = plan.doc), wordy, at(String(i)));
    expect(limit(plan)).toMatchObject({ what: "historyBytes", allowed: MAX_HISTORY_BYTES });
    const mesh = withCurrentFormat(KIND_SAMPLES.meshImport());
    expect(limit(planInsertProject(empty(), mesh, at("Netz", "root", { fileBytes: () => MAX_DOCUMENT_MESH_BYTES + 1 })))).toEqual({ what: "meshBytes", actual: MAX_DOCUMENT_MESH_BYTES + 1, allowed: MAX_DOCUMENT_MESH_BYTES });
    const step = mesh.timeline.at(-1)!;
    const body = mesh.components[0]!.bodies.at(-1)!;
    const many = Array.from({ length: MAX_PROJECT_ENTRIES }, (_, i) => i);
    const files = {
      ...mesh,
      timeline: many.map((i) => ({ ...step, id: `f${i + 1}`, name: `N${i}`, body: `b${i + 5000}`, checksum: i.toString(16).padStart(64, "0") }) as Feature),
      components: [{ ...mesh.components[0]!, bodies: many.map((i) => ({ ...body, id: `b${i + 5000}`, createdBy: `f${i + 1}` })) }],
    };
    expect(limit(planInsertProject(empty(), files, at()))).toMatchObject({ what: "entries", allowed: MAX_PROJECT_ENTRIES });
  });

  it("a formula that would grow too long with the new name", () => {
    const long = `Breite${" + Breite".repeat(110)}`;
    const file = part({ parameters: [parameter("q20", "Breite", "1 mm"), parameter("q21", "Summe", long, 111)] });
    const plan = planInsertProject({ ...empty(), parameters: [parameter("q1", "Breite", "1 mm")] }, file, at());
    expect(refusal(plan)).toMatchObject({ reason: "invalid" });
  });

  it("never changes the documents it is given", () => {
    const [base, file] = [done(planInsertProject(empty(), part(), at())).doc, part({ rollbackBefore: "f2" })];
    const before = JSON.stringify([base, file]);
    planInsertProject(base, file, at("Neu"));
    expect(JSON.stringify([base, file])).toBe(before);
  });
});
