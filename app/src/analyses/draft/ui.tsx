// The properties of the draft angle display: the target, the pull direction (chosen in the view, with a box to turn it round), the smallest draft wanted,
// accuracy and edges; and the colour bar. The arrow along the pull direction is drawn by the content of the entry (index.ts).
import { Checkbox } from "../../ui/Checkbox.tsx";
import { useT } from "../../i18n/runtime.ts";
import { directionOfRef } from "../common/geometry.ts";
import { AccuracyRows, GeomRow, NumberRow, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";
import { DraftLegend } from "./Legend.tsx";

/** The wanted draft in degrees: from none up to the limit the setting has (draft angle of the settings in index.ts). */
const ANGLE_RULE = { kind: "angle", min: 0, max: 89 } as const;

function DraftSettings(props: AnalysisRowsProps<"draft">) {
  const t = useT();
  const { entry, doc, view, onSettings, onPreview } = props;
  return (
    <>
      <GeomRow props={props} label={t("main.analysis.draft.direction")} value={entry.direction} found={directionOfRef({ doc, view }, entry.direction) !== null} pick="direction" />
      <Row label="">
        <Checkbox checked={entry.flip} onChange={(flip) => void onSettings({ flip })} label={t("main.analysis.flip")} tone="text" data-testid="analysis-flip" />
      </Row>
      <NumberRow
        props={props}
        label={t("main.analysis.draft.minAngle")}
        rule={ANGLE_RULE}
        value={entry.minAngle}
        testId="analysis-draft-angle"
        onValue={(minAngle) => {
          onPreview(null);
          void onSettings({ minAngle });
        }}
        onTyping={(value) => onPreview(value === null ? null : { minAngle: value })}
      />
    </>
  );
}

export default defineAnalysisUi<"draft">({ kind: "draft", Target: SurfaceTargetRow, Settings: DraftSettings, More: AccuracyRows, Legend: DraftLegend });
