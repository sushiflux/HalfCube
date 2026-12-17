// What is drawn for grouped steps in the timeline: the strip of a group (its name and count, the plus or minus that unfolds it, its steps), the menu of a
// group and the entry "Gruppieren" of the menu of a step. What a group does is decided in use-timeline-arrange.tsx; these only draw it and call back.
import type { ReactNode } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu } from "../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { KeyCap } from "../../ui/KeyCap.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { LayoutGroup } from "./timeline-layout.ts";
import { groupCount } from "./timeline-layout.ts";

export interface GroupStripProps {
  group: LayoutGroup;
  /** One of the group's steps is chosen (a click on it), so the strip is framed in the accent colour. */
  chosen: boolean;
  /** The group's name is being typed (the field floats over the strip). */
  renaming: boolean;
  /** The words of the tooltip of a failed group (collapsed), or null. */
  failedText: string | null;
  onToggle: () => void;
  onMenu: (at: { x: number; y: number }) => void;
  onRename: () => void;
  onGroupKey: (event: React.KeyboardEvent<HTMLElement>) => void;
  /** A press on the strip's head that may become a drag of the whole group. */
  onPress?: ((event: React.PointerEvent) => void) | undefined;
  /** The colours of the components its steps belong to, each once (an assembly): the stroke under the folded strip. */
  strokes?: readonly string[] | undefined;
  /** One of its steps belongs to the component that is chosen in the browser tree. */
  highlighted?: boolean;
  /** The steps of the group, drawn by the timeline (only when the strip is unfolded). */
  children: ReactNode;
}

/**
 * The strip of a group: a framed row like the sketch with its plus. The name and the count are always there (also when the timeline shows icons only),
 * the plus or minus unfolds the steps, and a collapsed group with a failed step has a red frame and a red dot, never colour alone: the tooltip and the label
 * say it too.
 */
export function GroupStrip({ group, chosen, renaming, failedText, onToggle, onMenu, onRename, onGroupKey, onPress, strokes, highlighted = false, children }: GroupStripProps) {
  const t = useT();
  const failed = !group.open && group.failed.length > 0;
  const count = groupCount(group);
  const total = group.members.length;
  const countText = count.partial ? t("steps.timeline.groupCountPartial", { built: count.built, total: count.total }) : String(count.total);
  // The strip keeps one width wherever the rollback marker stands: the count has room for its longest form ("built of total") from the start.
  const countRoom = t("steps.timeline.groupCountPartial", { built: count.total, total: count.total });
  const header = (
    <button
      type="button"
      aria-label={t("steps.timeline.groupLabel", { name: group.name, count: total })}
      aria-expanded={group.open}
      aria-keyshortcuts="F2"
      data-testid={`timeline-group-${group.id}`}
      data-state={failed ? "error" : undefined}
      onClick={(event) => {
        // A press of Enter arrives as a click without a position: it unfolds; a click with the pointer only takes the focus (a double click unfolds).
        if (event.detail === 0) onToggle();
      }}
      onDoubleClick={onToggle}
      onPointerDown={onPress}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          onMenu({ x: rect.left, y: rect.top });
        } else if (event.key === "F2") {
          event.preventDefault();
          onRename();
        } else onGroupKey(event);
      }}
      className={cx("relative inline-flex h-[22px] flex-none cursor-pointer items-center gap-1.5 pr-1.5 pl-2 text-[12px] whitespace-nowrap text-fg", chosen && "bg-primary-soft")}
    >
      <span className="flex text-[15px]">
        <Glyph name={"stepGroup" satisfies GlyphName} />
      </span>
      <span className={cx("font-semibold", renaming && "invisible")}>{group.name}</span>
      <span
        data-testid={`timeline-group-count-${group.id}`}
        data-room={countRoom}
        className="inline-block rounded-full bg-surface-2 px-1.5 text-center text-[11px] leading-[16px] font-semibold text-muted tabular-nums before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-room)]"
      >
        {countText}
      </span>
      {failed ? <span aria-hidden="true" className="absolute top-px right-px size-2 rounded-full border-[1.5px] border-surface bg-error" /> : null}
    </button>
  );
  return (
    <div
      role="group"
      aria-label={t("steps.timeline.groupLabel", { name: group.name, count: total })}
      data-testid={`timeline-group-strip-${group.id}`}
      data-open={group.open || undefined}
      data-state={failed ? "error" : undefined}
      className={cx(
        "relative inline-flex h-6 flex-none rounded-sm border bg-surface",
        failed ? "border-[1.5px] border-error" : group.open || chosen ? "border-primary" : "border-line-strong",
        highlighted && !group.open && "outline-2 outline-primary",
      )}
    >
      {failed && failedText ? (
        <Tip label={failedText} side="top" fixed>
          {header}
        </Tip>
      ) : (
        header
      )}
      <button
        type="button"
        aria-expanded={group.open}
        aria-label={t(group.open ? "steps.timeline.groupCloseLabel" : "steps.timeline.groupOpenLabel", { name: group.name })}
        data-testid={`timeline-group-expand-${group.id}`}
        onClick={onToggle}
        className="relative grid h-[22px] w-4 cursor-pointer place-items-center border-l border-line-strong bg-transparent text-[12px] text-muted before:absolute before:-inset-x-[5px] before:-inset-y-[4px] before:content-[''] hover:text-fg"
      >
        <span className={group.open ? "text-primary" : ""}>
          <Glyph name={group.open ? "minus" : "plus"} />
        </span>
      </button>
      {group.open ? <div className="inline-flex" data-testid={`timeline-group-steps-${group.id}`}>{children}</div> : null}
      {group.open && !strokes ? <span aria-hidden="true" className="pointer-events-none absolute right-0 bottom-0 left-0 h-0.5 bg-primary" /> : null}
      {!group.open && strokes ? (
        <span aria-hidden="true" data-testid={`timeline-group-stroke-${group.id}`} className="pointer-events-none absolute right-0 bottom-0 left-0 flex h-[3px]">
          {strokes.map((colour) => (
            <span key={colour} className="flex-1" style={{ background: colour }} />
          ))}
        </span>
      ) : null}
    </div>
  );
}

