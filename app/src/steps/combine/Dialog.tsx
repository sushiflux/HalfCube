// The dialog of the combine step: its fields as data for the shared frame (ui/feature-dialog), plus the notice for a failure laid under it. The
// target body and the tool bodies are chosen with clicks in the view (the field that is lit takes the next click, or the user aims it by clicking
// a field), then the operation (join, cut, intersect) and whether the tools stay. Every row has its room from the start, so nothing moves when a
// hint, a problem or a preview appears.
import { useMemo } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { FeatureDialog, FeatureDialogPanel, type DialogMessage, type FieldSpec, type OperationFieldSpec, type TargetOperation } from "../../ui/feature-dialog/index.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { failedProblem, namesObjectSteps } from "../common/reference-problem.ts";
import type { CombineCommand, CombineState } from "./command.ts";
import { endedBodyOf, failureReserve, failureText, invalidWords, isNotChosenYet, messageReserve } from "./messages.ts";
import { COMBINE_GLYPH, COMBINE_OPERATIONS } from "./spec.ts";

export interface CombinePanelProps {
  command: CombineCommand;
  state: CombineState;
  doc: HalfCubeDocument;
}

const TIP_KEY = { join: "steps.combine.joinTip", cut: "steps.combine.cutTip", intersect: "steps.combine.intersectTip" } as const;

export function CombinePanel({ command, state, doc }: CombinePanelProps) {
  const { t, language } = useI18n();
  const comma = language === "de";
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);

  const problem = failedProblem(failure);
  // A body an earlier step ended is not there to combine any more (body_ended names it and that step); a body whose step failed is named by that
  // step (upstream_failed). Either way the field that holds the body says it, once, in the message line, and offers to choose again.
  const ended = problem ? endedBodyOf(problem) : null;
  const targetEnded = ended !== null && ended.body === state.target;
  const toolsEnded = ended !== null && state.tools.includes(ended.body);
  const targetUpstream = state.target !== null && namesObjectSteps(problem, [state.target], doc);
  const toolsUpstream = !targetUpstream && namesObjectSteps(problem, state.tools, doc);

  const lostText = (field: "target" | "tools"): string => {
    const body = ended ? bodyNameOf(t, doc, ended.body) : bodyNameOf(t, doc, field === "target" ? (state.target ?? "") : (state.tools[0] ?? ""));
    if (ended) return t(field === "target" ? "steps.combine.targetEnded" : "steps.combine.toolsEnded", { body, step: stepNameOf(t, doc, ended.step) });
    const step = (problem?.refs ?? []).map((id) => stepNameOf(t, doc, id)).join(", ");
    return t(field === "target" ? "steps.combine.targetUpstream" : "steps.combine.toolsUpstream", { body, step });
  };

  const why = invalidWords(t, state.invalid, doc);
  const quietWhy = isNotChosenYet(state.invalid) ? null : why;
  const message: DialogMessage = {
    // A body that is gone is said once, at its field.
    text: quietWhy ?? t(TIP_KEY[state.operation]),
    problem: quietWhy !== null,
  };

  const names = (ids: readonly string[]) => ids.map((id) => bodyNameOf(t, doc, id));
  // A combine makes no body of its own, so its operation field cannot be newBody (the type says so).
  const operation: OperationFieldSpec<TargetOperation> = {
    type: "operation",
    id: "operation",
    value: state.operation,
    onChange: (value) => command.setOperation(value),
    available: COMBINE_OPERATIONS,
    labels: { join: t("steps.combine.opJoin"), cut: t("steps.combine.opCut"), intersect: t("steps.combine.opIntersect") },
    tips: { join: t(TIP_KEY.join), cut: t(TIP_KEY.cut), intersect: t(TIP_KEY.intersect) },
    testIdPrefix: "combine",
    // The words are longer than the bar beside a name can hold.
    stacked: true,
  };
  const fields: FieldSpec[] = [
    {
      type: "pick",
      id: "target",
      label: t("steps.combine.target"),
      kind: "body",
      chosen: state.target === null ? [] : names([state.target]),
      emptyText: t("steps.combine.targetNone"),
      tip: t("steps.combine.targetTip"),
      testId: "combine-target",
      active: state.active === "target",
      onActivate: () => command.setActive("target"),
      ...(state.target !== null ? { onClear: () => command.setTarget(null) } : {}),
      ...(targetEnded || targetUpstream
        ? { lost: { onRepick: () => command.repickTarget(), kind: "lost" as const, text: lostText("target") } }
        : {}),
    },
    {
      type: "pick",
      id: "tools",
      label: t("steps.combine.tools"),
      kind: "body",
      multiple: true,
      chosen: names(state.tools),
      emptyText: t("steps.combine.toolsNone"),
      tip: t("steps.combine.toolsTip"),
      testId: "combine-tools",
      active: state.active === "tools",
      onActivate: () => command.setActive("tools"),
      ...(state.tools.length > 0 ? { onClear: () => command.setTools([]) } : {}),
      ...(toolsEnded || toolsUpstream
        ? { lost: { onRepick: () => command.repickTools(), kind: "lost" as const, text: lostText("tools") } }
        : {}),
    },
    operation,
    {
      type: "check",
      id: "keepTools",
      label: t("steps.combine.keepToolsLabel"),
      text: t("steps.combine.keepTools"),
      checked: state.keepTools,
      onChange: (checked) => command.setKeepTools(checked),
      tip: t("steps.combine.keepToolsTip"),
      testId: "combine-keep-tools",
    },
  ];

  const canConfirm = state.target !== null && state.tools.length > 0 && state.invalid === null && !state.confirming;
  const focusKey = `${state.target ?? ""}|${state.tools.join("+")}`;

  return (
    <FeatureDialogPanel id="combine" failure={notice} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="combine"
        title={t("steps.combine.title")}
        glyph={COMBINE_GLYPH}
        ariaLabel={t("steps.combine.dialogLabel")}
        closeLabel={t("steps.combine.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
        messageAfter="keepTools"
        focusKey={focusKey}
        canConfirm={canConfirm}
        confirming={state.confirming}
        pending={state.pending}
        mode={state.mode}
        onConfirm={() => command.confirm()}
        onCancel={() => command.cancel()}
      />
    </FeatureDialogPanel>
  );
}
