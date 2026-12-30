// The title block with its additional row, the narrow one of small paper, the table of changes and the mass.
import { describe, expect, it } from "vitest";
import type { DrawingRevision, DrawingSheet, DrawingTitle, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { roomOf, type Room } from "../../../app/src/drawing/layout.ts";
import { massFieldText, sheetMass } from "../../../app/src/drawing/mass.ts";
import { TITLE_BLOCK, frameOf, titleBlockOf } from "../../../app/src/drawing/paper.ts";
import { MOST_REVISION_ROWS, currentRevision, nextRevisionMark, revisionTable, revisionTableHeight } from "../../../app/src/drawing/revisions.ts";
import { generalToleranceText, isStamped, openingTable, titleBlock, type StampWords, type TitleInput, type TitleStamp } from "../../../app/src/drawing/title.ts";
import type { SceneBox, SceneMark, SceneText } from "../../../app/src/drawing/types.ts";
import { measure, words } from "./sheet-helpers.ts";

const stampWords: StampWords = { number: "Nummer", mass: "Masse", changes: { mark: "Stand", change: "Änderung", date: "Datum", name: "Name", older: "Ältere Änderungen stehen in der Datei." } };
const rows = (n: number): DrawingRevision[] => Array.from({ length: n }, (_, i) => ({ mark: String(i + 1), text: `Änderung ${i + 1}`, date: "28.12.2026", name: "M. Muster" }));

type Paper = Pick<DrawingSheet, "paper" | "landscape" | "size">;

function input(paper: Paper, title: DrawingTitle = {}, more: Partial<TitleInput> = {}): TitleInput {
  const sheet: DrawingSheet = { id: "z1", views: [], dimensions: [], notes: [], ...paper, title };
  return {
    room: { ...roomOf(paper.paper, paper.landscape, 0, 0), frame: frameOf(paper.paper, paper.landscape, paper.size) } satisfies Room,
    sheet,
    scale: { paper: 1, model: 1 },
    projection: "first",
    sheetNumber: 1,
    sheetCount: 1,
    sides: [],
    defaults: { title: "Lagerplatte", material: "Aluminium" },
    words,
    measure,
    ...more,
  };
}

const textsOf = (marks: readonly SceneMark[], id: string): string[] => marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "title" && m.owner.id === id ? [m.text] : []));
const A3: Paper = { paper: "A3", landscape: true };
const A5: Paper = { paper: "A5", landscape: false };
const OWN: Paper = { paper: "custom", landscape: false, size: { width: 160, height: 200 } };
const logo = { checksum: "cd".repeat(32), type: "png" as const, width: 30, height: 20, bytes: 999 };
const full: DrawingTitle = { number: "KT-004", mass: true, name: "M. Muster", date: "28.12.2026", tolerance: "± 0,2 mm", edges: "alle leicht gebrochen" };

/** What of a title block lies outside its cell or on another one; nothing when it is laid out well. */
function misplaced(made: ReturnType<typeof titleBlock>): string[] {
  const cells = [...made.fields].filter(([key]) => key !== "revisions");
  const inside = (outer: SceneBox, inner: SceneBox) => inner.x >= outer.x - 1e-6 && inner.y >= outer.y - 1e-6 && inner.x + inner.width <= outer.x + outer.width + 1e-6 && inner.y + inner.height <= outer.y + outer.height + 1e-6;
  const overlap = (a: SceneBox, b: SceneBox) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1e-6;
  const boxes = cells.flatMap(([key, box], i) => [
    ...(inside(made.box, box) ? [] : [`${key} leaves the block`]),
    ...cells.slice(i + 1).flatMap(([other, next]) => (overlap(box, next) ? [`${key} lies on ${other}`] : [])),
  ]);
  const texts = made.marks.flatMap((mark) => {
    const box = mark.kind === "text" && mark.owner.kind === "title" ? made.fields.get(mark.owner.id) : undefined;
    if (mark.kind !== "text" || !box) return [];
    const glyphs = { x: mark.at.x, y: mark.at.y - mark.height, width: measure(mark.text, mark.height, mark.bold), height: mark.height };
    return inside(box, glyphs) ? [] : [`"${mark.text}" leaves its cell`];
  });
  return [...boxes, ...texts];
}

