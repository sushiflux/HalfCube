// The tolerance where none is given, set at its field of the title block: an own text, plus and minus a length, or a class of ISO 2768-1.
import { useRef, useState, type KeyboardEvent } from "react";
import { drawingTextIssue } from "../../../../document/drawings.ts";
import type { DrawingSheet } from "../../../../document/types.ts";
import { lengthUnitInfo, lengthUnitOf } from "../../../../document/units.ts";
import { toleranceSize, type DimensionFormat } from "../../../../drawing/tolerance.ts";
import { MAX_DRAWING_TEXT_CHARS } from "../../../../engine/generated/protocol.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { cx } from "../../../../ui/cx.ts";
import { readEven, toleranceKindOf, type Grade, type ToleranceKind } from "./choices.ts";
import { fieldClass, headingClass, Popover } from "./Popover.tsx";
import type { SheetRun } from "./sheet-run.ts";

const GRADES: readonly [Grade, "fine" | "medium" | "coarse" | "veryCoarse"][] = [["f", "fine"], ["m", "medium"], ["c", "coarse"], ["v", "veryCoarse"]];

export interface ToleranceEditorProps {
  /** The field of the title block on the screen. */
  anchor: () => DOMRect | null;
  sheet: DrawingSheet;
  format: DimensionFormat;
  /** What the field says now. */
  text: string;
  /** What the sheet does with a text that has no room in its field; null when it stands there as it is. */
  fit: (text: string) => string | null;
  run: SheetRun;
  onClose: (focusBack: boolean) => void;
}

export function ToleranceEditor({ anchor, sheet, format, text, fit, run, onClose }: ToleranceEditorProps) {
  const { t } = useI18n();
  const general = sheet.title.general;
  const [first] = useState(() => ({
    kind: toleranceKindOf(sheet.title),
    text: general && sheet.title.tolerance === undefined ? "" : text,
    even: general?.kind === "value" ? toleranceSize(general.value, format) : "",
    grade: (general?.kind === "iso2768_1989" && general.grade ? general.grade : "m"),
  }));
  const [kind, setKind] = useState<ToleranceKind>(first.kind);
  const [own, setOwn] = useState(first.text);
  const [even, setEven] = useState(first.even);
  const [grade, setGrade] = useState<Grade>(first.grade);
  const [failure, setFailure] = useState<string | null>(null);
  const fields = useRef<HTMLDivElement>(null);

  const textBad = kind === "text" && drawingTextIssue(own) !== null;
  const evenBad = kind === "value" && even.trim() !== "" && readEven(even, format.settings) === null;

  const fitted = kind === "text" && !textBad ? fit(own) : null;

  const send = async (params: Record<string, unknown>) => {
    const why = await run("drawing.setTitle", params);
    setFailure(why);
    if (!why) onClose(true);
  };
  const commit = (as: ToleranceKind = kind, at: Grade = grade) => {
    if (as === "iso") {
      if (first.kind === "iso" && first.grade === at) return onClose(true);
      return void send({ general: { kind: "iso2768_1989", grade: at } });
    }
    if (as === "value") {
      const value = readEven(even, format.settings);
      if (value === null) return;
      if (first.kind === "value" && even === first.even) return onClose(true);
      return void send({ general: { kind: "value", value } });
    }
    if (drawingTextIssue(own) !== null) return;
    if (first.kind === "text" && own === first.text) return onClose(true);
    void send({ tolerance: own });
  };
  const enter = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    commit();
  };

  const radio = (value: ToleranceKind, label: string) => (
    <label className="flex cursor-pointer items-center gap-2 font-medium">
      <input type="radio" name="sheet-tolerance" checked={kind === value} onChange={() => setKind(value)} onKeyDown={enter} data-testid={`sheet-tolerance-${value}`} className="accent-primary" />
      {label}
    </label>
  );

  return (
    <Popover
      anchor={anchor}
      label={t("main.drawingSheetSetup.field.tolerance")}
      width={296}
      testId="sheet-tolerance"
      // A press outside takes what was typed, like leaving any other field of the title block; Esc leaves it.
      onClose={(focusBack) => {
        if (!focusBack) commit();
        onClose(focusBack);
      }}
    >
      <h3 className={headingClass}>{t("main.drawingSheetSetup.field.tolerance")}</h3>
      <div ref={fields} className="flex flex-col gap-2">
        {radio("text", t("main.drawingSheetSetup.field.ownText"))}
        <input
          type="text"
          value={own}
          aria-label={t("main.drawingSheetSetup.field.ownText")}
          aria-invalid={textBad}
          data-testid="sheet-text"
          spellCheck={false}
          autoComplete="off"
          onFocus={(e) => {
            setKind("text");
            e.currentTarget.select();
          }}
          onChange={(e) => setOwn(e.currentTarget.value)}
          onKeyDown={enter}
          className={cx(fieldClass(textBad), "ml-6")}
        />
        {radio("value", t("main.drawingSheetSetup.field.even"))}
        <div className="ml-6 flex items-center gap-2">
          <span aria-hidden="true">±</span>
          <input
            type="text"
            inputMode="decimal"
            value={even}
            aria-label={t("main.drawingSheetSetup.field.even")}
            aria-invalid={evenBad}
            data-testid="sheet-tolerance-even"
            onFocus={() => setKind("value")}
            onChange={(e) => setEven(e.currentTarget.value)}
            onKeyDown={enter}
            className={cx(fieldClass(evenBad), "w-24")}
          />
          <span className="text-muted">{lengthUnitInfo(lengthUnitOf(format.settings)).label}</span>
        </div>
        {radio("iso", t("main.drawingSheetSetup.field.iso"))}
        <div className="ml-6 flex gap-1" role="group" aria-label={t("main.drawingSheetSetup.field.iso")}>
          {GRADES.map(([value, word]) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === "iso" && grade === value}
              data-testid={`sheet-tolerance-grade-${value}`}
              onClick={() => {
                setKind("iso");
                setGrade(value);
                commit("iso", value);
              }}
              className={cx("flex flex-1 cursor-pointer flex-col items-center rounded-ctl border py-1 leading-tight", kind === "iso" && grade === value ? "border-primary bg-primary-soft" : "border-line-strong hover:bg-surface-2")}
            >
              <b className="font-semibold">{value}</b>
              <span className="text-[11px] text-muted">{t(`main.drawingSheetSetup.field.${word}`)}</span>
            </button>
          ))}
        </div>
      </div>
      <p role="status" className={cx("m-0 min-h-4 text-[12px]", textBad || evenBad || failure ? "text-destructive" : fitted ? "text-fg" : "text-muted")}>
        {textBad ? t("main.drawingSheetSetup.field.text", { most: MAX_DRAWING_TEXT_CHARS }) : evenBad ? t("main.drawingSheetSetup.field.evenRange") : (failure ?? fitted ?? t("main.drawingSheetSetup.field.hint"))}
      </p>
    </Popover>
  );
}
