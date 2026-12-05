// The properties of the selected analysis entry, under the browser tree: the targets, the stripes
// or the curvature kind and range, the accuracy, and for a comb the density, the length and the side. The layout is rigid: every row
// keeps its place and its height whatever is switched, so nothing moves under the pointer. Every edit is one undo step through the
// commands; a typed range is checked on every keystroke and only a valid one is sent.
import { useState, type ReactNode } from "react";
import type { Analysis, CombTarget, SketchFeature } from "../../document/types.ts";
import { curvatureKindPatch } from "../../document/index.ts";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { StepSlider } from "../../ui/StepSlider.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { curvatureUnit, formatValue, type CurvatureKind } from "../../viewport/analysis-math.ts";
import { checkRange, LENGTH_STOPS, nearestStop, SPACING_STOPS, TEETH_STOPS } from "./analysis-model.ts";
import { unbuiltHint } from "./analysis-unbuilt.ts";
import type { AnalysisPropertiesProps } from "./analyses-node-props.ts";

/** Every segmented bar of the panel takes the width of its column and its buttons share it (nothing is cut off, in German too). */
const BAR = "w-full [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-1";

const kindGlyph: Record<Analysis["kind"], GlyphName> = { zebra: "fnZebra", curvatureMap: "fnCurvatureMap", curvatureComb: "fnComb" };

