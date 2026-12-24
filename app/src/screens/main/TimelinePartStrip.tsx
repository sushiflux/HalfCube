// A part from a file in the timeline: one framed sign with its name. Its steps lie in the file, so the sign opens them only to look at them; it is dragged and
// passed by the rollback marker as a whole. A double-click or its menu says which file it is and offers what can be done with it.
import type { ReactNode } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { LayoutGroup } from "./timeline-layout.ts";

export interface PartStripProps {
  group: LayoutGroup;
  file: string;
  /** One of its steps is chosen, so the sign is framed in the accent colour. */
  chosen: boolean;
  /** The words about its steps that failed (folded), or null. */
  failedText: string | null;
  onToggle: () => void;
  /** Double-click and menu: the window that says where the part comes from. */
  onOpen: () => void;
  /** Alt + Left or Right: the part moves as a whole. */
  onKey: (event: React.KeyboardEvent<HTMLElement>) => void;
  onPress?: ((event: React.PointerEvent) => void) | undefined;
  /** The colours of the components of its steps (an assembly): the stroke under the folded sign. */
  strokes?: readonly string[] | undefined;
  highlighted?: boolean;
  /** Its steps, drawn by the timeline (only when unfolded). */
  children: ReactNode;
}

export function PartStrip({ group, file, chosen, failedText, onToggle, onOpen, onKey, onPress, strokes, highlighted = false, children }: PartStripProps) {
  const t = useT();
  const failed = !group.open && group.failed.length > 0;
  const tip = t("main.linkedPart.timelineTip", { part: group.name, file });
  const head = (
    <button
      type="button"
      aria-label={`${tip}${failed && failedText ? ` ${failedText}` : ""}`}
      data-testid={`timeline-part-${group.id}`}
      data-state={failed ? "error" : undefined}
      onClick={(event) => {
        // A press of Enter or the space bar arrives as a click without a position: it unfolds; a click with the pointer only takes the focus.
        if (event.detail === 0) onToggle();
      }}
      onDoubleClick={onOpen}
      onPointerDown={onPress}
      onContextMenu={(event) => {
        event.preventDefault();
        onOpen();
      }}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          event.preventDefault();
          onOpen();
        } else onKey(event);
      }}
      className={cx("relative inline-flex h-[22px] flex-none cursor-pointer items-center gap-1.5 pr-2 pl-2 text-[12px] whitespace-nowrap text-fg", chosen && "bg-primary-soft")}
    >
      <span className="flex text-[15px]">
        <Glyph name="linkedFile" />
      </span>
      <span className="font-semibold">{group.name}</span>
      {failed ? <span aria-hidden="true" className="absolute top-px right-px size-2 rounded-full border-[1.5px] border-surface bg-error" /> : null}
    </button>
  );
  return (
    <div
      role="group"
      aria-label={tip}
      data-testid={`timeline-part-strip-${group.id}`}
      data-open={group.open || undefined}
      className={cx(
        "relative inline-flex h-6 flex-none rounded-sm border bg-surface",
        failed ? "border-[1.5px] border-error" : group.open || chosen ? "border-primary" : "border-line-strong",
        highlighted && !group.open && "outline-2 outline-primary",
      )}
    >
      <Tip label={failed && failedText ? `${tip} ${failedText}` : tip} side="top" fixed>
        {head}
      </Tip>
      <button
        type="button"
        aria-expanded={group.open}
        aria-label={t(group.open ? "main.linkedPart.timelineClose" : "main.linkedPart.timelineOpen", { part: group.name })}
        data-testid={`timeline-part-expand-${group.id}`}
        onClick={onToggle}
        className="relative grid h-[22px] w-4 cursor-pointer place-items-center border-l border-line-strong bg-transparent text-[12px] text-muted before:absolute before:-inset-x-[5px] before:-inset-y-[4px] before:content-[''] hover:text-fg"
      >
        <span className={group.open ? "text-primary" : ""}>
          <Glyph name={group.open ? "minus" : "plus"} />
        </span>
      </button>
      {group.open ? <div className="inline-flex" data-testid={`timeline-part-steps-${group.id}`}>{children}</div> : null}
      {group.open && !strokes ? <span aria-hidden="true" className="pointer-events-none absolute right-0 bottom-0 left-0 h-0.5 bg-primary" /> : null}
      {!group.open && strokes ? (
        <span aria-hidden="true" data-testid={`timeline-part-stroke-${group.id}`} className="pointer-events-none absolute right-0 bottom-0 left-0 flex h-[3px]">
          {strokes.map((colour) => (
            <span key={colour} className="flex-1" style={{ background: colour }} />
          ))}
        </span>
      ) : null}
    </div>
  );
}
