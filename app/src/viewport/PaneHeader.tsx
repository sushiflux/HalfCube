// The header of a view of the multi-view: 30 px high, over the view's canvas. It holds the name of the view as a menu button ("Diese
// Ansicht zeigt": the perspective view or one of the six standard views, and "Diese Ansicht allein zeigen"), the projection as muted
// text, "gekoppelt" with a chain link while the direction is held, and on the right the button that shows this view alone or all views
// again; while a section is shown a button before it switches the cut off for this view alone. The header of the active view carries a surface fill and a straight accent line on its bottom edge, like a tab. A double
// click on the name shows the view alone. While a sketch is open the name and the button stay in place and do nothing (their tip says why).
import { useRef, useState } from "react";
import { useT } from "../i18n/runtime.ts";
import { cx } from "../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuSeparator } from "../ui/FloatingMenu.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { Tip } from "../ui/Tip.tsx";
import { HEADER_HEIGHT, projectionOfTitle } from "./pane-chrome.ts";
import { contentProjection, viewContents, type PaneTitle, type ViewContent } from "./view-layout.ts";

export interface PaneHeaderProps {
  slot: number;
  /** What the view shows according to the layout (the menu's chosen entry). */
  content: ViewContent;
  /** What the name says, derived from the camera (a standard view turned away says "Perspektive" or "Orthografisch"). */
  title: PaneTitle;
  /** The header of the active view of several. */
  active: boolean;
  /** The direction is held (a coupled standard view). */
  locked: boolean;
  /** The button on the right: show this view alone, or show all views again. */
  soloAction: "solo" | "all";
  /** Why the name and the button do nothing now (an open sketch); undefined = they work. */
  disabledReason: string | undefined;
  /** Whether the section cuts this view; null: there is none, and no button for it. */
  section: boolean | null;
  onContent: (content: ViewContent) => void;
  onSection: (on: boolean) => void;
  onSolo: () => void;
}

export function PaneHeader({ slot, content, title, active, locked, soloAction, disabledReason, section, onContent, onSection, onSolo }: PaneHeaderProps) {
  const t = useT();
  // The button the open menu belongs to (null = closed); it is taken when the menu opens, never read while drawing.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;
  const button = useRef<HTMLButtonElement>(null);
  const name = t(`viewport.multi.contents.${title}`);
  const sub = t(`viewport.multi.projSub.${projectionOfTitle(title)}`);
  const soloLabel = soloAction === "all" ? t("viewport.multi.showAll") : t("viewport.multi.showAlone");
  const disabled = disabledReason !== undefined;

  const close = (focusBack: boolean) => {
    setAnchor(null);
    if (focusBack) button.current?.focus();
  };
  const choose = (next: ViewContent) => {
    close(true);
    if (next !== content) onContent(next);
  };

  return (
    <div
      data-overlay=""
      data-testid={`view-header-${slot}`}
      data-active={active || undefined}
      className={cx("relative z-[2] flex flex-none items-center gap-2.5 border-b border-line pr-1 pl-3 text-fg", active ? "bg-primary-soft" : "bg-surface")}
      style={{ height: HEADER_HEIGHT }}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={disabled || undefined}
        aria-label={t("viewport.multi.paneName", { name })}
        data-testid={`view-name-${slot}`}
        data-title={title}
        onClick={() => !disabled && setAnchor((a) => (a ? null : button.current))}
        onDoubleClick={() => !disabled && onSolo()}
        onKeyDown={(event) => {
          if (disabled || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
          event.preventDefault();
          setAnchor(button.current);
        }}
        className={cx(
          "-ml-1 inline-flex h-6 items-center gap-1 rounded-ctl px-1 text-[13px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary",
          active ? "font-semibold" : "font-medium",
          disabled ? "cursor-default" : "cursor-pointer",
          open && "bg-surface-2",
        )}
      >
        {name}
        <span aria-hidden="true" className="text-[14px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
      <span data-testid={`view-projection-${slot}`} className="text-[12px] text-muted">
        {sub}
      </span>
      {locked ? (
        <span data-testid={`view-coupled-${slot}`} className="inline-flex items-center gap-[3px] text-[11.5px] font-medium text-muted">
          <span aria-hidden="true" className="text-[14px]">
            <Glyph name="link" />
          </span>
          {t("viewport.multi.coupled")}
        </span>
      ) : null}
      <span className="flex-1" />
      {section !== null ? (
        <Tip label={t(section ? "main.analysis.section.viewOff" : "main.analysis.section.viewOn")} side="bottom" align="end">
          <button
            type="button"
            aria-label={t("main.analysis.section.viewSwitch")}
            aria-pressed={section}
            data-testid={`view-section-${slot}`}
            onClick={() => onSection(!section)}
            className={cx(
              "relative grid size-6 cursor-pointer place-items-center rounded-ctl text-[18px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary",
              section ? "bg-surface-2 text-fg" : "text-muted",
            )}
          >
            <Glyph name="fnSection" />
            {/* Off: the sign is crossed out, so the state does not hang on a shade alone. */}
            {section ? null : <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 h-[2px] w-[22px] -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-fg ring-1 ring-surface" />}
          </button>
        </Tip>
      ) : null}
      <Tip label={disabledReason ?? soloLabel} side="bottom" align="end">
        <button
          type="button"
          aria-label={soloLabel}
          aria-disabled={disabled || undefined}
          data-testid={`view-solo-${slot}`}
          data-action={soloAction}
          onClick={() => !disabled && onSolo()}
          className={cx(
            "grid size-6 place-items-center rounded-ctl text-[16px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-primary",
            disabled ? "cursor-default opacity-40" : "cursor-pointer",
          )}
        >
          <Glyph name={soloAction === "all" ? "arrowsMinimize" : "arrowsMaximize"} />
        </button>
      </Tip>
      {active ? <span aria-hidden="true" data-testid="view-active-line" className="pointer-events-none absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
      {anchor ? (
        <FloatingMenu anchor={{ el: anchor }} label={t("viewport.multi.paneMenu")} width={264} testId={`view-menu-${slot}`} onClose={close}>
          <MenuHeading>{t("viewport.multi.paneMenu")}</MenuHeading>
          {viewContents.map((c) => (
            <MenuItem
              key={c}
              role="menuitemradio"
              label={t(`viewport.multi.contents.${c}`)}
              hint={t(`viewport.multi.projSub.${contentProjection(c)}`)}
              icon={<Glyph name={contentProjection(c) === "perspective" ? "projPerspective" : "projOrthographic"} />}
              checked={c === content}
              testId={`view-option-${c}`}
              onSelect={() => choose(c)}
            />
          ))}
          <MenuSeparator />
          <MenuItem
            label={soloLabel}
            hint={soloAction === "all" ? t("viewport.multi.showAllHint") : t("viewport.multi.showAloneHint")}
            icon={<Glyph name={soloAction === "all" ? "arrowsMinimize" : "arrowsMaximize"} />}
            testId={`view-menu-solo-${slot}`}
            onSelect={() => {
              close(true);
              onSolo();
            }}
          />
        </FloatingMenu>
      ) : null}
    </div>
  );
}
