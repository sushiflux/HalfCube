// The properties of the isocurves: what they lie on, how many lines there are in each direction and which colour belongs to which direction.
import { useT } from "../../i18n/runtime.ts";
import { NumberRow, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";

/** The most and the fewest lines per direction and face (the setting's limits in the descriptor). */
export const ISOCURVE_COUNT_RULE = { kind: "count", min: 1, max: 100 } as const;

function IsocurveSettings(props: AnalysisRowsProps<"isocurves">) {
  const t = useT();
  return (
    <>
      <NumberRow props={props} label={t("main.analysis.isocurve.count")} rule={ISOCURVE_COUNT_RULE} value={props.entry.count} testId="analysis-isocurve-count" onValue={(count) => void props.onSettings({ count })} />
      <Row label={t("main.analysis.isocurve.colours")}>
        {/* Each phrase stays whole; when both do not fit one line the second goes below the first. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-medium" data-testid="analysis-isocurve-directions">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className="inline-block h-[3px] w-5 rounded-full bg-isocurve-u" />
            {t("main.analysis.isocurve.alongU")}
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className="inline-block h-[3px] w-5 rounded-full bg-isocurve-v" />
            {t("main.analysis.isocurve.alongV")}
          </span>
        </div>
      </Row>
    </>
  );
}

export default defineAnalysisUi<"isocurves">({ kind: "isocurves", Target: SurfaceTargetRow, Settings: IsocurveSettings });
