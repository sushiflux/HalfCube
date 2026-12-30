// Says that the kept template for new drawings cannot be used, where the sheet is shown: a new drawing has just begun without it. It stays until it is closed or the
// template is forgotten.
import { useReducer } from "react";
import { useT } from "../../../../i18n/runtime.ts";
import { cx } from "../../../../ui/cx.ts";
import type { ByHand } from "../by-hand/use-by-hand.ts";
import { forgetTemplate, readTemplate } from "../output/drawing-prefs.ts";

const link = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";

export function TemplateNotice({ byHand, className }: { byHand: ByHand; className?: string | undefined }) {
  const t = useT();
  const [, again] = useReducer((n: number) => n + 1, 0);
  if (!byHand.drawing || byHand.templateNoticeClosed || readTemplate().state !== "damaged") return null;
  return (
    <div className={cx(className, "flex min-h-[30px] flex-wrap items-center gap-x-3 gap-y-1 border-l-[3px] border-l-warning px-3 py-1")} data-testid="drawing-template-damaged" role="status">
      <span className="select-text">{t("main.drawingSheetSetup.template.damaged")}</span>
      <button
        type="button"
        data-testid="drawing-template-forget"
        onClick={() => {
          forgetTemplate();
          again();
          document.querySelector<HTMLElement>('[data-testid="drawing-table"]')?.focus({ preventScroll: true });
        }}
        className={link}
      >
        {t("main.drawingSheetSetup.template.forget")}
      </button>
      <button type="button" data-testid="drawing-template-close" onClick={byHand.closeTemplateNotice} className={link}>
        {t("main.drawingSheetSetup.template.close")}
      </button>
    </div>
  );
}
