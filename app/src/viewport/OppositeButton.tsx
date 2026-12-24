// The button "Gegenseite" beside the axis navigator of a view (the same column as the Home button): one click looks at the target from exactly
// the opposite side (camera.ts, viewFromOppositeSide; Viewport.flipView), from any view, in both projections, with the view change the
// navigator uses (animated, instant with reduced motion). It belongs to its own view. A view whose direction is held (a coupled standard
// view of the multi-view) cannot turn: the button then stays in place, is marked disabled and gives the reason of the navigator's lock as
// its tooltip. A general symbol (Tabler "flip-horizontal"), no cube, no face, edge or corner of a body, nothing that follows the pointer.
import { useT } from "../i18n/runtime.ts";
import { cx } from "../ui/cx.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { Tip } from "../ui/Tip.tsx";
import type { SceneId } from "./scene-id.ts";
import type { Viewport } from "./types.ts";

export interface OppositeButtonProps {
  viewport: Viewport<SceneId>;
  /** The direction of this view is held (as the navigator's `locked`). */
  locked: boolean;
}

export function OppositeButton({ viewport, locked }: OppositeButtonProps) {
  const t = useT();
  const name = t("viewport.opposite");
  const reason = t("viewport.multi.lockedTip");
  return (
    <div data-overlay="" data-testid="nav-opposite-group" className="pointer-events-auto">
      <Tip label={locked ? `${name}. ${reason}` : name} side="bottom" align="end">
        <button
          type="button"
          data-testid="nav-opposite"
          aria-label={name}
          aria-disabled={locked || undefined}
          aria-description={locked ? reason : undefined}
          onClick={() => {
            if (!locked) viewport.flipView();
          }}
          className={cx(
            "grid h-7 w-7 place-items-center rounded-ctl text-[18px] focus-visible:outline-2 focus-visible:outline-primary",
            locked ? "cursor-default text-muted opacity-45" : "cursor-pointer text-muted hover:bg-surface-2 hover:text-fg",
          )}
        >
          <Glyph name="flipSide" />
        </button>
      </Tip>
    </div>
  );
}
