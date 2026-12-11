// One row of a property panel: the label, a gradient slider and the number field that shows its value and takes a typed one. The text of the field is held
// by the caller (a draft while the user types, the slider's value otherwise), so the caller can check it live and show its message in one reserved line.
import type { KeyboardEvent } from "react";
import { cx } from "../cx.ts";
import { fieldClass } from "./fields.ts";
import { GradientSlider, type GradientSliderProps } from "./GradientSlider.tsx";

export interface SliderRowProps extends Pick<GradientSliderProps, "min" | "max" | "step" | "track" | "disabled" | "onChange" | "onCommit"> {
  label: string;
  /** Name of the field for screen readers ("Farbton in Grad"). */
  fieldLabel: string;
  /** What the slider says as its value ("25 Grad"). */
  valueText: string;
  /** The slider's value (may carry decimals the field does not show). */
  value: number;
  /** What the number field shows. */
  text: string;
  /** The typed text cannot be applied: the field is marked and `describedBy` names the message line. */
  invalid: boolean;
  describedBy?: string;
  /** The field has typed text that is not applied yet: Esc takes it back. */
  dirty: boolean;
  onText: (text: string) => void;
  /** Enter or leaving the field: apply a text that is fine. */
  onApply: () => void;
  onRevert: () => void;
  testId: string;
}

/** The label column of a property panel's rows; the dialog's own rows (name, density) use the same width. */
export const LABEL_COLUMN = "grid-cols-[78px_minmax(0,1fr)_56px]";

export function SliderRow({ label, fieldLabel, valueText, value, text, invalid, describedBy, dirty, onText, onApply, onRevert, testId, disabled = false, ...slider }: SliderRowProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onApply();
    } else if (event.key === "Escape" && dirty) {
      event.preventDefault();
      event.stopPropagation();
      onRevert();
    }
  };
  return (
    <div className={cx("mb-2 grid items-center gap-2", LABEL_COLUMN)}>
      <span className="text-[13px] font-medium">{label}</span>
      <GradientSlider label={label} value={value} valueText={valueText} disabled={disabled} testId={`${testId}-slider`} {...slider} />
      <input
        value={text}
        readOnly={disabled}
        tabIndex={disabled ? -1 : undefined}
        aria-label={fieldLabel}
        aria-invalid={invalid}
        aria-describedby={invalid ? describedBy : undefined}
        aria-readonly={disabled || undefined}
        data-testid={`${testId}-field`}
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onText(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={onApply}
        className={fieldClass({ invalid, locked: disabled, className: "w-full text-right" })}
      />
    </div>
  );
}