describe("the additional row of the title block", () => {
  it("is not there for a sheet that says nothing about it: the block is the same with and without the words for it", () => {
    for (const paper of ["A4", "A3", "A2"] as const) {
      const plain = input({ paper, landscape: true }, { name: "x", logo });
      expect(titleBlock({ ...plain, stamp: { words: stampWords, mass: "12 g", revisions: [] } })).toEqual(titleBlock(plain));
      expect(titleBlock(plain).box).toEqual(plain.room.title);
      expect(titleBlock(plain).box.height).toBe(TITLE_BLOCK.height);
    }
  });

  it("comes with a number, a state, the mass or a table of changes", () => {
    expect(isStamped({})).toBe(false);
    expect(isStamped({}, [])).toBe(false);
    for (const title of [{ number: "" }, { revision: "B" }, { mass: true as const }]) expect(isStamped(title)).toBe(true);
    expect(isStamped({}, rows(1))).toBe(true);
  });

  it("writes number, mass and state above the usual rows, which stay where they are", () => {
    const stamp: TitleStamp = { words: stampWords, mass: "104 g" };
    const made = titleBlock(input(A3, { number: "KT-004", revision: "B", mass: true }, { stamp }));
    const plain = titleBlock(input(A3));
    expect(textsOf(made.marks, "number")).toEqual(["Nummer", "KT-004"]);
    expect(textsOf(made.marks, "mass")).toEqual(["Masse", "104 g"]);
    expect(textsOf(made.marks, "revision")).toEqual(["Stand", "B"]);
    expect(made.box).toMatchObject({ y: plain.box.y - 11, height: 55 });
    for (const [key, box] of plain.fields) expect(made.fields.get(key)).toEqual(box);
    expect(misplaced(made)).toEqual([]);
  });

  it("leaves the mass empty when there is none, and when the sheet does not ask for it", () => {
    expect(textsOf(titleBlock(input(A3, { mass: true }, { stamp: { words: stampWords, mass: "" } })).marks, "mass")).toEqual(["Masse"]);
    expect(textsOf(titleBlock(input(A3, { number: "1" }, { stamp: { words: stampWords, mass: "104 g" } })).marks, "mass")).toEqual(["Masse"]);
  });
});

describe("the title block of small paper", () => {
  it.each([
    ["A5 upright", A5],
    ["a size of its own", OWN],
  ])("holds every field on %s", (_, paper) => {
    for (const title of [full, { ...full, logo }]) {
      const made = titleBlock(input(paper, title, { stamp: { words: stampWords, mass: "104 g", revisions: rows(2) }, sheetCount: 6 }));
      expect(made.fits).toBe(true);
      expect(made.box).toMatchObject({ width: 118, height: 77 });
      expect([...made.fields.keys()].sort()).toEqual([...(title.logo ? ["logo"] : []), "date", "edges", "format", "mass", "material", "name", "number", "revision", "revisions", "scale", "sheet", "title", "tolerance", "units"].sort());
      expect(misplaced(made)).toEqual([]);
      for (const key of ["number", "name", "date", "scale", "units", "sheet"]) expect(textsOf(made.marks, key).join(" ")).not.toContain("…");
      expect(textsOf(made.marks, "name")).toEqual(["Gezeichnet", "M. Muster"]);
    }
  });

  it("says when the paper has no room for it", () => {
    expect(titleBlock(input({ paper: "custom", landscape: true, size: { width: 100, height: 100 } })).fits).toBe(false);
  });
});

