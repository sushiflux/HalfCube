// The look of the small text and number fields of the colour picker and of the dialogs that hold it (name, density, percent): one frame, one focus state,
// one wrong state. A wrong value is marked by the red frame and tint plus the text of its message line (aria-invalid), never by colour alone.
import { cx } from "../cx.ts";

/** Class names of a compact field (28 px high). `invalid` marks a text that cannot be applied; `locked` is a field that shows a value and takes none. */
export function fieldClass(options: { invalid?: boolean; locked?: boolean; mono?: boolean; className?: string } = {}): string {
  return cx(
    "h-7 min-w-0 rounded-ctl border px-2 text-[13px] tabular-nums focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-primary",
    options.mono && "font-mono uppercase",
    options.locked
      ? "border-line bg-surface-2 text-muted"
      : options.invalid
        ? "border-error bg-field-tint-error text-fg"
        : "border-line-strong bg-surface text-fg focus:border-primary focus:bg-field-tint",
    options.className,
  );
}
