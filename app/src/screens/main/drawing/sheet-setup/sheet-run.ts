// One command about one sheet, for windows that say a refusal where the user is looking. Every call is one undo step.
import { commandErrorWords } from "../../../../commands/common.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";

/** Null when it was done, else why not, in words for the user. */
export type SheetRun = (command: string, params?: Record<string, unknown>) => Promise<string | null>;

/** The commands that are about a whole sheet; the others find theirs by the thing they name. */
const OF_SHEET = new Set(["drawing.setPaper", "drawing.setScale", "drawing.setTitle", "drawing.shape.add", "drawing.picture.add"]);

export function sheetRunner(model: HalfCubeModelImpl, t: Translate, drawingId: string, sheetId: string): SheetRun {
  return async (command, params = {}) => {
    const answer = await model.commands.run(command, { id: drawingId, ...(OF_SHEET.has(command) ? { sheet: sheetId } : {}), ...params }, { source: "ui" });
    if (answer.ok) return null;
    const words = commandErrorWords(t, answer.error);
    if (words === null) console.warn(answer.error.message);
    return words ?? t("main.drawingWorkspace.tree.failed");
  };
}
