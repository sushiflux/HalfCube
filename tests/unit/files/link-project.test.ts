// The plans of a part from a file (files/link-project.ts) as pure functions: what a linked part is made of, that the same thing of the file keeps its number through a
// newer state, what stays of what the user set here, that another project never takes over a target by chance, and why a file is refused.
import { describe, expect, it } from "vitest";
import { pruneAnalyses } from "../../../app/src/document/analysis-targets.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { directLinks, linkOf, linksOf, MAX_DOCUMENT_LINKS, partMark, withLinks } from "../../../app/src/document/links.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Feature, FileLink, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { planDetach, planLink, planTakeOver } from "../../../app/src/files/link-project.ts";
import type { LinkPlan, SourceFile, TakeOverPlan } from "../../../app/src/files/link-types.ts";
import { hostDocument, linkInto, linkedDocument, partFile, partFileWithOriginJoint } from "../../fixtures/links/linked-document.ts";
import { partContent } from "../../fixtures/links/part-content.ts";
import { newer, planOptions, sourceOf, withoutStep, withStep } from "../../fixtures/links/source.ts";

type Ready = Extract<TakeOverPlan, { ok: true; doc: HalfCubeDocument }>;

const link = (doc: HalfCubeDocument, source: SourceFile, name = "Bein"): Extract<LinkPlan, { ok: true }> => {
  const plan = planLink(doc, source, { ...planOptions(new DocumentStore(doc)), name, parent: "root" });
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  return plan;
};
const take = (doc: HalfCubeDocument, component: string, source: SourceFile): TakeOverPlan => planTakeOver(doc, component, source, planOptions(new DocumentStore(doc)));
const taken = (doc: HalfCubeDocument, component: string, source: SourceFile): Ready => {
  const plan = take(doc, component, source);
  if (!plan.ok || plan.state === "same") throw new Error(JSON.stringify(plan));
  expect(documentProblems(plan.doc)).toEqual([]);
  // The store takes it with the permit and changes nothing of it any more.
  const store = new DocumentStore(doc);
  store.commit(plan.doc, plan.permit);
  const { nextId: _a, ...held } = store.getSnapshot();
  const { nextId: _b, ...planned } = plan.doc;
  expect(held).toEqual(planned);
  return plan;
};
const refusal = (plan: { ok: true } | { ok: false; refusal: unknown }): unknown => (plan.ok ? null : plan.refusal);
const mark = (component: string) => (inFile: string): string => `${inFile[0]}${partMark(component)!}${inFile.slice(1)}`;
const step = <T extends Feature>(doc: HalfCubeDocument, id: string): T => doc.timeline.find((f) => f.id === id) as T;

const file = partFile();
const host = hostDocument();

