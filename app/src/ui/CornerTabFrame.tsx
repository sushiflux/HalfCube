// The corner action of every window, dialog and card as a corner tab: a button that itself forms the element's top-right corner. Its top-right
// corner follows the frame's rounded corner, its left edge runs straight down, its bottom edge runs to the right edge. The frame's border runs on
// unbroken over the tab (the tab sits inside the border, so the outline is closed all the way round) and the content never runs under the tab:
// the tab is a flex item of the header row, so the title takes the room that is left.
//
// Every window and dialog header has a separator line under it (CornerTabHeader draws it, there is no way to leave it out): the tab is exactly as tall
// as the header (at least 48 px, it grows with a title that wraps), ends on the line and is square at its bottom left, so the line runs straight into it.
// Only a note or card without a header (ErrorNotice.tsx, the bare CornerTab) has the bottom left rounded a little (the control radius).
// A window or dialog shows X (close), a card or tile the trash can (delete). The tab has colours of its own in every theme (themes.ts: cornerTab,
// cornerTabHover, onCornerTab): a red with a light symbol in light and dark mode, darker under the pointer in light mode, lighter in dark mode.
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx.ts";
import { Glyph } from "./Glyph.tsx";

/** The width of the tab and its least height, in CSS px: the 48 px target. */
export const CORNER_TAB_SIZE = 48;

/** X closes a window, dialog or overlay; the trash can deletes a card, tile or list item (the caller confirms in its own dialog). */
export type CornerTabKind = "close" | "delete";

export interface CornerTabAction {
  kind: CornerTabKind;
  /** Names the object: "Fenster „Extrudieren“ schließen", "Event „Weihnachten“ löschen". */
  label: string;
  onClick: () => void;
  testId?: string;
}

export interface CornerTabProps extends CornerTabAction {
  /** A separator line runs under the header the tab belongs to: its bottom-left corner is square then, otherwise (a card without a header) rounded a little. */
  line: boolean;
  /** Fills the height of the header row (default); false: a tab of its own size at the top of a card whose body grows. */
  stretch: boolean;
}

/** The button of the corner tab. Used through CornerTabHeader, and by a notice that can be closed (ErrorNotice.tsx); the one class of every corner action in the product. */
export function CornerTab({ kind, label, onClick, testId, line, stretch }: CornerTabProps) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      data-testid={testId}
      data-corner-tab={kind}
      className={cx(
        "inline-grid w-12 flex-none cursor-pointer place-items-center bg-corner-tab text-[18px] text-on-corner-tab",
        // The frame's corner (6 px) minus its 1 px border: the border runs on round the tab.
        "rounded-tr-[calc(var(--radius-card)-1px)]",
        line ? "rounded-bl-none" : "rounded-bl-ctl",
        stretch ? "min-h-12 self-stretch" : "h-12 self-start",
        "hover:bg-corner-tab-hover",
        // The ring lies inside the tab, in the symbol colour: it is visible on the fill in every theme and never cut by a frame that clips.
        "focus-visible:outline-2 focus-visible:outline-offset-[-5px] focus-visible:outline-on-corner-tab",
      )}
    >
      <Glyph name={kind === "close" ? "close" : "trash"} strokeWidth={kind === "close" ? 1.8 : 1.7} />
    </button>
  );
}

export interface CornerTabHeaderProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  action: CornerTabAction;
  /** The header (title, symbol); it takes the room left of the tab and wraps inside it. */
  children?: ReactNode;
  /** Class names of the wrapper around the children (padding, alignment). */
  contentClassName?: string;
}

/** The header row of a window or dialog: the title and, at its right end, the corner tab, with the separator line under both. The tab is at least 48 px high. */
export function CornerTabHeader({ action, children, className, contentClassName, ...rest }: CornerTabHeaderProps) {
  return (
    <div className={cx("flex min-h-12 flex-none items-stretch border-b border-line", className)} data-corner-header="line" {...rest}>
      <div className={cx("flex min-w-0 flex-1 items-center", contentClassName)}>{children}</div>
      <CornerTab {...action} line stretch />
    </div>
  );
}

export interface CornerTabFrameProps extends HTMLAttributes<HTMLDivElement> {
  /** window: the floating windows and dialogs; card: a note laid over content. */
  elevation?: "window" | "card";
  ref?: Ref<HTMLDivElement>;
}

/** The frame: surface, a closed 1 px outline with the card radius, a shadow. The header with the corner tab is the first child. */
export function CornerTabFrame({ elevation = "window", className, children, ...rest }: CornerTabFrameProps) {
  return (
    <div
      className={cx(
        "relative rounded-card border border-line-strong bg-surface text-fg",
        elevation === "window" ? "shadow-[0_4px_12px_rgb(0_0_0/0.16)]" : "shadow-card",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
