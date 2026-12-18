// Where a hint puts its frame and its card. Pure: the host measures the control and the card and gets the numbers back.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type CardSide = "bottom" | "right" | "top" | "left";

/** Room between the frame and the card, and the least room between the card and the edge of the window, in CSS pixels. */
export const CARD_GAP = 14;
export const WINDOW_MARGIN = 8;
/** The frame stands this far outside the control, so it never touches the control's own edge. */
export const FRAME_PAD = 4;

/** The frame round a control: the control's box widened by the padding and kept inside the window. */
export function frameFor(control: Box, window: { width: number; height: number }, pad: number = FRAME_PAD): Box {
  const left = Math.max(2, control.left - pad);
  const top = Math.max(2, control.top - pad);
  const right = Math.min(window.width - 2, control.left + control.width + pad);
  const bottom = Math.min(window.height - 2, control.top + control.height + pad);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** The part of `box` that lies inside every one of the clipping boxes (the areas that cut off what runs out of them). */
export function clipTo(box: Box, clips: readonly Box[]): Box {
  let { left, top } = box;
  let right = box.left + box.width;
  let bottom = box.top + box.height;
  for (const clip of clips) {
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.left + clip.width);
    bottom = Math.min(bottom, clip.top + clip.height);
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * The part of `box` that the covers leave free. Only a cover that runs over the whole width of the box and over its lower or upper edge cuts it (a panel that lies
 * over the end of the control); a cover that takes everything, or only a corner, changes nothing.
 */
export function uncovered(box: Box, covers: readonly Box[]): Box {
  let { top } = box;
  let bottom = box.top + box.height;
  for (const cover of covers) {
    if (cover.left > box.left || cover.left + cover.width < box.left + box.width) continue;
    const coverBottom = cover.top + cover.height;
    if (cover.top > top && cover.top < bottom && coverBottom >= bottom) bottom = cover.top;
    else if (cover.top <= top && coverBottom > top && coverBottom < bottom) top = coverBottom;
  }
  return { ...box, top, height: bottom - top };
}

export interface CardPlace {
  side: CardSide;
  left: number;
  top: number;
}

/**
 * The card beside the frame: below it when there is room, otherwise right of it, above it, left of it, and when none of the four has room (a control that fills
 * the window) below it with the card pushed back inside. The card is centred on the frame on the other axis and always kept inside the window.
 */
export function placeCard(frame: Box, card: { width: number; height: number }, window: { width: number; height: number }, gap: number = CARD_GAP, margin: number = WINDOW_MARGIN): CardPlace {
  const fits: Record<CardSide, boolean> = {
    bottom: frame.top + frame.height + gap + card.height <= window.height - margin,
    right: frame.left + frame.width + gap + card.width <= window.width - margin,
    top: frame.top - gap - card.height >= margin,
    left: frame.left - gap - card.width >= margin,
  };
  const side = (["bottom", "right", "top", "left"] as const).find((candidate) => fits[candidate]) ?? "bottom";
  const clampX = (x: number) => Math.max(margin, Math.min(window.width - card.width - margin, x));
  const clampY = (y: number) => Math.max(margin, Math.min(window.height - card.height - margin, y));
  if (side === "bottom" || side === "top") {
    return { side, left: clampX(frame.left + frame.width / 2 - card.width / 2), top: clampY(side === "bottom" ? frame.top + frame.height + gap : frame.top - gap - card.height) };
  }
  return { side, top: clampY(frame.top + frame.height / 2 - card.height / 2), left: clampX(side === "right" ? frame.left + frame.width + gap : frame.left - gap - card.width) };
}
