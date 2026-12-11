// The colour bar of the accessibility display, floating at the bottom left of the 3D view. It only shows (no control, no pointer events: the work area is for
// working). Two rows with the words for the two colours, each with the share of the area it covers, and one line that says what the picture is and what it
// is not. The words carry the meaning, so it reads the same for colour-blind users and in every theme: its text and its frame come from the theme's tokens.
import { useT } from "../../i18n/runtime.ts";
import { ACCESSIBILITY_COLOURS } from "../../theme/analysis-colours.ts";
import { CutFaceRow } from "../common/CutFaceRow.tsx";
import type { AnalysisLegendProps } from "../ui-types.ts";
import { factsOf, percentText } from "./scale.ts";

function Row({ colour, label, share, testId }: { colour: string; label: string; share: string | null; testId: string }) {
  return (
    <div className="flex items-center gap-2 py-[2px]" data-testid={testId}>
      <span aria-hidden="true" className="h-3.5 w-7 flex-none rounded-[2px] border border-line-strong" style={{ background: colour }} />
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{label}</span>
      {share === null ? null : <span className="mono flex-none text-[11.5px] font-semibold text-muted">{share}</span>}
    </div>
  );
}

export function AccessibilityLegend({ status, doc }: AnalysisLegendProps<"accessibility">) {
  const t = useT();
  const facts = factsOf(status.facts);
  const free = facts ? percentText(facts.freeShare) : null;
  const covered = facts ? percentText(1 - facts.freeShare) : null;
  const title = t("main.analysis.kind.accessibility");
  return (
    <div
      role="group"
      aria-label={free && covered ? t("main.analysis.access.legendLabel", { name: title, free, covered }) : t("main.analysis.access.legendLabelPlain", { name: title })}
      data-overlay=""
      data-testid="analysis-legend"
      data-kind="accessibility"
      className="pointer-events-none absolute bottom-3 left-3 z-[5] w-[300px] overflow-hidden rounded-card border border-line-strong bg-surface py-[9px] pr-3 pl-[15px]"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[12.5px] font-semibold">
        <span>{title}</span>
        {facts ? <span className="text-[11px] font-medium text-muted">{t("main.analysis.access.share")}</span> : null}
      </div>
      <Row colour={ACCESSIBILITY_COLOURS.free} label={t("main.analysis.access.free")} share={free} testId="analysis-legend-free" />
      <Row colour={ACCESSIBILITY_COLOURS.covered} label={t("main.analysis.access.covered")} share={covered} testId="analysis-legend-covered" />
      <CutFaceRow doc={doc} />
      <div className="mt-1.5 min-h-[32px] text-[11.5px] leading-[1.35] text-muted">{t("main.analysis.access.note")}</div>
    </div>
  );
}
