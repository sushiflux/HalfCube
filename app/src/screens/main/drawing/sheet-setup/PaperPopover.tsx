// The paper of a sheet: the usual formats in two columns, the others behind a disclosure, an own size, the orientation, the zones in the margin, the row for
// number, mass and state, and the template for new drawings.
import { useRef, useState, type KeyboardEvent } from "react";
import type { Drawing, DrawingSheet } from "../../../../document/types.ts";
import { paperFits, paperName, paperSize } from "../../../../drawing/paper.ts";
import { isStamped } from "../../../../drawing/revisions.ts";
import { MAX_DRAWING_PAPER_MM, MIN_DRAWING_PAPER_MM } from "../../../../engine/generated/protocol.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { usesDecimalComma } from "../../../../i18n/registry.ts";
import { Button } from "../../../../ui/Button.tsx";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { MORE_PAPERS, readOwnSize, USUAL_PAPERS } from "./choices.ts";
import { fieldClass, headingClass, Popover, separatorClass } from "./Popover.tsx";
import type { SheetRun } from "./sheet-run.ts";
import { TemplateRows } from "./TemplateRows.tsx";

export interface PaperPopoverProps {
  /** The toolbar button (or the menu button of its group). */
  anchor: HTMLElement;
  drawing: Drawing;
  sheet: DrawingSheet;
  run: SheetRun;
  onClose: (focusBack: boolean) => void;
}

