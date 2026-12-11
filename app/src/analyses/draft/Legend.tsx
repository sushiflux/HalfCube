// The colour bar of the draft angle display: one row per band with its word and the angles it covers. The words carry the meaning, so it reads the same for
// colour-blind users and in every theme; the swatches differ in lightness as well as in hue.
import { useT } from "../../i18n/runtime.ts";
import { DRAFT_COLOURS } from "../../theme/analysis-scales.ts";
import { formatValue } from "../../viewport/analysis-math.ts";
import { CutFaceRow } from "../common/CutFaceRow.tsx";
import { LegendBand, LegendCard } from "../common/LegendCard.tsx";
import type { AnalysisLegendProps } from "../ui-types.ts";
import { draftScaleFor } from "./scale.ts";

export function DraftLegend({ entry, doc, decimalComma }: AnalysisLegendProps<"draft">) {
  const t = useT();
  const title = t("main.analysis.kind.draft");
  // The edges between the bands: minus the wanted draft and the wanted draft, or the one edge of two bands (no draft wanted).
  const edges = draftScaleFor(entry.minAngle).edges;
  const deg = (v: number) => `${formatValue(v, decimalComma)}°`;
  const two = edges.length === 1;
  const against = two ? "< 0°" : `< ${deg(edges[0]!)}`;
  const enough = two ? "≥ 0°" : `≥ ${deg(edges[1]!)}`;
  const short = two ? null : t("main.analysis.draft.between", { from: deg(edges[0]!), to: deg(edges[1]!) });
  return (
    <LegendCard kind="draft" title={title} label={t("main.analysis.draft.legendLabel", { name: title, angle: deg(entry.minAngle) })} note={t("main.analysis.draft.note")}>
      <LegendBand colour={DRAFT_COLOURS.enough} label={t("main.analysis.draft.enough")} detail={enough} testId="analysis-legend-enough" />
      {short === null ? null : <LegendBand colour={DRAFT_COLOURS.short} label={t("main.analysis.draft.short")} detail={short} testId="analysis-legend-short" />}
      <LegendBand colour={DRAFT_COLOURS.against} label={t("main.analysis.draft.against")} detail={against} testId="analysis-legend-against" />
      <CutFaceRow doc={doc} />
    </LegendCard>
  );
}
