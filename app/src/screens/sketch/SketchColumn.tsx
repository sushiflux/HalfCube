// The column of the sketch palette: the palette, the list of what is still missing under it and the note about constraints that are partly
// determined already, in one scroll area. At its home place (`placement: "home"`) it stands under the axis navigator of the view the sketch
// is open in (SketchMode.tsx places it); docked in a side column or floating (`placement: "panel"`) it fills the panel's body and the panel
// frame draws the edge. The palette keeps its size; the list opens directly under it and the note comes last, so neither of them moves
// anything else when it appears. Where the height does not fit, the whole column scrolls (a slim bar over the content, no room taken).
import { useEffect, useState, type ReactNode } from "react";
import type { DocumentSettings } from "../../document/types.ts";
import type { SketchView } from "../../model/index.ts";
import type { LineType } from "../../model/sketch-linetype.ts";
import { cx } from "../../ui/cx.ts";
import { useHostWindow } from "../../ui/host-window.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { usePanelDragging } from "../main/panels/PanelDock.tsx";
import type { SketchFullColour } from "../../viewport/sketch/types.ts";
import type { ShownRow, SketchShown, SketchShownKey } from "./display-model.ts";
import { MISSING_LIST_ID, MissingChip, SketchMissing } from "./SketchMissing.tsx";
import { SketchPalette } from "./SketchPalette.tsx";
import { SketchPartlyFixed } from "./SketchPartlyFixed.tsx";
import type { SketchSession } from "./session.ts";
import { useSessionState } from "./use-session.ts";

// The column under the axis navigator at the home place: its place in the view, in pixels.
export const COLUMN_TOP_PX = 152;
export const COLUMN_RIGHT_PX = 12;
export const COLUMN_WIDTH_PX = 236;
export const COLUMN_BOTTOM_PX = 12;
const COLUMN_SCROLL_ID = "sketch-column-scroll";

/** Brings the list of what is missing into the visible part of the column after the user opened it (the column scrolls when it does not fit). */
function showList(doc: Document): void {
  const scroll = doc.querySelector<HTMLElement>(`[data-testid='${COLUMN_SCROLL_ID}']`);
  const list = doc.getElementById(MISSING_LIST_ID);
  if (!scroll || !list) return;
  const s = scroll.getBoundingClientRect();
  const l = list.getBoundingClientRect();
  // Up to the end of the list if it fits, otherwise up to its top; never further.
  const down = l.bottom - s.bottom;
  if (down > 0) scroll.scrollTop += Math.min(down, l.top - s.top);
}

export interface SketchColumnProps {
  session: SketchSession;
  view: SketchView;
  colour: SketchFullColour;
  /** The document settings: the unit and decimals of the lengths in the list of what is missing. */
  settings: DocumentSettings;
  /** The display checkboxes of the palette: which are on, and the change of one. */
  shown: SketchShown;
  onShow: (key: SketchShownKey, on: boolean) => void;
  /** The display checkboxes there are; absent: all. */
  rows?: readonly ShownRow[] | undefined;
  onLineType: (ids: string[], type: LineType) => void;
  onFinish: () => void;
  finishing: boolean;
  /** The palette's header (the panel header); null while the palette is a tab of a group (the tab row names it). */
  head: ReactNode;
  /**
   * "home": under the axis navigator, its bottom `bottom` px above the view's bottom edge; with `belowBadge` (the view holds the context badge) it never starts
   * above the lower edge of a badge that wraps to many rows in a narrow view (--badge-clear). `top`: where it starts in a view without an axis navigator. "panel": fills a panel body (the panel frame dims it while it is dragged).
   */
  placement: { kind: "home"; bottom: number; belowBadge?: boolean | undefined; top?: number | undefined } | { kind: "panel" };
}

export function SketchColumn({ session, view, colour, settings, shown, onShow, rows, onLineType, onFinish, finishing, head, placement }: SketchColumnProps) {
  const state = useSessionState(session);
  // At the home place the column is dimmed while the palette is dragged away (the panel frame does it elsewhere).
  const dimmed = usePanelDragging("palette") && placement.kind === "home";
  // "What is still missing" starts collapsed in every sketch session and is never opened by itself; Esc closes it.
  const [missingOpen, setMissingOpen] = useState(false);
  // The window the column is drawn in (the palette may be in a window of its own).
  const host = useHostWindow();
  useEffect(() => {
    if (!missingOpen) return;
    showList(host.document);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setMissingOpen(false);
    };
    host.addEventListener("keydown", onKey);
    return () => host.removeEventListener("keydown", onKey);
  }, [missingOpen, host]);
  const home = placement.kind === "home";
  const below = (
    <>
      <SketchMissing session={session} view={view} open={missingOpen} onClose={() => setMissingOpen(false)} />
      {/* A rare note of its own (not reserved room inside the palette), last in the column so that its appearing moves nothing. */}
      <SketchPartlyFixed session={session} view={view} settings={settings} explained={state.explained} />
    </>
  );
  const content = (
    <ScrollArea className="pointer-events-auto" viewportClassName={cx("flex flex-col", home && "gap-2")} data-testid={COLUMN_SCROLL_ID}>
      <SketchPalette
        view={view}
        drawing={state.inProgress}
        colour={colour}
        shown={shown}
        onShow={onShow}
        rows={rows}
        selection={state.selection}
        onLineType={onLineType}
        onFinish={onFinish}
        finishing={finishing}
        head={head}
        frame={home ? "card" : "panel"}
        missingChip={<MissingChip view={view} open={missingOpen} onToggle={() => setMissingOpen((on) => !on)} />}
      />
      {home ? (
        below
      ) : (
        // In a panel the list and the note stand on the panel's surface with a margin of their own.
        <div className="flex flex-col gap-2 px-2 pb-2 empty:hidden">{below}</div>
      )}
    </ScrollArea>
  );
  if (!home)
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="sketch-column" data-placement="panel">
        {content}
      </div>
    );
  return (
    <div
      className={cx("pointer-events-none absolute z-[3] flex flex-col transition-opacity", dimmed && "opacity-40")}
      style={{ top: placement.belowBadge ? `max(${COLUMN_TOP_PX}px, var(--badge-clear, 0px))` : (placement.top ?? COLUMN_TOP_PX), right: COLUMN_RIGHT_PX, width: COLUMN_WIDTH_PX, bottom: placement.bottom }}
      data-testid="sketch-column"
      data-placement="home"
    >
      {content}
    </div>
  );
}
