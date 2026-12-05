// Where the hint card of a pick ("Wähle eine Fläche ...") stands in the 3D view while a function dialog is open. The card used to be centred in
// the view; its width is the width of its text, so on a narrower view its left end reached into the window of the dialog (372 px at the left)
// and under its notched corner. It now stands in the free band between the dialog and the axis navigator, centred in it, and wraps inside it.
// When that band is too narrow for a readable card (a window of 960 px), it goes under the navigator's controls and takes the whole width to the
// right of the dialog. Without a dialog (the pick before the dialog opens) nothing changes: the card stays centred in the view. Pure: numbers in
// (CSS px, relative to the view the card is laid in), numbers out, so every size runs in the unit tests.

/** The air between the dialog and the card, and between the card and the controls of the view. */
export const HINT_GAP = 14;
/** The margin the view keeps at its right edge. */
export const HINT_EDGE = 12;
/** The narrowest band beside the controls in which the card still reads well; narrower, it goes under them. */
export const HINT_MIN_BAND = 260;

export interface HintSurroundings {
  /** The width of the view the card is laid in. */
  viewWidth: number;
  /** The right edge of the dialog's panel, or null while no dialog is open. */
  dialogRight: number | null;
  /** The controls at the top right of the view (Home, opposite side, the axis navigator): their left and bottom edges, or null when there are none. */
  controls: { left: number; bottom: number } | null;
}

/** The band the card is laid in: `left` and `right` are the distances of its edges from the left and the right edge of the view; `top` is set when it goes under the controls. */
export interface HintPlace {
  left: number;
  right: number;
  /** Distance of the card's top from the top of the view; absent: the usual place at the top. */
  top?: number;
}

/** The place of the card beside the dialog, or null for the usual centred place (no dialog is open). */
export function placeHint({ viewWidth, dialogRight, controls }: HintSurroundings): HintPlace | null {
  if (dialogRight === null) return null;
  const left = dialogRight + HINT_GAP;
  const full = viewWidth - HINT_EDGE;
  const beside = controls ? Math.min(full, controls.left - HINT_GAP) : full;
  if (!controls || beside - left >= HINT_MIN_BAND) return { left, right: viewWidth - beside };
  return { left, right: viewWidth - full, top: controls.bottom + HINT_GAP / 2 };
}