export function PaperPopover({ anchor, drawing, sheet, run, onClose }: PaperPopoverProps) {
  const { t, language } = useI18n();
  const comma = usesDecimalComma(language);
  const now = paperSize(sheet.paper, sheet.landscape, sheet.size);
  // Formats given in inches are not whole in mm.
  const written = (mm: number) => String(Math.round(mm * 10) / 10).replace(".", comma ? "," : ".");
  const [width, setWidth] = useState(() => written(now.width));
  const [height, setHeight] = useState(() => written(now.height));
  const [typed, setTyped] = useState(false);
  const [more, setMore] = useState(() => MORE_PAPERS.flat().includes(sheet.paper));
  const [failure, setFailure] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const own = readOwnSize(width, height);
  const stamped = isStamped(sheet.title, drawing.revisions);

  const change = async (command: string, params: Record<string, unknown>, close = false) => {
    const why = await run(command, params);
    setFailure(why);
    if (!why && close) onClose(true);
  };
  const applyOwn = () => {
    if ("size" in own && typed) void change("drawing.setPaper", { paper: "custom", size: own.size }, true);
  };

  /** The arrows move between the formats, as between radio buttons. */
  const onArrows = (event: KeyboardEvent<HTMLDivElement>) => {
    const way = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!way) return;
    event.preventDefault();
    const all = [...grid.current!.querySelectorAll<HTMLButtonElement>("[role=radio]:not(:disabled)")];
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + way + all.length) % all.length]?.focus();
  };
  const shownPapers = [...USUAL_PAPERS.flat(), ...(more ? MORE_PAPERS.flat() : [])];
  const tabStop = shownPapers.includes(sheet.paper) ? sheet.paper : shownPapers[0];

  const columns = (lists: typeof USUAL_PAPERS, compact = false) => (
    <div className="grid grid-cols-2 gap-x-2">
      {lists.map((list, i) => (
        <div key={i} className="flex flex-col gap-0.5">
          {list.map((paper) => {
            const fits = paperFits(paper, sheet.landscape);
            const size = paperSize(paper, sheet.landscape);
            const checked = sheet.paper === paper;
            return (
              <button
                key={paper}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={paper === tabStop ? 0 : -1}
                disabled={!fits}
                title={fits ? undefined : t("main.drawingSheetSetup.paper.tooSmall")}
                data-testid={`drawing-paper-${paper}`}
                onClick={() => void change("drawing.setPaper", { paper }, true)}
                className={cx(
                  "flex cursor-pointer rounded-ctl border-l-2 px-2 text-left leading-tight disabled:cursor-not-allowed disabled:opacity-45",
                  // The many rarer formats take one line each, so that the window stays on the screen.
                  compact ? "items-baseline justify-between gap-1.5 py-0.5 whitespace-nowrap" : "flex-col items-start py-1",
                  checked ? "border-primary bg-primary-soft" : "border-transparent hover:bg-surface-2",
                )}
              >
                <b className="font-semibold">{paperName({ paper, landscape: sheet.landscape }, comma)}</b>
                <span className={cx("text-muted tabular-nums", compact ? "text-[10.5px]" : "text-[11.5px]")}>
                  {compact ? `${written(size.width)} × ${written(size.height)}` : t("main.drawingWorkspace.paper.size", { width: written(size.width), height: written(size.height) })}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  const wrong = (bad: boolean, value: string) => typed && bad && value.trim() !== "";
  const problem =
    !typed || "size" in own ? null
    : own.tooSmall ? t("main.drawingSheetSetup.paper.tooSmall")
    : wrong(own.width, width) || wrong(own.height, height)
      ? t("main.drawingSheetSetup.paper.range", { field: t(wrong(own.width, width) ? "main.drawingSheetSetup.paper.width" : "main.drawingSheetSetup.paper.height"), min: MIN_DRAWING_PAPER_MM, max: MAX_DRAWING_PAPER_MM })
    : null;
  const sizeField = (name: "width" | "height", value: string, set: (v: string) => void, bad: boolean) => (
    <label className="flex min-w-0 flex-1 items-center gap-1.5">
      <span className="text-muted">{t(`main.drawingSheetSetup.paper.${name}`)}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        aria-invalid={bad}
        aria-describedby="sheet-paper-problem"
        data-testid={`sheet-paper-${name}`}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          set(e.currentTarget.value);
          setTyped(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") applyOwn();
        }}
        className={cx(fieldClass(bad), "w-full")}
      />
    </label>
  );
  const invalid = !("size" in own) && typed;

  return (
    <Popover anchor={() => anchor.getBoundingClientRect()} button={anchor} label={t("main.drawingSheetSetup.paper.title")} width={320} testId="drawing-paper-menu" onClose={onClose}>
      <div ref={grid} role="radiogroup" aria-label={t("main.drawingSheetSetup.paper.title")} onKeyDown={onArrows} className="flex flex-col gap-1">
        {columns(USUAL_PAPERS)}
        <button type="button" aria-expanded={more} data-testid="sheet-paper-more" onClick={() => setMore(!more)} className="inline-flex cursor-pointer items-center gap-1 self-start rounded-sm px-2 py-0.5 text-[12px] font-semibold text-primary hover:underline">
          {t("main.drawingSheetSetup.paper.more")}
          <Glyph name={more ? "chevronUp" : "chevronDown"} />
        </button>
        {more ? columns(MORE_PAPERS, true) : null}
      </div>
      <div className={separatorClass} />
      <div className="flex flex-col gap-1.5">
        <h3 className={headingClass}>{t("main.drawingSheetSetup.paper.own")}</h3>
        <div className="flex items-center gap-2">
          {sizeField("width", width, setWidth, invalid && (!("size" in own) && (own.tooSmall || wrong(own.width, width))))}
          {sizeField("height", height, setHeight, invalid && (!("size" in own) && (own.tooSmall || wrong(own.height, height))))}
          <span className="text-muted">mm</span>
        </div>
        <div className="flex items-start gap-2">
          {/* Room for two lines, so that nothing below moves when the field speaks. */}
          <p id="sheet-paper-problem" role="status" className="m-0 min-h-8 flex-1 text-[12px] leading-4 text-destructive">
            {problem}
          </p>
          <Button size="sm" disabled={!typed || !("size" in own)} onClick={applyOwn} data-testid="sheet-paper-apply">
            {t("main.drawingSheetSetup.paper.apply")}
          </Button>
        </div>
      </div>
      {/* Kept from being squeezed: in a window that scrolls, the bar would give up its whole height. */}
      <div className="flex-none">
        <Segmented
          label={t("main.drawingSheetSetup.paper.orientation")}
          size="sm"
          value={sheet.landscape ? "across" : "upright"}
          onChange={(value) => void change("drawing.setPaper", { landscape: value === "across" })}
          options={[
            { value: "across", label: t("main.drawingWorkspace.paper.across") },
            { value: "upright", label: t("main.drawingWorkspace.paper.upright") },
          ]}
        />
      </div>
      <Checkbox tone="text" checked={sheet.zones === true} onChange={(zones) => void change("drawing.setPaper", { zones })} label={t("main.drawingSheetSetup.paper.zones")} data-testid="sheet-paper-zones" />
      <div className="flex flex-col gap-1">
        <Checkbox
          tone="text"
          checked={stamped}
          disabled={!!drawing.revisions?.length}
          onChange={(on) => void change("drawing.setTitle", on ? { number: "" } : { number: null, revision: null, mass: false })}
          label={t("main.drawingSheetSetup.paper.stamp")}
          data-testid="sheet-paper-stamp"
        />
        {drawing.revisions?.length ? <p className="m-0 pl-7 text-[12px] text-muted">{t("main.drawingSheetSetup.paper.stampTable")}</p> : null}
      </div>
      {failure ? (
        <p role="alert" className="m-0 text-[12px] text-destructive">
          {failure}
        </p>
      ) : null}
      <div className={separatorClass} />
      <TemplateRows drawing={drawing} sheet={sheet} />
    </Popover>
  );
}
