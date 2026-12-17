// The timeline track read from the page: the edges of its items and the place of the rollback marker between them (the geometry itself is in
// timeline-marker-model.ts). Shared by the marker, the ghost bar of its drag and the insert mark of a dragged step.
import { markerCentre, type MarkerItem } from "./timeline-marker-model.ts";

/** The x on the screen of the track's content coordinates 0: where an absolutely placed child of the track has its left (inside the border, scrolled). */
export const contentOrigin = (box: HTMLElement): number => box.getBoundingClientRect().left + box.clientLeft - box.scrollLeft;

/** The items of the track as the marker's geometry needs them: their edges in the content coordinates of the track (they scroll with it). */
export function trackItems(box: HTMLElement): MarkerItem[] {
  // The origin of absolutely placed things in the track: inside its border, moved by what it has scrolled.
  const origin = contentOrigin(box);
  return Array.from(box.querySelectorAll<HTMLElement>("[data-step-item], [data-gap-before]")).map((el) => {
    const rect = el.getBoundingClientRect();
    const number = (value: string | undefined): number | undefined => (value === undefined ? undefined : Number(value));
    return {
      gapBefore: number(el.dataset["gapBefore"]),
      first: number(el.dataset["posFirst"]),
      last: number(el.dataset["posLast"]),
      inGroup: el.dataset["inGroup"] !== undefined,
      left: rect.left - origin,
      right: rect.right - origin,
    };
  });
}

/** The space between two items of the row (the track's column gap), where the marker lies. */
export const rowGap = (box: HTMLElement): number => Number.parseFloat(getComputedStyle(box).columnGap) || 0;

/** The x of the marker's place for a position, in the track's content coordinates, or null for an empty row. */
export const placeOf = (box: HTMLElement, position: number): number | null => markerCentre(trackItems(box), position, rowGap(box));
