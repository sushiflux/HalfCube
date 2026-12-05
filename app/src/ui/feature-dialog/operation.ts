// The operation field's options: the operations a kind offers, in the frame's order, with their words and test ids. Pure, so the choice of
// what is shown is tested without a window.
import { FEATURE_OPERATIONS, type ChoiceOption, type FeatureOperation, type OperationFieldSpec } from "./types.ts";

const TEST_ID_PART: Record<FeatureOperation, string> = { newBody: "new-body", join: "join", cut: "cut", intersect: "intersect" };

/** The test id of the option of an operation: `<prefix>-new-body`, `-join`, `-cut`, `-intersect`. */
export const operationTestId = (prefix: string, operation: FeatureOperation): string => `${prefix}-${TEST_ID_PART[operation]}`;

/** The operations of `available` in the order of the frame (a kind's own order never reorders the bar). */
export function offeredOperations(available: readonly FeatureOperation[]): FeatureOperation[] {
  return FEATURE_OPERATIONS.filter((operation) => available.includes(operation));
}

/** The options of the bar: the frame's words (`words`) unless the kind says it differently. */
export function operationOptions(spec: Pick<OperationFieldSpec, "available" | "labels" | "tips" | "testIdPrefix">, words: Readonly<Record<FeatureOperation, string>>): ChoiceOption<FeatureOperation>[] {
  return offeredOperations(spec.available).map((operation) => {
    const hint = spec.tips?.[operation];
    return { value: operation, label: spec.labels?.[operation] ?? words[operation], testId: operationTestId(spec.testIdPrefix, operation), ...(hint ? { hint } : {}) };
  });
}
