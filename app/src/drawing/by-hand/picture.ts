// A picture on the paper, from a file or from the rendered pictures of the project. It does not follow the model, which a rendered one says beside itself. The file is
// made fit for a sheet the way a logo is (its limits are the same) before it is taken over; here it is only placed and drawn. Pure functions.
import type { DrawingPoint, DrawingSheetPicture, SurfacePicture } from "../../document/types.ts";
import { MAX_DRAWING_LOGO_BYTES, MAX_DRAWING_LOGO_PIXELS, MAX_DRAWING_PAPER_MM } from "../../engine/generated/protocol.ts";
import { text } from "../marks.ts";
import { CAPTION_HEIGHT, DESCENT } from "../paper.ts";
import type { MeasureText, SceneBox, SceneImage, SceneMark, SceneOwner } from "../types.ts";

/** A picture that still needs its id from the document counter. */
export type NewPicture = Omit<DrawingSheetPicture, "id">;

/** Narrower than this a picture cannot be grabbed any more, in mm. */
export const LEAST_PICTURE_WIDTH = 5;
/** A new picture takes at most this part of the width and of the height of the frame. */
const FIRST_PART = 1 / 3;
/** A small file is not blown up beyond the size it has at this many dots per inch. */
const FIRST_DPI = 150;
/** Between the lower edge of a picture and the words under it. */
const NOTE_GAP = 1.5;

/** A picture beyond these limits cannot stand on a sheet; the file has to be shrunk first. */
export const pictureFits = (p: SurfacePicture): boolean => p.bytes <= MAX_DRAWING_LOGO_BYTES && Math.max(p.width, p.height) <= MAX_DRAWING_LOGO_PIXELS;

/** The day a rendered picture was finished, on the calendar of this computer, as 2026-12-31. Null when the time cannot be read. */
export function renderedDay(createdAt: string): string | null {
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime()) || at.getFullYear() < 1000 || at.getFullYear() > 9999) return null;
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

const heightOf = (picture: SurfacePicture, width: number): number => (width * picture.height) / picture.width;

export const pictureBox = (p: NewPicture): SceneBox => ({ x: p.at.x, y: p.at.y, width: p.width, height: heightOf(p.picture, p.width) });

const round = (n: number): number => Math.round(n * 100) / 100;

/** The widest a picture may be drawn so that neither of its sides is longer than a sheet can be. */
const mostWidth = (picture: SurfacePicture): number => Math.min(MAX_DRAWING_PAPER_MM, (MAX_DRAWING_PAPER_MM * picture.width) / picture.height);

export const pictureWidth = (picture: SurfacePicture, width: number): number => round(Math.min(mostWidth(picture), Math.max(LEAST_PICTURE_WIDTH, width)));

/**
 * A new picture inside the frame of its sheet: at `middle`, or in the middle of the frame, moved in as far as it sticks out. `made`: the day of a rendered one
 * (renderedDay). Null when the file is beyond the limits.
 */
export function newPicture(picture: SurfacePicture, frame: SceneBox, options: { readonly middle?: DrawingPoint | undefined; readonly made?: string | undefined } = {}): NewPicture | null {
  if (!pictureFits(picture)) return null;
  const width = pictureWidth(picture, Math.min(frame.width * FIRST_PART, (frame.height * FIRST_PART * picture.width) / picture.height, (picture.width * 25.4) / FIRST_DPI));
  const height = heightOf(picture, width);
  const middle = options.middle ?? { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  const inside = (start: number, size: number, low: number, room: number): number => round(Math.max(low, Math.min(start, low + room - size)));
  const at = { x: inside(middle.x - width / 2, width, frame.x, frame.width), y: inside(middle.y - height / 2, height, frame.y, frame.height) };
  return { picture, at, width, ...(options.made === undefined ? {} : { made: options.made }) };
}

/**
 * The picture and, under a rendered one, the words `note` makes of its day. Both are part of the paper. The words stay inside the frame `within`: beside its right side they
 * begin further left, at its lower side they stand above the picture.
 */
export function pictureMarks(owner: SceneOwner, p: NewPicture, note: (day: string) => string, within: SceneBox, measure: MeasureText): SceneMark[] {
  const box = pictureBox(p);
  const image: SceneImage = { kind: "image", owner, picture: p.picture, x: box.x, y: box.y, width: box.width, height: box.height };
  if (p.made === undefined) return [image];
  const words = note(p.made), below = box.y + box.height + NOTE_GAP + CAPTION_HEIGHT;
  const x = Math.max(within.x + NOTE_GAP, Math.min(box.x, within.x + within.width - NOTE_GAP - measure(words, CAPTION_HEIGHT, false)));
  const y = below + CAPTION_HEIGHT * DESCENT < within.y + within.height ? below : box.y - NOTE_GAP;
  return [image, text(owner, words, x, y, { height: CAPTION_HEIGHT })];
}
