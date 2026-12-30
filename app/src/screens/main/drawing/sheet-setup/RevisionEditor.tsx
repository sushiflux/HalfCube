// The table of changes of a drawing: each row is edited where it stands, a new one is added below, with the next letter proposed.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Drawing, DrawingRevision } from "../../../../document/types.ts";
import { nextRevisionMark } from "../../../../drawing/revisions.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { Button, IconButton } from "../../../../ui/Button.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import { fieldClass, headingClass, Popover, separatorClass } from "./Popover.tsx";
import type { SheetRun } from "./sheet-run.ts";

const COLUMNS = ["mark", "text", "date", "name"] as const;
type Column = (typeof COLUMNS)[number];
const GRID = "grid grid-cols-[48px_1fr_92px_92px_32px] items-center gap-1.5";
const captionOf = (column: Column) =>
  column === "name" ? "main.drawing.sheet.stamp.name" : (`main.drawingSheetSetup.revisions.${column === "text" ? "change" : column}` as const);

export interface RevisionEditorProps {
  anchor: () => DOMRect | null;
  drawing: Drawing;
  run: SheetRun;
  onClose: (focusBack: boolean) => void;
}

/** What is typed in a field, and what the field said then: once it says something else, as after an undo, what was typed is gone. */
interface Typed {
  readonly value: string;
  readonly over: string;
}

interface RowProps {
  row: DrawingRevision;
  index: number;
  run: SheetRun;
  onFailure: (why: string | null) => void;
  onDelete: () => void;
}

/** One stored row. A field is sent when it is left or Enter is pressed, and only when it says something else. */
function Row({ row, index, run, onFailure, onDelete }: RowProps) {
  const t = useT();
  const stored = (column: Column) => row[column] ?? "";
  const [typed, setTyped] = useState<Partial<Record<Column, Typed>>>({});
  const shown = (column: Column) => (typed[column]?.over === stored(column) ? typed[column].value : stored(column));
  const send = async (column: Column) => {
    const value = shown(column);
    if (value === stored(column)) return;
    if (column === "mark" && value.trim() === "") return;
    const why = await run("drawing.revision.set", { row: index, [column]: column === "date" || column === "name" ? value || null : value });
    onFailure(why);
    if (why) return;
    // What was typed on while it was on its way stays, now over what has been stored.
    const sent = column === "mark" || column === "text" ? value.trim() : value;
    setTyped(({ [column]: now, ...rest }) => (now && now.value !== value ? { ...rest, [column]: { value: now.value, over: sent } } : rest));
  };
  return (
    <div className={GRID} data-testid="sheet-revision-row">
      {COLUMNS.map((column) => {
        const value = shown(column);
        const bad = column === "mark" && value.trim() === "";
        return (
          <input
            key={column}
            type="text"
            value={value}
            aria-label={t(captionOf(column))}
            aria-invalid={bad}
            data-testid={`sheet-revision-${column}`}
            {...applyingField(value !== stored(column))}
            onChange={(e) => {
              const next = e.currentTarget.value;
              setTyped((old) => ({ ...old, [column]: { value: next, over: stored(column) } }));
            }}
            onBlur={() => void send(column)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void send(column);
            }}
            className={cx(fieldClass(bad), "w-full")}
          />
        );
      })}
      <IconButton
        label={t("main.drawingSheetSetup.revisions.delete", { mark: row.mark })}
        className="size-8!"
        data-testid="sheet-revision-delete"
        {...applyingField(false)}
        onClick={onDelete}
      >
        <Glyph name="trash" />
      </IconButton>
    </div>
  );
}

