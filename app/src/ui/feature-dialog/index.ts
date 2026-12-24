// The shared frame of the function dialogs (extrude and every kind after it): the window, its rows built from field data, the keyboard rules,
// the panel with its failure notice and the hint bar for the pick. See FeatureDialog.tsx for what the frame owns and what stays with the command.
export { FEATURE_START_LENGTH, FEATURE_START_LENGTH_MM } from "./defaults.ts";
export { FeatureDialog, FeatureDialogPanel, PickHint, type FeatureDialogPanelProps, type FeatureDialogProps } from "./FeatureDialog.tsx";
export { failureBlocks, failureReserveOf, type FeatureFailure } from "./failure.ts";
export { LimitField, limitKeyValue, limitPointerValue } from "./LimitField.tsx";
export { BrowseField, CheckField, ChoiceField, ColumnsRow, FieldRow, HeadingRow, NewComponentRow, NumberField, OperationField, PairField, PickField, SelectField, SetsField, TargetsField, TextField, ValueRow } from "./fields.tsx";
export {
  acceptedPickKinds,
  chosenTexts,
  DIRECTION_PICK_KINDS,
  ENTITY_KINDS_OF_PICK,
  entityKindsOf,
  geomPickField,
  geomRefText,
  PICK_KIND_OF_WANT,
  pickDirectionRef,
  pickGeomRef,
  type GeomPickHost,
  type GeomPickResult,
  type GeomWords,
  type PickRefusal,
  type PickWant,
} from "./geom-pick.ts";
export { hasEnoughTargets, isTargetOperation, takesSeveralTargets, targetFieldsOf, targetsForOperation, toggledTargets } from "./targets.ts";
export { fieldNames, fieldProblem, valueKindOf } from "./number.ts";
export { lostMessageOf, PICK_GLYPH, pickText } from "./pick.ts";
export { confirmsOnKey, mayTakeKeyboard, useEscapeToCancel, useTakeKeyboard } from "./keys.ts";
export { offeredOperations, operationOptions, operationTestId } from "./operation.ts";
export {
  FEATURE_OPERATIONS,
  PICK_KINDS,
  type BrowseFieldSpec,
  type BrowseStep,
  type CheckFieldSpec,
  type ChoiceOption,
  type ChoiceFieldSpec,
  type ColumnsSpec,
  type DialogMessage,
  type FeatureOperation,
  type FieldApi,
  type FieldSpec,
  type HeadingSpec,
  type LimitFieldSpec,
  type LimitSlider,
  type LimitLineTexts,
  type LimitValue,
  type NewComponentSpec,
  type NumberFieldExtras,
  type NumberFieldSpec,
  type OperationFieldSpec,
  type PairCell,
  type PairFieldSpec,
  type PickFieldSpec,
  type PickKind,
  type SelectFieldSpec,
  type SelectOption,
  type SetRowSpec,
  type SetsFieldSpec,
  type SetSpec,
  type TargetOperation,
  type TargetsFieldSpec,
  type TextFieldSpec,
  type ValueRowSpec,
} from "./types.ts";
export { checkFields, flattenFields, isCollapsed, isNumberField, isSetsField, isTextField, messageHost, primaryField, shownFields } from "./validate.ts";
