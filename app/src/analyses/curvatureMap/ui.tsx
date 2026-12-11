// The properties of a curvature map: the kind of curvature, the range of the colour bar (automatic or typed), accuracy and edges; and the colour bar.
import { useState } from "react";
import { useT } from "../../i18n/runtime.ts";
import { checkRange } from "../../screens/main/analysis-model.ts";
import { cx } from "../../ui/cx.ts";
import { Segmented } from "../../ui/Segmented.tsx";
import { curvatureUnit, formatValue, type CurvatureKind } from "../../viewport/analysis-math.ts";
import { AccuracyRows, BAR, FIELD, fieldTone, Row, SurfaceTargetRow } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";
import { CurvatureLegend } from "./Legend.tsx";
import { curvatureKindPatch } from "./rules.ts";

/** The two typed ends of a manual range, with the check on every keystroke. A valid range is sent when a field is left or Enter is pressed. */
function RangeFields({ entry, decimalComma, onSettings }: AnalysisRowsProps<"curvatureMap">) {
  const t = useT();
  const shown = (n: number) => formatValue(n, decimalComma, 6).replace("−", "-");
  const [minText, setMin] = useState(shown(entry.range.min));
  const [maxText, setMax] = useState(shown(entry.range.max));
  // A change that did not come from typing (undo, another kind with its own default range) brings its values into the fields.
  const stored = `${entry.id}|${entry.range.min}|${entry.range.max}|${decimalComma}`;
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    setMin(shown(entry.range.min));
    setMax(shown(entry.range.max));
  }
  const manual = entry.range.mode === "manual";
  const check = checkRange(entry.curvature, minText, maxText);
  const [touched, setTouched] = useState(false);
  const send = () => {
    setTouched(true);
    if (!check.ok || check.min === null || check.max === null) return;
    if (check.min === entry.range.min && check.max === entry.range.max) return;
    void onSettings({ range: { mode: "manual", min: check.min, max: check.max } });
  };
  const field = (text: string, set: (v: string) => void, issue: string | null, name: "min" | "max") => (
    <label className="flex min-w-0 items-center gap-1 text-[11.5px] text-muted">
      <span className="flex-none">{t(name === "min" ? "main.analysis.range.from" : "main.analysis.range.to")}</span>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        disabled={!manual}
        spellCheck={false}
        autoComplete="off"
        aria-label={t(name === "min" ? "main.analysis.range.fromLabel" : "main.analysis.range.toLabel")}
        aria-invalid={manual && issue !== null && touched}
        data-testid={`analysis-range-${name}`}
        onChange={(e) => {
          setTouched(true);
          set(e.currentTarget.value);
        }}
        onBlur={send}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            send();
          }
        }}
        className={cx(FIELD, "w-[58px]", !manual && "cursor-not-allowed opacity-55", fieldTone(manual && issue !== null && touched))}
      />
    </label>
  );
  return (
    <div>
      <div className="flex items-center gap-1.5">
        {field(minText, setMin, check.minIssue, "min")}
        {field(maxText, setMax, check.maxIssue, "max")}
        <span className="flex-none text-[11px] text-muted">{curvatureUnit(entry.curvature)}</span>
      </div>
      {/* One line is always reserved, so the rows below stay where they are while a problem appears and goes. */}
      <div role="alert" data-testid="analysis-range-message" className="mt-0.5 min-h-[32px] text-[11.5px] leading-[16px] font-medium text-destructive">
        {manual && touched ? (check.minIssue ?? check.maxIssue ? t((check.minIssue ?? check.maxIssue)!) : "") : ""}
      </div>
    </div>
  );
}

function MapSettings(props: AnalysisRowsProps<"curvatureMap">) {
  const t = useT();
  const { entry, onSettings } = props;
  return (
    <>
      <Row label={t("main.analysis.map.kind")}>
        <Segmented
          label={t("main.analysis.map.kind")}
          size="sm"
          className={BAR}
          value={entry.curvature}
          onChange={(next: CurvatureKind) => void onSettings(curvatureKindPatch(entry, next))}
          options={[
            { value: "gaussian", label: t("main.analysis.map.gaussian"), testId: "analysis-kind-gaussian" },
            { value: "mean", label: t("main.analysis.map.mean"), testId: "analysis-kind-mean" },
            { value: "max", label: t("main.analysis.map.max"), testId: "analysis-kind-max" },
          ]}
        />
      </Row>
      <Row label={t("main.analysis.map.range")}>
        <Segmented
          label={t("main.analysis.map.range")}
          size="sm"
          className={BAR}
          value={entry.range.mode}
          onChange={(mode) => void onSettings({ range: { ...entry.range, mode } })}
          options={[
            { value: "auto", label: t("main.analysis.map.auto"), testId: "analysis-range-auto" },
            { value: "manual", label: t("main.analysis.map.manual"), testId: "analysis-range-manual" },
          ]}
        />
      </Row>
      <Row label="" tall>
        <RangeFields {...props} />
      </Row>
    </>
  );
}

export default defineAnalysisUi<"curvatureMap">({ kind: "curvatureMap", Target: SurfaceTargetRow, Settings: MapSettings, More: AccuracyRows, Legend: CurvatureLegend });
