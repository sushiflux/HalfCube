// The components an import makes: the nesting of the file below the component the import goes into, one component for everything, or none; names, the limit
// of the nesting, repeated parts, a single top component as the new document itself, and the places of the bodies of one step in several components.
import { describe, expect, it } from "vitest";
import { MAX_COMPONENT_DEPTH, bodiesOfStep, componentPath } from "../../../app/src/document/components.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { CadReadResult, ImportedComponent, MeshLoadResult } from "../../../app/src/engine/generated/protocol.ts";
import { cadImportDocument, threeMfDocument, type ImportPlace } from "../../../app/src/files/import.ts";
import { fittingName, planComponents } from "../../../app/src/files/import-tree.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";

const labels = { bodyName: (n: number) => `Körper ${n}`, colourName: (hex: string) => hex, componentName: "Komponente" };
const empty = (): HalfCubeDocument => createEmptyDocument({ rootName: "Teil", documentId: "00000000-0000-4000-8000-0000000000aa" });

const cad = (components: ImportedComponent[], bodies: [string, number?][]): CadReadResult => ({
  type: "cadReadResult",
  replyTo: 1,
  checksum: "a".repeat(64),
  file: { offset: 0, byteLength: 1 },
  format: "step",
  components,
  bodies: bodies.map(([name, component]) => ({ name, faces: 6, volume: 1, valid: true, ...(component === undefined ? {} : { component }) })),
  assemblies: components.length,
  skipped: 0,
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  timeMs: 1,
});
const read = cad(
  [{ name: "Maschine" }, { name: "Rahmen", parent: 0 }, { name: "Schraube", parent: 1 }, { name: "Schraube", parent: 1, repeated: true }],
  [["Kern", 0], ["Schaft", 2], ["Schaft", 3], ["Platte", 1], ["Ohne"]],
);
const importCad = (base: HalfCubeDocument, r: CadReadResult, into: ImportPlace = {}) => {
  const made = cadImportDocument(base, "Datei", r, new Uint8Array([1]), labels, into);
  expect(documentProblems(made.doc)).toEqual([]);
  return made;
};
/** "Teil/Maschine: Kern" for every component with bodies. */
const tree = (doc: HalfCubeDocument): string[] => doc.components.map((c) => `${componentPath(doc, c.id).map((p) => p.name).join("/")}: ${c.bodies.map((b) => b.name).join(", ")}`);

describe("the nesting of the file", () => {
  it("becomes components below the target, a repeated part a component of its own with a free name", () => {
    const { doc, report } = importCad(empty(), read);
    expect(tree(doc)).toEqual(["Teil: Ohne", "Teil/Maschine: Kern", "Teil/Maschine/Rahmen: Platte", "Teil/Maschine/Rahmen/Schraube: Schaft", "Teil/Maschine/Rahmen/Schraube 2: Schaft"]);
    expect(report).toMatchObject({ components: 4, repeated: 1, folded: 0, flattened: 0 });
    // Whatever component a body lies in, the k-th solid of the file is still the k-th body of the step.
    const step = doc.timeline[0]!;
    expect(step.type === "cadImport" && step.bodies).toEqual(bodiesOfStep(doc.components, step.id).map((b) => b.id));
    expect(step.component).toBe("root");
    expect(new Set(doc.components.slice(1).map((c) => c.color)).size).toBe(4);
  });

  it("goes below the component given, beside what is there, with no name twice", () => {
    const first = importCad(empty(), read).doc;
    const target = first.components.find((c) => c.name === "Rahmen")!.id;
    const { doc } = importCad(first, cad([{ name: "schraube" }, { name: "" }, { name: "" }], [["A", 0], ["B", 1], ["C", 2]]), { component: target });
    expect(tree(doc).slice(-3)).toEqual(["Teil/Maschine/Rahmen/schraube 3: A", "Teil/Maschine/Rahmen/Komponente1: B", "Teil/Maschine/Rahmen/Komponente2: C"]);
    expect(doc.timeline[1]!.component).toBe(target);
    // Nothing that was there is another object now.
    expect(doc.components.slice(0, first.components.length)).toEqual(first.components);
  });

  it("joins levels that would lie too deep with the last one that fits, and loses no body", () => {
    const chain = Array.from({ length: 30 }, (_, i): ImportedComponent => ({ name: `E${i}`, ...(i > 0 ? { parent: i - 1 } : {}) }));
    let base = importCad(empty(), cad(chain, [["Unten", 29]])).doc;
    const deepest = base.components.at(-1)!.id;
    const made = importCad(base, cad(chain.slice(0, 5), chain.slice(0, 5).map((c, i) => [c.name, i])), { component: deepest });
    base = made.doc;
    expect(made.report).toMatchObject({ components: 2, folded: 3 });
    expect(base.components.at(-1)!.bodies.map((b) => b.name)).toEqual(["E1", "E2", "E3", "E4"]);
    expect(componentPath(base, base.components.at(-1)!.id)).toHaveLength(MAX_COMPONENT_DEPTH + 1);
  });
});

