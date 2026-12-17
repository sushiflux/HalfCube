// The small parts of a component row in the browser tree: the circle that makes it the active one, and the chip at the pointer while something is dragged to
// another component.
import { createPortal } from "react-dom";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { TreeDragState } from "./use-tree-drag.ts";

const RING = "grid size-3 flex-none place-items-center rounded-full border-[1.5px]";
const DOT = "after:size-1.5 after:rounded-full after:bg-primary after:content-['']";

/** The filled circle of the one component of a single part: only a sign, there is nothing to choose. */
export function ActiveMark() {
  const t = useT();
  return <span role="img" aria-label={t("main.tree.activeComponent")} data-testid="active-component-mark" className={cx(RING, DOT, "border-primary")} />;
}

/**
 * The circle in front of a component: filled on the active one, empty on the others; a click makes the component the active one. It is drawn as small as the
 * sign of a single part, the place that takes the click is 24 px (it reaches over the gaps beside it, so the row keeps its width).
 */
export function ActivateCircle({ id, name, active, tabbable, onActivate }: { id: string; name: string; active: boolean; tabbable: boolean; onActivate: (id: string) => void }) {
  const t = useT();
  return (
    <Tip label={active ? t("steps.component.activeGroup") : t("steps.component.activateLabel", { name })} align="start" fixed>
      <button
        type="button"
        role="radio"
        aria-checked={active}
        aria-label={active ? t("steps.component.activeLabel", { name }) : t("steps.component.activateLabel", { name })}
        tabIndex={tabbable && !active ? 0 : -1}
        data-testid={active ? "active-component-mark" : `tree-activate-${id}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!active) onActivate(id);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={cx(
          RING,
          "relative before:absolute before:-inset-[7.5px] before:content-['']",
          active ? cx(DOT, "cursor-default border-primary") : "cursor-pointer border-muted hover:border-primary focus-visible:border-primary",
        )}
      />
    </Tip>
  );
}

/** The chip beside the pointer while bodies or a component are dragged: what releasing would do, or why it is not possible. */
export function DragChip({ drag }: { drag: TreeDragState }) {
  const { host, x, y, check } = drag;
  const refused = check !== null && !check.ok;
  return createPortal(
    <div
      role="status"
      data-testid="tree-drag-chip"
      data-ok={check === null ? undefined : String(check.ok)}
      style={{ left: Math.max(8, Math.min(x + 14, host.innerWidth - 308)), top: Math.min(y + 16, host.innerHeight - 48) }}
      className={cx("pointer-events-none fixed z-[95] flex w-max max-w-[300px] items-start gap-1.5 rounded-ctl border bg-surface px-2.5 py-1.5 text-[12.5px] leading-[17px] font-medium text-fg shadow-dialog", refused ? "border-destructive" : "border-muted")}
    >
      <span aria-hidden="true" className={cx("mt-px flex text-[15px]", refused ? "text-destructive" : "text-muted")}>
        <Glyph name={refused ? "warning" : drag.what.kind === "component" ? "component" : "body"} />
      </span>
      <span>{check?.text ?? drag.name}</span>
    </div>,
    host.document.body,
  );
}
