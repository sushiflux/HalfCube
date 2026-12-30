// What a dimension that hangs on the pointer says: the length of the picked line, or the chamfer that the line is. It stands in the line at the top that says what the
// tool waits for, so it never lies where the dimension is to go.
import type { Translate } from "../../../../i18n/core.ts";
import { Segmented } from "../../../../ui/Segmented.tsx";
import type { DraftChoice } from "./use-drawing-edit.ts";

export function DraftChoiceBar({ t, choice, onChoose }: { t: Translate; choice: DraftChoice; onChoose: (value: DraftChoice["value"]) => void }) {
  return (
    // The keys and presses of the bar are its own: the table below would move the sheet with them.
    <div className="pointer-events-auto flex-none" data-testid="drawing-draft-choice" onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <Segmented
        size="sm"
        orientation="horizontal"
        label={t("main.drawingEdit.draftChoice.label")}
        value={choice.value}
        onChange={onChoose}
        options={[
          { value: "length", label: t("main.drawingEdit.draftChoice.length", { value: choice.length }), testId: "drawing-draft-length" },
          choice.chamfer === null
            ? { value: "chamfer", label: t("main.drawingEdit.draftChoice.chamferOff"), testId: "drawing-draft-chamfer", disabled: true, hint: t("main.drawing.refused.chamferNotSquare") }
            : { value: "chamfer", label: t("main.drawingEdit.draftChoice.chamfer", { value: choice.chamfer }), testId: "drawing-draft-chamfer" },
        ]}
      />
    </div>
  );
}
