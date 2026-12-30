// Public surface of the document layer.
export * from "./types.ts";
export { createEmptyDocument } from "./create.ts";
export type { NewDocumentOptions } from "./create.ts";
export { DocumentStore } from "./store.ts";
export type { ChangeKind, DocumentListener, DocumentStoreOptions, UndoGroup } from "./store.ts";
export { MAX_ANGLE_DEG, deg, formatLengthLimit, formatQuantity, mm, parseCount, parseQuantity } from "./quantity.ts";
export {
  MAX_MODEL_EXTENT_MM,
  MAX_SKETCH_CONSTRAINTS,
  MAX_SKETCH_GEOMETRY,
  lengthUnitOfDocument,
  limitFindingText,
  modelLimitFindings,
  modelLimitProblems,
  sketchLimitFindings,
  withinModelExtent,
} from "./model-limits.ts";
export type { LimitFinding, ModelLimit } from "./model-limits.ts";
export { angleNumberText, lengthNumberText, liveLengthText, unitLabelOf } from "./display.ts";
export type { CountParse, CountRule, ParseOptions, QuantityErrorCode, QuantityKind, QuantityParse } from "./quantity.ts";
export { assertValidDocument, canonicalDocument, documentProblems, serializeDocument } from "./validate.ts";
export { geometryOf, labelPlacement, labelPosition } from "./dimension-label.ts";
export type { LabelGeometry } from "./dimension-label.ts";
export { absoluteLabelsToRelative, numberNamesInDocument } from "./migrate.ts";
export { bodiesBefore, defaultExtrudeOperation, extrudeInputOf, extrusionProblems, laterUsesOfBody, sketchFaceBody } from "./extrude-input.ts";
export {
  bodyFacePlane,
  constructionPlaneRef,
  copiedSketchPlane,
  defaultSketchUp,
  facePlaneRefusal,
  faceSketchFrame,
  faceStepOf,
  isOriginPlane,
  planeBody,
  planeConstructionStep,
  planeKey,
  planeNeedsFrame,
  planeNeeds,
  planeRefs,
  sketchPlaneBody,
  sketchPlaneProblems,
  usableUp,
} from "./sketch-plane.ts";
export { stepProblems } from "./step-problems.ts";
export { allKindRules, kindRules } from "./kinds/index.ts";
export { bodiesEndedBy, bodiesMadeBy, bodiesUsedBy, changedBodies, fieldSign, makesBody, operationOf, stepNeeds, stepProblemsOf, stepRefs, usedBodies } from "./kinds/derive.ts";
export { BODY_OPERATIONS, operationTargetCount, splitTargets, targetsOf } from "./kinds/body-operation.ts";
export type { TargetCount } from "./kinds/body-operation.ts";
export { GEOM_KIND_FITS, GEOM_WANTS, geomRefFits, stepOfName } from "./kinds/geom-ref.ts";
export type { BodyOperationName, FieldSign, GeomWant, KindRules, OperationFields, StepCheck, StepRef } from "./kinds/types.ts";
export type { FacePlaneRefusal, SketchFrame } from "./sketch-plane.ts";
export type { ExtrudeDefault, ExtrudeInput, ExtrudeOperation } from "./extrude-input.ts";
export { dimensionName, highestParameterNumber, nextParameterOf, numberDimensions, parameterName } from "./parameter-names.ts";
export { formOfShapes, formsOf, isShapeStep, nextShapeNumber, numberShapes, reconcileForms, shapeKinds, shapesOf, shapesOfElements } from "./shape-names.ts";
export type { Form, Shape, ShapeKind } from "./shape-names.ts";
export { angleRays, measuredSegment } from "./dimension-label.ts";
export type { MeasuredSegment, UV } from "./dimension-label.ts";
export { angleSectorAt, linesParallel } from "./angle-sector.ts";
export type { AngleSector } from "./angle-sector.ts";
export {
  DEFAULT_ANGLE_DECIMALS,
  DEFAULT_LENGTH_DECIMALS,
  DEFAULT_LENGTH_UNIT,
  LENGTH_UNITS,
  MAX_DECIMALS,
  angleDecimalsOf,
  isLengthUnit,
  lengthDecimalsOf,
  lengthUnitInfo,
  lengthUnitOf,
  lengthUnitOfSuffix,
  mmToUnit,
  unitToMm,
} from "./units.ts";
export type { LengthUnitInfo } from "./units.ts";
export { MAX_PARAMETER_NAME_LENGTH, addParameter, parameterNameError, removeParameter, renameParameter, setParameterValue } from "./parameters.ts";
export type { ParameterNameError, ParameterResult, RemoveResult } from "./parameters.ts";
export { DEFAULT_MASS_UNIT, MASS_UNITS, changeDocumentSettings, isMassUnit, massUnitOf } from "./settings.ts";
export type { MassUnit, SettingsPatch, SettingsResult } from "./settings.ts";
export {
  MAX_MATERIAL_DENSITY,
  addAppearance,
  addMaterial,
  appearanceUsage,
  appearancesOf,
  deleteAppearance,
  deleteMaterial,
  findAppearance,
  findMaterial,
  isDensity,
  isHexColour,
  materialUsage,
  materialsOf,
  materialsProblems,
  setBodyAppearance,
  setBodyMaterial,
  setFaceAppearances,
  updateAppearance,
  updateMaterial,
  withBodyAppearance,
  withBodyMaterial,
  withFaceAppearances,
  withoutAppearance,
  withoutMaterial,
} from "./materials.ts";
export type { AppearanceInput, AppearancePatch, AssignResult, DeleteResult, EditField, EntryResult, MaterialInput, MaterialPatch, MaterialTargets } from "./materials.ts";
export { MAX_NAMED_VIEWS, VIEW_KEYS, nextFreeKey, nextViewName, VIEW_KEY_ORDER, isViewKey, poseProblems, samePose, saveViewOnKey, viewOnKey, viewProblems, viewsOf } from "./views.ts";
export type { SaveViewOptions, SaveViewResult, ViewKey } from "./views.ts";
export {
  MAX_SELECTION_SETS,
  MAX_SELECTION_SET_MEMBERS,
  MAX_SELECTION_SET_NAME_LENGTH,
  createSelectionSet,
  deleteSelectionSet,
  distinctMembers,
  memberKey,
  nextSelectionSetName,
  renameSelectionSet,
  replaceSelectionSet,
  selectionSetNameIssue,
  selectionSetProblems,
  selectionSetsOf,
} from "./selection-sets.ts";
export type { SelectionSetFailure } from "./selection-sets.ts";
export {
  MAX_GROUP_BRIGHTNESS,
  MAX_LAMPS,
  MAX_LIGHT_GROUP_MEMBERS,
  MAX_LIGHT_GROUPS,
  MAX_LIGHT_NAME_LENGTH,
  MIN_GROUP_BRIGHTNESS,
  groupLookup,
  lampById,
  lampsOf,
  lightGroupById,
  lightGroupsOf,
  lightMemberKey,
} from "./lights.ts";
export type { LampKind } from "./lights.ts";
export { MAX_DRAWING_NAME_LENGTH, anchorsOfDrawing, bodyRefsOfDrawing, drawingById, drawingPicturesOf, drawingsOf, emptySheet, isDerivedKind, isPlainView, projectionOf, takesSections, targetOfSheet, withDrawingList } from "./drawings.ts";
export type { ProjectionMethod } from "./drawings.ts";
export { cameraLooksAlong, sameStartView, setStartView, startViewOf, startViewOfCamera, startViewProblems } from "./start-view.ts";
export type { SetStartViewResult } from "./start-view.ts";
export {
  TRANSPARENCY_MAX,
  TRANSPARENCY_MIN,
  TRANSPARENCY_QUICK,
  TRANSPARENCY_STEP,
  allBodies,
  bodyIdsOfComponent,
  isTransparencyValue,
  opacityOfTransparency,
  resolveTransparencyTargets,
  setBodyTransparency,
  snapTransparency,
  summarizeTransparency,
  transparencyMap,
  transparencyOf,
  withBodyTransparency,
} from "./body-transparency.ts";
export type { ResolvedTargets, SetTransparencyResult, TransparencySummary, TransparencyTargets } from "./body-transparency.ts";
export { hiddenBodyIds, setBodyVisible, withBodyVisible } from "./body-visible.ts";
export type { BodyVisibleTargets, SetBodyVisibleResult } from "./body-visible.ts";
export {
  ORIGIN_AXES,
  ORIGIN_PART_IDS,
  ORIGIN_PLANES,
  isOriginPartShown,
  originHiddenOf,
  originHiddenProblems,
  originPartId,
  originPartOf,
  originVisibilityOf,
  setOriginPartHidden,
  withOriginPart,
} from "./origin-hidden.ts";
export type { OriginAxisName, OriginPart, OriginVisibility, SetOriginHiddenResult } from "./origin-hidden.ts";
export {
  ANALYSIS_KINDS,
  MAX_ANALYSES,
  MAX_ANALYSIS_NAME_LENGTH,
  analysesOf,
  analysisIssues,
  analysisNameIssue,
  analysisProblems,
  nextAnalysisName,
} from "./analysis-rules.ts";
export type { AnalysisIssue, IssueField } from "./analysis-rules.ts";
export {
  drawnCurvesOf,
  entriesToHideWhenShowing,
  isColouring,
  isStructuralGap,
  isSurfaceTarget,
  meshBodyIds,
  pruneAnalyses,
  resolveBodiesTarget,
  resolveCombTarget,
  resolveSurfaceTarget,
  sketchStepOf,
  targetGaps,
} from "./analysis-targets.ts";
export type { PruneResult, ResolveOptions, ResolvedBodiesTarget, ResolvedCombTarget, ResolvedSurfaceTarget, SketchCurveRef, TargetGap } from "./analysis-targets.ts";
export {
  COMB_DEFAULTS,
  CURVATURE_MAP_DEFAULTS,
  DEFAULT_CURVATURE_RANGE,
  DEFAULT_MANUAL_BOUND,
  ZEBRA_DEFAULTS,
  createAnalysis,
  curvatureKindPatch,
  defaultRangeFor,
  defaultSettings,
  defaultSurfaceTarget,
  deleteAnalysis,
  renameAnalysis,
  setAnalysisTarget,
  setAnalysisVisible,
  updateAnalysisSettings,
} from "./analyses.ts";
export type { AnalysisEditFailure, AnalysisEdited, AnalysisSettingsPatch, CombSettings, CurvatureMapSettings, NewAnalysis, ZebraSettings } from "./analyses.ts";
export { isPlainValueText, parseScalarInput, parseValueInput, fieldTextOf } from "./expression-input.ts";
export type { NameScope, ValueInputOptions } from "./expression-input.ts";
export {
  dimensionSlotId,
  documentScope,
  expressionProblems,
  fieldSlotId,
  parameterSlotId,
  recalculateOpened,
  refusalMessage,
  sketchScopeProvider,
  removalRefusal,
  removedDimensionSlots,
  renameInFormulas,
  settleExpressions,
} from "./expression-bindings.ts";
export type { BindingChange, BindingProblem, BindingRefusal, BindingWhere, Settled } from "./expression-bindings.ts";
