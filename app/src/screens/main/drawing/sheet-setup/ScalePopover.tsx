// The scale of all views: the usual ones in two columns and an own one typed as 1 : 2,5.
import { useState } from "react";
import type { DrawingScale } from "../../../../document/types.ts";
import { scaleText } from "../../../../drawing/scale-text.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { usesDecimalComma } from "../../../../i18n/registry.ts";
import { Button } from "../../../../ui/Button.tsx";
import { cx } from "../../../../ui/cx.ts";
import { offeredScales, readOwnScale } from "./choices.ts";
import { fieldClass, headingClass, Popover, separatorClass } from "./Popover.tsx";
import type { SheetRun } from "./sheet-run.ts";

export interface ScalePopoverProps {
  anchor: HTMLElement;
  /** The scale the sheet is drawn at. */
  shown: DrawingScale | undefined;
  /** The largest usual scale that holds everything; null: none does, or it cannot be said yet. Choosing it leaves the choice to the program again. */
  largest: DrawingScale | null;
  /** The paper as it is named, for "does not fit on". */
  paper: string;
  run: SheetRun;
  onClose: (focusBack: boolean) => void;
}

export function ScalePopover({ anchor, shown, largest, paper, run, onClose }: ScalePopoverProps) {
  const { t, language } = useI18n();
  const comma = usesDecimalComma(language);
  const [start] = useState(() => (shown ? scaleText(shown, comma).split(":") : ["1", "1"]));
  const [paperSide, setPaperSide] = useState(start[0]!);
  const [modelSide, setModelSide] = useState(start[1]!);
  const [typed, setTyped] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const read = readOwnScale(paperSide, modelSide);
  // A field being emptied to type anew stays calm.
  const problem = !typed || "scale" in read || paperSide.trim() === "" || (modelSide.trim() === "" && !paperSide.includes(":")) ? null : t(`main.drawingSheetSetup.scale.${read.problem}`);

  const set = async (scale: DrawingScale | null) => {
    const why = await run("drawing.setScale", { scale });
    setFailure(why);
    if (!why) onClose(true);
  };
  const apply = () => {
    if (typed && "scale" in read) void set(read.scale);
  };

  const offered = offeredScales(shown, largest);
  const half = Math.ceil(offered.length / 2);
  const factor = (s: DrawingScale) => s.paper / s.model;
  const is = (a: DrawingScale | null | undefined, b: DrawingScale) => a?.paper === b.paper && a.model === b.model;

  const number = /^\s*\d+([.,]\d+)?\s*$/;
  const field = (value: string, set_: (v: string) => void, name: "paperSide" | "modelSide") => {
    // The one that is not a number is marked; a ratio that cannot be stored marks both.
    const bad = problem !== null && (("problem" in read && read.problem === "range") || !number.test(value));
    return (
    <input
      type="text"
      inputMode="decimal"
      value={value}
      aria-label={t(`main.drawingSheetSetup.scale.${name}`)}
      aria-invalid={bad}
      aria-describedby="sheet-scale-problem"
      data-testid={`sheet-scale-${name}`}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        set_(e.currentTarget.value);
        setTyped(true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") apply();
      }}
      className={cx(fieldClass(bad), "w-full text-center")}
    />
    );
  };

  return (
    <Popover anchor={() => anchor.getBoundingClientRect()} button={anchor} label={t("main.drawingSheetSetup.scale.title")} width={272} testId="drawing-scale-menu" onClose={onClose}>
      <div className="grid grid-flow-col grid-cols-2 gap-x-2 gap-y-0.5" style={{ gridTemplateRows: `repeat(${half}, auto)` }}>
        {offered.map((scale) => {
          const checked = is(shown, scale);
          const tooLarge = largest !== null && factor(scale) > factor(largest);
          return (
            <button
              key={`${scale.paper}:${scale.model}`}
              type="button"
              aria-pressed={checked}
              disabled={tooLarge && !checked}
              title={tooLarge ? t("main.drawingWorkspace.scale.noFit", { paper }) : undefined}
              data-testid={`drawing-scale-${scale.paper}-${scale.model}`}
              onClick={() => void set(is(largest, scale) ? null : scale)}
              className={cx(
                "flex min-h-9 cursor-pointer flex-col items-start justify-center rounded-ctl border-l-2 px-2 py-0.5 text-left leading-tight tabular-nums disabled:cursor-not-allowed disabled:opacity-45",
                checked ? "border-primary bg-primary-soft" : "border-transparent hover:bg-surface-2",
              )}
            >
              <b className="font-semibold">{scaleText(scale, comma)}</b>
              {is(largest, scale) ? <span className="text-[11.5px] text-muted">{t("main.drawingWorkspace.scale.largest")}</span> : null}
            </button>
          );
        })}
      </div>
      <div className={separatorClass} />
      <div className="flex flex-col gap-1.5">
        <h3 className={headingClass}>{t("main.drawingSheetSetup.scale.own")}</h3>
        <div className="flex items-center gap-2">
          {field(paperSide, setPaperSide, "paperSide")}
          <span aria-hidden="true">:</span>
          {field(modelSide, setModelSide, "modelSide")}
          <Button size="sm" disabled={!typed || !("scale" in read)} onClick={apply} data-testid="sheet-scale-apply">
            {t("main.drawingSheetSetup.scale.apply")}
          </Button>
        </div>
        <p id="sheet-scale-problem" role="status" className="m-0 min-h-8 text-[12px] leading-4 text-destructive">
          {problem ?? failure}
        </p>
      </div>
    </Popover>
  );
}
