// The rows of the properties of an analysis entry that several kinds have: the choice of the target, accuracy and edges, a plane or a direction, a
// typed number. One row is always as high as it was, whatever is switched, so nothing moves under the pointer.
import { useState, type ReactNode } from "react";
import { ROOT_COMPONENT } from "../../document/components.ts";
import type { BodiesTarget, GeomRef, SectionPlane, SurfaceTarget } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { stepGeomWords } from "../../steps/common/geom-words.ts";
import { Button } from "../../ui/Button.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { cx } from "../../ui/cx.ts";
import { geomRefText } from "../../ui/feature-dialog/geom-pick.ts";
import { Segmented } from "../../ui/Segmented.tsx";
import type { AnalysisTarget } from "../types.ts";
import type { AnalysisRowsProps } from "../ui-types.ts";
import { numberText, numberUnit, readNumber, type NumberRule } from "./number-field.ts";

/** Every segmented bar of the panel takes the width of its column and its buttons share it (nothing is cut off, in German too). */
export const BAR = "w-full [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-1";

/** The box of a typed number; its colour says whether it can be typed into and whether the text is wrong. */
export const FIELD = "mono h-7 min-w-0 rounded-[3px] border bg-surface px-1.5 text-[12.5px] font-medium text-fg outline-none";
export const fieldTone = (wrong: boolean): string =>
  wrong ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-line-strong focus:border-primary focus:shadow-[inset_0_0_0_1px_var(--c-primary)]";

/**
 * One row: its label on the left, the control on the right. `field` is for a row whose control is a field of FIELD's height with something under it (the line for
 * a message): the label then stands level with the field, not with the middle of the whole cell.
 */
