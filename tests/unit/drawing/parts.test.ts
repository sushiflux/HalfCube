// The parts list as data: which bodies are one part, the order and the numbers, and what changes when bodies are added, removed or changed. The answers of drawing.parts
// are written by hand in the form of the protocol.
import { describe, expect, it } from "vitest";
import { drawingProblems } from "../../../app/src/document/drawings.ts";
import { DOCUMENT_FORMAT_SURFACES, type DrawingPart, type DrawingPartSize, type HalfCubeDocument } from "../../../app/src/document/types.ts";
import { acceptRows, equalBodies, listRows, makeParts, partBodies, type ListRow, type PartBody } from "../../../app/src/drawing/parts.ts";
import type { DrawingEqualBody } from "../../../app/src/engine/generated/protocol.ts";
import { counter } from "./sheet-helpers.ts";

const board = (length: number, width: number, thickness: number): DrawingPartSize => ({ kind: "board", length, width, thickness });

/** [id, group, size, material, places]: bodies with the same group are equal in shape. */
type Spec = readonly [id: string, group: string, size: DrawingPartSize | undefined, material?: string, places?: number];

function model(specs: readonly Spec[]) {
  const bodies: PartBody[] = specs.map(([id, , , material = "Buche", places = 1]) => ({ id, name: `Teil ${id}`, ...(material ? { material: `m-${material}`, materialName: material } : {}), places }));
  const request = specs.map((s) => s[0]);
  const answer: DrawingEqualBody[] = specs.map(([id, group, size]) => ({ body: id, meshKey: `k-${id}`, same: specs.findIndex((s) => s[1] === group), ...(size ? { size } : {}) }));
  return { bodies, equal: equalBodies(request, answer) };
}

const TABLE: readonly Spec[] = [
  ["top", "top", board(800, 500, 22)],
  ["leg1", "leg", board(698, 50, 50)],
  ["leg2", "leg", board(698, 50, 50)],
  ["leg3", "leg", board(698, 50, 50)],
  ["leg4", "leg", board(698, 50, 50)],
  ["long1", "long", board(640, 80, 19)],
  ["long2", "long", board(640, 80, 19)],
  ["shelf", "shelf", board(640, 340, 15), "Multiplex Birke"],
];

const made = (specs: readonly Spec[] = TABLE): DrawingPart[] => {
  const newId = counter();
  const { bodies, equal } = model(specs);
  return makeParts(bodies, equal, newId)!;
};

const rowsFor = (parts: readonly DrawingPart[], specs: readonly Spec[]): readonly ListRow[] => listRows({ parts, ...model(specs) }).rows;
const brief = (rows: readonly ListRow[]) => rows.map((r) => [r.number, r.state, r.count, r.bodies.join(" ")]);

/** The rules of the document accept the list. */
function valid(parts: readonly DrawingPart[] | undefined): void {
  const doc: Pick<HalfCubeDocument, "format" | "settings" | "drawings"> = {
    format: DOCUMENT_FORMAT_SURFACES,
    settings: { lengthUnit: "mm" },
    drawings: [{ id: "z1", name: "Zeichnung", target: { kind: "component", component: "root" }, way: "base", sheets: [{ id: "z2", paper: "A4", landscape: false, views: [], dimensions: [], title: {}, notes: [], list: true }], ...(parts ? { parts: [...parts] } : {}) }],
  };
  expect(drawingProblems(doc)).toEqual([]);
}

describe("a new parts list", () => {
  it("orders by material, then size falling, then the document, and numbers from 1", () => {
    const parts = made();
    expect(parts.map((p) => [p.number, p.bodies.join(" "), p.count])).toEqual([[1, "top", 1], [2, "leg1 leg2 leg3 leg4", 4], [3, "long1 long2", 2], [4, "shelf", 1]]);
    valid(parts);
  });

  it("counts every place of a body", () => {
    const parts = made([["a", "a", board(100, 50, 10), "Buche", 6]]);
    expect(parts[0]!.count).toBe(6);
  });

  it("keeps equal shapes of different materials apart, and puts a part without material or size last", () => {
    const parts = made([["a", "x", board(100, 50, 10), ""], ["b", "x", board(100, 50, 10), "Eiche"], ["c", "c", undefined, "Eiche"], ["d", "x", board(100, 50, 10), "Buche"]]);
    expect(parts.map((p) => p.bodies.join())).toEqual(["d", "b", "c", "a"]);
  });

  it("never makes a mesh equal to anything, and leaves a body out that was not built", () => {
    const bodies: PartBody[] = [{ id: "m1", name: "Scan", mesh: true, places: 1 }, { id: "m2", name: "Scan", mesh: true, places: 1 }, { id: "gone", name: "Kaputt", places: 1 }];
    const list = listRows({ parts: [], bodies, equal: new Map() });
    expect(list.rows.map((r) => r.bodies.join())).toEqual(["m1", "m2"]);
    expect(list.unread).toEqual(["gone"]);
  });

  it("is nothing without bodies", () => {
    expect(makeParts([], new Map(), counter())).toBeUndefined();
  });

  it("takes the bodies of a drawing in the order of the document, with their materials", () => {
    const body = (id: string, material?: string) => ({ id, name: id, createdBy: "f1", visible: true, ...(material ? { material } : {}) });
    const doc = { components: [{ bodies: [body("b1", "x1"), body("b2"), body("b3")] }], materials: [{ id: "x1", name: "Buche", density: 0.7 }] } as unknown as HalfCubeDocument;
    expect(partBodies(doc, [{ body: "b2" }, { body: "b1" }, { body: "b1" }], new Set(["b2"]))).toEqual([
      { id: "b1", name: "b1", material: "x1", materialName: "Buche", places: 2 },
      { id: "b2", name: "b2", mesh: true, places: 1 },
    ]);
  });
});