describe("linking a file", () => {
  const plan = link(host, sourceOf(file));
  const id = mark(plan.component);

  it("gives a component with a place of its own and a link to the file", () => {
    expect(documentProblems(plan.doc)).toEqual([]);
    expect(linkOf(plan.doc, plan.component)).toEqual({ component: plan.component, document: "doc-bein", digest: sourceOf(file).digest, file: "Bein.hcube", counter: file.nextId });
    expect(plan.doc.occurrences!.filter((o) => o.component === plan.component)).toEqual([{ id: plan.occurrence, component: plan.component, in: "root" }]);
    expect(plan.notes).toEqual({ alreadyHere: [], otherState: null });
  });

  it("the joints of the file stay in the part as they are, also one on the origin and one whose reference is missing", () => {
    const loose = partFileWithOriginJoint();
    expect(documentProblems(loose)).toEqual([]);
    const s = sourceOf(loose);
    for (const parent of ["root", "h6"]) {
      const plan = planLink(host, s, { ...planOptions(new DocumentStore(host)), name: "Bein", parent });
      if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
      const id = mark(plan.component);
      expect(documentProblems(plan.doc)).toEqual([]);
      const inner = { path: [id("i5")], ref: { kind: "bodyFace", face: { body: id("b2"), face: `${id("f12")}:top` } } };
      expect(plan.doc.joints).toMatchObject([
        { id: id("j21"), in: plan.component, a: { path: [], ref: { kind: "originPlane", plane: "xz" } }, b: inner },
        { id: id("j22"), in: plan.component, a: { path: [], ref: { kind: "bodyFace", face: { body: id("b77") } } }, b: inner },
      ]);
      // A newer state brings them the same way, and letting go leaves them.
      const next = taken(plan.doc, plan.component, sourceOf(newer(loose)));
      expect(next.doc.joints).toEqual(plan.doc.joints);
      const alone = planDetach(plan.doc, plan.component);
      expect(alone.ok && [alone.doc.joints, documentProblems(alone.doc)]).toEqual([plan.doc.joints, []]);
    }
  });

  it("is what the store holds after the commit", () => {
    const store = new DocumentStore(host);
    store.commit(plan.doc);
    expect({ ...store.getSnapshot(), nextId: 0 }).toEqual({ ...plan.doc, nextId: 0 });
  });

  it("leaves the selection sets in the file", () => {
    expect(plan.doc.selectionSets).toBeUndefined();
    expect(plan.facts.setsLeftOut).toBe(false);
  });

  it("never shares a material or an appearance with an equal one of the document, which a copy does", () => {
    const equal: HalfCubeDocument = { ...host, materials: [...host.materials!, { ...file.materials![0]!, id: "x20", appearance: "y20" }], appearances: [...host.appearances!, { ...file.appearances![0]!, id: "y20" }] };
    const linked = link(equal, sourceOf(file));
    expect(linked.doc.materials!.map((m) => m.id)).toEqual(["x7", "x20", mark(linked.component)("x9")]);
    const copy = planInsertProject(equal, file, { name: "Kopie", parent: "root" });
    expect(copy.ok && copy.doc.materials!.map((m) => m.id)).toEqual(["x7", "x20"]);
  });

  it("writes every length with its unit, also when the units are the same now", () => {
    const bare = projectToInsert({ ...file, parameters: file.parameters.map((p) => (p.id === "q7" ? { ...p, expression: "60" } : p)) });
    expect(link(host, sourceOf(bare)).doc.parameters.find((p) => p.name === "Breite")!.expression).toBe("60 mm");
  });

  it("notes the parts of the same project, and whether they have another state", () => {
    const again = (source: SourceFile) => link(plan.doc, source, "Bein 2").notes;
    expect(again(sourceOf(file))).toEqual({ alreadyHere: [{ component: plan.component, name: "Bein" }], otherState: null });
    expect(again(sourceOf(newer(file))).otherState).toBe("older");
    expect(again(sourceOf({ ...file, nextId: file.nextId - 1 })).otherState).toBe("newer");
  });

  it("names the steps and the parameters of the part so that nothing meets a name of the document", () => {
    const twice = link(plan.doc, sourceOf(file), "Bein 2");
    const names = twice.doc.parameters.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(id("f2")).not.toBe(mark(twice.component)("f2"));
  });
});

