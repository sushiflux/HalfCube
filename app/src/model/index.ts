// Public surface of the model layer. The UI imports from here (and from ../document) only, never the engine client.
export type {
  BodyMeshView,
  BodyView,
  ConstraintProposal,
  ConstraintState,
  CurveOpsOutcome,
  DragView,
  EditOutcome,
  EntityState,
  ExtrudeEditor,
  ExtrudeExtent,
  ExtrudeOperation,
  ExtrudeParams,
  ExtrudePatch,
  ExtrudeView,
  LineOptions,
  ModelView,
  HalfCubeModel,
  PointInput,
  ProfileView,
  ProposeOutcome,
  SketchCircleView,
  SketchConstraintView,
  SketchDimensionView,
  SketchDrag,
  SketchEditor,
  SketchEllipseArcView,
  SketchLineView,
  SketchPointView,
  SketchProfiles,
  SketchView,
  SolveStatus,
} from "./editors.ts";
export { defaultDisplayAccuracy, displayAccuracies } from "./display-accuracy.ts";
export type { DisplayAccuracy, DisplayAccuracySource } from "./display-accuracy.ts";
export { linkSession, MODEL_STALL_TIMEOUT_MS, SKETCH_SOLVE_TIMEOUT_MS } from "./engine-link.ts";
export type { EngineLink } from "./engine-link.ts";
export { LatestOnly } from "./latest-only.ts";
export type { LatestOnlyOptions, LatestResult } from "./latest-only.ts";
export { editorHostOf, tryEditorHost } from "./preview-host.ts";
export type { ModelEditorHost, ModelPreviewHost } from "./preview-host.ts";
export { ModelSync } from "./model-sync.ts";
export type { ModelEngineEvent, ModelPreview, ModelSyncContext, ModelTooLargeEvent, ModelUnreadableEvent } from "./model-sync.ts";
export { createHalfCubeModel, HalfCubeModelImpl } from "./halfcube-model.ts";
export { isNamedBy, referenceName } from "./reference-names.ts";
export type { PartNames } from "./reference-names.ts";
export { stepFailure, stepFailures } from "./step-failures.ts";
export type { StepFailure } from "./step-failures.ts";
export type { FeatureNames, HalfCubeModelOptions } from "./halfcube-model.ts";
export { countErrorText, distinctNames, elementWord, featureNames, fieldErrorText, problemText, quantityErrorText, refusalText } from "./texts.ts";
export type { TextFormat } from "./texts.ts";
export { circleCurve, combTooth, curveOfSketch, intervalsFor, lineCurve, sampleComb, sampleSketchComb } from "./curvature-comb.ts";
export type { CombCurve, CombCurveSamples, CombSample, CombSampling, CombTooth } from "./curvature-comb.ts";
export { bindingRefusalText, bindingSubjectText, bindingWhereText, recalculatedText } from "./expression-texts.ts";
export type { ModifyDraft, ModifyId, ModifyInputs, ModifyModule } from "./sketch-modify.ts";
