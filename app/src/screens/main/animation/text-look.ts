// How the text of an animation looks: low in the middle, on a small card. One place for the 3D view (AnimationText.tsx) and for the pictures of a video
// (text-painter.ts), so both show the same.

/** How far the card stands above the lower edge, CSS px. */
export const TEXT_BOTTOM = 72;
/** The room of the card: what it keeps from the sides, and the middle. */
export const TEXT_ROOM_CLASS = "flex justify-center px-6";
export const TEXT_CARD_CLASS =
  "max-w-[640px] rounded-ctl bg-surface px-4 py-1 text-center text-[17px] leading-6 font-semibold break-words whitespace-pre-wrap text-fg shadow-card";