describe("a file that cannot be linked", () => {
  const no = (doc: HalfCubeDocument, source: SourceFile) => refusal(planLink(doc, source, { ...planOptions(new DocumentStore(doc)), name: "Bein", parent: "root" }));

  it("is this project itself", () => {
    expect(no(host, sourceOf({ ...file, documentId: host.documentId }))).toEqual({ reason: "itself" });
    expect(no(host, sourceOf({ ...file, documentId: host.documentId }, "Kopie von Tisch.hcube"))).toEqual({ reason: "itself" });
  });

  it("holds this project, directly or in another file", () => {
    const direct = link({ ...file, documentId: "doc-a" }, sourceOf({ ...host, documentId: "doc-tisch" }, "Tisch.hcube"), "Tisch").doc;
    expect(no(host, sourceOf(direct, "A.hcube"))).toEqual({ reason: "circle", through: [] });
    const around = link({ ...file, documentId: "doc-b" }, sourceOf(direct, "A.hcube"), "A").doc;
    expect(no(host, sourceOf(around, "B.hcube"))).toEqual({ reason: "circle", through: ["A.hcube"] });
    const outermost = link({ ...file, documentId: "doc-c" }, sourceOf(around, "B.hcube"), "B").doc;
    expect(no(host, sourceOf(outermost, "C.hcube"))).toEqual({ reason: "circle", through: ["B.hcube", "A.hcube"] });
    // The same when such a file is to be the newer state of a part that was fine.
    const L = linkInto(host, { ...file, documentId: "doc-b" });
    expect(refusal(take(L.doc, L.component, sourceOf(around, "B.hcube")))).toEqual({ reason: "circle", through: ["A.hcube"] });
  });

  it("has a name a link cannot hold", () => {
    expect(no(host, sourceOf(file, "a\u202eb.hcube"))).toEqual({ reason: "unsafe_name", file: "a\u202eb.hcube" });
    const L = linkInto(host, file);
    expect(refusal(take(L.doc, L.component, sourceOf(newer(file), "nul.hcube")))).toEqual({ reason: "unsafe_name", file: "nul.hcube" });
  });

  it("brings more linked parts than a document may have", () => {
    const many = withLinks(host, Array.from({ length: MAX_DOCUMENT_LINKS }, (_, i): FileLink => ({ component: `h${i + 100}`, document: "x", digest: "0".repeat(64), file: "x.hcube", counter: 1 })));
    const plan = planLink(many, sourceOf(file), { ...planOptions(new DocumentStore(host)), name: "Bein", parent: "root" });
    expect(refusal(plan)).toEqual({ reason: "too_many_links", actual: MAX_DOCUMENT_LINKS + 1, allowed: MAX_DOCUMENT_LINKS });
  });

  it("goes nowhere without a component to lie in, with a taken name or too deep", () => {
    const options = planOptions(new DocumentStore(host));
    expect(refusal(planLink(host, sourceOf(file), { ...options, name: "Bein", parent: "h99" }))).toEqual({ reason: "not_found", id: "h99" });
    expect(refusal(planLink(host, sourceOf(file), { ...options, name: "Platte", parent: "root" }))).toMatchObject({ reason: "name", error: "duplicate" });
  });

  it("makes the document larger than a project file may be, now or as a newer state", () => {
    const huge = projectToInsert({ ...file, parameters: [...file.parameters, ...Array.from({ length: 26_000 }, (_, i) => ({ ...file.parameters[2]!, id: `q${50 + i}`, name: `Text${i}`, comment: "x".repeat(480) }))], nextId: 40_000 });
    expect(no(host, sourceOf(huge))).toMatchObject({ reason: "limit", limit: { what: "historyBytes", allowed: 12 * 1024 * 1024 } });
    const L = linkInto(host, file);
    expect(refusal(take(L.doc, L.component, sourceOf(huge)))).toMatchObject({ reason: "limit", limit: { what: "historyBytes" } });
  });
});

