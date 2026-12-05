// "Löschen" in the main window: the question before the delete, and the offer of "Entfernen" for a step that made several bodies.
//
// The tool works on the bodies that are selected as whole bodies in the view. Each body goes with the step that made it and every step that depends
// on it (what the browser tree's delete does too, model/timeline-edit.ts planDelete); the question lists those steps, the bodies that go and the
// bodies that stay but change, in the names the user knows, before anything happens. The delete itself is the command body.delete: ONE undo step.
// When the step that made a chosen body made others as well (a split, a pattern), Löschen would take the others with it; there the question offers
// "Entfernen" instead, which takes only the chosen bodies out of the result (remove.create).
import { useCallback, type ReactNode } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { bindingRefusalText } from "../../model/expression-texts.ts";
import { planDelete } from "../../model/timeline-edit.ts";
import { deleteSummary, dependentsText } from "../../screens/main/timeline-edit-model.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import type { StepUiContext } from "../ui-types.ts";
import { askRemoveSeveral } from "./ask-several.tsx";
import { planBodyDelete } from "./delete.ts";
import { wholeBodiesOfSelection } from "./selection.ts";

const bodyNameIn = (doc: HalfCubeDocument, id: string): string => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;

function NameList({ names, testId, label }: { names: readonly string[]; testId: string; label: string }): ReactNode {
  if (names.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <p>{label}</p>
      <ul data-testid={testId} className="list-disc pl-5 font-medium">
        {names.map((name, i) => (
          <li key={`${name}-${i}`}>{name}</li>
        ))}
      </ul>
    </div>
  );
}

export function useDeleteBodies(ctx: StepUiContext): () => Promise<void> {
  const { model, t, showStatus, report, runCommand, viewSelectionRef } = ctx;
  const confirm = useConfirm();

  return useCallback(async () => {
    const now: HalfCubeDocument = model.document.getSnapshot();
    const plan = planBodyDelete(now, wholeBodiesOfSelection(viewSelectionRef.current));
    if (plan.kind === "none" || plan.kind === "unknown") {
      showStatus({ text: t("steps.remove.deleteNothing"), tone: "warning" });
      return;
    }
    const bodyName = (id: string) => bodyNameIn(now, id);
    const chosen = plan.bodies.map(bodyName);

    // A step made several bodies and not all of them are chosen: Löschen would take the others too. The question offers "Entfernen" instead.
    if (plan.kind === "several") {
      const removed = await askRemoveSeveral({
        t,
        confirm,
        doc: now,
        plan,
        remove: () => runCommand("remove.create", { bodies: plan.bodies }, (error) => ({ title: t("steps.remove.removeFailedTitle"), code: "HC-REMOVE-REMOVE", text: t("steps.remove.removeFailedText"), error })),
      });
      if (removed) showStatus({ text: t("steps.remove.removedDone", { names: removed.join(", ") }), tone: "info" });
      return;
    }

    // Every step that made a chosen body made only chosen bodies: the question lists what the delete takes.
    const deletion = planDelete(now, plan.steps);
    if (!deletion.ok) {
      if (deletion.refusal.reason === "formula_in_use") {
        void report({ title: t("steps.timeline.deleteRefusedTitle", { name: chosen[0] ?? "" }), code: "HC-MAIN-027", text: bindingRefusalText(t, deletion.refusal.refusal) });
      }
      return;
    }
    const summary = deleteSummary(now, deletion.impact);
    const count = summary.dependents.length;
    const one = plan.bodies.length === 1;
    const title = one ? dependentsText(t, "deleteTitleBody", chosen[0] ?? "", count) : t("steps.remove.deleteManyTitle", { count: plan.bodies.length });
    const lead = one ? t("steps.timeline.deleteLeadBody", { name: summary.requested[0] ?? "" }) : t("steps.remove.deleteManyLead", { steps: summary.requested.join(", ") });
    const confirmed = await confirm({
      title,
      message: (
        <div className="flex flex-col gap-2.5" data-testid="delete-steps-dialog">
          <p>{lead}</p>
          <NameList names={summary.dependents} testId="delete-dependents" label={t("steps.timeline.deleteDependents")} />
          <NameList names={summary.removedBodies} testId="delete-bodies-gone" label={t("steps.timeline.deleteBodiesGone")} />
          <NameList names={summary.changedBodies} testId="delete-bodies-changed" label={t("steps.timeline.deleteBodiesChanged")} />
          {summary.analyses.length > 0 ? <p>{t("steps.timeline.deleteAnalyses", { list: summary.analyses.join(", ") })}</p> : null}
          <p className="text-muted">{t("steps.timeline.deleteUndo")}</p>
        </div>
      ),
      confirmLabel: t("steps.timeline.deleteConfirm"),
      tone: "destructive",
    });
    if (!confirmed) return;
    const done = await runCommand("body.delete", { bodies: plan.bodies }, (error) => ({ title: t("steps.remove.deleteFailedTitle"), code: "HC-MAIN-027", text: t("steps.remove.deleteFailedText"), error }));
    if (done) showStatus({ text: dependentsText(t, "deleteDone", chosen[0] ?? "", count), tone: "info" });
  }, [model, t, showStatus, report, runCommand, viewSelectionRef, confirm]);
}
