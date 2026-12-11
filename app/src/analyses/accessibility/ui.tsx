// The properties of the accessibility display: the target, the direction it is looked at from (chosen in the view, with a button to turn it round), accuracy and
// edges; and the colour bar. The arrow along the direction is drawn by the content of the entry (index.ts).
import { directionOfRef } from "../common/geometry.ts";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { useT } from "../../i18n/runtime.ts";
import { AccuracyRows, GeomRow, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";
import { AccessibilityLegend } from "./Legend.tsx";

function AccessibilitySettings(props: AnalysisRowsProps<"accessibility">) {
  const t = useT();
  const { entry, doc, view, onSettings } = props;
  return (
    <>
      <GeomRow props={props} label={t("main.analysis.access.direction")} value={entry.direction} found={directionOfRef({ doc, view }, entry.direction) !== null} pick="direction" />
      <Row label="">
        <Checkbox checked={entry.flip} onChange={(flip) => void onSettings({ flip })} label={t("main.analysis.flip")} tone="text" data-testid="analysis-flip" />
      </Row>
    </>
  );
}

export default defineAnalysisUi<"accessibility">({ kind: "accessibility", Target: SurfaceTargetRow, Settings: AccessibilitySettings, More: AccuracyRows, Legend: AccessibilityLegend });
