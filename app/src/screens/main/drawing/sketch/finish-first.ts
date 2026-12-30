// Another sheet, another drawing or another workspace: an open sketch on a sheet is finished first, with what the engine is still working on. Without one it happens at once.
import type { CommandWorkspace } from "../../../../commands/workspace.ts";

/** Waits for the open sketch on a sheet to be finished; nothing to wait for without one. Never rejects: the sketch is closed either way, with what was done so far. */
export async function finishSheetSketch(workspace: Pick<CommandWorkspace, "sheetSketch" | "finishSketch">): Promise<void> {
  if (!workspace.sheetSketch) return;
  try {
    await workspace.finishSketch();
  } catch (error) {
    console.warn("The sketch on the sheet did not end properly.", error);
  }
}

export function afterSheetSketch(workspace: Pick<CommandWorkspace, "sheetSketch" | "finishSketch">, then: () => void): void {
  if (!workspace.sheetSketch) then();
  else void finishSheetSketch(workspace).then(then);
}
