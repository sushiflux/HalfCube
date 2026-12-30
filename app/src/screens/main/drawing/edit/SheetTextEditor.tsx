// A text of the title block or a note typed where it stands on the sheet, in the size it has there. What the field allows is said while typing; nothing under it
// moves.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { drawingTextIssue } from "../../../../document/drawings.ts";
import type { DrawingSheet } from "../../../../document/types.ts";
import { MAX_DRAWING_TEXT_CHARS } from "../../../../engine/generated/protocol.ts";
import { roomOf } from "../../../../drawing/layout.ts";
import { HEADLINE_HEIGHT, TEXT_HEIGHT } from "../../../../drawing/paper.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import { fitText } from "../../../../drawing/text.ts";
import type { SceneBox, SheetInput } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { cx } from "../../../../ui/cx.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import type { SheetRun } from "../sheet-setup/sheet-run.ts";
import { ToleranceEditor } from "../sheet-setup/ToleranceEditor.tsx";
import { TITLE_FIELDS, type DrawingEdit, type TextEdit, type TitleField } from "./use-drawing-edit.ts";

/** From the height of the capitals in the sheet to the size of the font of the field. */
const CAP = 0.71;
const LEAST_FONT = 11.5;
const LEAST_WIDTH = 180;

export interface SheetTextEditorProps {
  t: Translate;
  edit: DrawingEdit;
  editing: TextEdit;
  sheet: DrawingSheet;
  input: SheetInput;
  place: SheetPlacement;
  size: Size;
  /** A new note can be given a line to a place of a view instead of standing above the title block. */
  onAttach?: (text: string) => void;
  /** With it the field of the general tolerance offers its choices instead of a line of text. */
  run?: SheetRun | undefined;
}

/** Where the text stands on the sheet, in mm, and how tall its capitals are. */
function fieldOf(editing: TextEdit, edit: DrawingEdit, sheet: DrawingSheet, input: SheetInput): { box: SceneBox; height: number; bold: boolean; room: number } | null {
  const scene = edit.scene;
  if (!scene) return null;
  if (editing.kind === "title") {
    const box = scene.fields.get(editing.field);
    if (!box) return null;
    const headline = editing.field === "title";
    return { box, height: headline ? HEADLINE_HEIGHT : TEXT_HEIGHT, bold: headline, room: box.width - 3.5 };
  }
  const room = roomOf(sheet.paper, sheet.landscape, 0, sheet.notes.length, { size: sheet.size }).notes.width;
  // A new note stands where the sheet would write it.
  const notes = editing.index < sheet.notes.length ? sheet.notes : [...sheet.notes, "x"];
  const shown = editing.index < sheet.notes.length ? scene : buildScene({ ...input, sheet: { ...sheet, notes } });
  const mark = shown.marks.find((m) => m.kind === "text" && m.owner.kind === "note" && m.owner.id === String(editing.index));
  if (!mark || mark.kind !== "text") return null;
  return { box: { x: mark.at.x, y: mark.at.y - TEXT_HEIGHT - 1.4, width: room, height: TEXT_HEIGHT + 3 }, height: TEXT_HEIGHT, bold: false, room };
}

