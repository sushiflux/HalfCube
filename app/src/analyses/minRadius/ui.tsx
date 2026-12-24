// The properties of the minimum radius display: the target, the side that counts, the limit, the smallest radius with a button that shows its place in the
// view, accuracy and edges; and the colour bar. The ring round the smallest radius is drawn by the content of the entry (index.ts).
import { useEffect } from "react";
import { MAX_MODEL_EXTENT_MM } from "../../document/model-limits.ts";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { applyPlacement } from "../../assembly/placement.ts";
import { componentOfBody } from "../../document/components.ts";
import { placeOfSpace } from "../common/geometry.ts";
import { AccuracyRows, BAR, NumberRow, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisActiveProps, type AnalysisRowsProps } from "../ui-types.ts";
import { MinRadiusLegend } from "./Legend.tsx";
import { factsOf, placeOf, smallestSpot, type RadiusSide } from "./scale.ts";
import { lengthWithUnit } from "./text.ts";

/** The pick mode of the button that shows the place of the smallest radius: it is no pick of the view, the overlay below answers it and ends it. */
export const PLACE_MODE = "place";

const LIMIT_RULE = { kind: "length", min: 0.001, max: MAX_MODEL_EXTENT_MM } as const;

/** What the properties say of the smallest radius, and the button that brings it into view. */
function Smallest({ entry, status, doc, decimalComma, onPickMode }: AnalysisRowsProps<"minRadius">) {
  const t = useT();
  const facts = factsOf(status.facts);
  if (!facts) return null;
  const smallest = smallestSpot(facts, entry.side);
  if (!smallest) return <div className="text-[12px] text-muted" data-testid="analysis-smallest">{t("main.analysis.minRadius.none")}</div>;
  const { spot, side } = smallest;
  const below = spot.radius < entry.limit;
  return (
    <div className="flex flex-col gap-1" data-testid="analysis-smallest">
      <div className="text-[12.5px] font-semibold">
        {t("main.analysis.minRadius.smallest")}: <span className="mono" data-testid="analysis-smallest-value">{lengthWithUnit(spot.radius, doc.settings, decimalComma)}</span>{" "}
        <span className="font-medium text-muted">({t(`main.analysis.minRadius.${side}Word`)})</span>
      </div>
      <div className="text-[11.5px] leading-[1.35] text-muted">
        {below ? t("main.analysis.minRadius.below", { limit: lengthWithUnit(entry.limit, doc.settings, decimalComma) }) : t("main.analysis.minRadius.notBelow", { limit: lengthWithUnit(entry.limit, doc.settings, decimalComma) })}{" "}
        {spot.exact ? t("main.analysis.minRadius.exact") : t("main.analysis.minRadius.refined")}
      </div>
      <div>
        <Button size="sm" variant="neutral" onClick={() => onPickMode(PLACE_MODE)} data-testid="analysis-show-place">
          {t("main.analysis.minRadius.showPlace")}
        </Button>
      </div>
    </div>
  );
}

function MinRadiusSettings(props: AnalysisRowsProps<"minRadius">) {
  const t = useT();
  const { entry, onSettings, onPreview } = props;
  return (
    <>
      <Row label={t("main.analysis.minRadius.side")}>
        <Segmented
          label={t("main.analysis.minRadius.side")}
          size="sm"
          className={BAR}
          value={entry.side}
          onChange={(side: RadiusSide) => void onSettings({ side })}
          options={[
            { value: "both", label: t("main.analysis.minRadius.sideBoth"), testId: "analysis-side-both" },
            { value: "convex", label: t("main.analysis.minRadius.sideConvex"), testId: "analysis-side-convex" },
            { value: "concave", label: t("main.analysis.minRadius.sideConcave"), testId: "analysis-side-concave" },
          ]}
        />
      </Row>
      <NumberRow
        props={props}
        label={t("main.analysis.minRadius.limit")}
        rule={LIMIT_RULE}
        value={entry.limit}
        testId="analysis-radius-limit"
        onValue={(limit) => {
          onPreview(null);
          void onSettings({ limit });
        }}
        onTyping={(value) => onPreview(value === null ? null : { limit: value })}
      />
      <Row label="">
        <Smallest {...props} />
      </Row>
    </>
  );
}

/** Brings the smallest radius into the middle of the view when the button was pressed: the camera keeps its angles and its distance, and its target moves there. */
function Active({ entry, status, doc, activePlace, viewport, pickMode, onPickMode }: AnalysisActiveProps<"minRadius">) {
  useEffect(() => {
    if (pickMode !== PLACE_MODE) return;
    const facts = factsOf(status.facts);
    const place = placeOf(facts, entry.side);
    // The spot is in the coordinates of its body, the camera in those of the document.
    const body = facts ? smallestSpot(facts, entry.side)?.spot.body : undefined;
    const holder = body === undefined ? undefined : componentOfBody(doc, body)?.id;
    const at = holder === undefined ? undefined : placeOfSpace(doc, holder, activePlace);
    if (place) viewport.setView({ ...viewport.getTargetView(), target: at ? applyPlacement(at, place) : place }, true);
    onPickMode(null);
  }, [pickMode, status.facts, entry.side, doc, activePlace, viewport, onPickMode]);
  return null;
}

export default defineAnalysisUi<"minRadius">({ kind: "minRadius", Target: SurfaceTargetRow, Settings: MinRadiusSettings, More: AccuracyRows, Legend: MinRadiusLegend, Active });
