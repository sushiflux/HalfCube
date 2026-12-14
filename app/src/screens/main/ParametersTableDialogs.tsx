// The two windows that belong to the parameter dialog's CSV import and automatic calculation, both our own dialogs (never a system window): the summary of a CSV import, shown before
// anything is applied (what is added, changed, left as it is and skipped, row by row with the reason), and the question when the dialog is closed while changes
// wait for "Berechnen". The views take props only, so they are tested by static markup; the parameter dialog holds the state and runs the commands.
import { useId, useRef } from "react";
import type { ImportPlan, ImportRow } from "../../parameters/parameter-import.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { IconAlert, IconCalculator } from "../../ui/icons.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { countsText, importable, resultText, rowDetail, skippedCopyText } from "./parameters-table-model.ts";

const TH = "sticky top-0 z-10 h-7 border-b border-line bg-surface px-3 text-left text-[12px] font-medium text-muted";

/** The colour of the result word of a row: new in the create colour, changed in the primary colour, skipped in the destructive one. */
const RESULT_TONE = { add: "text-create", update: "text-primary", same: "text-muted", skip: "text-destructive" } as const satisfies Record<ImportRow["outcome"]["kind"], string>;

export interface ImportSummaryProps {
  open: boolean;
  fileName: string;
  plan: ImportPlan;
  decimalComma: boolean;
  /** The command is running. */
  busy: boolean;
  onApply: () => void;
  onCancel: () => void;
}

/** The summary of an import: counts, one row per row of the file, and "Importieren" (only when something can be taken over). */
export function ImportSummary({ open, fileName, plan, decimalComma, busy, onApply, onCancel }: ImportSummaryProps) {
  const { t } = useI18n();
  const apply = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const can = importable(plan);
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={t("main.parameters.importDialogTitle")}
      size="lg"
      initialFocus={can ? apply : cancel}
      footer={
        <>
          <span className="mr-auto flex min-w-0 items-center gap-2">
            {plan.counts.skip > 0 ? <CopyButton getText={() => skippedCopyText(t, plan, fileName, decimalComma)} label={t("main.parameters.importCopy")} /> : null}
          </span>
          <Button ref={cancel} onClick={onCancel} data-testid="param-import-cancel">
            {t("common.cancel")}
          </Button>
          <Button ref={apply} variant="primary" onClick={onApply} disabled={!can} loading={busy} data-testid="param-import-apply">
            {t("main.parameters.importApply")}
          </Button>
        </>
      }
    >
      <div data-testid="param-import-dialog">
        <p className="mb-1 text-muted [overflow-wrap:anywhere]" data-testid="param-import-file">
          {t("main.parameters.importFile", { name: fileName })}
        </p>
        <p className="mb-2 font-medium" data-testid="param-import-counts">
          {countsText(t, plan)}
        </p>
        {/* A fixed height, so a short or a long file never changes the size of the window; the head row stays while the rows scroll. */}
        <ScrollArea className="h-[min(300px,38vh)] border-t border-line">
          <table className="w-full table-fixed border-collapse text-[13.5px]" aria-label={t("main.parameters.importTableLabel")}>
            <colgroup>
              <col className="w-[64px]" />
              <col className="w-[148px]" />
              <col className="w-[112px]" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={TH}>{t("main.parameters.colLine")}</th>
                <th scope="col" className={TH}>{t("main.parameters.colName")}</th>
                <th scope="col" className={TH}>{t("main.parameters.colResult")}</th>
                <th scope="col" className={TH}>{t("main.parameters.colNote")}</th>
              </tr>
            </thead>
            <tbody>
              {plan.rows.map((row, index) => (
                <tr key={`${row.line}:${index}`} data-testid={`param-import-row-${row.line}`} data-result={row.outcome.kind} className="border-b border-line align-top">
                  <td className="px-3 py-1.5 text-muted tabular-nums">{row.line}</td>
                  <td className="px-3 py-1.5 [overflow-wrap:anywhere]">{row.name === "" ? "–" : row.name}</td>
                  <td className={cx("px-3 py-1.5 font-medium", RESULT_TONE[row.outcome.kind])}>
                    <span className="inline-flex items-center gap-1.5">
                      {row.outcome.kind === "skip" ? <IconAlert size={14} /> : null}
                      {resultText(t, row.outcome)}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-muted select-text [overflow-wrap:anywhere]" data-testid={`param-import-note-${row.line}`}>
                    {rowDetail(t, row.outcome, decimalComma)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
        <p className="mt-2 text-[13px] text-muted">{can ? t("main.parameters.importUndo") : t("main.parameters.importNothing")}</p>
      </div>
    </Dialog>
  );
}

export interface CloseConfirmProps {
  open: boolean;
  /** How many changes wait. */
  count: number;
  onCalculate: () => void;
  onDiscard: () => void;
  onBack: () => void;
}

/** "Änderungen noch nicht berechnet": closing with queued changes asks what to do with them. The focus is on "Zurück", the safe way out. */
export function CloseConfirm({ open, count, onCalculate, onDiscard, onBack }: CloseConfirmProps) {
  const { t } = useI18n();
  const back = useRef<HTMLButtonElement>(null);
  const textId = useId();
  return (
    <Dialog
      open={open}
      onClose={onBack}
      title={t("main.parameters.confirmTitle")}
      size="md"
      role="alertdialog"
      describedById={textId}
      initialFocus={back}
      footer={
        <>
          <Button ref={back} variant="quiet" onClick={onBack} className="mr-auto" data-testid="param-confirm-back">
            {t("main.parameters.confirmBack")}
          </Button>
          <Button variant="destructiveOutline" onClick={onDiscard} data-testid="param-confirm-discard">
            {t("main.parameters.confirmDiscard")}
          </Button>
          <Button variant="primary" icon={<IconCalculator />} onClick={onCalculate} data-testid="param-confirm-calculate">
            {t("main.parameters.confirmCalculate")}
          </Button>
        </>
      }
    >
      <p id={textId} data-testid="param-confirm-text">
        {count === 1 ? t("main.parameters.confirmOne") : t("main.parameters.confirmMany", { n: count })}
      </p>
    </Dialog>
  );
}
