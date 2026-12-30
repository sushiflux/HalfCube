// The small bar above the chosen thing on the sheet: what it is and what can be done with it. It floats over the table and moves with the chosen thing only, so
// nothing else moves when it appears.
import type { ReactNode } from "react";
import type { DrawingDimension, DrawingSheet } from "../../../../document/types.ts";
import { isLinearPlace } from "../../../../drawing/dimension.ts";
import type { SceneBox, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { BAR_NAME, FacePart, MarkPart, ViewPart, barBelow } from "../section/SectionBar.tsx";
import { BrokenOutPart } from "../views/ViewBarParts.tsx";
import { viewTitle } from "../drawing-words.ts";
import { DimensionCard } from "../tolerance/DimensionCard.tsx";
import { ToleranceCopyBar } from "../tolerance/ToleranceCopyBar.tsx";
import { useToleranceCopy } from "../tolerance/use-tolerance-copy.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import { placeBar, type BarSide } from "./bar-place.ts";
import { useBarSpot } from "./use-bar-spot.ts";
import type { DrawingEdit, EditSelection } from "./use-drawing-edit.ts";

/** The height with one line; long words and a narrow table give it more lines. */
const HEIGHT = 38;
/** The bar keeps this distance from the edges of the table. */
const MARGIN = 8;
const ABOVE: readonly BarSide[] = ["above", "below", "right", "left"];
const BELOW: readonly BarSide[] = ["below", "above", "right", "left"];

const link = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";
const iconButton = "inline-grid size-8 flex-none cursor-pointer place-items-center rounded-ctl text-[17px]";
const separator = <span aria-hidden="true" className="h-5 w-px flex-none bg-line" />;

const union = (boxes: readonly SceneBox[]): SceneBox | null => {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
};

/** The points of everything one dimension draws: its lines, its extension lines and its arrows. */
function drawnBy(scene: SheetScene, dimension: string): SceneBox[] {
  return scene.marks.flatMap((m) =>
    m.kind === "stroke" && m.owner.kind === "dimension" && m.owner.id === dimension
      ? m.curves.flatMap((c) => (c.kind === "line" || c.kind === "arc" ? [c.start, c.end] : [])).map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 }))
      : [],
  );
}

/** The height of the name of a view, wherever the sheet wrote it (above its numbers, when there are any). */
function nameOf(scene: SheetScene, view: string): SceneBox[] {
  return scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "view" && m.owner.id === view && !m.owner.sign ? [{ x: m.at.x, y: m.at.y - m.height, width: 0, height: m.height }] : []));
}

/** What the chosen thing covers on the sheet, in mm, with the whole view it belongs to; `under`: the bar belongs below it. */
function boxOf(selection: EditSelection, scene: SheetScene, sheet: DrawingSheet): (SceneBox & { under?: boolean }) | null {
  const numbersOf = (view: string, side?: "below") =>
    sheet.dimensions.flatMap((d) => {
      const box = d.view === view && (side === undefined || (isLinearPlace(d.place) && d.place.side === side)) ? scene.dimensions.get(d.id)?.box : undefined;
      return box ? [box] : [];
    });
  /** A view with its name, its numbers and the numbers of parts beside it: what is changed in it stays in sight. */
  const wholeView = (id: string | undefined): SceneBox[] => {
    const view = id === undefined ? undefined : scene.views.get(id);
    if (!view) return [];
    const numbers = (sheet.balloons ?? []).flatMap((b) => {
      const circle = b.view === id ? scene.balloons?.get(b.id) : undefined;
      return circle ? [{ x: circle.centre.x - circle.radius, y: circle.centre.y - circle.radius, width: 2 * circle.radius, height: 2 * circle.radius }] : [];
    });
    return [view, ...nameOf(scene, id!), ...numbersOf(id!), ...numbers];
  };
  if (selection.kind === "view") {
    const box = union(wholeView(selection.id));
    return box && (barBelow(sheet.views.find((v) => v.id === selection.id)) ? { ...box, under: true } : box);
  }
  if (selection.kind === "cutLine" || selection.kind === "detailCircle") {
    const cut = scene.cuts?.get(selection.id), from = sheet.views.find((v) => v.id === selection.id)?.from;
    const box = cut ? union([cut.box, ...wholeView(from)]) : null;
    return box && (selection.kind === "cutLine" ? { ...box, under: true } : box);
  }
  if (selection.kind === "brokenOut") {
    const box = scene.brokenOuts?.get(selection.view)?.[selection.index] ? union(wholeView(selection.view)) : null;
    return box && { ...box, under: true };
  }
  if (selection.kind === "hatch") return union(wholeView(selection.view));
  if (selection.kind === "dimension") {
    const dimension = sheet.dimensions.find((d) => d.id === selection.id);
    const number = scene.dimensions.get(selection.id)?.box;
    const box = number ? union([number, ...drawnBy(scene, selection.id)])! : null;
    const view = scene.views.get(dimension?.view ?? "");
    // Below a view the dimensions stand row under row: the bar goes under the lowest of them.
    if (box && dimension && isLinearPlace(dimension.place) && dimension.place.side === "below") {
      const all = union([box, ...numbersOf(dimension.view, "below")])!;
      return { x: box.x, width: box.width, y: box.y, height: all.y + all.height - box.y, under: true };
    }
    return box ?? view ?? null;
  }
  return union(wholeView(selection.view));
}

