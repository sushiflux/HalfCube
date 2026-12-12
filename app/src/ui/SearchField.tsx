// A search field: magnifier, input and a clear button. The clear button is always in the layout (only invisible without text), so typing
// never changes the field. Used by the feature overview; the licence list of "About HalfCube" has its own copy of this pattern.
import { useRef, type RefObject } from "react";
import { cx } from "./cx.ts";
import { IconSearch } from "./icons.tsx";
import { Glyph } from "./Glyph.tsx";

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Placeholder and accessible name. */
  label: string;
  clearLabel: string;
  /** The caller's ref to the input (for the initial focus of a dialog); the field has its own when none is given. */
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
  testId?: string;
}

export function SearchField({ value, onChange, label, clearLabel, inputRef, className, testId }: SearchFieldProps) {
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  return (
    <label
      className={cx(
        "flex h-9 items-center gap-2 rounded-ctl border border-line-strong bg-surface pr-1 pl-2.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-primary",
        className,
      )}
    >
      <span className="inline-flex text-base text-muted">
        <IconSearch />
      </span>
      <input
        ref={input}
        type="text"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        data-testid={testId}
        className="h-full min-w-0 flex-1 border-0 bg-transparent text-[13.5px] text-fg outline-none placeholder:text-muted"
      />
      <button
        type="button"
        aria-label={clearLabel}
        tabIndex={value === "" ? -1 : 0}
        onClick={() => {
          onChange("");
          input.current?.focus();
        }}
        data-testid={testId ? `${testId}-clear` : undefined}
        className={cx("inline-grid size-[28px] cursor-pointer place-items-center rounded-ctl text-[15px] text-muted hover:text-fg", value === "" && "invisible")}
      >
        <Glyph name="close" strokeWidth={1.6} />
      </button>
    </label>
  );
}
