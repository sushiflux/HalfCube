// A small number field with its unit, as it stands at the end of a row of a panel. It holds what is typed until Enter or until it is left; Esc puts the value back.
import { useRef, useState } from "react";
import { cx } from "../../../ui/cx.ts";

export interface PanelFieldProps {
  id?: string;
  /** The value as text; "" while there is none. */
  text: string;
  unit: string;
  /** The accessible name. */
  label: string;
  placeholder?: string;
  disabled?: boolean;
  /** Whether a typed text is a value that can be taken. */
  valid: (text: string) => boolean;
  /** Told what is typed, null when nothing is any more: for a message beside the field. */
  onTyping?: (text: string | null) => void;
  /** A typed text that is valid and another one than before. */
  onStore: (text: string) => void;
  /** As wide as the room it stands in. */
  wide?: boolean;
  testId: string;
}

export function PanelField({ id, text, unit, label, placeholder = "", disabled = false, valid, onTyping, onStore, wide = false, testId }: PanelFieldProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const left = useRef(false);
  const wrong = typed !== null && !valid(typed);
  const type = (next: string | null): void => {
    setTyped(next);
    onTyping?.(next);
  };
  const store = (): void => {
    // A text that was not changed changes nothing, though it may be rounded.
    if (typed !== null && valid(typed) && typed !== text) onStore(typed);
  };
  return (
    <span className={cx("flex h-[26px] flex-none items-center rounded-ctl border bg-surface pr-1.5 pl-1.5 focus-within:outline-2 focus-within:outline-offset-1", wrong ? "border-error focus-within:outline-error" : "border-line-strong focus-within:outline-primary", disabled && "border-line", wide ? "w-full" : "w-[82px]")}>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        aria-label={label}
        aria-invalid={wrong || undefined}
        data-testid={testId}
        value={typed ?? text}
        placeholder={placeholder}
        onFocus={(event) => {
          left.current = false;
          type(text);
          event.currentTarget.select();
        }}
        onChange={(event) => type(event.currentTarget.value)}
        onBlur={() => {
          if (!left.current) store();
          type(null);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            store();
            event.currentTarget.select();
          } else if (event.key === "Escape") {
            left.current = true;
            event.currentTarget.blur();
          }
        }}
        className="mono h-full min-w-0 flex-1 border-0 bg-transparent text-right text-[12.5px] text-fg outline-none placeholder:text-muted"
      />
      <span className={cx("ml-1 flex-none text-[11.5px] text-muted", disabled && "invisible")}>{unit}</span>
    </span>
  );
}
