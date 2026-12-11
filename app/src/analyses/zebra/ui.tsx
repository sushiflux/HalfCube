// The properties of a zebra: direction, spacing and anchor of the stripes, accuracy and edges.
import { useT } from "../../i18n/runtime.ts";
import { nearestStop, SPACING_STOPS } from "../../screens/main/analysis-model.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { StepSlider } from "../../ui/StepSlider.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { AccuracyRows, BAR, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";

function ZebraSettings({ entry, onSettings }: AnalysisRowsProps<"zebra">) {
  const t = useT();
  return (
    <>
      <Row label={t("main.analysis.zebra.direction")}>
        <Segmented
          label={t("main.analysis.zebra.direction")}
          size="sm"
          className={BAR}
          value={entry.direction}
          onChange={(direction) => void onSettings({ direction })}
          options={(["horizontal", "vertical", "diagonal"] as const).map((d) => ({
            value: d,
            testId: `analysis-direction-${d}`,
            label: (
              <Tip label={t(`main.analysis.zebra.${d}`)}>
                <span className="flex items-center text-[16px]">
                  <Glyph name={d === "horizontal" ? "dirHorizontal" : d === "vertical" ? "dirVertical" : "dirDiagonal"} />
                  <span className="sr-only">{t(`main.analysis.zebra.${d}`)}</span>
                </span>
              </Tip>
            ),
          }))}
        />
      </Row>
      <Row label={t("main.analysis.zebra.spacing")} tall>
        <StepSlider
          stops={SPACING_STOPS}
          index={nearestStop(SPACING_STOPS, entry.spacing)}
          format={(v) => `${v}°`}
          label={t("main.analysis.zebra.spacing")}
          testId="analysis-spacing"
          onChange={(_, value) => void onSettings({ spacing: value })}
        />
      </Row>
      <Row label={t("main.analysis.zebra.fixedTo")}>
        <Segmented
          label={t("main.analysis.zebra.fixedTo")}
          size="sm"
          className={BAR}
          value={entry.fixedTo}
          onChange={(fixedTo) => void onSettings({ fixedTo })}
          options={[
            { value: "environment", label: t("main.analysis.zebra.environment"), testId: "analysis-fixed-environment" },
            { value: "view", label: t("main.analysis.zebra.view"), testId: "analysis-fixed-view" },
          ]}
        />
      </Row>
    </>
  );
}

export default defineAnalysisUi<"zebra">({ kind: "zebra", Target: SurfaceTargetRow, Settings: ZebraSettings, More: AccuracyRows });
