// Joints in the document (document/joints.ts, joint-rules.ts): the rules of the document check on the list the engine's test reads too, the format number,
// a round trip through the stored text and the project file, and what becomes of joints when spaces are given and taken, places go, components are taken
// apart, a project is inserted or a part is copied.
import { describe, expect, it } from "vitest";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { jointFaults, jointsOf, settleJoints, withJoints } from "../../../app/src/document/joints.ts";
import { giveOwnSpace, removeOccurrence, takeOwnSpace, type OccurrenceChange } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT, DOCUMENT_FORMAT_JOINTS, DOCUMENT_FORMAT_OCCURRENCES, DOCUMENT_FORMAT_PLAIN, MAX_DOCUMENT_JOINTS } from "../../../app/src/engine/generated/protocol.ts";
import { planInsertProject } from "../../../app/src/files/insert-project.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { planDeleteComponent, planDissolve } from "../../../app/src/model/component-edit.ts";
import { copyIndependent } from "../../../app/src/model/occurrence-edit.ts";
import { JOINT_CASES, jointBase, jointDocument } from "../../fixtures/engine/joint-cases.ts";

function done(change: OccurrenceChange): HalfCubeDocument {
  if (!change.ok) throw new Error(JSON.stringify(change.refusal));
  expect(documentProblems(change.doc)).toEqual([]);
  return change.doc;
}
const joint = (doc: HalfCubeDocument, id: string): Joint | undefined => jointsOf(doc).find((j) => j.id === id);
const hinge = (id: string, inComponent: string, a: string[], b: string[]): Joint => ({
  id,
  name: id,
  in: inComponent,
  kind: "revolute",
  a: { path: a, ref: { kind: "originAxis", axis: "z" } },
  b: { path: b, ref: { kind: "originAxis", axis: "z" } },
  moves: "b",
  values: [0],
});

