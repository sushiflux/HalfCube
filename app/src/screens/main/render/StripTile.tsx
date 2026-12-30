// One tile of the strip under the view: the model, a picture or a film.
import type { ReactNode } from "react";
import { cx } from "../../../ui/cx.ts";
import { SQUARES } from "./squares.ts";

interface TileProps {
  id: string;
  name: string;
  text: string;
  selected: boolean;
  width: number;
  onSelect: () => void;
  transparent?: boolean;
  /** The id of the film of this tile, for the Delete key. */
  film?: string;
  children: ReactNode;
}

export function Tile({ id, name, text, selected, width, onSelect, transparent, film, children }: TileProps) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      aria-label={name}
      tabIndex={selected ? 0 : -1}
      data-testid={`render-tile-${id}`}
      data-tile=""
      data-film={film}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        onSelect();
      }}
      className="group/tile flex flex-none cursor-pointer flex-col outline-none"
      style={{ width }}
    >
      <span
        className={cx("relative grid h-[68px] w-full place-items-center overflow-hidden rounded-ctl border group-focus-visible/tile:outline-2 group-focus-visible/tile:outline-offset-1 group-focus-visible/tile:outline-primary", selected ? "border-muted" : "border-line-strong group-hover/tile:border-muted")}
        style={transparent ? SQUARES : undefined}
      >
        {children}
        {selected ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-primary" /> : null}
      </span>
      <span className={cx("truncate text-center text-[12px] leading-5", selected ? "font-semibold text-fg" : "text-muted")}>{text}</span>
    </div>
  );
}