export interface SheetEditBarProps {
  t: Translate;
  edit: DrawingEdit;
  sheet: DrawingSheet;
  input: SheetInput;
  place: SheetPlacement;
  size: Size;
  /** The dimension as a field of its card would make it, to be seen on the sheet; null: as it is. */
  onPreview: (dimension: DrawingDimension | null) => void;
}

export function SheetEditBar({ t, edit, sheet, input, place, size, onPreview }: SheetEditBarProps) {
  const { ref, bar, spot, events } = useBarSpot(HEIGHT);
  const selection = edit.selection;
  const scene = edit.scene;
  const copy = useToleranceCopy(t, edit, edit.runCommand);
  if (copy.from && scene && !edit.tool) return <ToleranceCopyBar t={t} copy={copy} source={scene.dimensions.get(copy.from)?.text ?? ""} />;
  if (!selection || !scene || edit.dragging || edit.tool) return null;
  const box = boxOf(selection, scene, sheet);
  if (!box) return null;
  // A dimension has a card of its own, with its tolerance.
  if (selection.kind === "dimension") {
    const dimension = sheet.dimensions.find((d) => d.id === selection.id);
    if (!dimension) return null;
    return <DimensionCard t={t} edit={edit} input={input} scene={scene} dimension={dimension} box={box} place={place} size={size} run={edit.runCommand} onPreview={onPreview} onCopy={copy.start} />;
  }

  // The other views with their names, where there is a choice.
  const others = [...scene.views].flatMap(([id, view]) => (id === ("view" in selection ? selection.view : selection.id) ? [] : [union([view, ...nameOf(scene, id)])!]));
  const { left, top } = spot(placeBar(box, place, size, bar, box.under ? BELOW : ABOVE, others), JSON.stringify(selection), place, size);

  let content: ReactNode;
  let remove: string | null = t("main.drawingEdit.bar.delete");
  if (selection.kind === "view") {
    const view = sheet.views.find((v) => v.id === selection.id);
    if (!view) return null;
    content = (
      <>
        <b className={BAR_NAME} data-testid="sheet-bar-name">{viewTitle(t, view, scene)}</b>
        {barBelow(view) ? null : (
          <>
            {view.kind === "pictorial" ? <Checkbox tone="text" data-testid="sheet-bar-shaded" checked={view.shaded === true} onChange={(on) => edit.viewSwitch(view.id, { shaded: on })} label={t("main.drawingEdit.bar.shaded")} /> : null}
            <Checkbox tone="text" data-testid="sheet-bar-hidden" checked={view.hidden === true} onChange={(on) => edit.viewSwitch(view.id, { hidden: on })} label={t("main.drawingEdit.bar.hidden")} />
            <Checkbox tone="text" data-testid="sheet-bar-smooth" checked={view.smooth === true} onChange={(on) => edit.viewSwitch(view.id, { smooth: on })} label={t("main.drawingEdit.bar.smooth")} />
          </>
        )}
        <ViewPart key={view.id} t={t} edit={edit} view={view} scene={scene} input={input} />
      </>
    );
  } else if (selection.kind === "cutLine" || selection.kind === "detailCircle") {
    const view = sheet.views.find((v) => v.id === selection.id);
    if (!view) return null;
    content = <MarkPart key={view.id} t={t} edit={edit} view={view} scene={scene} />;
  } else if (selection.kind === "brokenOut") {
    const view = sheet.views.find((v) => v.id === selection.view);
    if (!view) return null;
    content = <BrokenOutPart key={`${view.id} ${selection.index}`} t={t} edit={edit} view={view} index={selection.index} input={input} />;
  } else if (selection.kind === "hatch") {
    content = <FacePart key={`${selection.view} ${selection.entry}`} t={t} edit={edit} entry={selection.entry} input={input} sheet={sheet} />;
    remove = null;
  } else {
    content = (
      <>
        <b className={BAR_NAME}>{t(selection.kind === "sight" ? "main.drawing.sheet.sightEdge" : "main.drawing.sheet.grain")}</b>
        {selection.kind === "grain" ? (
          <button type="button" data-testid="sheet-bar-turn" className={link} onClick={() => edit.rotateGrain(selection.view)}>
            {t("main.drawingEdit.bar.turn")}
          </button>
        ) : null}
      </>
    );
    remove = t("main.drawingEdit.bar.remove");
  }

  return (
    <div
      ref={ref}
      {...events}
      role="toolbar"
      aria-label={t("main.drawingEdit.bar.label")}
      data-testid="sheet-bar"
      className="absolute z-10 flex w-max flex-wrap content-center items-center gap-x-2.5 rounded-card border border-line-strong bg-surface py-px pr-1 pl-3 text-[13px] whitespace-nowrap text-fg shadow-dialog"
      style={{ left, top, minHeight: HEIGHT, maxWidth: size.width - 2 * MARGIN, visibility: bar.width === 0 ? "hidden" : undefined }}
    >
      {content}
      {remove === null ? null : (
        <span className="ml-auto flex flex-none items-center gap-2.5">
          {separator}
          <Tip label={remove} align="end" className="[--hc-tip-max:200px]">
            <button
              type="button"
              aria-label={remove}
              data-testid="sheet-bar-delete"
              onClick={() => {
                edit.remove();
              }}
              className={cx(iconButton, "text-destructive hover:bg-destructive/10")}
            >
              <Glyph name="trash" />
            </button>
          </Tip>
        </span>
      )}
    </div>
  );
}