describe("taking over a newer state", () => {
  const L = linkedDocument();
  const changed = newer(file, (d) => projectToInsert({ ...d, parameters: d.parameters.map((p) => (p.id === "q7" ? { ...p, value: { ...p.value, value: 80 }, expression: "80 mm" } : p)) }));

  it("keeps the component, every number and everything outside", () => {
    const plan = taken(L.doc, L.part, sourceOf(changed));
    expect(plan).toMatchObject({ state: "newer", component: L.part });
    const ids = (doc: HalfCubeDocument): string[] => [...doc.timeline, ...doc.components, ...doc.components.flatMap((c) => c.bodies), ...doc.occurrences!, ...doc.joints!, ...doc.parameters, ...doc.materials!, ...doc.stepGroups!].map((x) => x.id);
    expect(ids(plan.doc)).toEqual(ids(L.doc));
    expect(plan.doc.joints!.find((j) => j.id === "j900")).toEqual(L.doc.joints!.find((j) => j.id === "j900"));
    expect(plan.doc.animations).toEqual(L.doc.animations);
    expect(plan.doc.parameters.find((p) => p.id === L.id("q7"))).toMatchObject({ name: "Breite", value: { value: 80 } });
    expect(step<Extract<Feature, { type: "extrude" }>>(plan.doc, L.id("f2")).distance.value).toBe(40);
    expect(linkOf(plan.doc, L.part)).toMatchObject({ digest: sourceOf(changed).digest, counter: changed.nextId, file: "Bein.hcube" });
    expect(partContent(plan.doc, L.part)).not.toBe(partContent(L.doc, L.part));
  });

  it("keeps what was set here on things that are still there: eyes, transparency, offsets, name, colour, places", () => {
    const own: HalfCubeDocument = {
      ...L.doc,
      timeline: L.doc.timeline.map((f) => (f.id === L.id("f11") ? { ...f, visible: false } : f) as Feature),
      components: L.doc.components.map((c) => ({ ...c, ...(c.id === L.part ? { name: "Tischbein", color: 3 } : {}), ...(c.id === L.id("h3") ? { hidden: true as const } : {}), bodies: c.bodies.map((b) => (b.id === L.id("b1") ? { ...b, visible: false, transparency: 40, explode: { x: 0, y: 0, z: 9 } } : b)) })),
      occurrences: L.doc.occurrences!.map((o) => (o.id === L.id("i5") ? { ...o, hidden: true as const, explode: { x: 5, y: 0, z: 0 } } : o.id === L.places[1] ? { ...o, name: "Hinten", fixed: true as const } : o)),
      joints: L.doc.joints!.map((j) => (j.id === L.id("j6") ? { ...j, hidden: true as const } : j)),
    };
    const start = withCurrentFormat(own);
    expect(documentProblems(start)).toEqual([]);
    const { doc } = taken(start, L.part, sourceOf(changed));
    expect(doc.components.find((c) => c.id === L.part)).toMatchObject({ name: "Tischbein", color: 3 });
    expect(doc.components.find((c) => c.id === L.id("h3"))!.hidden).toBe(true);
    expect(doc.components.find((c) => c.id === L.part)!.bodies[0]).toMatchObject({ visible: false, transparency: 40, explode: { x: 0, y: 0, z: 9 } });
    expect(step(doc, L.id("f11"))).toMatchObject({ visible: false });
    expect(doc.occurrences).toEqual(start.occurrences);
    expect(doc.joints!.find((j) => j.id === L.id("j6"))!.hidden).toBe(true);
  });

  it("keeps the names and dimension numbers it was given here, also when the names of the document changed since", () => {
    // A document that has the names of the file already, so the part gets others.
    const busy = projectToInsert({ ...host, parameters: [...host.parameters, { ...host.parameters[0]!, id: "q6", name: "Breite" }] });
    const start = linkInto(busy, file);
    const id = mark(start.component);
    const name = (doc: HalfCubeDocument, p: string) => doc.parameters.find((x) => x.id === id(p))!.name;
    expect(name(start.doc, "q7")).toBe("Breite_2");
    const numbers = (doc: HalfCubeDocument) => step<SketchFeature>(doc, id("f1")).sketch.constraints.flatMap((c) => ("number" in c ? [c.number] : []));
    const free = projectToInsert({ ...start.doc, parameters: start.doc.parameters.filter((p) => p.id !== "q6") });
    const plan = taken(free, start.component, sourceOf(changed));
    expect(name(plan.doc, "q7")).toBe("Breite_2");
    expect(numbers(plan.doc)).toEqual(numbers(start.doc));
    expect(plan.doc.timeline.map((f) => f.name)).toEqual(start.doc.timeline.map((f) => f.name));
    // Renamed in the file: the new name counts.
    const renamed = newer(file, (d) => projectToInsert({ ...d, parameters: d.parameters.map((p) => ({ ...p, name: p.name === "Rest" ? "Uebrig" : p.name })) }));
    expect(name(taken(free, start.component, sourceOf(renamed)).doc, "q9")).toBe("Uebrig");
  });

  it("puts everything where it stood in the lists and in the time line", () => {
    const end = { ...L.doc.timeline[0]!, id: "f950", name: "Danach", body: "b950" } as Feature;
    const more: HalfCubeDocument = {
      ...L.doc,
      timeline: [...L.doc.timeline, end],
      components: [...L.doc.components.map((c) => (c.id === "h1" ? { ...c, bodies: [...c.bodies, { id: "b950", name: "Danach", createdBy: "f950", visible: true }] } : c)), { id: "h951", name: "Spaet", bodies: [] }],
      parameters: [...L.doc.parameters, { ...L.doc.parameters[0]!, id: "q952", name: "Spaeter" }],
    };
    const doc = withCurrentFormat(more);
    expect(documentProblems(doc)).toEqual([]);
    const next = taken(doc, L.part, sourceOf(changed)).doc;
    for (const key of ["timeline", "components", "parameters"] as const) expect(next[key].map((x) => x.id)).toEqual(doc[key].map((x) => x.id));
  });

  it("puts the new steps into the group of the document that held the old ones", () => {
    const { stepGroups: _groups, ...plain } = file;
    const P = linkedDocument(plain);
    const grouped = withCurrentFormat({ ...P.doc, stepGroups: [{ id: "g960", name: "Beine", steps: P.doc.timeline.filter((f) => f.id.startsWith(partMark(P.part)!, 1)).map((f) => f.id) }] });
    const withMore = newer(plain, (d) => ({ ...d, timeline: [...d.timeline, { ...d.timeline[4]!, id: "f30", name: "Neu", body: "b30" } as Feature], components: d.components.map((c) => (c.id === "root" ? { ...c, bodies: [...c.bodies, { id: "b30", name: "Neu", createdBy: "f30", visible: true }] } : c)), nextId: 40 }));
    const { doc } = taken(grouped, P.part, sourceOf(withMore));
    expect(doc.stepGroups).toEqual([{ id: "g960", name: "Beine", steps: ["f1", "f2", "f11", "f12", "f13", "f30"].map(P.id) }]);
  });

  it("lets a body, an inner place and an inner joint go, with the joint and the analysis that need them", () => {
    const outside = L.doc.joints!.find((j) => j.id === "j900")!;
    const deep = { ...outside, id: "j901", name: "Tief", b: { path: [L.places[1], L.id("i5")], ref: { kind: "bodyFace" as const, face: { body: L.id("b2"), face: `${L.id("f12")}:end` } } } };
    const start = withCurrentFormat({ ...L.doc, joints: [...L.doc.joints!, deep], analyses: [{ id: "a902", kind: "curvatureComb", name: "Kamm", visible: false, target: { kind: "sketch", sketch: L.id("f1") }, teeth: 10, lengthScale: 1, envelope: true, side: "outside" } as never] });
    const without = newer(file, (d) => {
      const { occurrences: _o, joints: _j, ...rest } = withoutStep(d, "f12");
      return withCurrentFormat({ ...rest, components: rest.components.filter((c) => c.id !== "h3") });
    });
    const { doc } = taken(start, L.part, sourceOf(without));
    expect(doc.joints!.map((j) => j.id)).toEqual(["j900"]);
    expect(doc.occurrences!.map((o) => o.id)).toEqual(["i3", ...L.places]);
    expect(pruneAnalyses(doc).removed).toEqual([]);
  });

  it("brings only the digest up to date when nothing embedded changed", () => {
    const saved = newer(file, (d) => ({ ...d, views: [{ id: "v20", name: "Ansicht", key: "1", pose: { target: { x: 0, y: 0, z: 0 } } as never }] }));
    const { doc, component } = link(host, sourceOf(file));
    const plan = taken(doc, component, sourceOf(saved, "Bein neu.hcube"));
    expect(plan.state).toBe("sameContent");
    expect({ ...plan.doc, links: null }).toEqual({ ...doc, links: null });
    expect(linkOf(plan.doc, component)).toMatchObject({ digest: sourceOf(saved, "").digest, counter: saved.nextId, file: "Bein neu.hcube" });
  });

  it("has nothing to do for the state that is here", () => {
    const { doc, component } = link(host, sourceOf(file));
    expect(take(doc, component, sourceOf(file))).toEqual({ ok: true, state: "same", component });
  });

  it("tells an older state by its counter", () => {
    expect(taken(L.doc, L.part, sourceOf({ ...withStep(file, "f13", { name: "Alt" }), nextId: file.nextId - 1 })).state).toBe("older");
  });

  it("needs a part this document linked, with the marker behind it", () => {
    for (const component of ["h1", "root", "h99", L.id("h3")]) expect(refusal(take(L.doc, component, sourceOf(changed)))).toEqual({ reason: "not_linked", component });
    for (const before of [L.id("f1"), "f8"]) expect(refusal(take({ ...L.doc, rollbackBefore: before }, L.part, sourceOf(changed)))).toEqual({ reason: "marker", name: "Bein" });
  });
});