describe("a new document", () => {
  it("is the single top component of the file itself", () => {
    const whole = cad(read.components!, [["Kern", 0], ["Schaft", 2], ["Schaft", 3]]);
    const { doc, report } = importCad(empty(), whole, { fresh: true });
    expect(tree(doc)).toEqual(["Maschine: Kern", "Maschine/Rahmen: ", "Maschine/Rahmen/Schraube: Schaft", "Maschine/Rahmen/Schraube 2: Schaft"]);
    expect(report.components).toBe(3);
  });

  it("keeps its own top component when the file has several, or bodies beside it", () => {
    expect(tree(importCad(empty(), read, { fresh: true }).doc)[0]).toBe("Teil: Ohne");
    expect(tree(importCad(empty(), cad([{ name: "A" }, { name: "B" }], [["a", 0], ["b", 1]]), { fresh: true }).doc)).toEqual(["Teil: ", "Teil/A: a", "Teil/B: b"]);
  });
});

describe("the other layouts", () => {
  it("one: a component named like the file with every body and the step", () => {
    const { doc, report } = importCad(empty(), read, { layout: "one" });
    expect(tree(doc)).toEqual(["Teil: ", "Teil/Datei: Kern, Schaft, Schaft, Platte, Ohne"]);
    expect(doc.timeline[0]!.component).toBe(doc.components[1]!.id);
    expect(report).toMatchObject({ components: 1, repeated: 0, flattened: 4 });
  });

  it("flat: every body in the target", () => {
    const { doc, report } = importCad(empty(), read, { layout: "flat" });
    expect(tree(doc)).toEqual(["Teil: Kern, Schaft, Schaft, Platte, Ohne"]);
    expect(report).toMatchObject({ components: 0, flattened: 4 });
  });
});

describe("a 3MF file with objects put together from others", () => {
  const mesh = {
    checksum: "b".repeat(64),
    parts: [{ name: "Gruppe", triangleCount: 8, closed: true }, { name: "Einzeln", triangleCount: 4, closed: true }],
    pieces: [
      { part: 2, name: "Links", triangleCount: 4, closed: true, component: 0 },
      { part: 3, name: "Rechts", triangleCount: 4, closed: false, component: 0 },
      { part: 1, name: "Einzeln", triangleCount: 4, closed: true },
    ],
    components: [{ name: "Gruppe" }],
  } as unknown as MeshLoadResult;

  it("gives a step per object in the component of its body, all in one group", () => {
    const { doc, report } = threeMfDocument(empty(), "Druck", mesh, new Uint8Array(), labels);
    expect(documentProblems(doc)).toEqual([]);
    expect(tree(doc)).toEqual(["Teil: Einzeln", "Teil/Gruppe: Links, Rechts"]);
    const group = doc.components[1]!.id;
    expect(doc.timeline.map((f) => (f.type === "meshImport" ? [f.part, f.component] : null))).toEqual([[2, group], [3, group], [1, "root"]]);
    expect(doc.stepGroups?.[0]?.steps).toHaveLength(3);
    expect(report).toMatchObject({ components: 1, open: ["Rechts"] });
  });
});

