// The small bar above a chosen thing on the sheet, placed like the one of a dimension (edit/SheetEditBar.tsx): it floats over the table, so nothing moves when it
// appears.
import type { ReactNode } from "react";
import type { SceneBox } from "../../../../drawing/types.ts";
import { placeBar } from "../edit/bar-place.ts";
import { useBarSpot } from "../edit/use-bar-spot.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";

const HEIGHT = 38;

export const barLink = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";
export const barButton = "inline-grid size-8 flex-none cursor-pointer place-items-center rounded-ctl text-[17px]";
export const barSeparator = <span aria-hidden="true" className="h-5 w-px flex-none bg-line" />;

export interface FloatBarProps {
  box: SceneBox;
  place: SheetPlacement;
  size: Size;
  label: string;
  testId: string;
  /** Beside the thing when there is room, so that a row of a list covers no other row. */
  beside?: boolean;
  children: ReactNode;
}

export function FloatBar({ box, place, size, label, testId, beside = false, children }: FloatBarProps) {
  const { ref, bar, spot, events } = useBarSpot(HEIGHT);
  const { left, top } = spot(placeBar(box, place, size, bar, beside ? ["right", "above", "below", "left"] : ["above", "below", "right", "left"]), testId, place, size);

  return (
    <div
      ref={ref}
      {...events}
      role="toolbar"
      aria-label={label}
      data-testid={testId}
      className="absolute z-10 flex w-max items-center gap-2.5 rounded-card border border-line-strong bg-surface pr-1.5 pl-3 text-[13px] whitespace-nowrap text-fg shadow-dialog"
      style={{ left, top, height: HEIGHT, visibility: bar.width === 0 ? "hidden" : undefined }}
    >
      {children}
    </div>
  );
}
