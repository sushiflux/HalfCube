// The name of a light typed in its row: Enter or leaving the field keeps it, Esc puts the old one back; an empty name is not kept.
import { useEffect, useRef, useState } from "react";
import { MAX_LIGHT_NAME_LENGTH } from "../../../../document/lights.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { cx } from "../../../../ui/cx.ts";

export function LightName({ name, onKeep, onCancel }: { name: string; onKeep: (name: string) => void; onCancel: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const input = useRef<HTMLInputElement>(null), done = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const empty = draft.trim() === "";
  const end = (keep: boolean): void => {
    if (done.current) return;
    done.current = true;
    if (keep && !empty && draft.trim() !== name) onKeep(draft);
    else onCancel();
  };
  return (
    <input
      ref={input}
      type="text"
      value={draft}
      maxLength={MAX_LIGHT_NAME_LENGTH}
      spellCheck={false}
      autoComplete="off"
      aria-label={t("main.lights.renameLabel", { name })}
      aria-invalid={empty}
      data-testid="light-rename"
      onChange={(event) => setDraft(event.currentTarget.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        end(event.key === "Enter");
      }}
      onBlur={() => end(true)}
      className={cx(
        // The field draws its own frame, so the global focus ring would be a frame inside a frame.
        "h-[24px] min-w-0 flex-1 rounded-[3px] border bg-surface px-[5px] text-[13px] font-medium text-fg outline-none",
        empty ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
      )}
    />
  );
}