export function SheetTextEditor({ t, edit, editing, sheet, input, place, size, onAttach, run }: SheetTextEditorProps) {
  const initial = edit.textValue(editing);
  const [value, setValue] = useState(initial.value);
  const field = useRef<HTMLInputElement>(null);
  /** Where the window of the general tolerance hangs. */
  const mark = useRef<HTMLDivElement>(null);
  /** Set once the field has said what becomes of its text, so leaving it afterwards says nothing more. */
  const done = useRef(false);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);

  const at = fieldOf(editing, edit, sheet, input);
  if (!at) return null;
  const issue = drawingTextIssue(value);
  const fitOf = (text: string) => {
    const fitted = fitText(input.measure, text, at.height, at.bold, at.room);
    return fitted.text !== text ? "cut" : fitted.height < at.height - 0.01 ? "smaller" : null;
  };
  const fitWords = (fit: "cut" | "smaller") => t(fit === "cut" ? "main.drawingEdit.text.cut" : "main.drawingEdit.text.smaller");
  const fit = issue ? null : fitOf(value);
  const count = Array.from(value).length;

  const finish = (next: string | null | undefined) => {
    if (done.current) return;
    done.current = true;
    if (next === undefined) edit.editText(null);
    else edit.commitText(editing, next);
  };
  const leave = () => finish(issue ? undefined : value);
  const attachable = onAttach !== undefined && editing.kind === "note" && editing.index >= sheet.notes.length;
  const attach = () => {
    if (issue || value.trim() === "") return;
    finish(undefined);
    onAttach?.(value.trim());
  };
  /** Back to the place on the sheet that was typed into, unless the focus has gone somewhere else meanwhile (the next field already open). */
  const back = () => {
    const page = field.current?.ownerDocument ?? document;
    requestAnimationFrame(() => {
      if (page.activeElement && page.activeElement !== page.body) return;
      page.querySelector<SVGElement>(`[data-testid="${editing.kind === "title" ? `sheet-field-${editing.field}` : `sheet-note-${editing.index}`}"]`)?.focus();
    });
  };
  const step = (from: TitleField, way: number) => {
    const next = TITLE_FIELDS[(TITLE_FIELDS.indexOf(from) + way + TITLE_FIELDS.length) % TITLE_FIELDS.length]!;
    leave();
    edit.editText({ kind: "title", field: next });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && attachable) {
      event.preventDefault();
      attach();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (issue) return;
      finish(value);
      back();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(undefined);
      back();
    } else if (event.key === "Tab" && editing.kind === "title" && !issue) {
      event.preventDefault();
      step(editing.field, event.shiftKey ? -1 : 1);
    }
  };

  if (run && editing.kind === "title" && editing.field === "tolerance") {
    return (
      <>
        <div ref={mark} aria-hidden="true" className="pointer-events-none absolute" style={{ left: place.x + at.box.x * place.k, top: place.y + at.box.y * place.k, width: at.box.width * place.k, height: at.box.height * place.k }} />
        <ToleranceEditor
          anchor={() => mark.current?.getBoundingClientRect() ?? null}
          sheet={sheet}
          format={input.format}
          text={initial.value}
          fit={(text) => {
            const own = fitOf(text);
            return own && fitWords(own);
          }}
          run={run}
          onClose={(focusBack) => {
            finish(undefined);
            if (focusBack) back();
          }}
        />
      </>
    );
  }

  const font = Math.max(LEAST_FONT, (at.height * place.k) / CAP);
  const width = Math.min(Math.max(at.box.width * place.k, LEAST_WIDTH), size.width - 16);
  const height = Math.max(at.box.height * place.k, font + 10);
  const left = Math.min(Math.max(place.x + at.box.x * place.k, 8), Math.max(8, size.width - width - 8));
  const bottom = place.y + (at.box.y + at.box.height) * place.k;
  const top = Math.max(8, bottom - height);
  const stored = editing.kind === "title" && sheet.title[editing.field] !== undefined;
  // The line about the field stands below it, or above when the table ends there.
  const below = bottom + 60 < size.height;
  const name = editing.kind === "title" ? t(`main.drawingEdit.field.${editing.field}`) : t("main.drawingEdit.name.note");

  return (
    <div className="absolute z-20" style={{ left, top, width, height }}>
      <input
        ref={field}
        type="text"
        value={value}
        aria-label={name}
        aria-invalid={issue !== null}
        aria-describedby="sheet-text-about"
        data-testid="sheet-text"
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setValue(e.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={leave}
        // The paper is white in every theme, so is the field on it.
        style={{ background: "#ffffff", color: "#000000", fontSize: font, fontFamily: "Geist, system-ui, sans-serif", fontWeight: at.bold ? 600 : 400 }}
        className={cx("block size-full border-2 px-1.5 outline-none", issue ? "border-destructive" : "border-[#1f75ae]")}
      />
      {/* As wide as the table. The room in front of the line brings it under the start of the field and gives way when the line needs it, so it never leaves the table. */}
      <div className={cx("pointer-events-none absolute flex", below ? "top-full mt-1" : "bottom-full mb-1")} style={{ left: 8 - left, width: size.width - 16 }}>
        <span aria-hidden="true" className="min-w-0" style={{ flex: `0 1 ${left - 8}px` }} />
        <div
          id="sheet-text-about"
          data-testid="sheet-text-about"
          // Pressing in it must not take the focus from the field, which would end the typing.
          onPointerDown={(e) => e.preventDefault()}
          className={cx("pointer-events-auto flex w-max max-w-[min(420px,100%)] flex-none flex-wrap items-center gap-x-2 gap-y-0.5 rounded-ctl border border-line-strong bg-surface px-2 py-1 text-[12px] text-fg shadow-dialog")}
        >
          <span className={cx("tabular-nums", issue === "too_long" ? "font-semibold text-destructive" : "text-muted")}>{t("main.drawingEdit.text.count", { count, most: MAX_DRAWING_TEXT_CHARS })}</span>
          {issue === "hidden" ? <span className="text-destructive">{t("main.drawingEdit.text.hidden")}</span> : null}
          {fit ? <span>{fitWords(fit)}</span> : null}
          {attachable ? (
            <button
              type="button"
              data-testid="sheet-text-attach"
              aria-keyshortcuts="Control+Enter"
              disabled={issue !== null || value.trim() === ""}
              onClick={attach}
              className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline disabled:cursor-default disabled:text-muted disabled:no-underline"
            >
              {t("main.drawingWorkspace.small.callout")}
            </button>
          ) : null}
          {stored ? (
            <button
              type="button"
              data-testid="sheet-text-automatic"
              onClick={() => finish(null)}
              className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline"
            >
              {t("main.drawingEdit.text.automatic")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
