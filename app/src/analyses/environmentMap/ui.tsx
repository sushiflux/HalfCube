// The properties of an environment map: what it lies on, the room that is mirrored, the accuracy of the faces and the edges drawn over the picture.
import { useT } from "../../i18n/runtime.ts";
import { AccuracyRows, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";

function EnvironmentMapSettings(_props: AnalysisRowsProps<"environmentMap">) {
  const t = useT();
  // The room is the only surrounding for now: it is named, not chosen.
  return (
    <Row label={t("main.analysis.envMap.environment")}>
      <div className="min-w-0 text-[12px] font-medium" data-testid="analysis-environment">
        <div>{t("main.analysis.envMap.room")}</div>
        <div className="text-[11.5px] font-normal text-muted">{t("main.analysis.envMap.roomNote")}</div>
      </div>
    </Row>
  );
}

export default defineAnalysisUi<"environmentMap">({ kind: "environmentMap", Target: SurfaceTargetRow, Settings: EnvironmentMapSettings, More: AccuracyRows });
