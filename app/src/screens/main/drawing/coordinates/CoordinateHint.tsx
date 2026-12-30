// What the ordinate dimensions, the pitch circle and the sign at a changed place wait for, at the upper edge of the sheet: the next click, how many holes are taken,
// the checkbox for the table, the row a sign names, "Fertig", and why something did not work. A sign without any row of the table of changes asks for the first one.
import { useRef, useState } from "react";
import { useT } from "../../../../i18n/runtime.ts";
import { Button } from "../../../../ui/Button.tsx";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { KeyCap } from "../../../../ui/KeyCap.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import { RevisionEditor } from "../sheet-setup/RevisionEditor.tsx";
import type { ByHand } from "../by-hand/use-by-hand.ts";
import { RowPicker } from "./RowPicker.tsx";
import type { CoordinateTool } from "./use-coordinates.ts";

export function CoordinateHint({ byHand, tool, className }: { byHand: ByHand; tool: CoordinateTool; className?: string | undefined }) {
  const t = useT();
  const { coordinates: c } = byHand;
  const box = useRef<HTMLDivElement>(null);
  const noRows = tool === "mark" && c.rows.length === 0;
  // The window of the table opens by itself when a sign has nothing to name yet, and stays until it is closed.
  const [editor, setEditor] = useState(noRows);
  const holes = c.holes.length;
  const h = "main.drawingSheetSetup.hint";
  const first = c.origin[0];
  const head =
    noRows ? t("main.drawing.refused.noRevision")
    : tool === "mark" ? t(`${h}.mark`)
    : tool === "pitch" ? t(`${h}.pitch`)
    : c.originDone ? t(`${h}.ordinateHoles`)
    : first ? t(first.kind === "upright" ? `${h}.ordinateLevel` : `${h}.ordinateUpright`)
    : t(`${h}.ordinateOrigin`);
  const counting = tool === "pitch" || (tool === "ordinate" && c.originDone);
  return (
    <div
      ref={box}
      className={cx(className, "flex max-w-full flex-col border-l-[3px] border-l-primary px-3")}
      data-testid="drawing-hand-hint"
      role="status"
    >
      <div className="flex min-h-[36px] flex-wrap items-center gap-x-3 gap-y-1 py-1">
        <b className="font-semibold">{head}</b>
        {tool === "ordinate" && !first ? <span className="text-muted">{t(`${h}.ordinateRound`)}</span> : null}
        {counting ? (
          // Room for three digits, so that counting up moves nothing behind it.
          <span className="min-w-[9ch] text-muted tabular-nums" data-testid="drawing-hand-count">
            {t(`${h}.picked`, { count: holes })}
          </span>
        ) : null}
        {tool === "ordinate" && c.originDone ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Checkbox tone="text" checked={c.table} onChange={c.setTable} label={t(`${h}.table`)} data-testid="drawing-hand-table" {...applyingField(false)} />
            {c.replaceable ? (
              <Checkbox tone="text" checked={c.replace} onChange={c.setReplace} label={t("main.drawingSheetSetup.ordinate.replaceSame")} data-testid="drawing-hand-replace" {...applyingField(false)} />
            ) : null}
          </span>
        ) : null}
        {tool === "mark" && !noRows ? <RowPicker rows={c.rows} row={c.row} onChange={c.setRow} /> : null}
        {counting ? (
          <Button variant="primary" size="sm" className="h-7!" disabled={!c.canFinish} loading={c.busy} data-testid="drawing-hand-done" onClick={byHand.finish} {...applyingField(false)}>
            {t(`${h}.done`)}
            <KeyCap aria-hidden="true" className="border-current! text-on-primary!">
              Enter
            </KeyCap>
          </Button>
        ) : null}
        {noRows ? (
          <button type="button" data-testid="drawing-hand-first-row" onClick={() => setEditor(true)} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
            {t("main.drawingSheetSetup.revisions.start")}
          </button>
        ) : null}
        <span className="text-muted">{t(`${h}.escape`)}</span>
      </div>
      {c.refusal ? (
        <p role="alert" data-testid="drawing-hand-refusal" className="m-0 max-w-[560px] pb-1.5 leading-[1.4] text-destructive select-text">
          {c.refusal}
        </p>
      ) : null}
      {editor && byHand.drawing && byHand.sheetRun ? (
        <RevisionEditor
          anchor={() => box.current?.getBoundingClientRect() ?? null}
          drawing={byHand.drawing}
          run={byHand.sheetRun}
          onClose={() => {
            setEditor(false);
            // Without a row there is nothing to set.
            if (!byHand.drawing?.revisions?.length) byHand.toggleTool(null);
          }}
        />
      ) : null}
    </div>
  );
}
