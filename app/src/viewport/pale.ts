// What is pale in the 3D view: the bodies and sketches of the components that are not being worked in. A pale body keeps its colour but is drawn strongly
// translucent, with thin edges close to the background, so the active component stands out and what surrounds it stays in sight and can be picked like any body.
// Paleness goes above the see-through value of a body (the more transparent of the two counts) and below the see-through look of a held key.
import { PALE_LOOK } from "../theme/component-colours.ts";
import { mixColours } from "./selection-tint.ts";
import type { LineStyle } from "./style.ts";

export interface PaleContent<Id = string> {
  /** Ids of bodies. */
  bodies: ReadonlySet<Id>;
  /** Ids of sketches. */
  sketches: ReadonlySet<Id>;
}

export const NOTHING_PALE: PaleContent = { bodies: new Set(), sketches: new Set() };

/** The opacity of a pale body: its own when that is lower. */
export const paleOpacity = (own: number): number => Math.min(own, PALE_LOOK.faces);

/** A line style as it is drawn on something pale. */
export const paleLine = <S extends Pick<LineStyle, "color">>(style: S, background: string): S => ({ ...style, color: mixColours(background, style.color, PALE_LOOK.lines) });

export function samePale(a: PaleContent, b: PaleContent): boolean {
  const same = (x: ReadonlySet<string>, y: ReadonlySet<string>): boolean => x === y || (x.size === y.size && [...x].every((id) => y.has(id)));
  return same(a.bodies, b.bodies) && same(a.sketches, b.sketches);
}
