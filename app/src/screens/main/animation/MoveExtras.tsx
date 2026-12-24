// What a chosen movement shows besides its times, in the same row: the words of a text, the view it goes to, whether a part fades out or in.
import { useEffect, useRef, useState } from "react";
import { MAX_ANIMATION_TEXT_CHARS } from "../../../document/animations.ts";
import type { NamedView } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import { cx } from "../../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";

export function TextContent({ t, text, takeFocus, onCommit, onEmpty }: {
  t: Translate;
  text: string;
  /** True once for a text that was just put in: it is typed over at once. */
  takeFocus: () => boolean;
  onCommit: (text: string) => void;
  onEmpty: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(takeFocus);
  useEffect(() => {
    if (asked.current()) input.current?.focus();
  }, []);
  const take = () => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (next === "") onEmpty();
    else if (next !== text) onCommit(next);
  };
  return (
    <input
      ref={input}
      type="text"
      data-testid="animation-text-input"
      aria-label={t("main.animationTools.text.field")}
      autoComplete="off"
      spellCheck={false}
      maxLength={MAX_ANIMATION_TEXT_CHARS}
      value={draft ?? text}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={take}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          take();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setDraft(null);
          // The field is left with what it had; the draft is gone before the blur would write it.
          requestAnimationFrame(() => input.current?.blur());
        }
      }}
      className="h-[26px] w-[220px] min-w-[96px] shrink rounded-ctl border border-muted bg-surface px-2 text-[13px] font-medium text-fg max-[1100px]:w-[150px] focus:border-primary focus:bg-field-tint focus:outline-1 focus:outline-primary"
    />
  );
}

export function ViewChoice({ t, views, view, onChoose }: { t: Translate; views: readonly NamedView[]; view: string; onChoose: (view: NamedView) => void }) {
  const [menu, setMenu] = useState<HTMLButtonElement | null>(null);
  const name = views.find((v) => v.id === view)?.name ?? "";
  return (
    <>
      <button
        type="button"
        data-testid="animation-view-choice"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        aria-label={t("main.animationTools.view.field", { name })}
        onClick={(e) => setMenu(menu ? null : e.currentTarget)}
        className={cx(
          "flex h-[26px] max-w-[200px] min-w-[72px] shrink cursor-pointer items-center gap-1.5 rounded-ctl border border-muted bg-surface pr-1.5 pl-2 text-[13px] font-medium text-fg hover:bg-surface-2",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
        )}
      >
        <span className="min-w-0 truncate">{name}</span>
        <span aria-hidden="true" className="flex flex-none text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
      {menu ? (
        <FloatingMenu
          anchor={{ el: menu }}
          label={t("main.animationTools.view.menu")}
          width={260}
          testId="animation-view-choice-menu"
          onClose={(focusBack) => {
            setMenu(null);
            if (focusBack) menu.focus();
          }}
        >
          {views.map((v) => (
            <MenuItem
              key={v.id}
              role="menuitemradio"
              checked={v.id === view}
              label={v.name}
              testId={`animation-view-choice-${v.id}`}
              onSelect={() => {
                setMenu(null);
                menu.focus();
                if (v.id !== view) onChoose(v);
              }}
            />
          ))}
        </FloatingMenu>
      ) : null}
    </>
  );
}

export function HideChoice({ t, hidden, onChange }: { t: Translate; hidden: boolean; onChange: (hidden: boolean) => void }) {
  return (
    <Segmented
      size="sm"
      dense
      orientation="horizontal"
      className="h-[28px] flex-none"
      label={t("main.animationTools.fade.field")}
      value={hidden ? "out" : "in"}
      onChange={(value) => onChange(value === "out")}
      options={[
        { value: "out", label: t("main.animationTools.fade.out"), testId: "animation-fade-out" },
        { value: "in", label: t("main.animationTools.fade.in"), testId: "animation-fade-in" },
      ]}
    />
  );
}
