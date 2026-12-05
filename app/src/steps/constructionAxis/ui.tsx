// The construction axis command in the main window: the shared construction command (construction-common/use-datum-step.tsx) for axes.
import { useDatumStep, type DatumStepUi } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepUiContext } from "../ui-types.ts";

function useConstructionAxisStep(ctx: StepUiContext): DatumStepUi {
  return useDatumStep(ctx, "constructionAxis", "faceAxis");
}

export default defineStepUi({ type: "constructionAxis", useCommand: useConstructionAxisStep });
