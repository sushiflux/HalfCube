// The place of the parameter window inside the view, in CSS pixels from the view's upper left corner: its stored form, and a place a drag may reach.

export interface WindowPlace {
  left: number;
  top: number;
}

/** The least height of the window plus the room it leaves for the navigation bar: it is never moved further down than that. */
export const LEAST_WINDOW_ROOM = 306;
const PLACE = /^(\d{1,5}),(\d{1,5})$/;

export function parseWindowPlace(text: string | undefined): WindowPlace | null {
  const m = PLACE.exec(text ?? "");
  return m ? { left: Number(m[1]), top: Number(m[2]) } : null;
}
export const formatWindowPlace = (p: WindowPlace): string => `${p.left},${p.top}`;

/** The wanted place held inside the view: the whole width, and at least the window's least height above the navigation bar. */
export function movedPlace(want: WindowPlace, width: number, area: { width: number; height: number }): WindowPlace {
  const hold = (v: number, max: number) => Math.round(Math.min(Math.max(0, v), Math.max(0, max)));
  return { left: hold(want.left, area.width - width), top: hold(want.top, area.height - LEAST_WINDOW_ROOM) };
}
