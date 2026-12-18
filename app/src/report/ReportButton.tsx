// The button "report a bug" of an error notice. In a page that cannot send reports (platform-limits.ts) it stays in its place, greyed out with the reason. The
// small form is the symbol alone, for a narrow card whose buttons stand in one row; its words are then the tooltip.
import { useT } from "../i18n/runtime.ts";
import { lockedReason } from "../platform-limits.ts";
import { Button } from "../ui/Button.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { Tip } from "../ui/Tip.tsx";
import { openReport, type ReportedError } from "./open.ts";

export function ReportButton({ getError, small = false }: { getError: () => ReportedError; small?: boolean }) {
  const t = useT();
  const locked = lockedReason("report", "error");
  const label = t("main.report.button");
  return (
    <Tip label={locked ?? (small ? label : t("main.report.buttonTip"))} side="top" align="end" fixed>
      <Button icon={<Glyph name="bug" />} disabled={locked !== undefined} aria-label={small ? label : undefined} className={small ? "px-2.5!" : undefined} onClick={() => openReport(getError())} data-testid="report-button">
        {small ? null : label}
      </Button>
    </Tip>
  );
}
