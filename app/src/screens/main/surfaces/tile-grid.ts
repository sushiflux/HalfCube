// The look of the tiles and how the arrow keys walk through them, the same for the surfaces on this computer and those from the net. Pure.
import type { KeyboardEvent } from "react";

/** The ball on a tile, in px. */
export const BALL = 56;
export const TILE = "relative flex w-full flex-col items-center gap-1 rounded-ctl border px-0.5 pt-1.5 pb-1 text-center text-[12px] font-medium leading-[1.25] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
export const TILE_ON = "border-primary bg-primary-soft shadow-[inset_0_0_0_1px_var(--c-primary)]";
export const TILE_GRID = "grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-1.5";

/** The tile a key leads to: the neighbour in the row, or the nearest one in the row above or below. */
function neighbour(tiles: readonly HTMLElement[], at: number, key: string): HTMLElement | undefined {
  if (key === "Home") return tiles[0];
  if (key === "End") return tiles[tiles.length - 1];
  if (key === "ArrowLeft") return tiles[at - 1];
  if (key === "ArrowRight") return tiles[at + 1];
  const here = tiles[at]?.getBoundingClientRect();
  if (!here || (key !== "ArrowUp" && key !== "ArrowDown")) return undefined;
  const placed = tiles.map((tile) => ({ tile, box: tile.getBoundingClientRect() }));
  const beyond = placed.filter(({ box }) => (key === "ArrowDown" ? box.top > here.top + 1 : box.top < here.top - 1));
  const row = (key === "ArrowDown" ? beyond[0] : beyond.at(-1))?.box.top;
  const away = (box: DOMRect): number => Math.abs(box.left - here.left);
  return beyond.filter(({ box }) => Math.abs(box.top - row!) < 1).reduce<(typeof beyond)[number] | undefined>((best, next) => (!best || away(next.box) < away(best.box) ? next : best), undefined)?.tile;
}

/** For a group of tiles marked with data-surface-tile. */
export function walkTiles(event: KeyboardEvent<HTMLElement>): void {
  const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-surface-tile]")], at = tiles.indexOf(event.target as HTMLElement);
  if (at < 0 || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  neighbour(tiles, at, event.key)?.focus();
}
