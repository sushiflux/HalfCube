// The card at a chosen dimension: what it is, its tolerance or fit, and behind the dots the rest it can say. It floats over the table beside the dimension and stays
// where it came, so nothing moves while a value is typed.
import { useCallback, useRef, useState } from "react";
import { commandErrorWords } from "../../../../commands/common.ts";
import type { CommandResult } from "../../../../commands/registry.ts";
import type { DrawingDimension } from "../../../../document/types.ts";
import { dimensionWords } from "../../../../drawing/tolerance.ts";
import type { SceneBox, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { hiddenReason, lostWords } from "../edit/lost-words.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import { CardPopup } from "./CardPopup.tsx";
import { CardTextField } from "./CardTextField.tsx";
import { ToleranceFields } from "./ToleranceFields.tsx";
import { measureFor, placeCard } from "./tolerance-model.ts";

const WIDTH = 420;
/** Room kept under the upper edge when the card is placed: what it grows to with a fit, so it does not reach over its dimension then. */
const ROOM = 240;
const link = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";
const iconButton = "inline-grid size-8 flex-none cursor-pointer place-items-center rounded-ctl text-[17px]";


/** Runs a command on the drawing that is shown; the drawing is added to the parameters. */
export type RunCommand = (command: string, params: Record<string, unknown>) => Promise<CommandResult>;

export interface DimensionCardProps {
  t: Translate;
  edit: Pick<DrawingEdit, "select" | "alikeCount" | "remove" | "reattach" | "confirmDimension">;
  input: SheetInput;
  scene: SheetScene;
  dimension: DrawingDimension;
  /** What the dimension covers on the sheet, in mm. */
  box: SceneBox;
  place: SheetPlacement;
  size: Size;
  run: RunCommand;
  /** The dimension as the card would have it, to be shown on the sheet before it is stored; null: nothing to show. */
  onPreview: (dimension: DrawingDimension | null) => void;
  /** Starts copying the tolerance of this dimension to others. */
  onCopy: (dimension: string) => void;
}

export function DimensionCard(props: DimensionCardProps) {
  // What is typed belongs to one dimension.
  return <Card key={props.dimension.id} {...props} />;
}

function Card({ t, edit, input, scene, dimension, box, place, size, run, onPreview, onCopy }: DimensionCardProps) {
  const more = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [height, setHeight] = useState(0);
  const [spot, setSpot] = useState<{ view: string; left: number; top: number } | null>(null);
  const measured = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const measure = () => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Placed when it comes and again when the sheet is moved or zoomed, never for what is typed: the text of the dimension may grow, the card stays.
  const width = Math.min(WIDTH, size.width - 16);
  const view = `${place.k} ${place.x} ${place.y} ${size.width} ${size.height}`;
  if (height > 0 && spot?.view !== view) setSpot({ view, ...placeCard(box, place, size, { width, height: Math.max(height, scene.dimensions.get(dimension.id)?.state === "lost" ? 0 : ROOM) }) });

  const found = scene.dimensions.get(dimension.id);
  const state = found?.state;
  const value = found?.value ?? dimension.was;
  const measure = measureFor(dimension, value, input.format);
  const send = async (command: string, params: Record<string, unknown>) => {
    const answer = await run(command, { dimension: dimension.id, ...params });
    setRefused(answer.ok ? null : (commandErrorWords(t, answer.error) ?? t("main.drawingWorkspace.tree.failed")));
    return answer.ok;
  };
  const set = (params: Record<string, unknown>) => void send("drawing.dimension.set", params);
  // Ordinate dimensions come as a set from one origin and can go as one.
  const deleteSet = dimension.ordinate ? (
    <button
      type="button"
      data-testid="sheet-bar-delete-set"
      className="cursor-pointer self-start rounded-sm px-1 text-left font-semibold text-destructive hover:underline"
      onClick={() => {
        void send("drawing.dimension.delete", { set: true }).then((ok) => {
          if (!ok) return;
          edit.select(null);
          // The card is gone: the sheet takes the keys, so that undo goes on from here.
          document.querySelector<HTMLElement>('[data-testid="drawing-table"]')?.focus({ preventScroll: true });
        });
      }}
    >
      {t("main.drawingSheetSetup.ordinate.deleteSet")}
    </button>
  ) : null;

  // The number alone: the tolerance stands in the fields and on the sheet.
  const { tolerance: _tolerance, exact: _exact, bracket: _bracket, before: _before, after: _after, ...bare } = dimension;
  const named = dimension.kind === "chamfer" ? (found?.text ?? "") : dimensionWords(bare, value, input.format).text;
  const lost = state === "lost";
  const changed = state === "changed";
  const lostWhy = scene.warnings.flatMap((w) => (w.kind === "dimensionLost" && w.dimension === dimension.id && w.reason ? [w.reason] : []))[0];
  const lostSaid = lostWords(lost ? hiddenReason(input, scene, dimension) : null, lostWhy);
  const holeHints = [...new Set(scene.warnings.flatMap((w) => (w.kind === "holeOpen" && w.dimension === dimension.id ? [w.hint] : [])))];
  const after = <CardTextField framed={changed} t={t} label={t("main.drawingEdit.bar.after")} value={dimension.after ?? ""} testId="sheet-bar-after" onCommit={(text) => set({ after: text })} />;

  return (
    <div
      ref={measured}
      role="toolbar"
      aria-label={t("main.drawingEdit.bar.label")}
      data-testid="sheet-bar"
      className="absolute z-10 flex flex-col gap-1.5 rounded-card border border-line-strong bg-surface px-3 pt-1 pb-2 text-[13px] text-fg shadow-dialog"
      style={{ left: spot?.left ?? 0, top: spot ? Math.max(8, Math.min(spot.top, size.height - height - 8)) : 0, width, visibility: spot ? undefined : "hidden" }}
    >
      <div className="flex min-h-9 items-center gap-2.5">
        <b className="min-w-0 flex-1 text-[13.5px] font-semibold break-words" data-testid="sheet-bar-name">
          {t("main.drawingEdit.name.dimension", { value: named })}
        </b>
        {lost || changed ? null : <span className="w-[120px] flex-none">{after}</span>}
        <span className="flex flex-none items-center gap-1">
          {lost ? null : (
            <Tip label={t("main.drawingEdit.bar.more")} align="end" className="[--hc-tip-max:200px]">
              <button ref={more} type="button" aria-haspopup="dialog" aria-label={t("main.drawingEdit.bar.more")} aria-expanded={open} data-testid="sheet-bar-more" onClick={() => setOpen(!open)} className={cx(iconButton, open ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-2 hover:text-fg")}>
                <Glyph name="moreDots" />
              </button>
            </Tip>
          )}
          <Tip label={t("main.drawingEdit.bar.delete")} align="end" className="[--hc-tip-max:200px]">
            <button type="button" aria-label={t("main.drawingEdit.bar.delete")} data-testid="sheet-bar-delete" onClick={() => edit.remove()} className={cx(iconButton, "text-destructive hover:bg-destructive/10")}>
              <Glyph name="trash" />
            </button>
          </Tip>
        </span>
      </div>

      {lost ? (
        <div className="flex flex-col items-start gap-1 pb-1">
          {lostSaid.head ? <span className="text-destructive">{t(lostSaid.head)}</span> : null}
          {lostSaid.why ? <span className="text-muted">{t(lostSaid.why)}</span> : null}
          <button type="button" data-testid="sheet-bar-reattach" className={cx(link, "-ml-1")} onClick={() => edit.reattach(dimension.id)}>
            {t("main.drawingEdit.bar.reattach")}
          </button>
          {lostWhy === "notAlike" ? (
            <button type="button" data-testid="sheet-bar-single" className={cx(link, "-ml-1")} onClick={() => set({ alike: false })}>
              {t("main.drawingTolerance.more.single")}
            </button>
          ) : null}
          {deleteSet ? <div className="-ml-1 flex">{deleteSet}</div> : null}
        </div>
      ) : (
        <>
          {changed ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted">{t("main.drawingEdit.bar.was", { value: found?.was ?? "–" })}</span>
              <button type="button" data-testid="sheet-bar-confirm" className={link} onClick={() => edit.confirmDimension(dimension.id)}>
                {t("main.drawingEdit.bar.confirm")}
              </button>
            </div>
          ) : null}
          <ToleranceFields
            t={t}
            dimension={dimension}
            value={value}
            measure={measure}
            input={input}
            read={state === "ok" || state === "changed"}
            send={send}
            refused={refused}
            clearRefused={() => setRefused(null)}
            onPreview={onPreview}
            onClose={() => edit.select(null)}
          />
          {holeHints.map((h) => (
            <p key={h} role="status" data-testid="tol-hole" className="m-0 flex items-start gap-2 text-[12.5px] leading-[18px]">
              <Glyph name="warning" size={17} className="flex-none text-warning" />
              <span>{t(`main.drawingTolerance.hole.${h}`)}</span>
            </p>
          ))}
        </>
      )}

      {open && !lost ? (
        <CardPopup
          anchor={more}
          width={290}
          label={t("main.drawingEdit.bar.more")}
          testId="sheet-bar-texts"
          onClose={(focusBack) => {
            if (focusBack) more.current?.focus();
            setOpen(false);
          }}
        >
          <div className="flex flex-col gap-2.5 p-3">
            <label className="flex flex-col gap-1 text-[12px] text-muted">
              {t("main.drawingEdit.bar.before")}
              <CardTextField framed t={t} label={t("main.drawingEdit.bar.before")} value={dimension.before ?? ""} testId="sheet-bar-before" onCommit={(before) => set({ before })} />
            </label>
            {changed ? (
              <label className="flex flex-col gap-1 text-[12px] text-muted">
                {t("main.drawingEdit.bar.after")}
                {after}
              </label>
            ) : null}
            <div className="flex flex-col gap-1">
              <span className="text-[12px] text-muted">{t("main.drawingTolerance.more.decimals")}</span>
              <Segmented
                size="sm"
                dense
                orientation="horizontal"
                className="self-start"
                label={t("main.drawingTolerance.more.decimals")}
                value={dimension.decimals === undefined ? "auto" : String(dimension.decimals)}
                onChange={(next) => set({ decimals: next === "auto" ? null : Number(next) })}
                options={["auto", "0", "1", "2", "3", "4", "5", "6"].map((v) => ({ value: v, label: v === "auto" ? t("main.drawingTolerance.more.auto") : v, testId: `tol-decimals-${v}` }))}
              />
            </div>
            <Checkbox tone="text" data-testid="sheet-bar-bracket" checked={dimension.bracket === true} onChange={(bracket) => set({ bracket })} label={t("main.drawingEdit.bar.bracket")} />
            <Checkbox tone="text" data-testid="sheet-bar-exact" checked={dimension.exact === true} onChange={(exact) => set({ exact })} label={t("main.drawingTolerance.more.exact")} />
            {dimension.kind === "diameter" ? (
              <Checkbox tone="text" data-testid="sheet-bar-full" checked={dimension.full === true} onChange={(full) => set({ full })} label={t("main.drawingTolerance.more.full")} />
            ) : null}
            {dimension.kind === "chamfer" && (dimension.more || edit.alikeCount(dimension) > 0) ? (
              <Checkbox tone="text" data-testid="sheet-bar-alike" checked={dimension.more !== undefined} onChange={(alike) => set({ alike })} label={t("main.drawingTolerance.more.alike")} />
            ) : null}
            <button
              type="button"
              data-testid="sheet-bar-copy"
              disabled={!dimension.tolerance}
              onClick={() => {
                setOpen(false);
                onCopy(dimension.id);
              }}
              className={cx(link, "-ml-1 self-start text-left disabled:cursor-default disabled:font-normal disabled:text-muted disabled:no-underline")}
            >
              {t("main.drawingTolerance.more.copy")}
            </button>
            {dimension.tolerance ? null : <span className="-mt-2 text-[12px] text-muted">{t("main.drawing.refused.noTolerance")}</span>}
            {deleteSet ? <div className="-mx-1 flex border-t border-line pt-2.5">{deleteSet}</div> : null}
            {refused ? (
              <span role="alert" className="text-[12px] text-error">
                {refused}
              </span>
            ) : null}
          </div>
        </CardPopup>
      ) : null}
    </div>
  );
}
