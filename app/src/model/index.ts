// Public surface of the model layer. The UI imports from here (and from ../document) only, never the engine client.
export type {
  BodyMeshView,
  BodyView,
  ConstraintState,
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
  SketchCircleView,
  SketchConstraintView,
  SketchDimensionView,
  SketchDrag,
  SketchEditor,
  SketchLineView,
  SketchPointView,
  SketchProfiles,
  SketchView,
  SolveStatus,
} from "./editors.ts";
export { defaultDisplayAccuracy, displayAccuracies } from "./display-accuracy.ts";
export type { DisplayAccuracy, DisplayAccuracySource } from "./display-accuracy.ts";
export { linkSession, MODEL_SYNC_TIMEOUT_MS, SKETCH_SOLVE_TIMEOUT_MS } from "./engine-link.ts";
export type { EngineLink } from "./engine-link.ts";
export { LatestOnly } from "./latest-only.ts";
export type { LatestOnlyOptions, LatestResult } from "./latest-only.ts";
export { ModelSync } from "./model-sync.ts";
export type { ModelPreview } from "./model-sync.ts";
export { createHalfCubeModel, HalfCubeModelImpl } from "./halfcube-model.ts";
export { stepFailure, stepFailures } from "./step-failures.ts";
export type { StepFailure } from "./step-failures.ts";
export type { FeatureNames, HalfCubeModelOptions } from "./halfcube-model.ts";
export { elementWord, featureNames, problemText, quantityErrorText } from "./texts.ts";
export type { TextFormat } from "./texts.ts";
export { circleCurve, combTooth, curveOfSketch, intervalsFor, lineCurve, sampleComb, sampleSketchComb } from "./curvature-comb.ts";
export type { CombCurve, CombCurveSamples, CombSample, CombSampling, CombTooth } from "./curvature-comb.ts";
