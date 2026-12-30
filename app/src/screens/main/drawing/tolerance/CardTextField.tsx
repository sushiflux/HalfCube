// A text of a dimension typed in its card: Enter or leaving the field keeps it, Esc puts the old one back.
import { useEffect, useRef, useState } from "react";
import { drawingTextIssue } from "../../../../document/drawings.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { cx } from "../../../../ui/cx.ts";
import { applyingField } from "../../../../ui/typing-target.ts";

export function CardTextField({ t, label, value, testId, onCommit, framed = false }: { t: Translate; label: string; value: string; testId: string; onCommit: (next: string) => void; framed?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  // A new value, as after an undo, takes the place of what was typed; the field itself stays, and with it the focus.
  const [of, setOf] = useState(value);
  if (of !== value) {
    setOf(value);
    setDraft(null);
  }
  const shown = draft ?? value;
  const issue = drawingTextIssue(shown);
  // A right click drops what is not confirmed yet, like Esc; it is heard before the press takes the focus away, which would keep the text.
  const dropped = useRef(false);
  const open = draft !== null;
  useEffect(() => {
    if (!open) return;
    const drop = (event: PointerEvent) => {
      if (event.button !== 2) return;
      dropped.current = true;
      setDraft(null);
    };
    window.addEventListener("pointerdown", drop, true);
    return () => window.removeEventListener("pointerdown", drop, true);
  }, [open]);
  const keep = () => {
    if (dropped.current || draft === null || issue) return;
    setDraft(null);
    if (draft !== value) onCommit(draft);
  };
  return (
    <span className="inline-flex min-w-0 flex-col">
      <input
        type="text"
        value={shown}
        // A framed field has its name above it.
        placeholder={framed ? undefined : label}
        aria-label={label}
        aria-invalid={issue !== null}
        data-testid={testId}
        {...applyingField(draft !== null && draft !== value)}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          dropped.current = false;
          setDraft(e.currentTarget.value);
        }}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            keep();
          } else if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
        className={cx(
          "h-7 w-full bg-transparent text-[13px] font-normal text-fg outline-none placeholder:text-muted focus:border-primary",
          framed ? "rounded-ctl border px-2" : "border-b px-0.5",
          issue ? "border-destructive" : "border-line-strong",
        )}
      />
      {issue ? (
        <span role="alert" className="mt-0.5 text-[12px] whitespace-normal text-error">
          {t("main.drawing.refused.badText")}
        </span>
      ) : null}
    </span>
  );
}
