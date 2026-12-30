// The finished sketches of the sheet, to be chosen with one click and opened with two, and the small bar of the chosen one. The sheet itself draws them; only one of
// construction lines or single points is drawn here, pale, because it is no part of what is printed.
import { useMemo, type KeyboardEvent } from "react";
import type { DrawingSheet } from "../../../../document/types.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import type { ByHand } from "../by-hand/use-by-hand.ts";
import { viewOnPaper } from "../edit/sheet-geometry.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import { barButton, barLink, barSeparator, FloatBar } from "../small/FloatBar.tsx";
import { finishedSketches, type FinishedSketch } from "./finished.ts";

/** How near a click has to be to a line, in pixels across. */
const HIT = 10;
const ACCENT = SHEET_COLOURS.chosen;

/** Small crosses for the single points of a pale sketch. */
const crosses = (x: FinishedSketch, k: number): string => x.points.map((p) => `M${p.x - 4 / k} ${p.y}h${8 / k}M${p.x} ${p.y - 4 / k}v${8 / k}`).join("");

export function SketchThings({ byHand, scene, sheet, input, k, off }: { byHand: ByHand; scene: SheetScene; sheet: DrawingSheet; input: SheetInput; k: number; off: boolean }) {
  const t = useT();
  const things = useMemo(() => finishedSketches(sheet, scene, input, (view) => viewOnPaper(scene, input, view)), [sheet, scene, input]);
  const chosen = byHand.choice?.kind === "sketch" ? things.find((x) => x.id === byHand.choice!.id) : undefined;
  if (things.length === 0) return null;

  const name = (x: FinishedSketch) => t("main.drawingSheetSketch.name", { number: x.number });
  const set = (x: FinishedSketch, change: { wide?: boolean; dashed?: boolean; showDimensions?: boolean }) => void byHand.run("drawing.sketch.set", { sketch: x.id, ...change });
  const onKeyDown = (x: FinishedSketch) => (event: KeyboardEvent<SVGElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || (event.key !== "Enter" && event.key !== " ")) return;
    if (chosen?.id === x.id) byHand.editSketch(x.id);
    else byHand.choose({ kind: "sketch", id: x.id });
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <svg data-testid="sheet-sketches" width={scene.width * k} height={scene.height * k} viewBox={`0 0 ${scene.width} ${scene.height}`} className="absolute top-0 left-0 overflow-visible select-none" style={{ pointerEvents: "none" }}>
        {things.map((x) => {
          const d = x.shown === "away" ? `M${x.box.x} ${x.box.y}h${x.box.width}v${x.box.height}h${-x.box.width}Z` : x.d + crosses(x, k);
          const picked = chosen?.id === x.id;
          return (
            <g key={x.id}>
              {x.shown === "drawn" ? null : (
                <path d={d} data-testid="sheet-sketch-pale" fill="none" stroke={picked ? ACCENT : x.lost ? SHEET_COLOURS.lost : SHEET_COLOURS.remark} strokeWidth={1} strokeDasharray="5 3" opacity={picked || x.lost ? 1 : 0.55} className="[vector-effect:non-scaling-stroke]" />
              )}
              <path
                d={d}
                tabIndex={off ? -1 : 0}
                role="button"
                aria-label={t("main.drawingSheetSketch.thing", { name: name(x) })}
                aria-pressed={picked}
                data-testid="sheet-sketch-thing"
                data-id={x.id}
                data-shown={x.shown}
                strokeWidth={HIT / k}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="cursor-pointer fill-none stroke-transparent outline-none hover:stroke-[rgb(31_117_174/0.25)] focus-visible:stroke-[rgb(31_117_174/0.45)]"
                style={{ pointerEvents: off ? "none" : x.shown === "away" ? "all" : "stroke" }}
                onPointerDown={(e) => e.button === 0 && e.stopPropagation()}
                onClick={() => byHand.choose({ kind: "sketch", id: x.id })}
                onDoubleClick={() => byHand.editSketch(x.id)}
                onKeyDown={onKeyDown(x)}
              />
            </g>
          );
        })}
      </svg>
      {chosen && !off ? (
        // The bar lies in the table, which would pan or zoom with its presses and keys. The shortcuts of the window, such as undo, still go through.
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
          }}
        >
          <FloatBar key={chosen.id} box={chosen.box} place={{ x: 0, y: 0, k }} size={{ width: scene.width * k, height: scene.height * k }} label={name(chosen)} testId="sheet-sketch-bar">
            <b className="font-semibold">{name(chosen)}</b>
            <button type="button" data-testid="sheet-sketch-edit" onClick={() => byHand.editSketch(chosen.id)} className={barLink}>
              {t("main.drawingSheetSketch.bar.edit")}
            </button>
            {chosen.shown === "pale" ? (
              // Lines and dimensions of it are never printed, so there is nothing to set.
              <span className="text-muted" data-testid="sheet-sketch-helpers">{t("main.drawingSheetSketch.helpersOnly")}</span>
            ) : (
              <>
                <Checkbox tone="text" checked={chosen.sketch.wide === true} onChange={(wide) => set(chosen, { wide })} label={t("main.drawingSheetSketch.bar.wide")} data-testid="sheet-sketch-wide" />
                <Checkbox tone="text" checked={chosen.sketch.dashed === true} onChange={(dashed) => set(chosen, { dashed })} label={t("main.drawingSheetSketch.bar.dashed")} data-testid="sheet-sketch-dashed" />
                <Checkbox tone="text" checked={chosen.sketch.showDimensions === true} onChange={(showDimensions) => set(chosen, { showDimensions })} label={t("main.drawingSheetSketch.bar.showDimensions")} data-testid="sheet-sketch-dimensions" />
                {chosen.undrawn > 0 ? <span className="text-muted" data-testid="sheet-sketch-undrawn">{t("main.drawingSheetSketch.undrawn", { count: chosen.undrawn })}</span> : null}
              </>
            )}
            {barSeparator}
            <button type="button" aria-label={t("main.drawingSheetSketch.bar.delete")} data-testid="sheet-sketch-delete" onClick={() => byHand.remove(true)} className={cx(barButton, "text-destructive hover:bg-surface-2")}>
              <Glyph name="trash" />
            </button>
          </FloatBar>
        </div>
      ) : null}
    </>
  );
}
