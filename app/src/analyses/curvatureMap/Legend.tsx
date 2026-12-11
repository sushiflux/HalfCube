// The colour bar of a curvature map, floating at the bottom left of the 3D view. It only shows (no control, no pointer events: the work
// area is for working). It is made from the theme's surface colours and the scale of analysis-math.ts, the same colours the surface is
// drawn with. The bar always has five ticks and a row of words or radii under them, so its size never changes with the values.
import { useT } from "../../i18n/runtime.ts";
import { curvatureUnit, formatValue, isSequential, legendTickText, legendValues, scaleGradientCss, scaleOf } from "../../viewport/analysis-math.ts";
import { CutFaceRow } from "../common/CutFaceRow.tsx";
import type { AnalysisLegendProps } from "../ui-types.ts";

export function CurvatureLegend({ entry, range, doc, decimalComma }: AnalysisLegendProps<"curvatureMap">) {
  const t = useT();
  const kind = entry.curvature;
  const sequential = isSequential(kind);
  const values = legendValues(range);
  const unit = curvatureUnit(kind);
  const signedKind = kind === "gaussian" ? "gaussian" : "mean";
  const ticks = values.map((v, i) => legendTickText(i, v, sequential, decimalComma));
  // Under the bar: words for the signed kinds (concave, flat, convex), radii for the maximum curvature.
  const words = sequential
    ? values.map((v, i) => (i === 0 || v === 0 ? "R ∞" : `R ${formatValue(1 / v, decimalComma)}`))
    : [t(`main.analysis.legend.${signedKind}.low`), "", t(`main.analysis.legend.${signedKind}.mid`), "", t(`main.analysis.legend.${signedKind}.high`)];
  const title = t(`main.analysis.map.${kind}Name`);
  return (
    <div
      role="img"
      aria-label={t("main.analysis.legend.label", { name: title, unit, from: ticks[0]!, to: ticks[4]! })}
      data-overlay=""
      data-testid="analysis-legend"
      data-kind={kind}
      className="pointer-events-none absolute bottom-3 left-3 z-[5] w-[300px] overflow-hidden rounded-card border border-line-strong bg-surface py-[9px] pr-3 pl-[15px]"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <div className="mb-1.5 text-[12.5px] font-semibold">
        {title} <span className="font-medium text-muted">{t("main.analysis.legend.in", { unit })}</span>
      </div>
      <div className="relative h-3.5 rounded-[2px] border border-line-strong" style={{ background: scaleGradientCss(scaleOf(kind)) }} data-testid="analysis-legend-bar">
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
      <div className={`grid grid-cols-5 text-[11px] leading-[15px] whitespace-nowrap text-muted ${sequential ? "mono" : ""}`}>
        {words.map((text, i) => (
          <span key={i} className={i === 0 ? "text-left" : i === 4 ? "text-right" : "text-center"}>
            {text}
          </span>
        ))}
      </div>
      <div className="mt-1 empty:hidden">
        <CutFaceRow doc={doc} />
      </div>
      <div className="mt-1.5 min-h-[32px] text-[11.5px] leading-[1.35] text-muted">{entry.range.mode === "auto" ? t("main.analysis.legend.auto") : t("main.analysis.legend.manual")}</div>
    </div>
  );
}
