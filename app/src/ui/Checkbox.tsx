import { useLayoutEffect, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { Glyph } from "./Glyph.tsx";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  /** The label in the muted colour (default, forms) or in the text colour with weight 500 (rows of a panel). */
  tone?: "muted" | "text";
  /** A row icon between the box and the label. */
  icon?: ReactNode;
  /** Ticked for some of what it stands for, not for all: a dash in the box. A click then ticks it for all. */
  mixed?: boolean;
}

/** A real checkbox (keyboard, screen readers) drawn with the theme tokens. */
export function Checkbox({ checked, onChange, label, tone = "muted", icon, mixed = false, className, ...rest }: CheckboxProps) {
  // Only the property of the element can say "mixed".
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.indeterminate = mixed;
  }, [mixed, checked]);
  return (
    <label className={cx("relative inline-flex cursor-pointer items-center gap-2.5 text-[13px] select-none", tone === "text" ? "font-medium text-fg" : "text-muted", className)}>
      <input
        ref={box}
        type="checkbox"
        // The real input is invisible and lies exactly over the drawn box, so it is the element under the
        // pointer there (clicks and tools hit the input itself). The label text stays a plain label click
        // that forwards to the input. The box is an in-flow sibling and paints below the positioned input;
        // the check icon is positioned too but ignores the pointer.
        className="peer absolute top-1/2 left-0 m-0 size-[18px] -translate-y-1/2 cursor-pointer appearance-none opacity-0"
        checked={checked && !mixed}
        onChange={(event) => onChange(event.currentTarget.checked)}
        {...rest}
      />
      <span className={cx("grid size-[18px] flex-none place-items-center rounded-ctl border peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary", mixed ? "border-primary bg-primary" : "border-line-strong bg-surface")}>
        {mixed ? (
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false" className="text-on-primary">
            <path d="M3 7h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : null}
      </span>
      {/* Left out in the mixed state: the check mark lies over the box in its own colour and would show on the filled dash. */}
      {mixed ? null : (
        // Hidden by its opacity: every glyph sets a display of its own, which would win over "hidden".
        <Glyph name="check"
          size={14}
          className="pointer-events-none absolute top-1/2 left-[2px] -translate-y-1/2 text-on-primary opacity-0 peer-checked:opacity-100"
        />
      )}
      {icon ? <span className="flex-none text-[16px] text-muted">{icon}</span> : null}
      <span>{label}</span>
    </label>
  );
}
