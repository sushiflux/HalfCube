// The question a delete of whole bodies asks when the step that made a chosen body made other bodies too (a split, a pattern): Löschen would take
// the others with it, so the question offers "Entfernen" instead, which takes only the chosen bodies out of the result (remove.create). Shared by the
// tool "Löschen" (use-delete.tsx) and the delete of a body row in the browser tree (screens/main/use-timeline-edit.tsx).
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { ConfirmFn } from "../../ui/Confirm.tsx";
import type { BodyDeletePlan } from "./delete.ts";

export type SeveralPlan = Extract<BodyDeletePlan, { kind: "several" }>;

/**
 * Asks; when the user agrees, `remove` runs the command and says whether it worked. Returns the names of the bodies taken out of the result, or null
 * when the user declined or the command failed (the caller's own failure report has been shown by `remove`).
 */
export async function askRemoveSeveral(args: { t: Translate; confirm: ConfirmFn; doc: Pick<HalfCubeDocument, "components" | "timeline">; plan: SeveralPlan; remove: () => Promise<boolean> }): Promise<string[] | null> {
  const { t, confirm, doc, plan, remove } = args;
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
  const stepName = (id: string) => doc.timeline.find((f) => f.id === id)?.name ?? id;
  const chosen = plan.bodies.map(bodyName);
  const confirmed = await confirm({
    title: t("steps.remove.severalTitle", { step: stepName(plan.step) }),
    message: (
      <div className="flex flex-col gap-2.5" data-testid="delete-several-dialog">
        <p>{t("steps.remove.severalLead", { bodies: plan.stepBodies.map(bodyName).join(", "), chosen: chosen.join(", ") })}</p>
        <p className="text-muted">{t("steps.remove.severalUndo")}</p>
      </div>
    ),
    confirmLabel: t("steps.remove.severalConfirm"),
    tone: "primary",
  });
  if (!confirmed) return null;
  return (await remove()) ? chosen : null;
}
