// The toolbar (tabs on top, tool groups with their names below them, and on the right of the sketch tab "Skizze beenden" (it sits in the
// sketch palette as well). The body tab is built from the toolbar register (toolbar-registry.ts): each group shows its most used tools as
// buttons and holds the others in a menu under its name. Tools that do not exist yet are shown quietly disabled with a tooltip, never as live
// buttons that do nothing. Where the words of a language need more than the width of the window, buttons move into the menu of their group
// (toolbar-fit.ts), so the row keeps its height. The sketch tab hands its space to `sketchTools`, which brings its own groups (sketch/SketchToolbar.tsx) built
// with the same group component.
import { Fragment, useRef, useState, type ReactNode } from "react";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, MenuItem, MenuSeparator } from "../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../../ui/pointer-focus.ts";
import { Tip } from "../../ui/Tip.tsx";
import { useMenuToolHelp, useToolHelp } from "../../help/ToolHelp.tsx";
import type { HelpTab } from "../../help/tool-help.ts";
import { MENU_COLUMN_PX, menuColumns } from "./menu-columns.ts";
import { bodyGroups, layoutGroups, menuHint, menuSections, toolViews, type ToolbarWiring } from "./toolbar-registry.ts";
import type { GroupLayout, ToolbarTab, ToolView } from "./toolbar-types.ts";
import { useToolbarFit } from "./use-toolbar-fit.ts";
import { WorkspaceButton } from "./WorkspaceButton.tsx";
import type { Workspace } from "./workspace-lock.ts";

export type { ToolbarTab } from "./toolbar-types.ts";

export interface ToolProps {
  glyph: GlyphName;
  label: string;
  testId: string;
  onClick?: () => void;
  /** Why the tool cannot be used right now; the tool is then disabled and this is its tooltip. */
  unavailable?: string;
  /** The tool's command is running (shown as the highlighted tool). */
  active?: boolean;
  tip?: string;
  /** The help card of the tool (help/ToolHelp.tsx): the tab and id name the tool, the key is the one the interface shows for it. A tool without a card text keeps its tooltip. */
  help?: { tab: HelpTab; id: string; key?: string | undefined };
  /** The live helper's mark: the hint that points at this tool (data-hint, help/live-helper-model.ts). */
  hint?: string;
}

/** The gap between a button and its menu, and the margin a menu keeps to the window (as ui/menu-placement.ts). */
const MENU_GAP_PX = 10;
const MENU_MARGIN_PX = 8;

const TOOL_BUTTON = "relative flex min-w-14 flex-col items-center justify-center gap-0.5 rounded-ctl px-[5px] py-px text-[11.5px] leading-[14px] font-medium whitespace-nowrap";

