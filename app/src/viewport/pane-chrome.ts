// What a view of the multi-view shows around its canvas, as plain data (tested in Node): the header with the name, whether the header
// is the active one, the size of the axis navigator, whether the Home button is there, what the button on the right of the header
// does, and the text of the status bar line about the active view. view-group.ts holds the state; ViewportView.tsx draws it.
import type { PaneTitle } from "./view-layout.ts";

/** Height of a view's header in CSS pixels. */
export const HEADER_HEIGHT = 30;
/** Edge of the axis navigator of a view that has a header, and of a single view without one. */
export const NAVIGATOR_SIZE_WITH_HEADER = 84;
export const NAVIGATOR_SIZE_SINGLE = 128;

export interface PaneChromeInput {
  /** The layout has more than one view. */
  multi: boolean;
  /** One view of a larger layout is shown alone. */
  solo: boolean;
  /** This view is the active one. */
  active: boolean;
  /** The direction of this view is held (a coupled standard view). */
  locked: boolean;
  /** A sketch is open (in any view): the layout and the content of the views stay as they are. */
  sketchOpen: boolean;
}

export interface PaneChrome {
  /** The view has a header. A single view without a larger layout behind it has none (it keeps the whole area). */
  header: boolean;
  /** The header of the active view of several: surface fill and a straight accent line on its bottom edge. */
  headerActive: boolean;
  navigatorSize: number;
  /** The Home button beside the navigator: not in a view whose direction is held. */
  home: boolean;
  /** What the button on the right of the header does: show this view alone, show all views again, or nothing (no header). */
  soloAction: "solo" | "all" | null;
  /** The menu of the name and the solo button stay in place but do nothing while a sketch is open. */
  headerDisabled: boolean;
}

export function paneChrome({ multi, solo, active, locked, sketchOpen }: PaneChromeInput): PaneChrome {
  const header = multi || solo;
  return {
    header,
    headerActive: multi && active,
    navigatorSize: header ? NAVIGATOR_SIZE_WITH_HEADER : NAVIGATOR_SIZE_SINGLE,
    home: !locked,
    soloAction: !header ? null : solo ? "all" : "solo",
    headerDisabled: sketchOpen,
  };
}

/** What the projection text of a header says: the camera's projection, derived from what the view shows. */
export const projectionOfTitle = (title: PaneTitle): "perspective" | "orthographic" => (title === "perspective" ? "perspective" : "orthographic");

/** The parts of the status line "Ansicht: Oben (3 von 4) · gekoppelt"; the window puts them into words (it knows the language). */
export interface ViewStatus {
  /** The title of the active view. */
  title: PaneTitle;
  /** Position of the active view and the number of views, only with more than one view (null: say neither). */
  position: { n: number; of: number } | null;
  /** The active view holds its direction. */
  coupled: boolean;
}

export function viewStatus(input: { title: PaneTitle; slot: number; count: number; locked: boolean }): ViewStatus {
  return {
    title: input.title,
    position: input.count > 1 ? { n: input.slot + 1, of: input.count } : null,
    coupled: input.locked && input.count > 1,
  };
}
