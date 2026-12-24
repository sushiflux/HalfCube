// A number of a file that means another thing in another state of it: two copies that went on apart, or a file that gave numbers away again. What is proven to be
// another thing lets go of everything that points at it, what only could be one is named, and the ordinary work on one file does neither.
import { describe, expect, it } from "vitest";
import { withAnimations } from "../../../app/src/document/animations.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { idNumber, markNumber, markOf } from "../../../app/src/document/id-number.ts";
import { partMark } from "../../../app/src/document/links.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Feature, HalfCubeDocument, Joint, SketchFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { projectToInsert } from "../../../app/src/files/insert-project.ts";
import { planLink, planTakeOver } from "../../../app/src/files/link-project.ts";
import { takeOverReport, type Built } from "../../../app/src/files/link-report.ts";
import type { TakeOverReport } from "../../../app/src/files/link-types.ts";
import type { ModelView } from "../../../app/src/model/editors.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { hostDocument, partFile } from "../../fixtures/links/linked-document.ts";
import { planOptions, sourceOf, withStep } from "../../fixtures/links/source.ts";

type Box = Extract<Feature, { type: "box" }>;

/** The file with a counter past all its numbers, as every file of the program has. */
const base = projectToInsert({ ...partFile(), nextId: 100 });
const SLOW = 60_000;

const addBox = (s: DocumentStore, name: string, x: number, size: number, body = `Körper ${name}`): { f: string; b: string } => {
  const f = s.newId("f");
  const b = s.newId("b");
  const step: Box = { id: f, type: "box", name, component: "root", plane: { kind: "originPlane", plane: "xy" }, center: { x, y: 0 }, width: mmQ(size), depth: mmQ(size), height: mmQ(size), operation: "newBody", body: b };
  s.commit((d) => ({ ...d, timeline: [...d.timeline, step], components: d.components.map((c) => (c.id === "root" ? { ...c, bodies: [...c.bodies, { id: b, name: body, createdBy: f, visible: true }] } : c)) }));
  return { f, b };
};
const addSketch = (s: DocumentStore, name: string): { f: string; line: string } => {
  const from = base.timeline[0]!;
  const f = s.newId("f");
  const ids = [s.newId("p"), s.newId("p"), s.newId("l")] as const;
  s.commit((d) => ({
    ...d,
    timeline: [...d.timeline, { ...from, id: f, name, sketch: { points: [{ id: ids[0], x: 0, y: 0 }, { id: ids[1], x: 9, y: 0 }], lines: [{ id: ids[2], p1: ids[0], p2: ids[1], construction: false }], circles: [], constraints: [] } } as Feature],
  }));
  return { f, line: ids[2] };
};
const change = <T extends Feature>(s: DocumentStore, id: string, fields: Partial<T>): void => void s.commit((d) => withStep<T>(d, id, fields));

/** A view that builds every body as a block with its six faces, so everything that is there can be named. */
const built = (doc: HalfCubeDocument): Built => {
  const steps = new Map(doc.timeline.map((f) => [f.id, f]));
  const bodies = doc.components.flatMap((c) => c.bodies).map((b) => {
    const step = steps.get(b.createdBy);
    return { id: b.id, meshKey: JSON.stringify(step), volume: 1, area: 1, mesh: { positions: [], indices: [] }, faces: ["top", "bottom", "end", "left"].map((side) => ({ name: `${b.createdBy}:${side}`, plane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } } })), edges: [], vertices: [] };
  });
  return { doc, view: { bodies, steps: doc.timeline.map((f) => ({ featureId: f.id, state: "ok" })) } as unknown as ModelView };
};

interface Setup {
  doc: HalfCubeDocument;
  part: string;
  id: (inFile: string) => string;
}

/** The host with the file as a linked part, and one of everything that can point at the body `body` of the step `step`. */
function pointing(file: HalfCubeDocument, step: string, body: string, side = "top"): Setup {
  const plan = planLink(hostDocument(), sourceOf(file), { ...planOptions(new DocumentStore(hostDocument())), name: "Bein", parent: "root" });
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  const id = (inFile: string): string => `${inFile[0]}${partMark(plan.component)!}${inFile.slice(1)}`;
  const face = { body: id(body), face: `${id(step)}:${side}` };
  const joint: Joint = { id: "j900", name: "Halter", in: "root", kind: "rigid", a: { path: ["i3"], ref: { kind: "bodyFace", face: { body: "b2", face: "f2:top" } } }, b: { path: [plan.occurrence], ref: { kind: "bodyFace", face } }, moves: "b", values: [] };
  const doc = withAnimations(
    withCurrentFormat({
      ...plan.doc,
      nextId: 1000,
      joints: [...(plan.doc.joints ?? []), joint],
      selectionSets: [{ id: "w901", name: "Auswahl", members: [{ kind: "body", body: id(body) }, { kind: "body", body: "b4" }] }],
      analyses: [{ id: "a902", kind: "section", name: "Schnitt", visible: false, target: { kind: "allBodies" }, plane: { kind: "bodyFace", face }, offset: 0, flip: false, showCap: true } as never],
    }),
    [{ id: "z903", name: "Aufbau", moves: [{ id: "z904", kind: "fade", target: id(body), hidden: true, start: 0, duration: 500 }] }],
  );
  expect(documentProblems(doc)).toEqual([]);
  return { doc, part: plan.component, id };
}