/** One row: its label on the left, the control on the right. */
function Row({ label, children, tall }: { label: string; children: ReactNode; tall?: boolean }) {
  return (
    <div className={cx("grid grid-cols-[74px_minmax(0,1fr)] items-center gap-2 py-[3px] pr-3 pl-3.5", tall ? "min-h-[40px]" : "min-h-[34px]")}>
      <label className="text-[12px] font-medium text-muted">{label}</label>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const fieldClass = "mono h-7 w-[58px] min-w-0 rounded-[3px] border bg-surface px-1.5 text-[12.5px] font-medium text-fg outline-none";

/** The two typed ends of a manual range, with the check on every keystroke. A valid range is sent when a field is left or Enter is pressed. */
function RangeFields({ props, entry }: { props: AnalysisPropertiesProps; entry: Extract<Analysis, { kind: "curvatureMap" }> }) {
  const t = useT();
  const shown = (n: number) => formatValue(n, props.decimalComma, 6).replace("−", "-");
  const [minText, setMin] = useState(shown(entry.range.min));
  const [maxText, setMax] = useState(shown(entry.range.max));
  // A change that did not come from typing (undo, another kind with its own default range) brings its values into the fields.
  const stored = `${entry.id}|${entry.range.min}|${entry.range.max}|${props.decimalComma}`;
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
    void props.onSettings({ range: { mode: "manual", min: check.min, max: check.max } });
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
        className={cx(fieldClass, !manual && "cursor-not-allowed opacity-55", manual && issue && touched ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-line-strong focus:border-primary focus:shadow-[inset_0_0_0_1px_var(--c-primary)]")}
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

export function AnalysisProperties(props: AnalysisPropertiesProps) {
  const t = useT();
  const { entry, status } = props;
  const stateWord = !entry.visible ? t("main.analysis.state.hidden") : t("main.analysis.state.properties");
  const send = (patch: Parameters<AnalysisPropertiesProps["onSettings"]>[0]) => void props.onSettings(patch);

  // ---- the top row: what the entry points at ------------------------------------------------------------------------------
  const targetKind = entry.target.kind;
  const targetRow =
    entry.kind === "curvatureComb" ? (
      <Row label={t("main.analysis.target.showOn")}>
        <Segmented
          label={t("main.analysis.target.showOn")}
          size="sm"
          className={BAR}
          value={props.pickMode === "edges" || (props.pickMode === null && targetKind === "edges") ? "edges" : props.pickMode === "curves" || (props.pickMode === null && targetKind === "sketchCurves") ? "curves" : "sketch"}
          options={[
            { value: "edges", label: t("main.analysis.target.edge"), testId: "analysis-target-edges", disabled: props.startTargets.edges === null, hint: t("main.analysis.target.noEdges") },
            { value: "curves", label: t("main.analysis.target.curve"), testId: "analysis-target-curves", disabled: props.startTargets.curves === null, hint: t("main.analysis.target.noCurves") },
            { value: "sketch", label: t("main.analysis.target.sketch"), testId: "analysis-target-sketch", disabled: props.sketches.length === 0, hint: t("main.analysis.target.noSketch") },
          ]}
          onChange={(v) => {
            void (async () => {
              props.onPickMode(null);
              if (v === "sketch") {
                const current = "sketch" in entry.target ? entry.target.sketch : null;
                chooseSketch(props.sketches.find((s) => s.id === current) ?? props.sketches[props.sketches.length - 1]);
                return;
              }
              const start = v === "edges" ? props.startTargets.edges : props.startTargets.curves;
              const already = v === "edges" ? entry.target.kind === "edges" : entry.target.kind === "sketchCurves";
              if (!already && start) await props.onTarget(start);
              props.onPickMode(v);
            })();
          }}
        />
      </Row>
    ) : (
      <Row label={t("main.analysis.target.label")}>
        <Segmented
          label={t("main.analysis.target.label")}
          size="sm"
          className={BAR}
          value={props.pickMode === "faces" || targetKind === "faces" ? "faces" : targetKind === "allBodies" ? "all" : "component"}
          options={[
            { value: "component", label: <span className="max-w-[84px] truncate">{componentName(props)}</span>, testId: "analysis-target-component" },
            { value: "all", label: t("main.analysis.target.all"), testId: "analysis-target-all" },
            { value: "faces", label: t("main.analysis.target.faces"), testId: "analysis-target-faces" },
          ]}
          onChange={(v) => {
            props.onPickMode(null);
            if (v === "faces") props.onPickMode("faces");
            else void props.onTarget(v === "all" ? { kind: "allBodies" } : { kind: "component", component: props.doc.components[0]?.id ?? "root" });
          }}
        />
      </Row>
    );

  function chooseSketch(sketch: SketchFeature | undefined): void {
    if (sketch) void props.onTarget({ kind: "sketch", sketch: sketch.id } satisfies CombTarget);
  }

  // ---- the middle block: what is specific to the kind ------------------------------------------------------------------------------
  let middle: ReactNode;
  let lower: ReactNode;
  if (entry.kind === "zebra") {
    middle = (
      <>
        <Row label={t("main.analysis.zebra.direction")}>
          <Segmented
            label={t("main.analysis.zebra.direction")}
            size="sm"
          className={BAR}
            value={entry.direction}
            onChange={(direction) => send({ direction })}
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
            onChange={(_, value) => send({ spacing: value })}
          />
        </Row>
        <Row label={t("main.analysis.zebra.fixedTo")}>
          <Segmented
            label={t("main.analysis.zebra.fixedTo")}
            size="sm"
          className={BAR}
            value={entry.fixedTo}
            onChange={(fixedTo) => send({ fixedTo })}
            options={[
              { value: "environment", label: t("main.analysis.zebra.environment"), testId: "analysis-fixed-environment" },
              { value: "view", label: t("main.analysis.zebra.view"), testId: "analysis-fixed-view" },
            ]}
          />
        </Row>
      </>
    );
  } else if (entry.kind === "curvatureMap") {
    middle = (
      <>
        <Row label={t("main.analysis.map.kind")}>
          <Segmented
            label={t("main.analysis.map.kind")}
            size="sm"
          className={BAR}
            value={entry.curvature}
            onChange={(next: CurvatureKind) => send(curvatureKindPatch(entry, next))}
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
            onChange={(mode) => send({ range: { ...entry.range, mode } })}
            options={[
              { value: "auto", label: t("main.analysis.map.auto"), testId: "analysis-range-auto" },
              { value: "manual", label: t("main.analysis.map.manual"), testId: "analysis-range-manual" },
            ]}
          />
        </Row>
        <Row label="" tall>
          <RangeFields props={props} entry={entry} />
        </Row>
      </>
    );
  } else {
    middle = (
      <>
        <Row label={t("main.analysis.comb.teeth")} tall>
          <StepSlider stops={TEETH_STOPS} index={nearestStop(TEETH_STOPS, entry.teeth)} format={String} label={t("main.analysis.comb.teeth")} testId="analysis-teeth" onChange={(_, value) => send({ teeth: value })} />
        </Row>
        <Row label={t("main.analysis.comb.length")} tall>
          <StepSlider stops={LENGTH_STOPS} index={nearestStop(LENGTH_STOPS, entry.lengthScale)} format={(v) => `×${v}`} label={t("main.analysis.comb.length")} testId="analysis-length" onChange={(_, value) => send({ lengthScale: value })} />
        </Row>
        <Row label="">
          <Checkbox checked={entry.envelope} onChange={(envelope) => send({ envelope })} label={t("main.analysis.comb.envelope")} tone="text" data-testid="analysis-envelope" />
        </Row>
      </>
    );
  }

  if (entry.kind === "curvatureComb") {
    lower = (
      <>
        <CombTargetRow props={props} entry={entry} onChooseSketch={chooseSketch} />
        <Row label={t("main.analysis.comb.side")}>
          <Segmented
            label={t("main.analysis.comb.side")}
            size="sm"
          className={BAR}
            value={entry.side}
            onChange={(side) => send({ side })}
            options={[
              { value: "outside", label: t("main.analysis.comb.outside"), testId: "analysis-side-outside" },
              { value: "inside", label: t("main.analysis.comb.inside"), testId: "analysis-side-inside" },
            ]}
          />
        </Row>
      </>
    );
  } else {
    lower = (
      <>
        <Row label={t("main.analysis.accuracy")}>
          <Segmented
            label={t("main.analysis.accuracy")}
            size="sm"
          className={BAR}
            value={entry.accuracy}
            onChange={(accuracy) => send({ accuracy })}
            options={[
              { value: "fine", label: t("main.analysis.accuracyFine"), testId: "analysis-accuracy-fine" },
              { value: "veryFine", label: t("main.analysis.accuracyVeryFine"), testId: "analysis-accuracy-veryFine" },
            ]}
          />
        </Row>
        <Row label="">
          <Checkbox checked={entry.showEdges} onChange={(showEdges) => send({ showEdges })} label={t("main.analysis.showEdges")} tone="text" data-testid="analysis-edges" />
        </Row>
      </>
    );
  }

  return (
    <section aria-label={t("main.analysis.propertiesLabel", { name: entry.name })} data-testid="analysis-properties" className="relative flex-none border-t border-line-strong bg-surface">
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <div className="flex h-[34px] items-center gap-2 border-b border-line pr-2 pl-3.5 text-[13px] font-semibold">
        <span className="text-[18px]"><Glyph name={kindGlyph[entry.kind]} /></span>
        <span className="min-w-0 flex-1 truncate" data-testid="analysis-properties-name">{entry.name}</span>
        <span className="text-[12px] font-medium text-muted">{stateWord}</span>
      </div>
      {targetRow}
      <div className="min-h-[126px]">{middle}</div>
      {lower}
      <Hint props={props} entry={entry} status={status} />
    </section>
  );
}

function componentName(props: AnalysisPropertiesProps): string {
  const entry = props.entry;
  if (entry.target.kind === "component") {
    const id = entry.target.component;
    return props.doc.components.find((c) => c.id === id)?.name ?? props.doc.components[0]?.name ?? "";
  }
  return props.doc.components[0]?.name ?? "";
}

/** The row under a comb's choices: what it sits on, the button that picks elements in the view, or the list of sketches. */
function CombTargetRow({ props, entry, onChooseSketch }: { props: AnalysisPropertiesProps; entry: Extract<Analysis, { kind: "curvatureComb" }>; onChooseSketch: (s: SketchFeature | undefined) => void }) {
  const t = useT();
  const target = entry.target;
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
            onClick={() => onChooseSketch(s)}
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
          {target.kind === "edges" ? t("main.analysis.detail.edges", { count }) : t("main.analysis.detail.curves", { count, sketch: sketchName(props, target) })}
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

function sketchName(props: AnalysisPropertiesProps, target: CombTarget): string {
  return "sketch" in target ? (props.sketches.find((s) => s.id === target.sketch)?.name ?? target.sketch) : "";
}

/** The reserved area at the end: always the same height, with the one note that matters most right now. */
function Hint({ props, entry, status }: { props: AnalysisPropertiesProps; entry: Analysis; status: AnalysisPropertiesProps["status"] }) {
  const t = useT();
  let body: ReactNode;
  let tone: "plain" | "note" = "note";
  const surface = entry.kind !== "curvatureComb";
  if (!entry.visible) {
    body = <NoteRow glyph="eyeOff" text={t("main.analysis.hint.hidden")} />;
  } else if (surface && !props.shaded) {
    body = (
      <>
        <NoteRow glyph="info" text={t("main.analysis.hint.wireframe")} />
        <Button size="sm" className="mt-1.5" onClick={props.onShowShaded} data-testid="analysis-show-shaded">
          {t("main.analysis.hint.showShaded")}
        </Button>
      </>
    );
  } else if (props.pickMode !== null) {
    body = <NoteRow glyph="info" text={t(props.pickMode === "faces" ? "main.analysis.hint.pickFaces" : props.pickMode === "edges" ? "main.analysis.hint.pickEdges" : "main.analysis.hint.pickCurves")} />;
  } else if (status.state === "failed") {
    body = (
      <NoteRow
        glyph="warning"
        text={status.code === "unknown_body" ? t("main.analysis.hint.unknownBody", { code: "HC-MAIN-020" }) : t("main.analysis.hint.failed", { code: "HC-MAIN-022", message: status.message ?? "" })}
      />
    );
  } else if (status.unbuilt) {
    // The target has bodies that are not built (their step is suppressed, behind the marker or failed): the entry says which case it is.
    const doc = props.doc;
    const named = unbuiltHint(status.unbuilt, {
      body: (id) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id,
      step: (id) => doc.timeline.find((f) => f.id === id)?.name ?? id,
    });
    // A step that failed (also among several) is a problem to look at; a step that was switched off or rolled back on purpose is only a note.
    const onPurpose = status.unbuilt.reason === "suppressed" || status.unbuilt.reason === "rolledBack";
    body = <NoteRow glyph={onPurpose ? "info" : "warning"} text={t(`main.analysis.hint.${named.key}`, named.params)} testId="analysis-hint-unbuilt" />;
  } else if (status.state === "empty") {
    body = <NoteRow glyph="info" text={t("main.analysis.hint.empty")} />;
  } else if (status.missing > 0) {
    body = <NoteRow glyph="warning" text={t("main.analysis.hint.missing", { count: status.missing })} />;
  } else {
    tone = "plain";
    body = <span>{t(`main.analysis.hint.${entry.kind}`)}</span>;
  }
  return (
    <div data-testid="analysis-hint" data-state={status.state} className={cx("min-h-[98px] px-3.5 pt-2 pb-2 text-[12px] leading-[1.4]", tone === "plain" ? "text-muted" : "text-fg")}>
      {body}
    </div>
  );
}

function NoteRow({ glyph, text, testId }: { glyph: GlyphName; text: string; testId?: string }) {
  return (
    <div className="flex gap-1.5" data-testid={testId}>
      <span className="mt-px flex-none text-[17px] text-primary">
        <Glyph name={glyph} />
      </span>
      <span>{text}</span>
    </div>
  );
}

