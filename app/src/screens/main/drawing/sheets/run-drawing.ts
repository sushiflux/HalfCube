// One command about the open drawing from the sheet's own tools: a refusal is said on the status line.
import { finishSheetSketch } from "../sketch/finish-first.ts";
import { commandErrorWords } from "../../../../commands/common.ts";
import type { CommandResult } from "../../../../commands/registry.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";

export interface DrawingRunner {
  t: Translate;
  model: HalfCubeModelImpl;
  show: (message: StatusMessage) => void;
}

/** The result of the command, or null when it was not done. Every call is one undo step. */
export async function runDrawing({ t, model, show }: DrawingRunner, id: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  await finishSheetSketch(model.commands.workspace);
  const answer: CommandResult = await model.commands.run(id, params, { source: "ui" });
  if (answer.ok) return (answer.result ?? {}) as Record<string, unknown>;
  const text = commandErrorWords(t, answer.error);
  if (text === null) console.warn(answer.error.message);
  show({ text: text ?? t("main.drawingWorkspace.tree.failed"), tone: "warning" });
  return null;
}