function taken({ doc, part }: Setup, file: HalfCubeDocument): { doc: HalfCubeDocument; report: TakeOverReport } {
  const store = new DocumentStore(doc);
  const plan = planTakeOver(doc, part, sourceOf(file), planOptions(store));
  if (!plan.ok || plan.state === "same") throw new Error(JSON.stringify(plan));
  store.commit(plan.doc, plan.permit);
  const report = takeOverReport({ state: plan.state, component: { before: part, after: plan.component }, other: plan.other, file: "Bein.hcube", formerFile: "Bein.hcube", before: built(doc), after: built(plan.doc), failing: [] });
  return { doc: store.getSnapshot(), report };
}

const EVERYTHING = ["jointReference", "animationMove", "selectionSet", "analysis"];
const kinds = (list: readonly { kind: string }[]): string[] => list.map((x) => x.kind);

/** Two copies of the same file. */
const copies = (): [DocumentStore, DocumentStore] => [new DocumentStore(base), new DocumentStore(base)];

describe("a number that means another thing", () => {
  it("another kind of step under the number: everything lets go, for good, and is named", () => {
    const [a, b] = copies();
    const peg = addBox(a, "Zapfen", 150, 10);
    addSketch(b, "Skizze");
    const lid = addBox(b, "Deckel", -200, 77);
    expect(peg).toEqual({ f: "f100", b: "b101" });
    // A copy where the body of a later step has the very number of the peg.
    const other = new DocumentStore({ ...b.getSnapshot() });
    expect(idNumber(lid.b)).toBeGreaterThan(101);
    const s = pointing(a.getSnapshot(), peg.f, peg.b);
    const { doc, report } = taken(s, other.getSnapshot());
    expect(kinds(report.losses)).toEqual(EVERYTHING);
    expect(report.doubts).toBeUndefined();
    const outside = JSON.stringify([doc.joints!.filter((j) => j.id === "j900"), doc.selectionSets, doc.analyses, doc.animations]);
    expect(outside).not.toContain(s.id("f100"));
    expect(outside).not.toContain(s.id("b101"));
  });

  it("the same numbers for the same kinds of steps, but a contradiction before them", () => {
    const [a, b] = copies();
    // f100, b101 here, f100 with the line l103 there; both have f104 and b105 afterwards.
    addBox(a, "Quader 1", 0, 5);
    a.newId("k");
    a.newId("k");
    const peg = addBox(a, "Quader 2", 150, 10);
    addSketch(b, "Skizze 2");
    const lid = addBox(b, "Quader 2", -200, 77);
    expect(peg).toEqual(lid);
    const { doc, report } = taken(pointing(a.getSnapshot(), peg.f, peg.b), b.getSnapshot());
    // The name is the same and only values differ, so nothing but the contradiction tells it.
    expect(kinds(report.losses)).toEqual(EVERYTHING);
    expect(report.bodies).toMatchObject({ added: { names: ["Körper Quader 2"] }, removed: { names: ["Körper Quader 1", "Körper Quader 2"] }, changed: { count: 0 } });
    // It is gone for the document: the next state of the same copy brings nothing back.
    const link = doc.links![0]!.component;
    const next = new DocumentStore(b.getSnapshot());
    change<Box>(next, lid.f, { height: mmQ(3) });
    const again = taken({ doc, part: link, id: (x) => x }, next.getSnapshot());
    expect(again.report.losses).toEqual([]);
    expect(again.report.doubts).toBeUndefined();
  });

  it("what was set here on the old thing does not go to the new one", () => {
    const [a, b] = copies();
    addSketch(b, "Skizze");
    addBox(b, "Deckel", 0, 7);
    const peg = addBox(a, "Zapfen", 150, 10);
    addBox(a, "Quader", 50, 10);
    addBox(a, "Quader 4", 70, 10);
    const s = pointing(a.getSnapshot(), peg.f, peg.b);
    const hidden = { ...s.doc, components: s.doc.components.map((c) => ({ ...c, bodies: c.bodies.map((x) => (x.id === s.id("b105") ? { ...x, visible: false } : x)) })) };
    const { doc } = taken({ ...s, doc: hidden }, b.getSnapshot());
    expect(doc.components.flatMap((c) => c.bodies).find((x) => x.id === s.id("b105"))).toMatchObject({ visible: true, name: "Körper Deckel" });
  });

  it("what stood before the copies parted keeps everything", () => {
    const [a, b] = copies();
    addBox(a, "Zapfen", 150, 10);
    addSketch(b, "Skizze");
    change<Box>(b, "f13", { height: mmQ(9) });
    const { report } = taken(pointing(a.getSnapshot(), "f13", "b3"), b.getSnapshot());
    expect(report.losses).toEqual([]);
    expect(report.doubts).toBeUndefined();
  });

  it("a part inside the part counts for itself: its marks are counters of their own", () => {
    for (const n of [0, 1, 24, 25, 26, 624, 625, 12345]) expect(markNumber(markOf(n))).toBe(n);
    const [a, b] = copies();
    const inner = (s: DocumentStore, kind: "box" | "sketch"): void => {
      const h = s.newId("h");
      const m = partMark(h)!;
      const sketch = base.timeline[0] as SketchFeature;
      const step = kind === "box" ? { ...(base.timeline[4] as Box), id: `f${m}5`, name: `Teil ${h}`, component: h, body: `b${m}6` } : { ...sketch, id: `f${m}5`, name: `Teil ${h}`, component: h, sketch: { points: [], lines: [], circles: [], constraints: [] } };
      s.commit((d) => ({ ...d, timeline: [...d.timeline, step], components: [...d.components, { id: h, name: `Teil ${h}`, bodies: kind === "box" ? [{ id: `b${m}6`, name: "Kern", createdBy: `f${m}5`, visible: true }] : [] }] }));
    };
    inner(a, "box");
    inner(b, "sketch");
    const m = partMark("h100")!;
    const { report } = taken(pointing(a.getSnapshot(), `f${m}5`, `b${m}6`), b.getSnapshot());
    expect(kinds(report.losses)).toEqual(EVERYTHING);
    expect(report.doubts).toBeUndefined();
  });
});

