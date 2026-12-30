// How the pattern lies: size, rotation and strength, each as a slider and as a field for the same value. A drag shows at once and is stored when it ends. The rows keep
// their place when a surface has no pattern. What a row does (while the pointer or the keyboard is on it) and what is wrong with a typed value stand in the head of
// the section: a tooltip would cover the row beside it.
import { useId, useState } from "react";
import type { DocumentSettings } from "../../../document/types.ts";
import { unitLabelOf } from "../../../document/display.ts";
import { usesDecimalComma } from "../../../i18n/registry.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { SurfaceSettings } from "../../../materials/surface-edit.ts";
import { Checkbox } from "../../../ui/Checkbox.tsx";
import { cx } from "../../../ui/cx.ts";
import { evenScale, SetupSlider } from "../render/SetupSlider.tsx";
import { PanelField } from "./PanelField.tsx";
import { PATTERN_RANGE, patternText, readPattern, sizeScale, type PatternKey, type PatternRange, type SharedSettings } from "./pattern-model.ts";

export interface PatternValuesProps {
  settings: DocumentSettings;
  /** Null: the target has no pattern. */
  values: SharedSettings | null;
  sizeRange: PatternRange;
  /** Stands in the head while there is no pattern ("this surface is smooth"). */
  note: string;
  onPreview: (change: Partial<SurfaceSettings>) => void;
  onCommit: (change: Partial<SurfaceSettings>) => void;
  /** A held slider went away: what onPreview showed goes too. */
  onCancel: () => void;
  /** Puts everything back as it was when the surface was new; null: it is, or there is no one surface. */
  onReset: (() => void) | null;
  disabled?: boolean;
}

const TURN = evenScale({ min: -180, max: 180, step: 5 });
const STRENGTH = evenScale({ min: 0, max: 1, step: 0.05 });
type Row = PatternKey | "seamless";
const ROWS: readonly PatternKey[] = ["size", "rotation", "strength"];

export function PatternValues({ settings, values, sizeRange, note, onPreview, onCommit, onCancel, onReset, disabled = false }: PatternValuesProps) {
  const { t, language } = useI18n();
  const comma = usesDecimalComma(language), id = useId();
  /** The field that is being typed into. */
  const [typing, setTyping] = useState<{ key: PatternKey; text: string } | null>(null);
  /** The row the pointer is on, and the one with the keyboard. */
  const [pointed, setPointed] = useState<Row | null>(null);
  const [focused, setFocused] = useState<Row | null>(null);
  const off = values === null || disabled;
  const unit = { size: unitLabelOf(settings), rotation: "°", strength: "%" } as const;
  const rangeOf = (key: PatternKey): PatternRange => (key === "size" ? sizeRange : PATTERN_RANGE[key]);
  const read = (key: PatternKey, text: string): number | null => readPattern(key, text, settings, rangeOf(key));
  const wrong = typing !== null && read(typing.key, typing.text) === null ? typing.key : null;
  const say = (key: PatternKey): string => {
    const { min, max } = rangeOf(key);
    return t("steps.appearance.pattern.range", { name: t(`steps.appearance.pattern.${key}`), min: patternText(key, min, settings, comma), max: patternText(key, max, settings, comma), unit: unit[key] });
  };
  const shownText = (key: PatternKey): string => {
    const value = values?.[key];
    return value === undefined ? "" : patternText(key, value, settings, comma);
  };

  const explained = off ? null : (pointed ?? focused);
  const explains = (row: Row) => ({
    onPointerEnter: () => setPointed(row),
    onPointerLeave: () => setPointed(null),
    onFocus: () => setFocused(row),
    onBlur: () => setFocused(null),
    role: "presentation",
  });

  return (
    <section aria-label={t("steps.appearance.pattern.head")} data-testid="pattern" className="flex-none border-t border-line">
      <div className="relative flex min-h-[30px] items-center justify-between gap-2 bg-surface-2 py-1 pr-3 pl-3.5 text-[12.5px]">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
        <h3 className="flex-none font-semibold">{t("steps.appearance.pattern.head")}</h3>
        {explained && wrong === null ? (
          <span aria-hidden="true" data-testid="pattern-explained" className="ml-auto min-w-0 text-right text-[12px] leading-[1.25] text-muted">
            {t(`steps.appearance.pattern.${explained}Tip`)}
          </span>
        ) : null}
        <span role="status" data-testid="pattern-message" className={cx("selectable min-w-0 text-right text-[12px] leading-[1.25] font-medium", wrong ? "text-error" : "text-muted")}>
          {wrong ? say(wrong) : values === null ? note : ""}
        </span>
      </div>
      <div className="flex flex-col gap-0.5 px-3 pt-1.5 pb-2">
        {ROWS.map((key) => {
          const value = values?.[key];
          const text = value === undefined ? (values ? t("steps.appearance.pattern.mixed") : "") : `${shownText(key)} ${unit[key]}`;
          return (
            <div key={key} {...explains(key)}>
              <SetupSlider
                label={t(`steps.appearance.pattern.${key}`)}
                scale={key === "size" ? sizeScale(settings, sizeRange) : key === "rotation" ? TURN : STRENGTH}
                from={key === "size" ? Math.max(5, sizeRange.min) : 0}
                value={off ? undefined : value}
                text={text}
                disabled={off}
                onPreview={(v) => onPreview({ [key]: v })}
                onCommit={(v) => onCommit({ [key]: v })}
                onCancel={onCancel}
                testId={`pattern-${key}`}
                end={
                  <PanelField
                    id={`${id}-${key}`}
                    text={off ? "" : shownText(key)}
                    unit={unit[key]}
                    label={t("steps.appearance.pattern.field", { name: t(`steps.appearance.pattern.${key}`), unit: unit[key] })}
                    placeholder={values && value === undefined ? "…" : ""}
                    disabled={off}
                    valid={(typed) => read(key, typed) !== null}
                    onTyping={(typed) => setTyping(typed === null ? null : { key, text: typed })}
                    onStore={(typed) => onCommit({ [key]: read(key, typed)! })}
                    testId={`pattern-${key}-field`}
                  />
                }
              />
            </div>
          );
        })}
        <div className="mt-1 flex min-h-7 items-center justify-between gap-2">
          <div className="flex" {...explains("seamless")}>
            <Checkbox
              tone="text"
              checked={values?.seamless ?? false}
              disabled={off}
              onChange={(seamless) => onCommit({ seamless })}
              label={t("steps.appearance.pattern.seamless")}
              data-testid="pattern-seamless"
              {...(off ? { className: "cursor-not-allowed! opacity-45" } : {})}
            />
          </div>
          <button
            type="button"
            disabled={off || onReset === null}
            onClick={() => onReset?.()}
            data-testid="pattern-reset"
            className={cx("min-h-7 cursor-pointer rounded-ctl px-2 text-[12.5px] font-medium text-primary hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary", (off || onReset === null) && "invisible")}
          >
            {t("steps.appearance.pattern.reset")}
          </button>
        </div>
      </div>
    </section>
  );
}