describe("taking over another project", () => {
  const L = linkedDocument();
  // The same numbers with another meaning, as two projects have them.
  const other = projectToInsert({ ...file, documentId: "doc-anderes" });

  it("gives a new component with a new mark, and the places move over", () => {
    const plan = taken(L.doc, L.part, sourceOf(other, "Anderes.hcube"));
    expect(plan.state).toBe("otherProject");
    expect(plan.component).not.toBe(L.part);
    expect(plan.doc.occurrences!.filter((o) => o.component === plan.component).map((o) => o.id)).toEqual(L.places);
    expect(plan.doc.components.some((c) => c.id === L.part)).toBe(false);
    expect(plan.doc.components.find((c) => c.id === plan.component)).toMatchObject({ name: "Bein", color: L.doc.components.find((c) => c.id === L.part)!.color });
    expect(linksOf(plan.doc)).toEqual([expect.objectContaining({ component: plan.component, document: "doc-anderes", file: "Anderes.hcube" })]);
  });

  it("leaves what pointed at the old content without a target, although the new one has the same numbers", () => {
    const start = withCurrentFormat({ ...L.doc, selectionSets: [...L.doc.selectionSets!, { id: "w970", name: "Eigene", members: [{ kind: "body", body: L.id("b1") }] }] });
    const { doc, component } = taken(start, L.part, sourceOf(other));
    const joint = doc.joints!.find((j) => j.id === "j900")!;
    expect(joint).toEqual(start.joints!.find((j) => j.id === "j900"));
    expect(JSON.stringify(doc.components)).not.toContain(`"${L.id("b1")}"`);
    expect(doc.components.flatMap((c) => c.bodies.map((b) => b.id))).toContain(mark(component)("b1"));
    expect(doc.selectionSets).toEqual([{ id: "w970", name: "Eigene", members: [{ kind: "body", body: L.id("b1") }] }]);
  });
});