describe("a number that could mean another thing", () => {
  it("the same kind of step with another name and another content keeps what points at it, and is named", () => {
    const [a, b] = copies();
    const peg = addBox(a, "Zapfen", 150, 10);
    addBox(b, "Deckel", -200, 77);
    const s = pointing(a.getSnapshot(), peg.f, peg.b);
    const { doc, report } = taken(s, b.getSnapshot());
    expect(report.losses).toEqual([]);
    const things = [{ before: "Körper Zapfen", after: "Körper Deckel" }];
    expect(report.doubts).toEqual([
      { kind: "joint", id: "j900", name: "Halter", things },
      { kind: "animation", id: "z903", name: "Aufbau", things },
      { kind: "selectionSet", id: "w901", name: "Auswahl", things },
      { kind: "analysis", id: "a902", name: "Schnitt", things },
    ]);
    expect(doc.selectionSets).toEqual(s.doc.selectionSets);
  });

  it("so does one that stands on something else, whatever it is called", () => {
    const [a, b] = copies();
    const peg = addBox(a, "Quader 1", 150, 10);
    const lid = addBox(b, "Quader 1", 150, 10);
    change<Box>(b, lid.f, { plane: { kind: "originPlane", plane: "xz" } });
    expect(kinds(taken(pointing(a.getSnapshot(), peg.f, peg.b), b.getSnapshot()).report.doubts!)).toEqual(["joint", "animation", "selectionSet", "analysis"]);
  });

  it("a target that had been gone and is there again is named", () => {
    const a = new DocumentStore(base);
    const peg = addBox(a, "Zapfen", 150, 10);
    const s = pointing(a.getSnapshot(), peg.f, peg.b);
    const gone = taken(s, { ...base, nextId: a.nextIdValue });
    expect(kinds(gone.report.losses)).toEqual(EVERYTHING);
    expect(gone.report.doubts).toBeUndefined();
    const b = new DocumentStore(base);
    addBox(b, "Deckel", -200, 77);
    const back = taken({ ...s, doc: gone.doc }, { ...b.getSnapshot(), nextId: 200 });
    expect(back.report.doubts).toContainEqual({ kind: "selectionSet", id: "w901", name: "Auswahl", things: [{ after: "Körper Deckel" }] });
  });

  it("a new name alone, new values alone, a new place and an added line say nothing", () => {
    const start = new DocumentStore(base);
    const peg = addBox(start, "Zapfen", 150, 10);
    const s = pointing(start.getSnapshot(), peg.f, peg.b);
    const states: ((d: DocumentStore) => void)[] = [
      (d) => change<Box>(d, peg.f, { name: "Dübel" }),
      (d) => void d.commit((x) => ({ ...x, components: x.components.map((c) => ({ ...c, name: `${c.name}!`, bodies: c.bodies.map((b) => ({ ...b, name: `${b.name}!` })) })) })),
      (d) => change<Box>(d, peg.f, { width: mmQ(33), height: mmQ(1), center: { x: -70, y: 9 } }),
      (d) => void addBox(d, "Neu", 5, 5),
      (d) => void addSketch(d, "Neue Skizze"),
    ];
    for (const work of states) {
      const d = new DocumentStore(start.getSnapshot());
      work(d);
      const { report } = taken(s, d.getSnapshot());
      expect(report.losses).toEqual([]);
      expect(report.doubts).toBeUndefined();
    }
    const sketched = pointing(base, "f2", "b1", "end");
    const d = new DocumentStore(base);
    d.commit((x) => {
      const f = x.timeline[0] as SketchFeature;
      const [p, q, l] = [d.newId("p"), d.newId("p"), d.newId("l")];
      return withStep<SketchFeature>(x, "f1", { sketch: { ...f.sketch, points: [...f.sketch.points, { id: p, x: 1, y: 1 }, { id: q, x: 2, y: 1 }], lines: [...f.sketch.lines, { id: l, p1: p, p2: q, construction: false }] } });
    });
    expect(taken(sketched, d.getSnapshot()).report.doubts).toBeUndefined();
  });
});

