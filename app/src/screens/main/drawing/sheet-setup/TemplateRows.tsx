// At the foot of the paper window: keep the shown sheet as the template for new drawings, and forget the kept one, with what it holds. Both are program settings, not
// part of the drawing, so there is nothing to undo.
import { useReducer, useRef, useState } from "react";
import type { Drawing, DrawingSheet } from "../../../../document/types.ts";
import { formatTemplate, templateOfSheet } from "../../../../drawing/template.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { usesDecimalComma } from "../../../../i18n/registry.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import { forgetTemplate, keepTemplate, readTemplate } from "../output/drawing-prefs.ts";
import { templateWords } from "./template-words.ts";

const row = "flex w-full cursor-pointer items-center gap-2 rounded-ctl px-2 py-1 text-left font-medium hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent";

export function TemplateRows({ drawing, sheet }: { drawing: Drawing; sheet: DrawingSheet }) {
  const { t, language } = useI18n();
  const w = "main.drawingSheetSetup.template";
  const [, again] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState(false);
  const keepButton = useRef<HTMLButtonElement>(null);
  const stored = readTemplate();
  const now = sheet.list ? null : templateOfSheet(sheet, drawing.way);
  // The kept one is this sheet as it is: said by a check mark, since keeping it again changes nothing.
  const same = stored.state === "kept" && now !== null && formatTemplate(stored.template) === formatTemplate(now);

  return (
    <div className="-mx-1 flex flex-col gap-0.5">
      <button
        ref={keepButton}
        type="button"
        data-testid="sheet-template-keep"
        disabled={sheet.list === true}
        className={row}
        {...applyingField(false)}
        onClick={() => {
          setFailed(!keepTemplate(sheet, drawing.way));
          again();
        }}
      >
        <span className="min-w-0 flex-1">
          {t(`${w}.keep`)}
          {sheet.list ? <span className="block text-[12px] font-normal text-muted">{t(`${w}.listSheet`)}</span> : null}
        </span>
        <Glyph name="check" className={cx("flex-none text-primary", !same && "invisible")} />
      </button>
      {stored.state === "none" ? (
        // Room for the row below, with the words it will have once this sheet is kept: the window stays where it stands.
        now ? (
          <div aria-hidden="true" className={cx(row, "invisible")}>
            <span className="min-w-0 flex-1">
              {t(`${w}.forget`)}
              <span className="block text-[12px] leading-4 font-normal">{t(`${w}.kept`, { what: templateWords(t, usesDecimalComma(language), now) })}</span>
            </span>
          </div>
        ) : null
      ) : (
        <button
          type="button"
          data-testid="sheet-template-forget"
          className={row}
          {...applyingField(false)}
          onClick={() => {
            keepButton.current?.focus();
            forgetTemplate();
            setFailed(false);
            again();
          }}
        >
          <span className="min-w-0 flex-1">
            {t(`${w}.forget`)}
            <span data-testid="sheet-template-holds" className={cx("block text-[12px] leading-4 font-normal", stored.state === "damaged" ? "text-destructive" : "text-muted")}>
              {stored.state === "kept" ? t(`${w}.kept`, { what: templateWords(t, usesDecimalComma(language), stored.template) }) : t(`${w}.damagedShort`)}
            </span>
          </span>
        </button>
      )}
      {failed ? (
        <p role="alert" className="m-0 px-2 text-[12px] text-destructive">
          {t(`${w}.tooMuch`)}
        </p>
      ) : null}
    </div>
  );
}
