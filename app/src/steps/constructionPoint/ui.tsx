// The construction point command in the main window: the shared construction command (construction-common/use-datum-step.tsx) for points.
import { useDatumStep, type DatumStepUi } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepUiContext } from "../ui-types.ts";

function useConstructionPointStep(ctx: StepUiContext): DatumStepUi {
  return useDatumStep(ctx, "constructionPoint", "vertex");
}

export default defineStepUi({ type: "constructionPoint", useCommand: useConstructionPointStep });
