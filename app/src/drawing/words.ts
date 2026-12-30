// The words and numbers of a sheet in the language of the program (SheetWords), from the catalogues (main.drawing.sheet). Pure functions.
import { lengthUnitOf } from "../document/units.ts";
import type { DocumentSettings } from "../document/types.ts";
import type { Translate } from "../i18n/core.ts";
import type { Language } from "../i18n/registry.ts";
import type { ListWords } from "./cut-list.ts";
import { sheetNumber } from "./text.ts";
import type { SheetWords } from "./types.ts";

/** A day as 2026-12-31 the way the language writes it. */
const dayText = (day: string, language: Language): string => new Date(`${day}T12:00:00`).toLocaleDateString(language, { day: "2-digit", month: "2-digit", year: "numeric" });

export function sheetWords(t: Translate, settings: DocumentSettings, decimalComma: boolean, language: Language = "en"): SheetWords {
  const sheet = <K extends string>(key: K) => `main.drawing.sheet.${key}` as const;
  const title = (key: keyof SheetWords["title"]): string => (key === "unitsAre" ? t(`main.drawing.sheet.unitsAre.${lengthUnitOf(settings)}`) : t(sheet(`title.${key}`)));
  return {
    views: {
      top: t("main.drawing.sheet.views.top"),
      front: t("main.drawing.sheet.views.front"),
      left: t("main.drawing.sheet.views.left"),
      right: t("main.drawing.sheet.views.right"),
      back: t("main.drawing.sheet.views.back"),
      bottom: t("main.drawing.sheet.views.bottom"),
      pictorial: t("main.drawing.sheet.views.pictorial"),
      section: t("main.drawing.sheet.views.section"),
      detail: t("main.drawing.sheet.views.detail"),
      auxiliary: t("main.drawing.sheet.views.auxiliary"),
    },
    exploded: t("main.drawing.sheet.exploded"),
    halfSection: t("main.drawing.sheet.halfSection"),
    title: {
      title: title("title"),
      material: title("material"),
      edges: title("edges"),
      tolerance: title("tolerance"),
      name: title("name"),
      date: title("date"),
      scale: title("scale"),
      units: title("units"),
      unitsAre: title("unitsAre"),
      format: title("format"),
      sheet: title("sheet"),
      landscape: title("landscape"),
      portrait: title("portrait"),
    },
    table: {
      number: t("main.drawing.sheet.table.number"),
      opening: t("main.drawing.sheet.table.opening"),
      fromLeft: t("main.drawing.sheet.table.fromLeft"),
      fromFront: t("main.drawing.sheet.table.fromFront"),
      size: t("main.drawing.sheet.table.size"),
      depth: t("main.drawing.sheet.table.depth"),
      corners: t("main.drawing.sheet.table.corners"),
      square: t("main.drawing.sheet.table.square"),
    },
    holeTable: {
      number: t("main.drawing.sheet.holeTable.number"),
      x: t("main.drawing.sheet.holeTable.x"),
      y: t("main.drawing.sheet.holeTable.y"),
      size: t("main.drawing.sheet.holeTable.size"),
    },
    deep: (value) => t("main.drawing.sheet.deep", { value }),
    through: t("main.drawing.sheet.through"),
    depthOpen: t("main.drawing.sheet.depthOpen"),
    openingsThrough: t("main.drawing.sheet.openingsThrough"),
    sightEdge: t("main.drawing.sheet.sightEdge"),
    grain: t("main.drawing.sheet.grain"),
    grainArrow: t("main.drawing.sheet.grainArrow"),
    doubtful: t("main.drawing.sheet.doubtful"),
    noLines: t("main.drawing.sheet.noLines"),
    tooFine: t("main.drawing.sheet.tooFine"),
    unexplained: t("main.drawing.sheet.unexplained"),
    stepFailed: (names) => t("main.drawing.sheet.stepFailed", { names }),
    sightSides: (sides) => {
      const names = sides.map((side) => t(`main.drawing.sheet.sides.${side}`));
      const list = names.length > 1 ? t("main.drawing.sheet.sidesJoin", { rest: names.slice(0, -1).join(", "), last: names.at(-1)! }) : (names[0] ?? "");
      return t(names.length < 4 ? "main.drawing.sheet.edgedSome" : "main.drawing.sheet.edgedAll", { sides: list });
    },
    number: (mm) => sheetNumber(mm, settings, decimalComma),
    hole: {
      long: (value) => t("main.drawing.sheet.hole.long", { value }),
      core: (depth) => t("main.drawing.sheet.hole.core", { depth }),
      bore: (size) => t("main.drawing.sheet.hole.bore", { size }),
      cone: (angle, diameter) => t("main.drawing.sheet.hole.cone", { angle, diameter }),
    },
    stamp: {
      number: t("main.drawing.sheet.stamp.number"),
      mass: t("main.drawing.sheet.stamp.mass"),
      changes: {
        mark: t("main.drawing.sheet.stamp.mark"),
        change: t("main.drawing.sheet.stamp.change"),
        date: t("main.drawing.sheet.stamp.date"),
        name: t("main.drawing.sheet.stamp.name"),
        older: t("main.drawing.sheet.stamp.older"),
      },
    },
    pictureMade: (day) => t("main.drawing.sheet.pictureMade", { date: dayText(day, language) }),
    partCount: (number, count) => t("main.drawing.sheet.partCount", { number, count }),
  };
}

/** The words of the sheet of the parts list. */
/** So many names stand in a sentence; with more it says how many others there are. */
const MOST_NAMES = 3;

/** Names for a sentence, each once: all of a few, else the first ones and the number of the others. */
export function someNames(t: Translate, names: readonly string[]): string {
  const all = [...new Set(names)];
  // "And 1 more" would take as much room as the name itself.
  return all.length <= MOST_NAMES + 1 ? all.join(", ") : t("main.drawing.moreNames", { names: all.slice(0, MOST_NAMES).join(", "), count: all.length - MOST_NAMES });
}

export function listWords(t: Translate, settings: DocumentSettings): ListWords {
  const column = (key: keyof ListWords["columns"]): string => t(`main.drawing.sheet.list.${key}`);
  return {
    heading: (title) => t("main.drawing.sheet.list.heading", { title }),
    columns: {
      number: column("number"),
      part: column("part"),
      count: column("count"),
      material: column("material"),
      length: column("length"),
      width: column("width"),
      thickness: column("thickness"),
      done: column("done"),
    },
    footnote: t("main.drawing.sheet.list.footnote", { units: t(`main.drawing.sheet.unitsAre.${lengthUnitOf(settings)}`) }),
    noScale: t("main.drawing.sheet.list.noScale"),
    fresh: t("main.drawing.sheet.list.fresh"),
    noSize: t("main.drawing.sheet.list.noSize"),
    unchecked: t("main.drawing.sheet.list.unchecked"),
    empty: t("main.drawing.sheet.list.empty"),
  };
}
