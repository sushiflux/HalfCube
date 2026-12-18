// A key cap: the small framed mono label that shows a key ("S", "Strg+Z", "Esc") at the right of a row of the command search, the ring menu's list,
// the title bar's search field and the settings page "Tastatur". One class for every key cap, so they all look the same.
import type { HTMLAttributes } from "react";
import { cx } from "./cx.ts";

/** The class of every key cap. */
export const KEY_CAP_CLASS = "mono rounded-sm border border-line-strong px-1.5 text-[11px] font-medium text-muted";

export function KeyCap({ className, children, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd className={cx(KEY_CAP_CLASS, className)} {...rest}>
      {children}
    </kbd>
  );
}

/** The key caps of a chord's parts with a quiet "+" between them ("Strg" + "Umschalt" + "S"); the larger caps of the settings page. */
export function ChordCaps({ parts, className }: { parts: readonly string[]; className?: string }) {
  return (
    // The caps wrap into a second line when a chord is longer than its room (words of another language), each cap and its "+" staying together.
    <span className={cx("inline-flex flex-wrap items-center gap-x-[3px] gap-y-[3px]", className)}>
      {parts.map((part, i) => (
        <span key={i} className="inline-flex items-center gap-[3px] whitespace-nowrap">
          {i > 0 ? (
            <span aria-hidden="true" className="text-[11px] text-muted">
              +
            </span>
          ) : null}
          <KeyCap className="min-w-[22px] bg-surface text-center text-[12px] leading-5 text-fg">{part}</KeyCap>
        </span>
      ))}
    </span>
  );
}