describe("numbers when the model changes", () => {
  it("shows an unchanged model as it was", () => {
    expect(brief(rowsFor(made(), TABLE))).toEqual([[1, "ok", 1, "top"], [2, "ok", 4, "leg1 leg2 leg3 leg4"], [3, "ok", 2, "long1 long2"], [4, "ok", 1, "shelf"]]);
  });

  it("keeps every number when a part is added in front, and gives it none until it is accepted", () => {
    const parts = made();
    const more: Spec[] = [["board", "board", board(2000, 900, 30)], ...TABLE];
    const list = listRows({ parts, ...model(more) });
    expect(brief(list.rows)).toEqual([[1, "ok", 1, "top"], [2, "ok", 4, "leg1 leg2 leg3 leg4"], [3, "ok", 2, "long1 long2"], [4, "ok", 1, "shelf"], [undefined, "new", 1, "board"]]);
    const after = acceptRows(parts, list, "all", () => "z50")!;
    expect(after.map((p) => [p.id, p.number])).toEqual([...parts.map((p) => [p.id, p.number]), ["z50", 5]]);
    valid(after);
  });

  it("keeps every number when a part is removed, and shows its row as lost until accepted", () => {
    const parts = made();
    const less = TABLE.filter(([id]) => !id.startsWith("long"));
    const list = listRows({ parts, ...model(less) });
    expect(brief(list.rows)).toEqual([[1, "ok", 1, "top"], [2, "ok", 4, "leg1 leg2 leg3 leg4"], [3, "lost", 2, "long1 long2"], [4, "ok", 1, "shelf"]]);
    expect(list.rows[2]!.size).toEqual(board(640, 80, 19));
    const after = acceptRows(parts, list, "all", counter())!;
    expect(after.map((p) => p.number)).toEqual([1, 2, 4]);
    valid(after);
  });

  it("does not give a new part the number of one that goes away in the same step", () => {
    const parts = made();
    const list = listRows({ parts, ...model([...TABLE.filter(([id]) => id !== "shelf"), ["new", "new", board(10, 10, 10)]]) });
    expect(acceptRows(parts, list, "all", () => "z50")!.map((p) => p.number)).toEqual([1, 2, 3, 5]);
  });

  it("shows a count or a size that changed, with what was accepted", () => {
    const parts = made();
    const three = rowsFor(parts, TABLE.filter(([id]) => id !== "leg4"));
    expect(three[1]).toMatchObject({ state: "changed", count: 3, accepted: { count: 4 } });
    const longer = TABLE.map((s): Spec => (s[1] === "leg" ? [s[0], s[1], board(720, 50, 50)] : s));
    expect(rowsFor(parts, longer)[1]).toMatchObject({ state: "changed", count: 4, size: board(720, 50, 50), accepted: { size: board(698, 50, 50) } });
  });

  it("takes a body that now equals a row into that row", () => {
    const rows = rowsFor(made(), [...TABLE, ["leg5", "leg", board(698, 50, 50)]]);
    expect(rows[1]).toMatchObject({ state: "changed", count: 5, number: 2 });
    expect(rows).toHaveLength(4);
  });

  it("leaves the number with the bodies that stayed as accepted when a part splits", () => {
    const parts = made();
    const split = TABLE.map((s): Spec => (s[0] === "leg1" ? ["leg1", "other", board(500, 50, 50)] : s));
    const list = listRows({ parts, ...model(split) });
    expect(brief(list.rows)).toEqual([[1, "ok", 1, "top"], [2, "changed", 3, "leg2 leg3 leg4"], [3, "ok", 2, "long1 long2"], [4, "ok", 1, "shelf"], [undefined, "new", 1, "leg1"]]);
    const after = acceptRows(parts, list, "all", () => "z50")!;
    expect(after.map((p) => p.bodies.join(" "))).toEqual(["top", "leg2 leg3 leg4", "long1 long2", "shelf", "leg1"]);
    valid(after);
  });

  it("accepts a new part alone without naming a body twice", () => {
    const parts = made();
    const split = TABLE.map((s): Spec => (s[0] === "leg4" ? ["leg4", "other", board(500, 50, 50)] : s));
    const list = listRows({ parts, ...model(split) });
    const fresh = list.rows.find((r) => r.state === "new")!;
    const after = acceptRows(parts, list, new Set([fresh.key]), () => "z50")!;
    valid(after);
    expect(after[1]).toMatchObject({ count: 4, bodies: ["leg1", "leg2", "leg3"] });
    // The row that was not accepted still shows as changed.
    expect(rowsFor(after, split)[1]!.state).toBe("changed");
  });

  it("keeps two rows apart whose parts became equal", () => {
    const parts = made();
    const merged = TABLE.map((s): Spec => (s[1] === "long" ? [s[0], "leg", board(698, 50, 50)] : s));
    expect(brief(rowsFor(parts, merged))).toEqual([[1, "ok", 1, "top"], [2, "ok", 4, "leg1 leg2 leg3 leg4"], [3, "changed", 2, "long1 long2"], [4, "ok", 1, "shelf"]]);
  });

  it("keeps a body with its row when its material changes for all of the row, and splits it for some", () => {
    const parts = made();
    const all = TABLE.map((s): Spec => (s[1] === "long" ? [s[0], s[1], s[2], "Eiche"] : s));
    expect(rowsFor(parts, all)[2]).toMatchObject({ state: "ok", material: "Eiche" });
    const one = TABLE.map((s): Spec => (s[0] === "long2" ? [s[0], s[1], s[2], "Eiche"] : s));
    expect(brief(rowsFor(parts, one)).slice(2)).toEqual([[3, "changed", 1, "long1"], [4, "ok", 1, "shelf"], [undefined, "new", 1, "long2"]]);
  });

  it("calls a row unknown while one of its bodies is not built, with the accepted count", () => {
    const parts = made();
    const { bodies, equal } = model(TABLE);
    equal.delete("leg2");
    const list = listRows({ parts, bodies, equal });
    expect(list.rows[1]).toMatchObject({ state: "unknown", count: 4, size: board(698, 50, 50) });
    expect(acceptRows(parts, list, "all", counter())![1]).toEqual(parts[1]);
  });

  it("keeps the name and a row that is left out", () => {
    const parts = made().map((p) => (p.number === 2 ? { ...p, name: "Fuss", off: true as const } : p));
    const rows = rowsFor(parts, TABLE);
    expect(rows[1]).toMatchObject({ name: "Fuss", off: true, state: "ok" });
    expect(rows).toHaveLength(4);
  });

  it("takes a new body in place of a removed equal one into what is accepted", () => {
    const parts = made();
    const swapped = TABLE.map((s): Spec => (s[0] === "leg4" ? ["leg9", "leg", s[2]] : s));
    const list = listRows({ parts, ...model(swapped) });
    expect(list.rows[1]!.state).toBe("ok");
    expect(acceptRows(parts, list, "all", counter())![1]!.bodies).toEqual(["leg1", "leg2", "leg3", "leg9"]);
  });
});

describe("accepting", () => {
  it("gives back the very same rows when nothing changed, also with a name and a row left out", () => {
    const parts = made().map((p, i): DrawingPart => (i === 1 ? { ...p, off: true, name: "Bein" } : p));
    const after = acceptRows(parts, listRows({ parts, ...model(TABLE) }), "all", counter())!;
    expect(after.map((p, i) => p === parts[i])).toEqual(parts.map(() => true));
  });

  it("lets a row go whose last body went into the accepted one: no body is ever in two rows", () => {
    const specs: Spec[] = [["a", "a", board(300, 100, 19)], ["b", "b", board(200, 100, 19)]];
    const parts = made(specs);
    const [first, second] = listRows({ parts, ...model(specs) }).rows;
    const rows: ListRow[] = [{ ...first!, state: "changed", bodies: ["a", "b"], count: 2 }, { ...second!, state: "lost", bodies: [] }];
    const after = acceptRows(parts, { rows, unread: [] }, new Set([first!.key]), counter())!;
    expect(after.map((p) => [p.number, p.bodies])).toEqual([[1, ["a", "b"]]]);
  });
});