export function Tool({ glyph, label, testId, onClick, unavailable, active, tip, help, hint }: ToolProps) {
  const disabled = unavailable !== undefined;
  const card = useToolHelp(help?.tab ?? "body", help?.id ?? "", label, help?.key);
  // The card replaces the tooltip while the tool can be used; a tool that cannot be used keeps the tooltip that says why.
  const cardOn = card !== null && !disabled && card.replacesTip;
  return (
    <Tip label={cardOn ? "" : (unavailable ?? tip ?? label)} align="start" className="self-stretch" fixed>
      <button
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-pressed={active === undefined ? undefined : active}
        aria-describedby={cardOn ? card.describedBy : undefined}
        onMouseDown={releaseFocusOnPress}
        {...(cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur } : {})}
        onClick={() => {
          if (cardOn) card.handlers.onClick();
          onClick?.();
        }}
        data-testid={testId}
        data-row-tool={help?.id}
        data-hint={hint}
        className={cx(TOOL_BUTTON, disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2", active ? "bg-primary-soft" : "")}
      >
        <span className={cx("flex text-[22px] leading-none", active ? "text-primary" : "text-fg")}>
          <Glyph name={glyph} />
        </span>
        <span>{label}</span>
        {active ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 rounded-b-ctl bg-primary" /> : null}
      </button>
    </Tip>
  );
}

/** A tool with a small chevron that opens its menu under it (the window shows the menu; the click hands over the button's rectangle). */
export function MenuTool({ glyph, label, testId, tip, open, onOpen, unavailable, help }: { glyph: GlyphName; label: string; testId: string; tip?: string; open: boolean; onOpen: (anchor: DOMRect) => void; unavailable?: string; help?: ToolProps["help"] }) {
  const disabled = unavailable !== undefined;
  const card = useToolHelp(help?.tab ?? "body", help?.id ?? "", label, help?.key);
  const cardOn = card !== null && !disabled && card.replacesTip;
  return (
    <Tip label={cardOn ? "" : (unavailable ?? tip ?? label)} align="start" className="self-stretch" fixed>
      <button
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-describedby={cardOn ? card.describedBy : undefined}
        data-testid={testId}
        data-row-tool={help?.id}
        onMouseDown={releaseFocusOnPress}
        {...(cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur } : {})}
        onClick={(e) => {
          if (cardOn) card.handlers.onClick();
          onOpen(e.currentTarget.getBoundingClientRect());
        }}
        className={cx(TOOL_BUTTON, disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2", open && "bg-surface-2")}
      >
        <span className="flex text-[22px] leading-none text-fg">
          <Glyph name={glyph} />
        </span>
        <span>{label}</span>
        <span aria-hidden="true" className="absolute top-[5px] right-px text-[13px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
    </Tip>
  );
}

/** A small icon button of a grid (the constraints of the sketch tab): the name is its tooltip and its accessible name. */
export function CompactTool({ glyph, label, testId, onClick, unavailable, active, help }: Pick<ToolProps, "glyph" | "label" | "testId" | "onClick" | "unavailable" | "active" | "help">) {
  const off = unavailable !== undefined;
  const card = useToolHelp(help?.tab ?? "body", help?.id ?? "", label, help?.key);
  const cardOn = card !== null && !off && card.replacesTip;
  return (
    <Tip label={cardOn ? "" : (unavailable ?? label)} align="start" fixed>
      <button
        type="button"
        disabled={off}
        aria-label={label}
        aria-pressed={active === undefined ? undefined : active}
        aria-describedby={cardOn ? card.describedBy : undefined}
        data-testid={testId}
        onMouseDown={releaseFocusOnPress}
        {...(cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur } : {})}
        onClick={() => {
          if (cardOn) card.handlers.onClick();
          onClick?.();
        }}
        className={cx(
          "relative grid size-[21px] place-items-center rounded-ctl text-[15px]",
          off ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2",
          active ? "bg-primary-soft text-primary" : "text-fg",
        )}
      >
        <Glyph name={glyph} />
        {active ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 rounded-b-ctl bg-primary" /> : null}
      </button>
    </Tip>
  );
}

/** The name of a group; its width is measured to fit the row (use-toolbar-fit.ts). */
const GroupName = ({ id, children }: { id: string; children: string }) => <span data-row-name={id}>{children}</span>;

/**
 * A group of the tool row. Its paddings, gaps and divider are counted in toolbar-fit.ts too. The dividers sit on the right of a group that another group follows (with the same 8 px on either side as before), so a group
 * that has to wrap into a second line (longer words of another language) starts at the left edge of the row like the first one.
 */
export function Group({ id, name, children, className, nameControl, hint }: { id: string; name: string; children: ReactNode; className?: string; nameControl?: ReactNode; hint?: string }) {
  return (
    <div role="group" aria-label={name} data-hint={hint} className={cx("flex flex-col pr-2 has-[+[role=group]]:mr-2 has-[+[role=group]]:border-r has-[+[role=group]]:border-line", className)}>
      <div className="flex flex-1 gap-px">{children}</div>
      {nameControl ?? <div className="text-center text-[11px] leading-[14px] font-medium text-muted">
          <GroupName id={id}>{name}</GroupName>
        </div>}
    </div>
  );
}

/** One tool as the button it is drawn as. */
function ToolButton({ view, helpTab }: { view: ToolView; helpTab: HelpTab }) {
  const { state } = view;
  const common = { glyph: view.glyph, label: view.label, testId: view.testId, ...(state.unavailable !== undefined ? { unavailable: state.unavailable } : {}) };
  const run = state.run;
  const help = { tab: helpTab, id: view.id, key: view.key };
  // The live helper's first hint of the main window points at the tool that starts a sketch.
  const hint = helpTab === "body" && view.id === "sketch" ? "start" : undefined;
  if (view.variant === "menu") return <MenuTool {...common} help={help} {...(view.tip ? { tip: view.tip } : {})} open={state.open === true} onOpen={(anchor) => run?.(anchor)} />;
  const click = run ? () => run(new DOMRect()) : undefined;
  if (view.compact) return <CompactTool {...common} help={help} {...(click ? { onClick: click } : {})} {...(state.active !== undefined ? { active: state.active } : {})} />;
  return <Tool {...common} help={help} {...(hint ? { hint } : {})} {...(view.tip ? { tip: view.tip } : {})} {...(click ? { onClick: click } : {})} {...(state.active !== undefined ? { active: state.active } : {})} />;
}

/** One entry of a group's menu. A tool with a help card gets the card beside the menu while the pointer or the keyboard focus rests on the entry. */
function ToolMenuItem({ view, helpTab, onSelect }: { view: ToolView; helpTab: HelpTab; onSelect: () => void }) {
  const card = useMenuToolHelp(helpTab, view.id, view.label, view.key);
  const disabled = view.state.unavailable !== undefined;
  const cardOn = card !== null && !disabled && card.replacesTip;
  return (
    <MenuItem
      label={view.label}
      hint={menuHint(view)}
      // The running tool is marked in the menu as its button would be in the row.
      {...(view.state.active ? { role: "menuitemradio" as const, checked: true } : {})}
      keyLabel={view.key}
      icon={<Glyph name={view.glyph} />}
      disabled={disabled}
      testId={`toolmenu-${view.id}`}
      help={cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur, "aria-describedby": card.describedBy } : undefined}
      onSelect={() => {
        if (cardOn) card.handlers.onClick();
        onSelect();
      }}
    />
  );
}

/** The text under a group's tools that opens the menu of the other tools of the group. */
function GroupMenu({ layout, name, helpTab }: { layout: GroupLayout; name: string; helpTab: HelpTab }) {
  const t = useT();
  // The button the menu hangs under while it is open; null while it is closed.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;
  // A tool of the menu that is running shows at the name, as a button in the row would show it. Only the colours change, never the width.
  const running = layout.menu.find((view) => view.state.active);
  const label = running ? t("main.toolbar.moreToolsRunning", { group: name, tool: running.label }) : t("main.toolbar.moreTools", { group: name });
  // The families of the menu in as few columns as the room under the button asks for (menu-columns.ts); worked out when it is open.
  const columns = anchor
    ? menuColumns(
        menuSections(layout.menu).map((section) => section.map((view) => ({ view, hint: menuHint(view) !== undefined }))),
        window.innerHeight - anchor.getBoundingClientRect().bottom - MENU_GAP_PX,
        Math.max(1, Math.floor((window.innerWidth - 2 * MENU_MARGIN_PX) / MENU_COLUMN_PX)),
      )
    : [];
  return (
    <>
      <Tip label={label} align="start" className="w-full" fixed>
        <button
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid={`toolgroup-${layout.id}-menu`}
          onClick={(event) => {
            const el = event.currentTarget;
            setAnchor((on) => (on ? null : el));
          }}
          className={cx(
            "relative flex h-[14px] w-full min-w-max cursor-pointer items-center justify-center gap-0.5 rounded-ctl text-[11px] leading-[14px] font-medium hover:text-fg",
            "focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary",
            // The hit area reaches over the tools' lower edge, so the 14 px line is easy to hit. It stays inside the button's width: a
            // pseudo-element sticking out sideways counts as overflow (scrollWidth 4 px over clientWidth) in a group only as wide as its tools.
            "after:absolute after:-top-1.5 after:right-0 after:bottom-0 after:left-0 after:content-['']",
            running ? "bg-primary-soft text-fg" : open ? "text-fg" : "text-muted",
          )}
          data-running={running?.id}
        >
          <GroupName id={layout.id}>{name}</GroupName>
          <span aria-hidden="true" className="text-[12px]">
            <Glyph name="chevronDown" />
          </span>
          {running ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 rounded-b-ctl bg-primary" /> : null}
        </button>
      </Tip>
      {anchor ? (
        <FloatingMenu
          anchor={{ el: anchor }}
          label={label}
          width={Math.max(1, columns.length) * MENU_COLUMN_PX}
          testId={`toolgroup-${layout.id}-list`}
          onClose={(focusBack) => {
            setAnchor(null);
            if (focusBack) anchor.focus();
          }}
        >
          <div className="flex">
            {columns.map((column, c) => (
              <div key={column[0]![0]!.view.id} data-menu-column="" className={cx("min-w-0 flex-1", c > 0 && "border-l border-line")}>
                {column.map((section, index) => (
                  <Fragment key={section[0]!.view.id}>
                    {index > 0 ? <MenuSeparator /> : null}
                    {section.map(({ view }) => (
                      <ToolMenuItem
                        key={view.id}
                        view={view}
                        helpTab={helpTab}
                        onSelect={() => {
                          setAnchor(null);
                          view.state.run?.(anchor.getBoundingClientRect());
                        }}
                      />
                    ))}
                  </Fragment>
                ))}
              </div>
            ))}
          </div>
        </FloatingMenu>
      ) : null}
    </>
  );
}

/** The groups of a tab, drawn: the buttons of each, and under its name the menu of the others (when it has any). */
/** `helpTab` is the tab the tools belong to: the cards of the sketch tab's tools and of the body tab's tools have different words (the fillet exists in both). */
export function ToolGroups({ groups, helpTab = "body" }: { groups: readonly GroupLayout[]; helpTab?: HelpTab }) {
  const t = useT();
  return (
    <>
      {groups.map((layout) => {
        const name = t(layout.labelKey);
        const buttons = layout.buttons.map((view) => <ToolButton key={view.id} view={view} helpTab={helpTab} />);
        return (
          <Group key={layout.id} id={layout.id} name={name} {...(helpTab === "sketch" && layout.id === "create" ? { hint: "draw" } : layout.id === "camera" ? { hint: "renderCamera" } : {})} {...(layout.compact ? { className: "min-w-0" } : {})} {...(layout.menu.length > 0 ? { nameControl: <GroupMenu layout={layout} name={name} helpTab={helpTab} /> } : {})}>
            {layout.compact ? (
              <div className="grid grid-cols-4 grid-rows-2 content-center" role="group" aria-label={name}>
                {buttons}
              </div>
            ) : (
              buttons
            )}
          </Group>
        );
      })}
    </>
  );
}

export interface ToolbarProps {
  tab: ToolbarTab;
  /** What the tools of the body tab need to know of the window. */
  wiring: ToolbarWiring;
  onFinishSketch: () => void;
  finishing: boolean;
  /** The sketch tools with their groups, shown in the sketch tab. */
  sketchTools: ReactNode;
  /** The workspace of the window, the change of it and why it cannot be changed now (null: it can). */
  onWorkspace: (mode: Workspace) => void;
  workspaceBlocked: string | null;
  /** What sits at the right end of the tab row (the split button "3D drucken"); it takes no width from the tool row below. */
  tabRowEnd?: ReactNode;
  /** What stands at the right end of the tool row (the button that makes a picture); it keeps its width, the groups share the rest. */
  rowEnd?: ReactNode;
}

export function Toolbar({ tab, wiring, onFinishSketch, finishing, sketchTools, onWorkspace, workspaceBlocked, tabRowEnd, rowEnd }: ToolbarProps) {
  const t = useT();
  const sketching = tab === "sketch";
  const row = useRef<HTMLDivElement>(null);
  const workspace = wiring.workspace ?? "design";
  // The animation, the render and the drawing workspace have one tab each.
  const single = workspace === "design" ? null : workspace;
  // A sketch on a sheet: its tab stands beside the one of the sheet, as it stands beside "Körper" in the design workspace.
  const sheetSketch = sketching && single === "drawing";
  const own = sheetSketch ? null : single ? layoutGroups(single, toolViews(single, { ...wiring, t })) : sketching ? null : bodyGroups({ ...wiring, t });
  const groups = useToolbarFit(row, own, (group) => t(group.labelKey));
  // The other workspaces have their one tab; the design workspace the body tab and, while a sketch is open, the sketch tab.
  const tabs: readonly ToolbarTab[] = sheetSketch ? ["drawing", "sketch"] : single ? [single] : sketching ? ["body", "sketch"] : ["body"];
  const tabName: Record<ToolbarTab, string> = { body: t("main.toolbar.tabBody"), sketch: t("main.toolbar.tabSketch"), animation: t("main.workspace.tabMove"), render: t("main.render.tab"), drawing: t("main.drawingWorkspace.tab") };
  return (
    <section aria-label={t("main.toolbar.label")} className="flex-none bg-surface" data-testid="toolbar">
      <div className="flex h-7 items-stretch gap-2 px-3" data-testid="toolbar-tab-row">
        <div role="tablist" aria-label={t("main.toolbar.tabs")} className="flex min-w-0 items-stretch gap-0.5">
          {tabs.map((id) => {
            const active = sheetSketch ? id === "sketch" : single !== null || tab === id;
            const blocked = id !== "sketch" && sketching;
            return (
              <Tip key={id} label={blocked ? t("main.toolbar.finishFirst") : ""} align="start" fixed>
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-disabled={blocked || undefined}
                  tabIndex={active ? 0 : -1}
                  data-testid={`tab-${id}`}
                  onClick={() => undefined}
                  className={cx(
                    "relative flex items-center px-3.5 text-[13.5px]",
                    active ? "font-semibold text-fg" : "font-medium text-muted",
                    blocked ? "cursor-not-allowed opacity-45" : "cursor-default",
                  )}
                >
                  {tabName[id]}
                  {active ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
                </button>
              </Tip>
            );
          })}
        </div>
        {tabRowEnd ? <div className="ml-auto flex flex-none items-center">{tabRowEnd}</div> : null}
      </div>
      {/* overflow-x: clip keeps a tooltip that is not shown out of the width of the page, whatever sits at the right edge (the tooltips are fixed, so one that is shown is not clipped).
          Where even one button per group needs more than the width of the window the groups wrap into a further line, so no tool is ever cut off or hidden. */}
      <div ref={row} className="flex min-h-[64px] flex-wrap items-stretch gap-y-1 overflow-x-clip border-y border-line px-3 py-[3px]" data-testid="tool-row" data-hint={sketching || workspace === "animation" ? undefined : "tools"}>
        <WorkspaceButton mode={workspace} blocked={workspaceBlocked} onSelect={onWorkspace} />
        {groups === null ? (
          <>
            {sketchTools}
            <div className="ml-auto flex flex-none items-center pl-3">
              <Button variant="primary" size="lg" icon={<Glyph name="check" />} onClick={onFinishSketch} loading={finishing} data-testid="finish-sketch" data-hint="finish">
                {t("main.toolbar.finishSketch")}
              </Button>
            </div>
          </>
        ) : (
          <ToolGroups groups={groups} />
        )}
        {rowEnd ? (
          <>
            <span aria-hidden="true" className="flex-1" />
            <div data-row-fixed="" className="flex flex-none items-center pl-3">
              {rowEnd}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