describe("a part in a part", () => {
  const inner = projectToInsert({ ...file, documentId: "doc-rolle" });
  const middle = link({ ...host, documentId: "doc-wagen" }, sourceOf(inner, "Rolle.hcube"), "Rolle");
  const outer = link(hostDocument(), sourceOf(middle.doc, "Wagen.hcube"), "Wagen");
  const innerHere = mark(outer.component)(middle.component);

  it("comes along with its link, and changes only with the part around it", () => {
    expect(directLinks(outer.doc).map((l) => l.component)).toEqual([outer.component]);
    expect(linksOf(outer.doc).map((l) => l.component)).toEqual([outer.component, innerHere]);
    expect(refusal(take(outer.doc, innerHere, sourceOf(newer(inner), "Rolle.hcube")))).toEqual({ reason: "not_linked", component: innerHere });
  });

  it("has its new state when the file between took it over", () => {
    const newInner = newer(inner, (d) => withStep(d, "f13", { name: "Neuer Name" }));
    const newMiddle = taken(middle.doc, middle.component, sourceOf(newInner, "Rolle.hcube")).doc;
    const { doc } = taken(outer.doc, outer.component, sourceOf(newMiddle, "Wagen.hcube"));
    expect(linkOf(doc, innerHere)!.digest).toBe(sourceOf(newInner).digest);
    expect(doc.timeline.find((f) => f.name.startsWith("Neuer Name"))!.id).toBe(mark(innerHere)("f13"));
  });

  it("is a part of its own when the one around it is let go of, and takes over new states then", () => {
    const plan = planDetach(outer.doc, outer.component);
    if (!plan.ok) throw new Error();
    expect(plan.stillLinked).toEqual({ count: 1, names: ["Rolle"] });
    const store = new DocumentStore(outer.doc);
    store.commit(plan.doc, plan.permit);
    expect(directLinks(store.getSnapshot()).map((l) => l.component)).toEqual([innerHere]);
    const next = taken(store.getSnapshot(), innerHere, sourceOf(newer(inner, (d) => withStep(d, "f13", { name: "Spaeter" })), "Rolle.hcube"));
    expect(next.component).toBe(innerHere);
    expect(next.doc.timeline.map((f) => f.id)).toEqual(outer.doc.timeline.map((f) => f.id));
    expect(next.doc.timeline.find((f) => f.id === mark(innerHere)("f13"))!.name).toMatch(/^Spaeter/);
  });
});

describe("letting go of the file", () => {
  const L = linkedDocument();

  it("takes the link and nothing else", () => {
    const plan = planDetach(L.doc, L.part);
    if (!plan.ok) throw new Error();
    expect(plan.doc).toEqual(withLinks(L.doc, []));
    expect(plan.stillLinked).toEqual({ count: 0, names: [] });
    expect(documentProblems(plan.doc)).toEqual([]);
  });

  it("is for a part that has a link of this document", () => {
    for (const component of ["h1", L.id("h3"), "h99"]) expect(refusal(planDetach(L.doc, component))).toEqual({ reason: "not_linked", component });
  });
});
