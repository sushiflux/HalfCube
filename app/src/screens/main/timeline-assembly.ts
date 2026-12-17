// What the timeline says and draws about components when the document has more than one (no React): the colour of every step, its tooltip, the steps of the
// component chosen in the browser tree, the note about steps of other components, a failure among them, and the place of the marker in the whole document.
import { bodiesWorkedOn } from "../../document/component-steps.ts";
import { componentOf, componentOfBody, ROOT_COMPONENT, subtreeIds } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { markerOf } from "../../model/timeline-edit.ts";
import type { TreeAssembly } from "./component-model.ts";
import type { TimelineAssembly } from "./Timeline.tsx";
import { hiddenSteps, type StepFilter } from "./timeline-filter.ts";

const NONE: ReadonlySet<string> = new Set();

/** The steps of a component that is chosen in the tree: its own and those below it. None for the active one (all of its steps are there), and only its own for the top one. */
export function stepsOfChosen(doc: HalfCubeDocument, chosen: string | null, active: string): ReadonlySet<string> {
  if (chosen === null || chosen === active || !componentOf(doc, chosen)) return NONE;
  const within = new Set(chosen === ROOT_COMPONENT ? [chosen] : subtreeIds(doc, chosen));
  return new Set(doc.timeline.filter((f) => within.has(f.component)).map((f) => f.id));
}

/** "Verbinden1 · Druckkopf, ändert auch „Rahmen“ (Gehäuse)": the step, its component and the first body of another component it works on. */
export function stepTip(t: Translate, doc: HalfCubeDocument, stepId: string, label: string, active: string): string {
  const feature = doc.timeline.find((f) => f.id === stepId);
  const own = feature?.component ?? active;
  const step = t("steps.component.stepOf", { name: label, component: componentOf(doc, own)?.name ?? own });
  if (!feature) return step;
  for (const id of bodiesWorkedOn(doc, feature)) {
    const component = componentOfBody(doc, id);
    const body = component?.bodies.find((b) => b.id === id);
    if (component && body && component.id !== own) return t("steps.component.stepChanges", { step, body: body.name, component: component.name });
  }
  return step;
}

export interface TimelineAssemblyInput {
  t: Translate;
  doc: HalfCubeDocument;
  /** null: a document with one component; the timeline then looks like the one of a single part. */
  assembly: TreeAssembly | null;
  filter: StepFilter;
  statuses: readonly StepStatus[];
  /** The component chosen in the browser tree, or null. */
  chosen: string | null;
  /** Makes the component active and chooses the step. */
  onShowStep: (component: string, step: string) => void;
}

export function timelineAssembly({ t, doc, assembly, filter, statuses, chosen, onShowStep }: TimelineAssemblyInput): TimelineAssembly | undefined {
  if (!assembly) return undefined;
  const { active } = assembly;
  const homes = new Map(doc.timeline.map((f) => [f.id, f.component] as const));
  const hidden = hiddenSteps(doc, filter, statuses);
  const before = markerOf(doc);
  const total = doc.timeline.length;
  const failed = hidden.failed;
  const component = failed ? (componentOf(doc, failed.component)?.name ?? failed.component) : "";
  return {
    strokeOf: (step) => assembly.lines.get(homes.get(step.featureId) ?? active) ?? assembly.bandLine,
    describe: (step) => stepTip(t, doc, step.featureId, step.label, active),
    highlighted: stepsOfChosen(doc, chosen, active),
    emptyText: t("steps.component.timelineEmpty", { name: componentOf(doc, active)?.name ?? "" }),
    positionTip: t("steps.component.positionDocument", { current: before === null ? total : doc.timeline.findIndex((f) => f.id === before), total }),
    others:
      hidden.count === 0
        ? null
        : {
            text: hidden.behind > 0 ? t("steps.component.inOthersRolled", { count: hidden.count, behind: hidden.behind }) : t("steps.component.inOthers", { count: hidden.count }),
            tip: hidden.count === 1 ? t("steps.component.inOthersTipOne") : t("steps.component.inOthersTip", { count: hidden.count }),
          },
    error: failed
      ? {
          text: failed.count === 1 ? t("steps.component.errorIn", { name: component }) : t("steps.component.errorsIn", { count: failed.count, name: component }),
          tip: t("steps.component.errorInTip", { step: doc.timeline.find((f) => f.id === failed.step)?.name ?? failed.step, name: component }),
          onShow: () => onShowStep(failed.component, failed.step),
        }
      : null,
  };
}
