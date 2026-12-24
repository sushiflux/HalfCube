// How large a picture is in the strip. A project file can say it has a picture of one pixel height and 8192 width: a tile never gets wider than WIDEST heights.

interface Size {
  width: number;
  height: number;
}

/** Height of a picture in the strip (CSS px). */
export const TILE_HEIGHT = 68;
/** Twice the height of a tile, for screens with a finer grid. */
const THUMB_HEIGHT = TILE_HEIGHT * 2;
/** Wider than every format a picture is made in. */
const WIDEST = 4;

const widthAt = (tall: number, { width, height }: Size): number => Math.round(tall * Math.min(WIDEST, width / height));

/** Width of its tile (CSS px): never narrower than its name needs. */
export const tileWidth = (size: Size): number => Math.max(54, widthAt(TILE_HEIGHT, size));

/** What it is decoded to for its tile. */
export const thumbSize = (size: Size) => ({ resizeHeight: THUMB_HEIGHT, resizeWidth: Math.max(1, widthAt(THUMB_HEIGHT, size)) });
