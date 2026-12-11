// The properties of a curvature comb: what it sits on (edges, curves of a sketch or a whole sketch), the number and length of the teeth, the line through
// their tips and the side they stand on.
import type { ReactNode } from "react";
import type { SketchFeature } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { firstCurveTarget, firstEdgeTarget, LENGTH_STOPS, nearestStop, TEETH_STOPS } from "../../screens/main/analysis-model.ts";
import { Button } from "../../ui/Button.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { cx } from "../../ui/cx.ts";
import { Segmented } from "../../ui/Segmented.tsx";
import { StepSlider } from "../../ui/StepSlider.tsx";
import { BAR, Row } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";

type Props = AnalysisRowsProps<"curvatureComb">;

function chooseSketch(props: Props, sketch: SketchFeature | undefined): void {
  if (sketch) void props.onTarget({ kind: "sketch", sketch: sketch.id });
}

function CombTarget(props: Props) {
  const t = useT();
  const { entry } = props;
  const targetKind = entry.target.kind;
  // What the comb sits on when the user switches to edges or to curves: the first one there is (null: there is none, the choice is off).
  const start = { edges: firstEdgeTarget(props.view), curves: firstCurveTarget(props.doc) };
  return (
    <Row label={t("main.analysis.target.showOn")}>
      <Segmented
        label={t("main.analysis.target.showOn")}
        size="sm"
        className={BAR}
        value={props.pickMode === "edges" || (props.pickMode === null && targetKind === "edges") ? "edges" : props.pickMode === "curves" || (props.pickMode === null && targetKind === "sketchCurves") ? "curves" : "sketch"}
        options={[
          { value: "edges", label: t("main.analysis.target.edge"), testId: "analysis-target-edges", disabled: start.edges === null, hint: t("main.analysis.target.noEdges") },
          { value: "curves", label: t("main.analysis.target.curve"), testId: "analysis-target-curves", disabled: start.curves === null, hint: t("main.analysis.target.noCurves") },
          { value: "sketch", label: t("main.analysis.target.sketch"), testId: "analysis-target-sketch", disabled: props.sketches.length === 0, hint: t("main.analysis.target.noSketch") },
        ]}
        onChange={(v) => {
          void (async () => {
            props.onPickMode(null);
            if (v === "sketch") {
              const current = "sketch" in entry.target ? entry.target.sketch : null;
              chooseSketch(props, props.sketches.find((s) => s.id === current) ?? props.sketches[props.sketches.length - 1]);
              return;
            }
            const first = v === "edges" ? start.edges : start.curves;
            const already = v === "edges" ? entry.target.kind === "edges" : entry.target.kind === "sketchCurves";
            if (!already && first) await props.onTarget(first);
            props.onPickMode(v);
          })();
        }}
      />
    </Row>
  );
}

/** The row under a comb's choices: what it sits on, the button that picks elements in the view, or the list of sketches. */
function CombTargetList(props: Props) {
  const t = useT();
  const { target } = props.entry;
  let body: ReactNode;
  if (target.kind === "sketch") {
    const chosen = target.sketch;
    body = (
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("main.analysis.target.sketchList")}>
        {props.sketches.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={s.id === chosen}
            data-testid={`analysis-sketch-${s.id}`}
            onClick={() => chooseSketch(props, s)}
            className={cx("h-6 cursor-pointer rounded-[3px] border px-2 text-[12px] font-medium", s.id === chosen ? "border-primary bg-primary-soft font-semibold text-fg" : "border-line-strong bg-surface text-muted hover:bg-surface-2 hover:text-fg")}
          >
            {s.name}
          </button>
        ))}
      </div>
    );
  } else {
    const count = target.kind === "edges" ? target.edges.length : target.kind === "sketchCurves" ? target.curves.length : 0;
    const mode = target.kind === "edges" ? "edges" : "curves";
    const on = props.pickMode === mode;
    body = (
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium" data-testid="analysis-target-summary">
          {target.kind === "edges" ? t("main.analysis.detail.edges", { count }) : t("main.analysis.detail.curves", { count, sketch: props.sketches.find((s) => s.id === target.sketch)?.name ?? target.sketch })}
        </span>
        <Button size="sm" variant={on ? "primary" : "neutral"} onClick={() => props.onPickMode(on ? null : mode)} data-testid="analysis-pick">
          {on ? t("main.analysis.pick.done") : t(mode === "edges" ? "main.analysis.pick.edges" : "main.analysis.pick.curves")}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid min-h-[58px] grid-cols-[74px_minmax(0,1fr)] items-start gap-2 py-1.5 pr-3 pl-3.5">
      <span className="pt-1 text-[12px] font-medium text-muted">{t("main.analysis.target.on")}</span>
      <div className="min-w-0">{body}</div>
    </div>
  );
}

function CombSettings({ entry, onSettings }: Props) {
  const t = useT();
  return (
    <>
      <Row label={t("main.analysis.comb.teeth")} tall>
        <StepSlider stops={TEETH_STOPS} index={nearestStop(TEETH_STOPS, entry.teeth)} format={String} label={t("main.analysis.comb.teeth")} testId="analysis-teeth" onChange={(_, value) => void onSettings({ teeth: value })} />
      </Row>
      <Row label={t("main.analysis.comb.length")} tall>
        <StepSlider stops={LENGTH_STOPS} index={nearestStop(LENGTH_STOPS, entry.lengthScale)} format={(v) => `×${v}`} label={t("main.analysis.comb.length")} testId="analysis-length" onChange={(_, value) => void onSettings({ lengthScale: value })} />
      </Row>
      <Row label="">
        <Checkbox checked={entry.envelope} onChange={(envelope) => void onSettings({ envelope })} label={t("main.analysis.comb.envelope")} tone="text" data-testid="analysis-envelope" />
      </Row>
    </>
  );
}

function CombMore(props: Props) {
  const t = useT();
  const { entry, onSettings } = props;
  return (
    <>
      <CombTargetList {...props} />
      <Row label={t("main.analysis.comb.side")}>
        <Segmented
          label={t("main.analysis.comb.side")}
          size="sm"
          className={BAR}
          value={entry.side}
          onChange={(side) => void onSettings({ side })}
          options={[
            { value: "outside", label: t("main.analysis.comb.outside"), testId: "analysis-side-outside" },
            { value: "inside", label: t("main.analysis.comb.inside"), testId: "analysis-side-inside" },
          ]}
        />
      </Row>
    </>
  );
}

export default defineAnalysisUi<"curvatureComb">({ kind: "curvatureComb", Target: CombTarget, Settings: CombSettings, More: CombMore });
