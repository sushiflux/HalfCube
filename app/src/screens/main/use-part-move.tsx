// Whether a part can be moved, asked before it is: one that is there as a part of its own goes at once, one that is built together with others is asked about
// ("Zusammen bewegen?"), and after a yes they are one part from then on, in one undo step. What moves a part in the window (the handles of the view, a field) calls
// prepareMove first and moves the occurrence it answers, or nothing for null.
import { useCallback, type ReactNode } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { moveNeeds } from "../../model/occurrence-edit.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { occurrenceRefusalText } from "./occurrence-text.ts";
import { togetherQuestion, type TogetherQuestion } from "./together-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface PartMoveOptions {
  model: HalfCubeModelImpl;
  run: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  /** Says a refusal over the view. */
  say: (text: string) => void;
  show: (message: StatusMessage) => void;
}

/** What may be moved now: the occurrence, and the component it places (another one than asked for when parts were put together). */
export interface PartToMove {
  occurrence: string;
  component: string;
}

export type PrepareMove = (component: string, occurrence?: string) => Promise<PartToMove | null>;

export function TogetherMessage({ question }: { question: TogetherQuestion }): ReactNode {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2.5" data-testid="move-together-dialog">
      <p>{question.text}</p>
      <ul data-testid="move-together-steps" className="border-y border-line">
        {question.steps.map((step) => (
          <li key={step.id} className="flex items-start gap-2 border-line py-1.5 not-first:border-t">
            <span aria-hidden="true" className="mt-px flex flex-none text-[16px] text-muted">
              <Glyph name="link" />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <b className="font-semibold">{step.name}</b> {step.reason}
            </span>
          </li>
        ))}
      </ul>
      {question.more > 0 ? <p className="text-muted">{t("steps.occurrence.togetherMore", { count: question.more })}</p> : null}
    </div>
  );
}

export function usePartMove({ model, run, say, show }: PartMoveOptions): PrepareMove {
  const { t } = useI18n();
  const confirm = useConfirm();
  return useCallback<PrepareMove>(
    async (component, occurrence) => {
      const doc = model.document.getSnapshot();
      const needs = moveNeeds(doc, component, occurrence);
      if (needs.kind === "ready") return { occurrence: needs.occurrence, component };
      if (needs.kind === "refused") {
        say(occurrenceRefusalText(t, doc, needs.refusal, component));
        return null;
      }
      const question = needs.kind === "together" ? togetherQuestion(t, doc, needs) : null;
      if (question && !(await confirm({ title: t("steps.occurrence.togetherTitle"), message: <TogetherMessage question={question} />, confirmLabel: t("steps.occurrence.togetherConfirm") }))) return null;
      const result = await run("occurrence.together", { component });
      if (!result) return null;
      if (question) show({ text: t("steps.occurrence.togetherDone", { list: question.parts }), tone: "info" });
      return { occurrence: String(result["occurrence"]), component: String(result["component"]) };
    },
    [model, run, say, show, confirm, t],
  );
}