describe("names and size", () => {
  it("cuts a long name by characters and takes control characters out", () => {
    expect(fittingName(" a\n\tb ")).toBe("a b");
    expect(fittingName("ä".repeat(70))).toHaveLength(64);
    expect(fittingName("😀".repeat(40))).toBe("😀".repeat(32));
    expect(fittingName("\u0007")).toBe("");
  });

  it("numbers thousands of components of one name at once", () => {
    const many = cad([{ name: "Baugruppe" }, ...Array.from({ length: 1999 }, (): ImportedComponent => ({ name: "Schraube", parent: 0, repeated: true }))], Array.from({ length: 1999 }, (_, i): [string, number] => ["Schaft", i + 1]));
    const start = performance.now();
    const { doc } = importCad(empty(), many);
    expect(performance.now() - start).toBeLessThan(5000);
    expect(new Set(doc.components.map((c) => c.name)).size).toBe(2001);
  });

  it("plans a file without components as bodies in the target", () => {
    expect(planComponents({ components: [], bodies: [undefined] }, { layout: "keep", fileName: "x", depth: 0, fresh: true })).toMatchObject({ nodes: [], bodies: [null] });
  });
});

describe("a file read with its places", () => {
  const at = (x: number) => ({ move: { x, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
  const file = { offset: 0, byteLength: 1 };
  /** "Gestell" with a plate of its own and a screw at three places, one of them in a flange that is there twice. */
  const placed: CadReadResult = {
    ...cad([{ name: "Gestell" }, { name: "Schraube" }, { name: "Flansch" }], [["Platte", 0], ["Schaft", 1], ["Ring", 2]]),
    occurrences: [
      { component: 1, in: 0, name: "Schraube:1" },
      { component: 2, in: 0, name: "Links" },
      { component: 2, in: 0, at: at(50) },
      { component: 1, in: 2, at: at(5) },
    ],
    spaces: [
      { checksum: "a".repeat(64), file, bodies: 1 },
      { component: 1, checksum: "b".repeat(64), file, bodies: 1 },
      { component: 2, checksum: "c".repeat(64), file, bodies: 1 },
    ],
  };
  const files = ["a", "b", "c"].map((c, i) => ({ checksum: c.repeat(64), bytes: new Uint8Array([i]) }));
  const make = (base: HalfCubeDocument, into: ImportPlace) => {
    const made = cadImportDocument(base, "Datei", placed, files, labels, into);
    expect(documentProblems(made.doc)).toEqual([]);
    return made;
  };

  it("becomes one component per part with its occurrences, and a base step in each space", () => {
    const { doc, files: kept } = make(empty(), { fresh: true });
    expect(doc.components.map((c) => [c.name, c.parent, c.bodies.map((b) => b.name)])).toEqual([["Gestell", undefined, ["Platte"]], ["Schraube", undefined, ["Schaft"]], ["Flansch", undefined, ["Ring"]]]);
    const [screw, flange] = doc.components.slice(1).map((c) => c.id);
    // A name the place would have without one is not kept as a name of its own.
    expect(doc.occurrences!.map(({ component, in: inside, name, place }) => [component, inside, name, place?.move.x])).toEqual([
      [screw, "root", undefined, undefined],
      [flange, "root", "Links", undefined],
      [flange, "root", undefined, 50],
      [screw, flange, undefined, 5],
    ]);
    expect(doc.timeline.map((f) => [f.name, f.component, f.type === "cadImport" && f.checksum[0]])).toEqual([["Datei", "root", "a"], ["Schraube", screw, "b"], ["Flansch", flange, "c"]]);
    expect(doc.stepGroups).toHaveLength(1);
    expect(kept).toBe(files);
    expect(doc.nextId).toBeGreaterThan(Math.max(...doc.occurrences!.map((o) => Number(o.id.slice(1)))));
  });

  it("goes into a component of a document that has some already, beside what is there", () => {
    const first = make(empty(), { fresh: true }).doc;
    const target = first.components[1]!.id;
    const { doc } = make(first, { component: target });
    expect(doc.components.slice(0, 3)).toEqual(first.components);
    expect(doc.occurrences!.slice(0, 4)).toEqual(first.occurrences);
    const [frame, screw] = doc.components.slice(3).map((c) => c.id);
    expect(doc.components[3]!.parent).toBe(target);
    expect(doc.occurrences![4]).toMatchObject({ component: screw, in: frame });
  });
});