describe("random work", () => {
  let seed = 1;
  const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
  /** Some changes with the store of the file, as the program makes them; `free` names every step differently. */
  const work = (s: DocumentStore, tag: string): void => {
    for (let i = 0; i <= random(6); i++) {
      const steps = s.getSnapshot().timeline;
      const boxes = steps.filter((f): f is Box => f.type === "box");
      const any = boxes[random(boxes.length)];
      switch (random(6)) {
        case 0:
          addBox(s, `Quader ${tag}${steps.length}`, random(90), 1 + random(30));
          break;
        case 1:
          addSketch(s, `Skizze ${tag}${steps.length}`);
          break;
        case 2:
          if (any) change<Box>(s, any.id, { width: mmQ(1 + random(40)) });
          break;
        case 3:
          s.undo();
          break;
        case 4:
          if (any) s.commit((d) => ({ ...d, timeline: d.timeline.filter((f) => f.id !== any.id), components: d.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.createdBy !== any.id) })) }));
          break;
        case 5:
          s.commit((d) => ({ ...d, components: d.components.map((c) => (c.id === "h3" ? { ...c, name: `Innen ${tag}${random(9)}` } : c)) }));
          break;
      }
    }
  };

  it("one file that goes on, saved in between: never another thing, never a doubt about one that stayed", () => {
    for (let round = 0; round < 100; round++) {
      seed = round * 7919 + 1;
      const s = new DocumentStore(base);
      work(s, "a");
      const first = projectToInsert(s.snapshotToWrite());
      const again = random(2) === 0 ? s : new DocumentStore(first);
      work(again, "a");
      const boxes = first.timeline.filter((f): f is Box => f.type === "box");
      if (boxes.length === 0) continue;
      const target = boxes[random(boxes.length)]!;
      const setup = pointing(first, target.id, target.body);
      const next = projectToInsert(again.snapshotToWrite());
      if (JSON.stringify(next) === JSON.stringify(first)) continue;
      const { report } = taken(setup, next);
      const what = { round, lost: report.losses.length > 0, doubts: report.doubts };
      expect(what).toEqual({ round, lost: !next.timeline.some((f) => f.id === target.id), doubts: undefined });
    }
  }, SLOW);

  it("two copies: what points at a thing only one of them made never ends at a thing of the other unnoticed", () => {
    let met = 0;
    for (let round = 0; round < 400; round++) {
      seed = round * 104729 + 1;
      const [a, b] = copies();
      work(a, "a");
      work(b, "b");
      const first = projectToInsert(a.snapshotToWrite());
      const other = projectToInsert(b.snapshotToWrite());
      const own = first.timeline.filter((f): f is Box => f.type === "box" && idNumber(f.id)! >= 100);
      if (own.length === 0) continue;
      const target = own[random(own.length)]!;
      const { report } = taken(pointing(first, target.id, target.body), other);
      if (other.timeline.some((f) => f.id === target.id)) met++;
      expect({ round, told: report.losses.length > 0 || report.doubts !== undefined }).toEqual({ round, told: true });
    }
    expect(met).toBeGreaterThan(20);
  }, SLOW);
});
