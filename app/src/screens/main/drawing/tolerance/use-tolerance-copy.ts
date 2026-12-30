// Copying the tolerance of one dimension to others: every dimension that is chosen on the sheet while it lasts gets it, one at a time and one step each. It ends
// with "Done", with Esc, or when something else than a dimension is chosen.
import { useCallback, useEffect, useState } from "react";
import { commandErrorWords } from "../../../../commands/common.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import type { RunCommand } from "./DimensionCard.tsx";

export interface ToleranceCopy {
  /** The dimension copied from; null: not copying. */
  readonly from: string | null;
  /** The dimensions that have got it. */
  readonly done: readonly string[];
  readonly refused: string | null;
  readonly start: (from: string) => void;
  readonly stop: () => void;
}

interface State {
  readonly from: string | null;
  readonly done: readonly string[];
  readonly refused: string | null;
}
const IDLE: State = { from: null, done: [], refused: null };

export function useToleranceCopy(t: Translate, edit: Pick<DrawingEdit, "selection">, run: RunCommand): ToleranceCopy {
  const [now, setNow] = useState(IDLE);
  const selection = edit.selection;
  const target = selection?.kind === "dimension" ? selection.id : null;
  const from = now.from;
  // Something else is chosen, or nothing: the copying is over (state is adjusted while rendering, not one render later).
  if (from && target === null) setNow(IDLE);

  useEffect(() => {
    if (!from || target === null || target === from) return;
    // An answer is counted even when the next dimension is chosen before it comes; one for an ended copy is dropped.
    void run("drawing.dimension.copyTolerance", { from, to: target }).then((answer) => {
      setNow((before) =>
        before.from !== from
          ? before
          : answer.ok
            ? { from, done: before.done.includes(target) ? before.done : [...before.done, target], refused: null }
            : { ...before, refused: commandErrorWords(t, answer.error) ?? t("main.drawingWorkspace.tree.failed") },
      );
    });
    // Only what is chosen starts a copy, not a new function of the same work.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [from, target]);

  return { ...now, start: useCallback((id: string) => setNow({ ...IDLE, from: id }), []), stop: useCallback(() => setNow(IDLE), []) };
}