describe("the words of the title block", () => {
  const value = (made: ReturnType<typeof titleBlock>, key: string) => textsOf(made.marks, key).at(-1);

  it("name the paper and a size of its own", () => {
    expect(value(titleBlock(input(A3)), "format")).toBe("A3 quer");
    expect(value(titleBlock(input({ paper: "ansiA", landscape: false })), "format")).toBe("Letter hoch");
    expect(value(titleBlock(input({ paper: "custom", landscape: true, size: { width: 500, height: 300 } })), "format")).toBe("500 × 300 mm");
  });

  it("write a free scale against 1", () => {
    expect(value(titleBlock(input(A3, {}, { scale: { paper: 2, model: 5 } })), "scale")).toBe("1:2,5");
    expect(value(titleBlock(input(A3, {}, { scale: { paper: 2, model: 5 }, format: { settings: { lengthUnit: "mm" }, decimalComma: false } })), "scale")).toBe("1:2.5");
    expect(value(titleBlock(input(A3, {}, { scale: "ohne" })), "scale")).toBe("ohne");
  });

  it("say the tolerance that holds where none is given", () => {
    expect(generalToleranceText(undefined, true)).toBe("");
    expect(generalToleranceText({ kind: "value", value: 0.5 }, true, { lengthUnit: "mm" })).toBe("±0,5");
    for (const grade of ["f", "m", "c", "v"] as const) expect(generalToleranceText({ kind: "iso2768_1989", grade }, true)).toBe(`ISO 2768-1:1989 – ${grade}`);
    expect(value(titleBlock(input(A3, { general: { kind: "iso2768_1989", grade: "m" } })), "tolerance")).toBe("ISO 2768-1:1989 – m");
    expect(value(titleBlock(input(A3, { general: { kind: "value", value: 10 } })), "tolerance")).toBe("±10 mm");
  });

  it("never round a general tolerance away", () => {
    const of = (mm: number, lengthUnit: "mm" | "in") => generalToleranceText({ kind: "value", value: mm }, false, { lengthUnit, lengthDecimals: 0 });
    expect(of(0.005, "mm")).toBe("±0.005");
    expect(of(0.127, "in")).toBe("±0.005");
    expect(of(0.1, "in")).toBe("±0.00393701");
    expect(of(1e-12, "mm")).toBe("±0.000000000001");
  });
});

describe("the table of changes", () => {
  const below = { x: 230, y: 232, width: 180, height: 55 };

  it("is as high as its rows, with a line about those that are left out", () => {
    expect(revisionTableHeight(0)).toBe(0);
    expect(revisionTableHeight(1)).toBe(11);
    expect(revisionTableHeight(MOST_REVISION_ROWS)).toBe(5 + 8 * 6);
    expect(revisionTableHeight(MOST_REVISION_ROWS + 1)).toBe(5 + 9 * 6);
    expect(revisionTableHeight(50)).toBe(5 + 9 * 6);
    expect(revisionTable(below, [], stampWords.changes, measure)).toEqual({ marks: [] });
  });

  it("stands on the title block with the newest row next to it", () => {
    const made = revisionTable(below, rows(3), stampWords.changes, measure);
    expect(made.box).toEqual({ x: 230, y: 232 - 23, width: 180, height: 23 });
    const y = (value: string) => made.marks.find((m): m is SceneText => m.kind === "text" && m.text === value)!.at.y;
    expect(y("Änderung")).toBeLessThan(y("Änderung 1"));
    expect(y("Änderung 1")).toBeLessThan(y("Änderung 2"));
    expect(y("Änderung 3")).toBeCloseTo(232 - 1.4, 6);
    expect(textsOf(made.marks, "revisions")).not.toContain(stampWords.changes.older);
  });

  it("shows the newest eight and says that there are older ones", () => {
    const eight = textsOf(revisionTable(below, rows(8), stampWords.changes, measure).marks, "revisions");
    expect(eight).toContain("Änderung 1");
    expect(eight).not.toContain(stampWords.changes.older);
    const nine = textsOf(revisionTable(below, rows(9), stampWords.changes, measure).marks, "revisions");
    expect(nine).not.toContain("Änderung 1");
    expect(nine).toContain("Änderung 2");
    expect(nine).toContain("Änderung 9");
    expect(nine).toContain(stampWords.changes.older);
  });

  it("is written with the title block, which names its newest mark as the state", () => {
    const made = titleBlock(input(A3, {}, { stamp: { words: stampWords, revisions: rows(3) } }));
    expect(textsOf(made.marks, "revision")).toEqual(["Stand", "3"]);
    expect(made.fields.get("revisions")).toEqual({ x: made.box.x, y: made.box.y - 23, width: 180, height: 23 });
    expect(currentRevision({ revision: "B" }, undefined)).toBe("B");
    expect(currentRevision({}, undefined)).toBeUndefined();
  });

  it.each([
    [[], "A"], [["A"], "B"], [["H"], "J"], [["N"], "P"], [["I"], "J"], [["Z"], "AA"], [["AH"], "AJ"], [["AZ"], "BA"], [["ZZ"], "AAA"], [["a"], "B"], [["1"], "2"], [["A", "9"], "10"],
  ])("proposes behind %j the mark %s", (marks, next) => {
    expect(nextRevisionMark(marks.map((mark) => ({ mark })))).toBe(next);
  });

  it("proposes nothing behind a mark that is neither letter nor number", () => {
    expect(nextRevisionMark([{ mark: "V1.2" }])).toBeUndefined();
    expect(nextRevisionMark(undefined)).toBe("A");
  });
});