export function Row({ label, children, tall, field }: { label: string; children: ReactNode; tall?: boolean; field?: boolean }) {
  return (
    <div className={cx("grid grid-cols-[74px_minmax(0,1fr)] gap-2 py-[3px] pr-3 pl-3.5", field ? "items-start" : "items-center", tall ? "min-h-[40px]" : "min-h-[34px]")}>
      <label className={cx("text-[12px] font-medium text-muted", field && "flex h-7 items-center")}>{label}</label>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** The name of the component the entry points at, else of the one the user works in. */
function componentName(props: Pick<AnalysisRowsProps, "doc" | "activeComponent">, target: AnalysisTarget): string {
  const { components } = props.doc;
  const nameOf = (id: string) => components.find((c) => c.id === id)?.name;
  return (target.kind === "component" ? nameOf(target.component) : undefined) ?? nameOf(props.activeComponent ?? ROOT_COMPONENT) ?? "";
}

const componentOption = (name: string) => ({ value: "component" as const, label: <span className="max-w-[84px] truncate">{name}</span>, testId: "analysis-target-component" });

/** The part of the rows' props that the choice of a target needs, for an entry with the target T. */
interface TargetRowProps<T extends AnalysisTarget> extends Pick<AnalysisRowsProps, "doc" | "activeComponent" | "pickMode" | "onPickMode"> {
  readonly entry: { readonly target: T };
  onTarget(this: void, target: T): Promise<unknown>;
}

/** The target of a kind that colours faces: the component, every body, or faces that are clicked (the pick "faces"). */
export function SurfaceTargetRow(props: TargetRowProps<SurfaceTarget>) {
  const t = useT();
  const { target } = props.entry;
  return (
    <Row label={t("main.analysis.target.label")}>
      <Segmented
        label={t("main.analysis.target.label")}
        size="sm"
        className={BAR}
        value={props.pickMode === "faces" || target.kind === "faces" ? "faces" : target.kind === "allBodies" ? "all" : "component"}
        options={[componentOption(componentName(props, target)), { value: "all", label: t("main.analysis.target.all"), testId: "analysis-target-all" }, { value: "faces", label: t("main.analysis.target.faces"), testId: "analysis-target-faces" }]}
        onChange={(v) => {
          props.onPickMode(null);
          if (v === "faces") props.onPickMode("faces");
          else void props.onTarget(v === "all" ? { kind: "allBodies" } : { kind: "component", component: props.activeComponent ?? ROOT_COMPONENT });
        }}
      />
    </Row>
  );
}

/**
 * The target of a kind about whole bodies: the component, every body, or bodies that are clicked (the pick "bodies"), as far as the kind has them
 * (`choices`). Choosing "Körper" starts with `startBodies` when the entry has no list yet (a kind that needs two bodies starts with two).
 */
export function BodiesTargetRow(props: TargetRowProps<BodiesTarget> & { choices: readonly ("component" | "all" | "bodies")[]; startBodies?: readonly string[] }) {
  const t = useT();
  const { target } = props.entry;
  const start = props.startBodies ?? [];
  const options = [
    componentOption(componentName(props, target)),
    { value: "all" as const, label: t("main.analysis.target.all"), testId: "analysis-target-all" },
    { value: "bodies" as const, label: t("main.analysis.target.body"), testId: "analysis-target-bodies", disabled: target.kind !== "bodies" && props.startBodies !== undefined && start.length === 0, hint: t("main.analysis.target.noBodies") },
  ];
  return (
    <Row label={t("main.analysis.target.label")}>
      <Segmented
        label={t("main.analysis.target.label")}
        size="sm"
        className={BAR}
        value={props.pickMode === "bodies" || target.kind === "bodies" ? "bodies" : target.kind === "allBodies" ? "all" : "component"}
        options={options.filter((o) => props.choices.includes(o.value))}
        onChange={(v) => {
          void (async () => {
            props.onPickMode(null);
            if (v !== "bodies") {
              await props.onTarget(v === "all" ? { kind: "allBodies" } : { kind: "component", component: props.activeComponent ?? ROOT_COMPONENT });
              return;
            }
            if (target.kind !== "bodies" && start.length > 0) await props.onTarget({ kind: "bodies", bodies: [...start] });
            props.onPickMode("bodies");
          })();
        }}
      />
    </Row>
  );
}

type Colouring = { accuracy: "fine" | "veryFine"; showEdges: boolean };

/** How finely the faces are cut, and the body edges over the colours. */
export function AccuracyRows({ entry, onSettings }: { entry: Colouring; onSettings(this: void, patch: Partial<Colouring>): Promise<unknown> }) {
  const t = useT();
  return (
    <>
      <Row label={t("main.analysis.accuracy")}>
        <Segmented
          label={t("main.analysis.accuracy")}
          size="sm"
          className={BAR}
          value={entry.accuracy}
          onChange={(accuracy) => void onSettings({ accuracy })}
          options={[
            { value: "fine", label: t("main.analysis.accuracyFine"), testId: "analysis-accuracy-fine" },
            { value: "veryFine", label: t("main.analysis.accuracyVeryFine"), testId: "analysis-accuracy-veryFine" },
          ]}
        />
      </Row>
      <Row label="">
        <Checkbox checked={entry.showEdges} onChange={(showEdges) => void onSettings({ showEdges })} label={t("main.analysis.showEdges")} tone="text" data-testid="analysis-edges" />
      </Row>
    </>
  );
}

/**
 * A plane or a direction that a setting stores, by its name, with the button that chooses another one in the view (the pick `pick`). `found` is whether the
 * model has it (planeOfRef, directionOfRef); one that is missing is kept and said to be missing. A free plane has no name of its own: `freeText`.
 */
export function GeomRow({ props, label, value, found, pick, freeText }: { props: Pick<AnalysisRowsProps, "doc" | "pickMode" | "onPickMode">; label: string; value: GeomRef | SectionPlane; found: boolean; pick: string; freeText?: string }) {
  const t = useT();
  const on = props.pickMode === pick;
  const name = value.kind === "free" ? (freeText ?? "") : geomRefText(value, stepGeomWords(t, props.doc));
  return (
    <Row label={label}>
      <div className="flex items-center gap-2">
        <span className={cx("min-w-0 flex-1 truncate text-[12px] font-medium", !found && "text-destructive")} data-testid={`analysis-${pick}-name`}>
          {found ? name : `${name} (${t("main.analysis.geomMissing")})`}
        </span>
        <Button size="sm" variant={on ? "primary" : "neutral"} onClick={() => props.onPickMode(on ? null : pick)} data-testid={`analysis-pick-${pick}`}>
          {on ? t("main.analysis.pick.done") : t("main.analysis.pick.geom")}
        </Button>
      </div>
    </Row>
  );
}

/**
 * A typed number with its unit: checked on every keystroke, sent when the field is left or Enter is pressed and only when it is valid; Esc puts the stored
 * value back. A change from elsewhere (undo, a drag in the view) brings its value into the field. The line for the message is always reserved.
 */
export function NumberRow({ props, label, rule, value, testId, onValue, onTyping }: { props: Pick<AnalysisRowsProps, "doc" | "decimalComma">; label: string; rule: NumberRule; value: number; testId: string; onValue: (value: number) => void; onTyping?: (value: number | null) => void }) {
  const t = useT();
  const world = { settings: props.doc.settings, decimalComma: props.decimalComma };
  const stored = numberText(rule, value, world);
  const [text, setText] = useState(stored);
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    setText(stored);
  }
  const read = readNumber(t, rule, text, world);
  const send = () => {
    // The text of the stored value may be rounded; leaving the field without a change must not store the rounded one.
    if (read.ok && text !== stored) onValue(read.value);
  };
  return (
    <Row label={label} tall field>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          inputMode="decimal"
          value={text}
          spellCheck={false}
          autoComplete="off"
          aria-label={label}
          aria-invalid={!read.ok}
          data-testid={testId}
          onChange={(e) => {
            const next = e.currentTarget.value;
            setText(next);
            const typed = readNumber(t, rule, next, world);
            onTyping?.(typed.ok ? typed.value : null);
          }}
          onBlur={send}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              send();
            } else if (e.key === "Escape" && text !== stored) {
              e.preventDefault();
              e.stopPropagation();
              setText(stored);
              onTyping?.(null);
            }
          }}
          className={cx(FIELD, "w-[92px]", fieldTone(!read.ok))}
        />
        <span className="flex-none text-[11px] text-muted">{numberUnit(rule, props.doc.settings)}</span>
      </div>
      <div role="alert" data-testid={`${testId}-message`} className="mt-0.5 min-h-[32px] text-[11.5px] leading-[16px] font-medium text-destructive">
        {read.ok ? "" : read.message}
      </div>
    </Row>
  );
}