// ---- the menus -----------------------------------------------------------------------------------------------------------------------------

/** One entry of the menus of the timeline's steps and groups, in the look of the editing entries. A reason makes it off, with the reason as its tooltip. */
export function MenuRow({ testId, glyph, label, keys, reason, onSelect }: { testId: string; glyph: GlyphName; label: string; keys?: string; reason?: string | null; onSelect: () => void }) {
  const blocked = reason !== undefined && reason !== null;
  return (
    <div role="none">
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        data-edit-item=""
        aria-disabled={blocked || undefined}
        aria-description={blocked ? reason : undefined}
        data-testid={testId}
        data-tip={blocked ? reason : ""}
        data-align="start"
        data-side="bottom"
        onClick={() => {
          if (!blocked) onSelect();
        }}
        className={cx(
          "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left [--hc-tip-max:260px]",
          "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
          blocked
            ? "cursor-not-allowed text-muted focus-visible:before:block focus-visible:outline-none"
            : "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:before:block focus-visible:outline-none",
        )}
      >
        <span className={cx("text-[18px] text-muted", blocked && "opacity-60")}>
          <Glyph name={glyph} />
        </span>
        <span className={cx("flex-1", blocked && "opacity-60")}>{label}</span>
        {keys ? <KeyCap className="shrink-0">{keys}</KeyCap> : null}
      </button>
    </div>
  );
}

/** The entry "Gruppieren" of the menu of a step: off, with the reason, when the chosen steps cannot be grouped. */
export function GroupEntry({ reason, onSelect, separatorFirst = true }: { reason: string | null; onSelect: () => void; separatorFirst?: boolean }) {
  const t = useT();
  return (
    <>
      {separatorFirst ? <div role="separator" className="my-1 h-px bg-line" /> : null}
      <MenuRow testId="edit-menu-group" glyph="stepGroup" label={t("steps.timeline.menuGroup")} keys={t("steps.timeline.menuGroupKeys")} reason={reason} onSelect={onSelect} />
    </>
  );
}

/** The menu of a group (right button, menu key, Shift + F10 on its strip). */
export function GroupMenu({ at, name, open, onClose, onRename, onToggle, onUngroup, onComponent }: { at: { x: number; y: number }; name: string; open: boolean; onClose: (focusBack: boolean) => void; onRename: () => void; onToggle: () => void; onUngroup: () => void; onComponent?: (() => void) | undefined }) {
  const t = useT();
  const take = (action: () => void) => () => {
    onClose(false);
    action();
  };
  return (
    <FloatingMenu anchor={at} label={t("steps.timeline.groupMenuLabel", { name })} width={280} testId="group-menu" onClose={onClose}>
      <MenuRow testId="group-menu-rename" glyph="pencil" label={t("steps.timeline.menuRename")} keys="F2" onSelect={take(onRename)} />
      <MenuRow testId="group-menu-toggle" glyph={open ? "minus" : "plus"} label={t(open ? "steps.timeline.menuGroupClose" : "steps.timeline.menuGroupOpen")} onSelect={take(onToggle)} />
      <div role="separator" className="my-1 h-px bg-line" />
      <MenuRow testId="group-menu-ungroup" glyph="stepGroup" label={t("steps.timeline.menuUngroup")} onSelect={take(onUngroup)} />
      {onComponent ? <MenuRow testId="group-menu-component" glyph="newComponent" label={t("steps.component.menuFromGroup")} onSelect={take(onComponent)} /> : null}
    </FloatingMenu>
  );
}