describe("the mass of what a sheet shows", () => {
  const doc = {
    materials: [{ id: "m1", name: "Alu", density: 2.7 }],
    components: [{ bodies: [{ id: "b1", material: "m1" }, { id: "b2", material: "m1" }, { id: "b3" }] }],
  } as unknown as HalfCubeDocument;
  const volumes: Record<string, number> = { b1: 1000, b2: 2000, b3: 500 };
  const of = (...shown: string[]) => sheetMass(doc, shown.map((body) => ({ body, name: `Teil ${body}` })), (body) => volumes[body]);
  const format = { settings: {}, decimalComma: true };

  it("adds up every shown body, a part that is there twice twice", () => {
    expect(of("b1", "b2").grams).toBeCloseTo(8.1, 9);
    expect(of("b1", "b1").grams).toBeCloseTo(5.4, 9);
    expect(massFieldText(of("b1", "b2"), format)).toBe("8,1 g");
  });

  it("is none at all while one body has no material, and names it once", () => {
    const made = of("b1", "b3", "b3");
    expect(made).toEqual({ grams: null, withoutMaterial: ["Teil b3"], withoutVolume: [] });
    expect(massFieldText(made, format)).toBe("");
  });

  it("is none while a body is not built, and none for a sheet that shows nothing", () => {
    expect(sheetMass(doc, [{ body: "b1", name: "Platte" }], () => undefined)).toEqual({ grams: null, withoutMaterial: [], withoutVolume: ["Platte"] });
    expect(of().grams).toBeNull();
  });
});

describe("the table of openings under a narrow title block", () => {
  it("keeps every line and text inside its width", () => {
    const box = { ...titleBlockOf(frameOf("A5", false), false).box, y: 20, height: 19 };
    const openings = [{ form: "circle", min: { x: 0, y: 0, z: 0 }, max: { x: 12, y: 12, z: 0 }, through: true, edges: [], source: { face: "f", edges: [] } }] as unknown as Parameters<typeof openingTable>[1];
    const marks = openingTable(box, openings, { x: 0, y: 0, z: 0 }, words, measure, ["Kabeldurchlass"]);
    const reach = marks.flatMap((mark) => {
      if (mark.kind === "stroke") return mark.curves.flatMap((c) => (c.kind === "line" ? [c.start.x, c.end.x] : []));
      return mark.kind === "text" ? [mark.at.x + measure(mark.text, mark.height, mark.bold) / 2] : [];
    });
    expect(reach.length).toBeGreaterThan(10);
    expect(Math.max(...reach)).toBeLessThanOrEqual(box.x + box.width + 1e-6);
  });
});
