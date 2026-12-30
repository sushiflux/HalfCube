// Signs at changed places: their places, what is drawn, the id of the row and what goes when a row or view is deleted.
import { describe, expect, it } from "vitest";
import type { Drawing, DrawingRevisionMark, DrawingSheet } from "../../../app/src/document/types.ts";
import { nextRevisionMark } from "../../../app/src/drawing/revisions.ts";
import { revisionMarkPlace, revisionMarkPoint, revisionMarkScene, revisionRowId, withoutRevisionMarks, withoutRowMarks } from "../../../app/src/drawing/revision-marks.ts";

const views = new Map([["z1", { x: 50, y: 40, width: 100, height: 80 }]]);
const measure = (value: string, height: number) => value.length * height * 0.7;
const rows = [{ id: "z7", mark: "A", text: "first" }, { mark: "B", text: "second" }];
const sign: DrawingRevisionMark = { id: "z8", revision: "z7", view: "z1", at: { x: 10, y: 20 } };
const sheet = (revisionMarks: DrawingRevisionMark[]) => ({ id: "z0", revisionMarks }) as unknown as DrawingSheet;

describe("revision marks", () => {
  it("moves with its view or stays on the paper", () => {
    expect(revisionMarkPlace({ x: 60, y: 60 }, views)).toEqual({ view: "z1", at: { x: 10, y: 20 } });
    expect(revisionMarkPlace({ x: 200, y: 10 }, views)).toEqual({ at: { x: 200, y: 10 } });
    expect(revisionMarkPoint(sign, new Map([["z1", { x: 70, y: 40, width: 1, height: 1 }]]))).toEqual({ x: 80, y: 60 });
    expect(revisionMarkPoint(sign, new Map())).toBeUndefined();
  });

  it("is a triangle with the letter of its row, its middle at its place", () => {
    const { marks, boxes } = revisionMarkScene([sign], rows, views, measure);
    expect(marks.map((m) => m.kind)).toEqual(["stroke", "text"]);
    expect(marks[1]).toMatchObject({ text: "A", anchor: "middle", owner: { kind: "revisionMark", id: "z8" } });
    const { box } = boxes.get("z8")!;
    expect(box.width).toBeCloseTo(9.24);
    expect(box.height).toBeCloseTo(8, 1);
    expect(box.x + box.width / 2).toBeCloseTo(60);
    expect(box.y + (2 * box.height) / 3).toBeCloseTo(60);
  });

  it("follows the row when it is renamed, grows for a long one and needs the row", () => {
    const long = revisionMarkScene([sign], [{ id: "z7", mark: "AB12", text: "" }], views, measure);
    expect(long.marks[1]).toMatchObject({ text: "AB12" });
    expect(long.boxes.get("z8")!.box.width).toBeGreaterThan(14);
    expect(revisionMarkScene([sign], rows.slice(1), views, measure).marks).toEqual([]);
  });

  it("gives a row its id with the first sign, the last row unless another is named", () => {
    const drawing = { revisions: rows, sheets: [] } as unknown as Drawing;
    const made = revisionRowId(drawing, () => "z20")!;
    expect(made.id).toBe("z20");
    expect(made.drawing.revisions![1]).toMatchObject({ id: "z20", mark: "B" });
    expect(revisionRowId(drawing, () => "z21", 0)).toEqual({ drawing, id: "z7" });
    expect(revisionRowId({ sheets: [] } as unknown as Drawing, () => "z22")).toBeUndefined();
  });

  it("goes with its row or view", () => {
    const paper: DrawingRevisionMark = { id: "z9", revision: "z20", at: { x: 1, y: 1 } };
    const drawing = { sheets: [sheet([sign, paper])] } as unknown as Drawing;
    expect(withoutRowMarks(drawing, "z7").sheets[0]!.revisionMarks).toEqual([paper]);
    expect(withoutRowMarks(drawing, undefined)).toBe(drawing);
    expect(withoutRevisionMarks(sheet([sign]), (m) => m.view === "z1")).not.toHaveProperty("revisionMarks");
    const same = sheet([paper]);
    expect(withoutRevisionMarks(same, (m) => m.view === "z1")).toBe(same);
  });

  it("counts on without I and O", () => {
    expect([nextRevisionMark([{ mark: "H" }]), nextRevisionMark([{ mark: "N" }])]).toEqual(["J", "P"]);
  });
});
