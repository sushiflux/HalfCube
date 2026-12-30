// What a sheet is called on its tab: its own name, else what it shows.
import { componentOf } from "../../../../document/components.ts";
import type { Drawing, DrawingPart, DrawingPartSize, DrawingSheet, HalfCubeDocument } from "../../../../document/types.ts";
import { lengthUnitInfo, lengthUnitOf } from "../../../../document/units.ts";
import { sheetNumber } from "../../../../drawing/text.ts";
import type { DimensionFormat } from "../../../../drawing/tolerance.ts";
import type { Translate } from "../../../../i18n/core.ts";

export function bodyName(doc: HalfCubeDocument, body: string): string | undefined {
  return doc.components.flatMap((c) => c.bodies).find((b) => b.id === body)?.name;
}

/** The name of a row of the parts list: what the user called it, else the name of its first body, else its number (the body is gone). */
export function partName(t: Translate, doc: HalfCubeDocument, part: DrawingPart): string {
  return part.name ?? part.bodies.map((id) => bodyName(doc, id)).find((name) => name !== undefined) ?? t("main.drawingWorkspace.parts.number", { number: part.number });
}

export function sheetTitle(t: Translate, doc: HalfCubeDocument, drawing: Drawing, sheet: DrawingSheet): string {
  if (sheet.name !== undefined) return sheet.name;
  if (sheet.list) return t("main.drawingWorkspace.sheets.list");
  const target = sheet.target;
  if (!target) return drawing.name;
  if (target.kind === "component") return componentOf(doc, target.component)?.name || drawing.name;
  const part = drawing.parts?.find((p) => p.bodies.includes(target.body));
  return part ? partName(t, doc, part) : (bodyName(doc, target.body) ?? drawing.name);
}

/** The cut size of a part as the list says it, with the unit of the document: "698 × 50 × 50 mm". */
export function sizeText(size: DrawingPartSize, { settings, decimalComma }: DimensionFormat): string {
  const number = (mm: number): string => sheetNumber(mm, settings, decimalComma);
  const values = size.kind === "round" ? [number(size.length), `Ø ${number(size.diameter)}`] : [number(size.length), number(size.width), number(size.thickness)];
  return `${values.join(" × ")} ${lengthUnitInfo(lengthUnitOf(settings)).label}`;
}
