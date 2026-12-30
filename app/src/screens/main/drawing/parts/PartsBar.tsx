// The bar above a chosen row of the parts list or a chosen number: its name, leaving it out of the list, and "Passt so" for what changed.
import { useState } from "react";
import { drawingNameRefusal } from "../../../../model/drawing-edit.ts";
import type { ListRow } from "../../../../drawing/parts.ts";
import type { DimensionFormat } from "../../../../drawing/tolerance.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import { barButton, barLink, barSeparator, FloatBar } from "../small/FloatBar.tsx";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import { sizeText } from "../sheets/sheet-title.ts";
import type { PartsEdit } from "./use-parts.ts";

export interface PartsBarProps {
  t: Translate;
  parts: PartsEdit;
  scene: SheetScene;
  format: DimensionFormat;
  place: SheetPlacement;
  size: Size;
}

/** What an accepted row held before it changed: "3 × 698 × 50 × 50 mm". */
function wasText(t: Translate, row: ListRow, format: DimensionFormat): string | null {
  const was = row.accepted;
  if (!was) return null;
  return t("main.drawingWorkspace.parts.was", { was: was.size ? `${was.count} × ${sizeText(was.size, format)}` : String(was.count) });
}

export function PartsBar({ t, parts, scene, format, place, size }: PartsBarProps) {
  const selection = parts.selection;
  if (!selection || parts.dragging) return null;

  if (selection.kind === "balloon") {
    const circle = scene.balloons?.get(selection.id);
    if (!circle) return null;
    const mark = scene.marks.find((m) => m.kind === "text" && m.owner.kind === "table" && m.owner.id === selection.id);
    const row = mark && mark.kind === "text" ? parts.rows.find((r) => String(r.number) === mark.text) : undefined;
    const box = { x: circle.centre.x - circle.radius, y: circle.centre.y - circle.radius, width: 2 * circle.radius, height: 2 * circle.radius };
    return (
      <FloatBar key={selection.id} box={box} place={place} size={size} label={t("main.drawingEdit.bar.label")} testId="sheet-balloon-bar">
        <b className="flex-none">{t("main.drawingWorkspace.parts.number", { number: row?.number ?? "" })}</b>
        {row ? <span className="text-muted">{t("main.drawingWorkspace.parts.numberInfo", { name: row.name, count: row.count })}</span> : null}
        {barSeparator}
        <Tip label={t("main.drawingEdit.bar.delete")} align="end" className="[--hc-tip-max:200px]">
          <button type="button" aria-label={t("main.drawingEdit.bar.delete")} data-testid="sheet-balloon-delete" onClick={() => parts.remove()} className={cx(barButton, "text-destructive hover:bg-destructive/10")}>
            <Glyph name="trash" />
          </button>
        </Tip>
      </FloatBar>
    );
  }

  const row = parts.rows.find((r) => r.key === selection.key);
  const box = scene.rows?.get(selection.key);
  if (!row || !box) return null;
  const changed = row.state === "changed" || row.state === "new" || row.state === "lost";
  const was = wasText(t, row, format);
  return (
    <FloatBar key={row.key} beside box={box} place={place} size={size} label={t("main.drawingEdit.bar.label")} testId="sheet-row-bar">
      {row.part !== undefined && row.state !== "lost" ? (
        <NameField t={t} value={row.name} onCommit={(name) => parts.rename(row.part!, name)} />
      ) : (
        <b className="flex-none">{row.name || (row.number === undefined ? "" : t("main.drawingWorkspace.parts.number", { number: row.number }))}</b>
      )}
      {row.state === "lost" ? <span className="text-destructive">{t("main.drawingWorkspace.parts.gone")}</span> : null}
      {row.state === "new" ? <span className="text-muted">{t("main.drawingWorkspace.parts.isNew")}</span> : null}
      {was ? <span className="text-muted" data-testid="sheet-row-was">{was}</span> : null}
      {changed ? (
        <button type="button" data-testid="sheet-row-accept" className={barLink} onClick={() => parts.acceptRows([row.key])}>
          {t("main.drawingWorkspace.parts.accept")}
        </button>
      ) : null}
      {row.part !== undefined && row.state !== "lost" ? (
        <>
          {barSeparator}
          <button type="button" data-testid="sheet-row-off" className={barLink} onClick={() => parts.leaveOut(row.part!, true)}>
            {t("main.drawingWorkspace.parts.leaveOut")}
          </button>
        </>
      ) : null}
    </FloatBar>
  );
}

/** The name of a row: Enter or leaving keeps it, Esc puts the old one back, cleared it is the name of its body again. */
function NameField({ t, value, onCommit }: { t: Translate; value: string; onCommit: (name: string | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const bad = shown.trim() !== "" && drawingNameRefusal(shown.trim()) !== null;
  const keep = () => {
    if (draft === null) return;
    const typed = draft.trim();
    setDraft(null);
    if (typed !== value && !bad) onCommit(typed === "" ? null : typed);
  };
  return (
    <input
      type="text"
      value={shown}
      aria-label={t("main.drawingWorkspace.parts.renameLabel")}
      aria-invalid={bad}
      title={bad ? t("main.drawing.refused.badText") : undefined}
      data-testid="sheet-row-name"
      {...applyingField(draft !== null && draft !== value)}
      spellCheck={false}
      autoComplete="off"
      size={Math.min(28, Math.max(8, shown.length + 1))}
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
      className={cx("h-7 border-b bg-transparent px-0.5 text-[13px] font-semibold text-fg outline-none focus:border-primary", bad ? "border-destructive" : "border-line-strong")}
    />
  );
}
