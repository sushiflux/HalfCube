// What is said while a tolerance is copied. It stands at the upper edge of the table and stays there, so it covers none of the dimensions that are to be clicked.
import type { Translate } from "../../../../i18n/core.ts";
import { Button } from "../../../../ui/Button.tsx";
import type { ToleranceCopy } from "./use-tolerance-copy.ts";

export function ToleranceCopyBar({ t, copy, source }: { t: Translate; copy: ToleranceCopy; source: string }) {
  return (
    <div role="toolbar" aria-label={t("main.drawingTolerance.copy.title")} data-testid="sheet-bar" className="absolute top-12 left-1/2 z-10 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-4 rounded-card border border-line-strong bg-surface py-2 pr-2 pl-3 text-[13px] text-fg shadow-dialog">
      <div className="flex min-w-0 flex-col" role="status">
        <b className="font-semibold">{t("main.drawingTolerance.copy.title")}</b>
        <span>{t("main.drawingTolerance.copy.text", { source })}</span>
        <span className="text-muted tabular-nums" data-testid="tol-copy-count">
          {t("main.drawingTolerance.copy.count", { count: copy.done.length })}
        </span>
        {/* The room for a refusal is kept, so the bar does not grow when one is said. */}
        <span role="alert" className="min-h-[18px] text-error" data-testid="tol-copy-refused">
          {copy.refused}
        </span>
      </div>
      <Button variant="neutral" size="sm" data-testid="tol-copy-done" onClick={copy.stop}>
        {t("main.drawingTolerance.copy.done")}
      </Button>
    </div>
  );
}