export function RevisionEditor({ anchor, drawing, run, onClose }: RevisionEditorProps) {
  const t = useT();
  const rows = drawing.revisions ?? [];
  const proposed = nextRevisionMark(rows) ?? "";
  const [mark, setMark] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Counts the deleted rows: the rows behind one move up, and nothing typed for another row may stay with them.
  const [deleted, setDeleted] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const adding = useRef<HTMLButtonElement>(null);
  /** The focus the deleted row had goes on once the rows are drawn anew. */
  const focusNext = useRef<{ row: number; rows: number; deleted: number } | null>(null);
  const remove = async (row: number) => {
    const left = rows.length - 1;
    const why = await run("drawing.revision.delete", { row });
    setFailure(why);
    if (why) return;
    focusNext.current = { row, rows: left, deleted: deleted + 1 };
    setDeleted(deleted + 1);
  };
  // To the row that has moved up into its place, else to the one before, else to the button that adds a row.
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next || deleted < next.deleted || rows.length !== next.rows) return;
    focusNext.current = null;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('[data-testid="sheet-revision-delete"]');
    (buttons?.[Math.min(next.row, next.rows - 1)] ?? adding.current)?.focus();
  }, [deleted, rows.length]);
  const markNow = mark ?? proposed;
  const needMark = markNow.trim() === "", needText = text.trim() === "";

  const add = async () => {
    setTried(true);
    if (needMark || needText) return;
    const why = await run("drawing.revision.add", { mark: markNow, text });
    setFailure(why);
    if (why) return;
    setMark(null);
    setText("");
    setTried(false);
  };
  const enter = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void add();
  };

  return (
    <Popover anchor={anchor} label={t("main.drawingSheetSetup.revisions.title")} width={460} testId="sheet-revisions" onClose={onClose}>
      <h3 className={headingClass}>{t("main.drawingSheetSetup.revisions.title")}</h3>
      {rows.length > 0 ? (
        <>
          <div className={cx(GRID, "text-[11.5px] text-muted")} aria-hidden="true">
            {COLUMNS.map((column) => (
              <span key={column}>{t(captionOf(column))}</span>
            ))}
          </div>
          <div ref={list} className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto">
            {rows.map((row, i) => (
              <Row key={`${deleted}:${i}`} row={row} index={i} run={run} onFailure={setFailure} onDelete={() => void remove(i)} />
            ))}
          </div>
          <div className={separatorClass} />
        </>
      ) : (
        <p className="m-0 text-muted">{t("main.drawingSheetSetup.revisions.start")}</p>
      )}
      {drawing.sheets.some((s) => s.revisionMarks?.length) ? <p className="m-0 text-[12px] text-muted">{t("main.drawingSheetSetup.revisions.marksGo")}</p> : null}
      <div className={GRID}>
        <input type="text" value={markNow} aria-label={t("main.drawingSheetSetup.revisions.mark")} aria-invalid={tried && needMark} data-testid="sheet-revision-new-mark" {...applyingField(mark !== null && mark !== proposed)} onChange={(e) => setMark(e.currentTarget.value)} onKeyDown={enter} className={cx(fieldClass(tried && needMark), "w-full")} />
        <input type="text" value={text} aria-label={t("main.drawingSheetSetup.revisions.change")} placeholder={t("main.drawingSheetSetup.revisions.change")} aria-invalid={tried && needText} data-testid="sheet-revision-new-text" {...applyingField(text !== "")} onChange={(e) => setText(e.currentTarget.value)} onKeyDown={enter} className={cx(fieldClass(tried && needText), "col-span-4 w-full")} />
      </div>
      <div className="flex items-start gap-2">
        <p role="status" className="m-0 min-h-8 flex-1 text-[12px] leading-4 text-destructive">
          {tried && needMark ? t("main.drawingSheetSetup.revisions.needMark") : tried && needText ? t("main.drawingSheetSetup.revisions.needText") : failure}
        </p>
        <Button ref={adding} size="sm" onClick={() => void add()} data-testid="sheet-revision-add" {...applyingField(false)}>
          {t("main.drawingSheetSetup.revisions.add")}
        </Button>
        <Button size="sm" variant="quiet" onClick={() => onClose(true)}>
          {t("main.drawingSheetSetup.revisions.close")}
        </Button>
      </div>
    </Popover>
  );
}
