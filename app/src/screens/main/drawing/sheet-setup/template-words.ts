// What a kept template holds, in a few words for the paper window and the settings: the paper and whatever differs from a plain new sheet.
import { paperName } from "../../../../drawing/paper.ts";
import type { SheetTemplate } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";

export function templateWords(t: Translate, decimalComma: boolean, template: SheetTemplate): string {
  const w = "main.drawingSheetSetup.template.holds";
  const number = (n: number): string => (decimalComma ? String(n).replace(".", ",") : String(n));
  const name = paperName(template, decimalComma);
  const { general, tolerance, edges, mass } = template.title;
  const notes = template.notes.length;
  return [
    template.paper === "custom" ? name : t(template.landscape ? "main.drawingWorkspace.paper.landscape" : "main.drawingWorkspace.paper.portrait", { paper: name }),
    ...(template.zones ? [t(`${w}.zones`)] : []),
    ...(general?.kind === "iso2768_1989" ? [`ISO 2768-1 ${general.grade}`] : general ? [`±${number(general.value)} mm`] : tolerance !== undefined ? [t(`${w}.tolerance`)] : []),
    ...(edges !== undefined ? [t(`${w}.edges`)] : []),
    ...(mass ? [t(`${w}.mass`)] : []),
    ...(template.way === "chain" ? [t(`${w}.chain`)] : template.way === "table" ? [t(`${w}.table`)] : []),
    ...(notes === 1 ? [t(`${w}.notesOne`)] : notes > 1 ? [t(`${w}.notesMany`, { count: notes })] : []),
  ].join(", ");
}
