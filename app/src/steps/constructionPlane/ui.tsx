// The construction plane command in the main window: the shared construction command (construction-common/use-datum-step.tsx) for planes.
import { useDatumStep, type DatumStepUi } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepUiContext } from "../ui-types.ts";

function useConstructionPlaneStep(ctx: StepUiContext): DatumStepUi {
  return useDatumStep(ctx, "constructionPlane", "offset");
}

export default defineStepUi({ type: "constructionPlane", useCommand: useConstructionPlaneStep });
