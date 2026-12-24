// The entries of the context menu of a component and of a body that are about components, and the list a component is chosen from ("In Komponente verschieben",
// "Gehört zu"). They only draw and call back; use-components.tsx runs the commands. The entries have the look of the editing entries of a body row
// (StepEdit.tsx) because they stand in the same menu.
import type { ReactNode } from "react";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, type MenuAnchor } from "../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { KeyCap } from "../../ui/KeyCap.tsx";
import type { ComponentChoice } from "./component-model.ts";

export type ComponentAction = "activate" | "isolate" | "hide" | "show" | "new" | "moveTo" | "rename" | "properties" | "dissolve" | "delete" | "fromBodies" | "lookFile" | "takeOver" | "otherFile" | "takeOverAll" | "openFile" | "detach" | PartAction;
/** What can be done with a part that can be put in several times (part-rows.ts). */
export type PartAction = "selectEqual" | "copyPart" | "pastePart" | "copyIndependent" | "makeIndependent" | "hold" | "release" | "putBack" | "movePart";

export interface ComponentEntry {
  action: ComponentAction;
  label: string;
  /** The symbol; the entry "Aktivieren" has the filled circle of the tree instead. */
  glyph?: GlyphName;
  /** A line above the entry. */
  line?: boolean;
  destructive?: boolean;
  /** Opens another list (a chevron at the end). */
  more?: boolean;
  keys?: string;
  /** Why the entry cannot be used now; it stays in place and says so in its tooltip. */
  blocked?: string | undefined;
}

export function ComponentEntries({ entries, onRun }: { entries: readonly ComponentEntry[]; onRun: (action: ComponentAction) => void }) {
  return (
    <>
      {entries.map((entry) => {
        const blocked = entry.blocked !== undefined;
        return (
          <div key={entry.action} role="none">
            {entry.line ? <div role="separator" className="my-1 h-px bg-line" /> : null}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-edit-item=""
              data-testid={`component-menu-${entry.action}`}
              aria-haspopup={entry.more ? "menu" : undefined}
              aria-disabled={blocked || undefined}
              aria-description={entry.blocked}
              data-tip={entry.blocked ?? ""}
              data-align="start"
              data-side="bottom"
              onClick={() => {
                if (!blocked) onRun(entry.action);
              }}
              className={cx(
                "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left text-[13px] font-medium [--hc-tip-max:260px]",
                "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
                blocked
                  ? "cursor-not-allowed text-muted focus-visible:before:block focus-visible:outline-none"
                  : "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:before:block focus-visible:outline-none",
              )}
            >
              <span aria-hidden="true" className={cx("grid w-[18px] place-items-center text-[18px]", entry.destructive && !blocked ? "text-destructive" : "text-muted", blocked && "opacity-60")}>
                {entry.glyph ? <Glyph name={entry.glyph} /> : <span className="grid size-3 place-items-center rounded-full border-[1.5px] border-primary after:size-1.5 after:rounded-full after:bg-primary after:content-['']" />}
              </span>
              <span className={cx("flex-1", blocked && "opacity-60")}>{entry.label}</span>
              {entry.keys ? <KeyCap className="shrink-0">{entry.keys}</KeyCap> : null}
              {entry.more ? (
                <span aria-hidden="true" className="flex text-[15px] text-muted">
                  <Glyph name="chevronRight" />
                </span>
              ) : null}
            </button>
          </div>
        );
      })}
    </>
  );
}

export interface ComponentListMenuProps {
  anchor: MenuAnchor;
  label: string;
  /** A line over the list: what is being moved. */
  heading?: ReactNode;
  choices: readonly ComponentChoice[];
  /** The chosen one: marked with a check, and where the focus starts. */
  value: string | null;
  /** Why a component cannot be chosen, in words; null: it can. */
  blockedOf?: (id: string) => string | null;
  width?: number;
  onPick: (id: string) => void;
  onClose: (focusBack: boolean) => void;
}

/** The components as a list to choose one from, indented like the tree, each with its colour line. */
export function ComponentListMenu({ anchor, label, heading, choices, value, blockedOf, width = 276, onPick, onClose }: ComponentListMenuProps) {
  return (
    <FloatingMenu anchor={anchor} label={label} width={width} testId="component-list" onClose={onClose}>
      {heading ? <div className="px-3 pt-1 pb-1.5 text-[11.5px] font-semibold text-muted">{heading}</div> : null}
      {choices.map((choice) => {
        const blocked = blockedOf?.(choice.id) ?? null;
        const chosen = choice.id === value;
        return (
          <button
            key={choice.id}
            type="button"
            role={value === null ? "menuitem" : "menuitemradio"}
            aria-checked={value === null ? undefined : chosen}
            aria-disabled={blocked !== null || undefined}
            aria-description={blocked ?? undefined}
            tabIndex={-1}
            data-testid={`component-choice-${choice.id}`}
            data-tip={blocked ?? ""}
            data-align="start"
            data-side="bottom"
            onClick={() => {
              if (blocked !== null) return;
              onClose(true);
              onPick(choice.id);
            }}
            style={{ paddingLeft: 12 + choice.depth * 14 }}
            className={cx(
              "hc-tipbox relative flex min-h-[26px] w-full items-center gap-2 py-0.5 pr-2.5 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              chosen ? "font-semibold" : "font-medium",
              blocked === null ? "cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2" : "cursor-not-allowed text-muted",
            )}
          >
            <span aria-hidden="true" className="absolute top-[5px] bottom-[5px] w-[3px]" style={{ left: 5 + choice.depth * 14, background: choice.line }} />
            <span aria-hidden="true" className={cx("flex text-[16px] text-muted", blocked !== null && "opacity-60")}>
              <Glyph name="component" />
            </span>
            <span className={cx("min-w-0 flex-1 [overflow-wrap:anywhere]", blocked !== null && "opacity-60")}>{choice.name}</span>
            {chosen ? (
              <span aria-hidden="true" className="flex text-[16px] text-primary">
                <Glyph name="check" />
              </span>
            ) : null}
          </button>
        );
      })}
    </FloatingMenu>
  );
}
