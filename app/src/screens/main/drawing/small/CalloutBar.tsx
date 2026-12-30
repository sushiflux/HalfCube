// The bar above a chosen note with a line: its text and deleting it.
import { useState } from "react";
import { drawingTextIssue } from "../../../../document/drawings.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import { barButton, barSeparator, FloatBar } from "./FloatBar.tsx";
import type { SmallEdit } from "./use-small.ts";

export function CalloutBar({ t, small, scene, place, size }: { t: Translate; small: SmallEdit; scene: SheetScene; place: SheetPlacement; size: Size }) {
  const callout = small.callouts.find((c) => c.id === small.chosen);
  const box = callout && scene.callouts?.get(callout.id)?.box;
  if (!callout || !box || small.dragging) return null;
  return (
    <FloatBar key={callout.id} box={box} place={place} size={size} label={t("main.drawingEdit.bar.label")} testId="sheet-callout-bar">
      <TextField t={t} value={callout.text} onCommit={(text) => small.setText(callout.id, text)} />
      {barSeparator}
      <Tip label={t("main.drawingEdit.bar.delete")} align="end" className="[--hc-tip-max:200px]">
        <button type="button" aria-label={t("main.drawingEdit.bar.delete")} data-testid="sheet-callout-delete" onClick={() => small.remove()} className={cx(barButton, "text-destructive hover:bg-destructive/10")}>
          <Glyph name="trash" />
        </button>
      </Tip>
    </FloatBar>
  );
}

/** Enter or leaving keeps the text, Esc puts the old one back; a note is never empty (deleting it is the trash). */
function TextField({ t, value, onCommit }: { t: Translate; value: string; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const issue = drawingTextIssue(shown);
  const keep = () => {
    if (draft === null) return;
    const typed = draft.trim();
    setDraft(null);
    if (typed !== "" && typed !== value && !issue) onCommit(typed);
  };
  return (
    <input
      type="text"
      value={shown}
      aria-label={t("main.drawingWorkspace.small.calloutEdit")}
      aria-invalid={issue !== null}
      title={issue ? t("main.drawing.refused.badText") : undefined}
      data-testid="sheet-callout-text"
      {...applyingField(draft !== null && draft !== value)}
      spellCheck={false}
      autoComplete="off"
      size={Math.min(40, Math.max(12, shown.length + 1))}
      onChange={(e) => setDraft(e.currentTarget.value)}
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
      className={cx("h-7 border-b bg-transparent px-0.5 text-[13px] text-fg outline-none focus:border-primary", issue ? "border-destructive" : "border-line-strong")}
    />
  );
}