describe("the rules of the document check", () => {
  it.each(JOINT_CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const start = performance.now();
    const problems = documentProblems(jointDocument(c));
    expect(problems.length === 0).toBe(c.expected === null);
    expect(problems.join("\n")).toContain(c.expected ?? "");
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it("refuse numbers that are none and fields nobody knows", () => {
    const changes: Record<string, unknown>[] = [{ values: [Number.NaN] }, { values: [Number.POSITIVE_INFINITY] }, { flip: false }, { moves: "c" }, { kind: "hinge" }, { limits: [] }, { a: { path: [], ref: { kind: "originPoint" }, extra: 1 } }, { name: 3 }];
    const accepted = changes.filter((change) => {
      const doc = jointBase();
      doc.joints![0] = { ...doc.joints![0]!, ...change };
      return documentProblems(doc).length === 0;
    });
    expect(accepted).toEqual([]);
  });

  it("the shared list covers every kind and holds the limit of the count", () => {
    expect(new Set(jointBase().joints!.map((j) => j.kind))).toEqual(new Set(["revolute", "slider", "rigid", "ball", "planar", "cylindrical", "pinSlot"]));
    expect(MAX_DOCUMENT_JOINTS).toBe(10000);
    expect(JOINT_CASES.length).toBeGreaterThanOrEqual(30);
  });
});

describe("the format number", () => {
  it("is the smallest that holds what the document has: 6 with joints, 5 with occurrences only, 4 without", () => {
    const base = jointBase();
    expect(withCurrentFormat(base).format).toBe(DOCUMENT_FORMAT_JOINTS);
    expect(DOCUMENT_FORMAT_JOINTS).toBe(6);
    const { joints: _joints, ...noJoints } = base;
    expect(withCurrentFormat({ ...noJoints, format: DOCUMENT_FORMAT }).format).toBe(DOCUMENT_FORMAT_OCCURRENCES);
    const empty = withCurrentFormat({ ...base, joints: [] });
    expect(empty).not.toHaveProperty("joints");
    expect(empty.format).toBe(DOCUMENT_FORMAT_OCCURRENCES);
    expect(withJoints(withCurrentFormat({ ...noJoints, format: DOCUMENT_FORMAT_OCCURRENCES }), base.joints!).format).toBe(DOCUMENT_FORMAT_JOINTS);
    expect(DOCUMENT_FORMAT_PLAIN).toBe(4);
  });

  it("refuses joints in a document of format 5 and a list without them in format 6 is fine", () => {
    expect(documentProblems({ ...jointBase(), format: 5 }).join("\n")).toContain("document.joints belongs to the format version 6, but the document has the version 5.");
    const { joints: _joints, ...rest } = jointBase();
    expect(documentProblems(rest)).toEqual([]);
  });
});

describe("a round trip", () => {
  it("keeps every joint through the stored text, unchanged", () => {
    const doc = withCurrentFormat(jointBase());
    const back = JSON.parse(serializeDocument(doc)) as HalfCubeDocument;
    expect(documentProblems(back)).toEqual([]);
    expect(back).toEqual(doc);
    expect(jointsOf(back)).toHaveLength(7);
  });

  it("writes a project file of format 6 for a document with joints and of format 5 without", async () => {
    const manifestOf = async (doc: HalfCubeDocument) => {
      const bytes = await packPlain(doc, "v0.0.0");
      const text = new TextDecoder().decode(bytes!);
      return JSON.parse(text.slice(text.indexOf("{"), text.indexOf("}\n") + 1)) as { formatVersion: number };
    };
    expect((await manifestOf(jointBase())).formatVersion).toBe(6);
    expect((await manifestOf({ ...jointBase(), joints: [] })).formatVersion).toBe(5);
  });
});

describe("joints that join nothing any more", () => {
  it("go with the place they stood on; the others stay as they are", () => {
    const doc = done(removeOccurrence(jointBase(), "i4"));
    // j13, j14 and j15 stood on i4.
    expect(jointsOf(doc).map((j) => j.id)).toEqual(["j10", "j11", "j12", "j16"]);
    expect(joint(doc, "j10")).toEqual(joint(jointBase(), "j10"));
  });

  it("go when both sides end up on one part, and every store commit drops them", () => {
    const base = jointBase();
    const broken = { ...base, joints: [...base.joints!, hinge("j40", "root", ["i9"], ["i1"])] };
    expect(jointFaults(broken).size).toBe(1);
    expect(jointsOf(settleJoints(broken)).map((j) => j.id)).not.toContain("j40");
    const store = new DocumentStore(base);
    store.commit({ ...store.getSnapshot(), occurrences: base.occurrences!.filter((o) => o.id !== "i1") });
    expect(jointsOf(store.getSnapshot()).map((j) => j.id)).toEqual(["j11", "j14", "j16"]);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    store.undo();
    expect(jointsOf(store.getSnapshot())).toHaveLength(7);
  });
});

describe("a space given and taken", () => {
  const face = (body: string, step: string) => ({ kind: "bodyFace" as const, face: { body, face: `${step}:end` } });
  /**
   * A cabinet h7 without a space of its own in the root, with a door h5 (body b6) and a handle h6 (body b7) placed in it; j20 hinges the door to the handle in
   * the cabinet's folder, j22 joins the root's own body b5 to the door.
   */
  const spaced = (): HalfCubeDocument => {
    const base = jointBase();
    const box = (id: string, component: string, body: string) => ({ ...base.timeline.find((f) => f.id === "f5")!, id, name: id, component, body });
    return withCurrentFormat({
      ...base,
      components: [
        ...base.components,
        { id: "h5", name: "Tür", bodies: [{ id: "b6", name: "Tür", createdBy: "f6", visible: true }] },
        { id: "h6", name: "Griff", bodies: [{ id: "b7", name: "Griff", createdBy: "f7", visible: true }] },
        { id: "h7", name: "Schrank", bodies: [] },
      ],
      timeline: [...base.timeline, box("f6", "h5", "b6"), box("f7", "h6", "b7")] as HalfCubeDocument["timeline"],
      occurrences: [...base.occurrences!, { id: "i60", component: "h5", in: "h7" }, { id: "i62", component: "h6", in: "h7" }],
      joints: [
        { ...hinge("j20", "h7", [], []), a: { path: ["i60"], ref: face("b6", "f6") }, b: { path: ["i62"], ref: face("b7", "f7") } },
        { ...hinge("j22", "root", [], []), a: { path: [], ref: face("b5", "f5") }, b: { path: ["i60"], ref: face("b6", "f6") } },
      ],
    });
  };

  it("the base of these tests is a valid document, and two sides on the geometry of one space are refused", () => {
    expect(documentProblems(spaced())).toEqual([]);
    const same = { ...spaced(), joints: [{ ...hinge("j23", "root", [], []), a: { path: [], ref: face("b5", "f5") }, b: { path: [], ref: face("b4", "f4") } }] };
    expect(documentProblems(same).join("\n")).toContain("has both sides on the geometry of its space; a joint joins two different parts.");
  });

  it("puts the new occurrence into every way that enters it, moves a joint that lies all inside into it, and taking it back gives the same joints", () => {
    const before = spaced();
    const given = done(giveOwnSpace(before, "h7", "i70"));
    // j20 joins two parts that are now both inside the cabinet's own space: it lies there, with the same paths as before.
    expect(joint(given, "j20")).toMatchObject({ in: "h7", a: { path: ["i60"] }, b: { path: ["i62"] } });
    // j22 joins the root's own body to the door: the door's side now goes through the new place of the cabinet.
    expect(joint(given, "j22")).toMatchObject({ in: "root", a: { path: [] }, b: { path: ["i70", "i60"] } });
    const back = done(takeOwnSpace(given, "h7"));
    expect(jointsOf(back)).toEqual(jointsOf(before));
  });

  it("dissolving a component moves its joints to the component it lay in; deleting it takes along the joints of what was in it", () => {
    const before = spaced();
    const dissolved = planDissolve(before, "h7");
    if (!dissolved.ok) throw new Error(JSON.stringify(dissolved.refusal));
    expect(documentProblems(dissolved.doc)).toEqual([]);
    expect(joint(dissolved.doc, "j20")?.in).toBe("root");
    const deleted = planDeleteComponent(before, "h7");
    if (!deleted.ok) throw new Error(JSON.stringify(deleted.refusal));
    expect(documentProblems(deleted.doc)).toEqual([]);
    expect(jointsOf(deleted.doc).map((j) => j.id)).not.toContain("j20");
    expect(jointsOf(deleted.doc).map((j) => j.id)).not.toContain("j22");
    const h4 = planDeleteComponent(jointBase(), "h4");
    if (!h4.ok) throw new Error(JSON.stringify(h4.refusal));
    expect(joint(h4.doc, "j13")).toBeUndefined();
  });
});

describe("joints in what is inserted or copied", () => {
  it("an inserted project brings its joints along, renumbered, in the new component", () => {
    const file = jointBase();
    const into = withCurrentFormat({ ...jointBase(), occurrences: [], joints: [], components: [{ id: "root", name: "Teil", bodies: [] }], timeline: [] });
    const plan = planInsertProject(into, file, { name: "Schrank", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    expect(documentProblems(plan.doc)).toEqual([]);
    const joints = jointsOf(plan.doc);
    expect(joints).toHaveLength(7);
    expect(joints.find((j) => j.name === "Scharnier")).toMatchObject({ in: plan.component, kind: "revolute", values: [30] });
    expect(plan.doc.format).toBe(DOCUMENT_FORMAT_JOINTS);
  });

  it("a copy of a part keeps the joints inside it and leaves the ones to anything outside with the original", () => {
    const base = jointBase();
    // h3 holds i2 (h1 in h3); a joint in h3 from h3's origin to i2 is inside, j11 is that one.
    const store = new DocumentStore(base);
    const copied = copyIndependent(store, { component: "h3", in: "root", name: "Kopie" });
    if (!copied.ok) throw new Error(JSON.stringify(copied.refusal));
    const doc = store.getSnapshot();
    expect(documentProblems(doc)).toEqual([]);
    const inCopy = jointsOf(doc).filter((j) => j.in === copied.component);
    expect(inCopy).toHaveLength(1);
    expect(inCopy[0]).toMatchObject({ kind: "slider", name: "Schiene", offset: 2, angle: 90 });
    expect(inCopy[0]!.id).not.toBe("j11");
    expect(inCopy[0]!.b.path).toHaveLength(1);
    expect(inCopy[0]!.b.path[0]).not.toBe("i2");
    // The original joints are all still there.
    for (const j of base.joints!) expect(joint(doc, j.id)).toEqual(j);
  });
});
