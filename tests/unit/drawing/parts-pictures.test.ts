// On request only: writes a sheet with numbers and notes and the sheets of parts lists as SVG into _build/drawing-parts/, to look at them. Run with
// HALFCUBE_DRAWING_PICTURES=1.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { balloonMarks } from "../../../app/src/drawing/balloons.ts";
import { calloutMarks, type CalloutView } from "../../../app/src/drawing/callouts.ts";
import { cutList, type CutListInput, type ListWords } from "../../../app/src/drawing/cut-list.ts";
import type { ListRow } from "../../../app/src/drawing/parts.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { assembly, box, numbersFor, sideTable, type Box } from "./box-assembly.ts";
import { sceneSvg } from "./scene-svg.ts";
import { FONTS, measure, words } from "./sheet-helpers.ts";

const listWords: ListWords = {
  heading: (title) => `Zuschnittliste ${title}`,
  columns: { number: "Nr.", part: "Teil", count: "Anz.", material: "Material", length: "Länge", width: "Breite", thickness: "Dicke", done: "fertig" },
  footnote: "Länge × Breite × Dicke in mm, je Teil das Fertigmaß.",
  noScale: "ohne",
  fresh: "neu",
  noSize: "– = Maß nicht bestimmbar.",
  unchecked: "? = nicht geprüft, der Körper ist nicht gebaut.",
  empty: "Keine Teile.",
};

const many = (): Box[] => Array.from({ length: 24 }, (_, i) => box(`Brett ${i + 1}`, "Buche", (i % 6) * 260, (i % 6) * 260 + 150 + i, Math.floor(i / 6) * 200, Math.floor(i / 6) * 200 + 120, 0, 40 + i * 5));

it.runIf(process.env["HALFCUBE_DRAWING_PICTURES"] === "1")("writes the pictures", () => {
  const folder = join(repoRoot, "_build", "drawing-parts");
  mkdirSync(folder, { recursive: true });
  const write = (name: string, scene: SheetScene) => writeFileSync(join(folder, `${name}.svg`), sceneSvg(scene, FONTS.regular));

  for (const [name, boxes] of [["table", sideTable()], ["many", many()]] as const) {
    const a = assembly(boxes);
    const { balloons, unplaced } = numbersFor(a);
    expect(unplaced.filter((u) => u.reason !== "hidden")).toEqual([]);
    const numbers = balloonMarks({ balloons, rows: a.rows, bodies: a.bodies, views: a.views, room: a.room, measure });
    const front = a.views[1]!;
    const edge = front.lines!.lines.find((l) => l.entry === 0)!;
    const notes = calloutMarks({
      callouts: [{ id: "z800", view: front.id, spot: { kind: "edge", at: { body: "b1" }, edge: edge.name }, share: 0.7, text: "Kanten brechen, vor dem Verleimen schleifen", to: { x: 8, y: -16 } }],
      views: new Map<string, CalloutView>([[front.id, { view: a.sheet.views[1]!, lines: front.lines, paper: front.paper }]]),
      bodies: a.bodies,
      frame: a.room.frame,
      measure,
    });
    write(name, { ...a.scene, marks: [...a.scene.marks, ...notes.marks, ...numbers.marks] });
    const given: CutListInput = {
      sheet: { id: "z9", paper: "A4", landscape: false, views: [], dimensions: [], title: {}, notes: [], list: true },
      rows: a.rows,
      projection: "first",
      defaults: { title: "Beistelltisch", material: "Buche massiv, Multiplex Birke" },
      words,
      list: listWords,
      measure,
      firstPage: 2,
    };
    cutList(given).pages.forEach((page, i) => write(`${name}-list-${i + 1}`, page.scene));
    if (name === "table") {
      const rows: ListRow[] = [
        ...a.rows.map((r, i): ListRow => (i === 1 ? { ...r, name: "Bein mit sehr langem Namen für die Probe, links vorne und hinten" } : i === 3 ? { ...r, state: "lost" } : r)),
        { key: "new:b99", state: "new", name: "Dübel", material: "Buche massiv", count: 8, size: { kind: "round", length: 30, diameter: 8 }, bodies: ["b99"] },
        { key: "new:b98", state: "new", name: "Scan_Griff", material: "", count: 1, bodies: ["b98"] },
      ];
      write("states-list", cutList({ ...given, rows }).pages[0]!.scene);
    }
  }
});
