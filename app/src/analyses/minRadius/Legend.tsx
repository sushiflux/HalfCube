// The colour bar of the minimum radius display, floating at the bottom left of the 3D view. It only shows (no control, no pointer events: the work area is for
// working). The bar runs from the tightest places to the limit, the last tick says that everything from there on is not marked; under it stands the smallest
// radius of the target. The words carry the meaning, so it reads the same for colour-blind users and in every theme.
import { useT } from "../../i18n/runtime.ts";
import { CutFaceRow } from "../common/CutFaceRow.tsx";
import { LegendCard } from "../common/LegendCard.tsx";
import type { AnalysisLegendProps } from "../ui-types.ts";
import { factsOf, radiusGradientCss, radiusTicks, smallestSpot } from "./scale.ts";
import { lengthText, lengthUnit, lengthWithUnit } from "./text.ts";

export function MinRadiusLegend({ entry, status, doc, decimalComma }: AnalysisLegendProps<"minRadius">) {
  const t = useT();
  const title = t("main.analysis.kind.minRadius");
  const ticks = radiusTicks(entry.limit).map((v, i) => (i === 4 ? `≥ ${lengthText(v, doc.settings, decimalComma)}` : lengthText(v, doc.settings, decimalComma)));
  const facts = factsOf(status.facts);
  const smallest = facts ? smallestSpot(facts, entry.side) : null;
  const limit = lengthWithUnit(entry.limit, doc.settings, decimalComma);
    const result = smallest ? t("main.analysis.minRadius.smallestShort", { radius: lengthWithUnit(smallest.spot.radius, doc.settings, decimalComma), side: t(`main.analysis.minRadius.${smallest.side}Word`) }) : facts ? t("main.analysis.minRadius.none") : "";
  return (
    <LegendCard
      kind="minRadius"
      title={title}
      unit={t("main.analysis.legend.in", { unit: lengthUnit(doc.settings) })}
      label={t("main.analysis.minRadius.legendLabel", { name: title, limit })}
      note={t("main.analysis.minRadius.note")}
    >
      <div className="relative h-3.5 rounded-[2px] border border-line-strong" style={{ background: radiusGradientCss() }} data-testid="analysis-legend-bar">
        {[0, 25, 50, 75, 100].map((p) => (
          <i key={p} aria-hidden="true" className="absolute -top-[3px] -bottom-[3px] w-px bg-fg opacity-55" style={{ left: p === 100 ? "calc(100% - 1px)" : `${p}%` }} />
        ))}
      </div>
      <div className="mono mt-[5px] grid grid-cols-5 text-[11px] leading-[15px] font-semibold" data-testid="analysis-legend-ticks">
        {ticks.map((text, i) => (
          <span key={i} className={i === 0 ? "text-left" : i === 4 ? "text-right" : "text-center"}>
            {text}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-2 text-[11px] leading-[15px] whitespace-nowrap text-muted">
        <span className="text-left">{t("main.analysis.minRadius.tight")}</span>
        <span className="text-right">{t("main.analysis.minRadius.wide")}</span>
      </div>
      {result ? (
        <div className="mt-1 text-[12px] leading-[16px] font-semibold" data-testid="analysis-legend-smallest">
          {result}
        </div>
      ) : null}
      <CutFaceRow doc={doc} />
    </LegendCard>
  );
}
