// The navigation bar at the bottom centre of the 3D view: orbit (a split button: the icon switches
// the orbit drag mode, the small chevron chooses free or fixed-up-axis orbiting), pan, zoom, fit all, a thin separator, the
// display menu (display style and projection as two radio groups) and the grid toggle. These are work switches, not settings:
// they only switch the open window; their start values live in the settings dialog. A drag mode is on until it is clicked
// again or Esc is pressed. Behind them come the three selection buttons: the selection mode (a split button: a click
// switches to the next mode, the chevron lists them), the filters (a funnel with a count and a menu of five check boxes) and "Durch
// auswählen" (a switch). Keyboard: Tab reaches every button; Enter, Space, Up or Down opens a menu, the arrow keys move,
// Enter takes the entry, Esc or Tab closes the menu and gives the focus back to its button; Space on the grid button toggles it.
// Beside "Alles zeigen" is "Zoom auf Auswahl" (switched off, with its reason in the tip, while nothing is selected). At the right end,
// after a separator, the layout of the views (multi-view): a button with the current layout (its active view filled) that opens the
// list "Aufteilung" (LayoutMenu.tsx). While the active view is a coupled one, orbiting is switched off.
// After the grid comes the exploded view: a switch whose panel stands right above the bar while it is on (ExplodePanel.tsx).
// The bar stays inside the view area: where it is wider than that, it wraps into two (rarely more) rows, centred, and a separator that would
// start or end a row hides (it keeps its room, so hiding never changes the wrapping). At normal widths it is one row, as it always was.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useT } from "../../i18n/runtime.ts";
import { tipWithKey } from "../../keys/chord-label.ts";
import { SELECT_COMMANDS } from "../../keys/key-commands.ts";
import { keyLabelOf, useKeymap } from "../../keys/keymap-runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { countFilters, filtersRestrict, type SelectFilter, type SelectFilterKey } from "../../viewport/select-model.ts";
import type { DisplayStyle, OrbitMode, Projection } from "../../viewport/types.ts";
import { displayEntries, entryOf, nextMenuIndex, openMenuKeys, orbitEntries, projectionEntries, type MenuEntry } from "./nav-menu-model.ts";
import { filterEntries, selectToolEntries, type SelectTool } from "./select-bar-model.ts";
import { ExplodePanel, type ExplodeBarProps } from "./ExplodePanel.tsx";
import { LayoutIcon } from "./LayoutIcon.tsx";
import { LayoutMenu, type ViewsBarProps } from "./LayoutMenu.tsx";

export type DragMode = "orbit" | "pan" | "zoom";
export type { DisplayStyle, OrbitMode, Projection };

/** The state and actions of the three selection buttons (use-selection.ts). */
export interface SelectBarProps {
  tool: SelectTool;
  onTool: (tool: SelectTool) => void;
  onNextTool: () => void;
  filter: SelectFilter;
  onToggleFilter: (key: SelectFilterKey) => void;
  onResetFilters: () => void;
  through: boolean;
  onThrough: (on: boolean) => void;
  /** Counts up when the key Shift + F asks for the filter menu. */
  filterMenuToken: number;
  /** Another command (a sketch, the extrusion, a pick of an analysis) owns the view's mouse: the buttons stay in place, switched off. */
  unavailable: boolean;
}

export interface NavBarProps {
  mode: DragMode | null;
  onMode: (mode: DragMode | null) => void;
  orbitMode: OrbitMode;
  onOrbitMode: (mode: OrbitMode) => void;
  onFit: () => void;
  /** Frames the selection in the active view. */
  onFitSelection: () => void;
  /** Something with an extent is selected, in the view or in the tree (the button is switched off otherwise). */
  hasSelection: boolean;
  /** Why the button is off (its tooltip); null while it is on. */
  fitSelectionReason: string | null;
  display: DisplayStyle;
  onDisplay: (display: DisplayStyle) => void;
  projection: Projection;
  onProjection: (projection: Projection) => void;
  grid: boolean;
  onGrid: (grid: boolean) => void;
  /** The exploded view: its button beside the grid and its panel over it. */
  explode?: ExplodeBarProps;
  select: SelectBarProps;
  /** The layout of the views; without it the bar has no layout button. */
  views?: ViewsBarProps;
  /** The quick option "Alle undurchsichtig" in the display menu: switched off (with its reason in the tip) while no body is see-through. */
  opaque?: { available: boolean; onAll: () => void; locked?: string | null | undefined };
  /** Only what moves the camera: orbit, pan, zoom and "show all" (the render workspace, where the look of the view is that of the picture). */
  plain?: boolean;
}

type MenuId = "orbit" | "display" | "tool" | "filter" | "views";

const button = "relative inline-grid size-9 cursor-pointer place-items-center overflow-hidden rounded-ctl text-[18px] text-muted hover:bg-surface-2 hover:text-fg";
const pressedClass = "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary";

function PressedLine() {
  return <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 bg-primary" />;
}

interface MenuGroup<T extends string> {
  /** Identifies the group for the test ids ("nav-<id>-<value>"). */
  id: string;
  heading: string;
  entries: readonly MenuEntry<T>[];
  current: T;
  onPick: (value: T) => void;
}

/** One radio group of a bar menu: heading, entries with icon, name, check mark and (for the current one) the accent line. */
function MenuRadioGroup<T extends string>({ group, first, onPicked }: { group: MenuGroup<T>; first: boolean; onPicked: () => void }) {
  const t = useT();
  const headingId = useId();
  return (
    <>
      {first ? null : <div role="separator" className="my-1 h-px bg-line" />}
      <div id={headingId} className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold text-muted">
        {group.heading}
      </div>
      <div role="group" aria-labelledby={headingId}>
        {group.entries.map((entry) => {
          const on = entry.value === group.current;
          return (
            <button
              key={entry.value}
              type="button"
              role="menuitemradio"
              aria-checked={on}
              tabIndex={-1}
              // The first group's current entry takes the focus when the menu opens.
              autoFocus={first && on}
              data-testid={`nav-${group.id}-${entry.value}`}
              onClick={() => {
                group.onPick(entry.value);
                onPicked();
              }}
              className={cx(
                "relative grid w-full cursor-pointer grid-cols-[20px_minmax(0,1fr)_16px] items-center gap-2 pr-2.5 pl-3 text-left text-[13px] hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                // A hint is a sentence: it wraps and the entry grows with it (never cut); an entry without one keeps its height.
                entry.hint ? "min-h-[46px] py-1.5" : "h-8",
                on ? "font-semibold" : "font-medium",
              )}
            >
              <span className={cx("text-[20px]", on ? "text-primary" : "text-muted")}>
                <Glyph name={entry.glyph} />
              </span>
              <span>
                {t(entry.label)}
                {entry.hint ? <small className="block text-[11.5px] leading-[1.3] font-normal whitespace-normal text-muted">{t(entry.hint)}</small> : null}
              </span>
              <span className="text-[16px] text-primary">{on ? <Glyph name="check" /> : null}</span>
              {on ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function NavBar({ mode, onMode, orbitMode, onOrbitMode, onFit, onFitSelection, hasSelection, fitSelectionReason, display, onDisplay, projection, onProjection, grid, onGrid, explode, select, views, opaque, plain = false }: NavBarProps) {
  const t = useT();
  // The selection tooltips show the keys of the key map; a change on the settings page shows at once.
  useKeymap();
  const [open, setOpen] = useState<MenuId | null>(null);
  const menuId = useId();
  const frameRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const explodeButton = useRef<HTMLButtonElement>(null);
  const hasViews = views !== undefined;
  // Marks the separators that would stand at the start or the end of a row (data-edge) so they hide; a hidden separator keeps its room, so marking never changes the wrapping.
  useLayoutEffect(() => {
    const bar = barRef.current;
    const frame = frameRef.current;
    if (!bar || !frame) return;
    const mark = () => {
      const items = Array.from(bar.children) as HTMLElement[];
      // The row of an item is told by its vertical centre (the separators are shorter than the buttons).
      const centre = (el: HTMLElement) => el.offsetTop + el.offsetHeight / 2;
      items.forEach((item, i) => {
        if (item.getAttribute("role") !== "separator") return;
        const before = items[i - 1];
        const after = items[i + 1];
        item.toggleAttribute("data-edge", (before !== undefined && centre(before) < centre(item) - 4) || (after !== undefined && centre(after) > centre(item) + 4));
      });
    };
    mark();
    const observer = new ResizeObserver(mark);
    observer.observe(bar);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [hasViews]);
  const orbitWrap = useRef<HTMLSpanElement>(null);
  const displayWrap = useRef<HTMLSpanElement>(null);
  const toolWrap = useRef<HTMLSpanElement>(null);
  const filterWrap = useRef<HTMLSpanElement>(null);
  const viewsWrap = useRef<HTMLSpanElement>(null);
  const wraps = useMemo<Record<MenuId, typeof orbitWrap>>(() => ({ orbit: orbitWrap, display: displayWrap, tool: toolWrap, filter: filterWrap, views: viewsWrap }), []);
  const wrapOf = (menu: MenuId) => wraps[menu].current;

  // Shift + F opens the filter menu, from anywhere in the window; a menu of a button that is switched off closes (state adjusted while rendering).
  const [seenToken, setSeenToken] = useState(select.filterMenuToken);
  if (seenToken !== select.filterMenuToken) {
    setSeenToken(select.filterMenuToken);
    if (!select.unavailable) setOpen("filter");
  } else if (select.unavailable && (open === "tool" || open === "filter")) {
    setOpen(null);
  } else if (open === "views" && views?.disabledReason) {
    setOpen(null);
  }

  useEffect(() => {
    if (!open) return;
    const wrap = wraps[open].current;
    // A list a menu opened over everything (the menus of the views) belongs to the menu.
    const inPortal = (target: EventTarget | null) => target instanceof Element && target.closest("[data-navbar-portal]") !== null;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (inPortal(event.target)) return;
      if (!Object.values(wraps).some((w) => w.current?.contains(target))) setOpen(null);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      // Esc in an open select list closes only the list (the list handles it).
      if (inPortal(event.target) || (event.target instanceof Element && event.target.closest("[aria-haspopup='listbox'][aria-expanded='true']"))) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(null);
        wrap?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, wraps]);

  const close = (menu: MenuId) => {
    setOpen(null);
    wrapOf(menu)?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>, menu: MenuId) => {
    if (event.key === "Tab") {
      event.preventDefault();
      close(menu);
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitemradio],[role=menuitemcheckbox],[role=menuitem]"));
    const next = nextMenuIndex(event.key, items.indexOf(document.activeElement as HTMLElement), items.length);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  };
  /** Up and Down on a menu button open its menu (Enter and Space do it through the click). */
  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>, menu: MenuId) => {
    if (!openMenuKeys.includes(event.key)) return;
    event.preventDefault();
    setOpen(menu);
  };
  const toggleMenu = (menu: MenuId) => setOpen((o) => (o === menu ? null : menu));

  const dragButton = (id: DragMode, glyph: GlyphName, label: string, ariaLabel = label, lockedTip?: string): ReactNode => {
    const on = mode === id && !lockedTip;
    return (
      <Tip label={lockedTip ?? (on ? t("main.nav.modeHint") : label)} side="top">
        <button
          type="button"
          aria-label={ariaLabel}
          aria-pressed={on}
          aria-disabled={lockedTip ? true : undefined}
          data-testid={`nav-${id}`}
          onClick={() => !lockedTip && onMode(on ? null : id)}
          className={cx(button, on && pressedClass, lockedTip && "opacity-40")}
        >
          <Glyph name={glyph} />
          {on ? <PressedLine /> : null}
        </button>
      </Tip>
    );
  };

  const orbitEntry = entryOf(orbitEntries, orbitMode);
  const orbitName = t(orbitEntry.label);
  const styleName = t(entryOf(displayEntries, display).label);
  const projectionName = t(entryOf(projectionEntries, projection).label);
  const displayTip = t("main.nav.displayTip", { style: styleName, projection: projectionName });

  // The menus lie over the 3D view; like every menu on the view their frame is the muted token, which keeps 3:1 against the view in every theme.
  const menuClass = "absolute bottom-full z-50 mb-2.5 overflow-hidden rounded-ctl border border-muted bg-surface py-1 shadow-dialog";

  // ---- the three selection buttons ----------------------------------------------------------------------------------------------

  const renderSelect = (): ReactNode => {
    const off = select.unavailable;
    const toolEntry = entryOf(selectToolEntries, select.tool);
    const toolName = t(toolEntry.label);
    const on = countFilters(select.filter);
    const kinds = filterEntries.filter((e) => select.filter[e.key]).map((e) => t(e.label)).join(", ") || t("main.select.filterNone");
    const unavailableTip = t("main.select.unavailable");
    return (
      <>
        <span ref={toolWrap} className="relative inline-flex">
          {open === "tool" ? (
            <div id={menuId} role="menu" aria-label={t("main.select.toolLabel")} onKeyDown={(e) => onMenuKey(e, "tool")} data-testid="nav-select-menu" className={cx(menuClass, "right-0 w-[360px]")}>
              <MenuRadioGroup first onPicked={() => close("tool")} group={{ id: "select-tool", heading: t("main.select.toolLabel"), entries: selectToolEntries, current: select.tool, onPick: select.onTool }} />
            </div>
          ) : null}
          <Tip label={off ? unavailableTip : tipWithKey(t, t("main.select.toolTip", { tool: toolName }), keyLabelOf(SELECT_COMMANDS.nextTool))} side="top">
            <button
              type="button"
              aria-label={`${t("main.select.toolLabel")}: ${toolName}`}
              aria-disabled={off}
              data-testid="nav-select-mode"
              data-tool={select.tool}
              onClick={() => !off && select.onNextTool()}
              className={cx(button, !off && pressedClass, off && "opacity-40")}
            >
              <Glyph name={toolEntry.glyph} />
              {off ? null : <PressedLine />}
            </button>
          </Tip>
          <Tip label={open === "tool" ? "" : off ? unavailableTip : t("main.select.toolChoose")} side="top">
            <button
              type="button"
              aria-label={t("main.select.toolChoose")}
              aria-haspopup="menu"
              aria-expanded={open === "tool"}
              aria-disabled={off}
              aria-controls={open === "tool" ? menuId : undefined}
              data-testid="nav-select-choose"
              onClick={() => !off && toggleMenu("tool")}
              onKeyDown={(e) => !off && onTriggerKey(e, "tool")}
              className={cx(button, "w-4 text-[11px]", open === "tool" && "bg-surface-2 text-fg", off && "opacity-40")}
            >
              <Glyph name="chevronUp" />
            </button>
          </Tip>
        </span>
        <span ref={filterWrap} className="relative inline-flex">
          <Tip label={open === "filter" ? "" : off ? unavailableTip : tipWithKey(t, t("main.select.filterTip", { kinds }), keyLabelOf(SELECT_COMMANDS.openFilters))} side="top">
            <button
              type="button"
              aria-label={t("main.select.filterButton", { count: on })}
              aria-haspopup="menu"
              aria-expanded={open === "filter"}
              aria-disabled={off}
              aria-controls={open === "filter" ? menuId : undefined}
              data-testid="nav-filter"
              data-active={on}
              onClick={() => !off && toggleMenu("filter")}
              onKeyDown={(e) => !off && onTriggerKey(e, "filter")}
              className={cx(button, "w-11 grid-flow-col gap-px overflow-visible", open === "filter" && "bg-surface-2 text-fg", off && "opacity-40")}
            >
              <Glyph name="selFilter" />
              <span className="text-[11px]">
                <Glyph name="chevronUp" />
              </span>
              {filtersRestrict(select.filter) ? (
                <span data-testid="nav-filter-badge" aria-hidden="true" className="mono absolute top-px right-[3px] grid h-[15px] min-w-[15px] place-items-center rounded-[3px] bg-primary px-[3px] text-[10px] leading-none font-bold text-on-primary">
                  {on}
                </span>
              ) : null}
            </button>
          </Tip>
          {open === "filter" ? (
            <div id={menuId} role="menu" aria-label={t("main.select.filterLabel")} onKeyDown={(e) => onMenuKey(e, "filter")} data-testid="nav-filter-menu" className={cx(menuClass, "right-0 w-[300px]")}>
              <div className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold text-muted">{t("main.select.filterHeading")}</div>
              {filterEntries.map((entry, i) => {
                const checked = select.filter[entry.key];
                return (
                  <button
                    key={entry.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    tabIndex={-1}
                    autoFocus={i === 0}
                    data-testid={`nav-filter-${entry.key}`}
                    onClick={() => select.onToggleFilter(entry.key)}
                    className="relative grid h-8 w-full cursor-pointer grid-cols-[18px_20px_1fr] items-center gap-2 pr-2.5 pl-3 text-left text-[13px] font-medium whitespace-nowrap hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  >
                    <span aria-hidden="true" className={cx("grid size-[15px] place-items-center rounded-[3px] border text-[12px]", checked ? "border-primary bg-primary text-on-primary" : "border-line-strong bg-surface text-transparent")}>
                      <Glyph name="check" />
                    </span>
                    <span className="text-[20px] text-muted">
                      <Glyph name={entry.glyph} />
                    </span>
                    <span>{t(entry.label)}</span>
                  </button>
                );
              })}
              <div role="separator" className="my-1 h-px bg-line" />
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-testid="nav-filter-reset"
                onClick={() => select.onResetFilters()}
                className="flex h-8 w-full cursor-pointer items-center gap-2 px-3 text-left text-[13px] font-medium hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <span className="text-[16px] text-muted">
                  <Glyph name="refresh" />
                </span>
                {t("main.select.filterAll")}
              </button>
            </div>
          ) : null}
        </span>
        <Tip label={off ? unavailableTip : tipWithKey(t, select.through ? t("main.select.throughTipOn") : t("main.select.throughTipOff"), keyLabelOf(SELECT_COMMANDS.toggleThrough))} side="top">
          <button
            type="button"
            aria-label={t("main.select.throughLabel")}
            aria-pressed={select.through}
            aria-disabled={off}
            data-testid="nav-through"
            onClick={() => !off && select.onThrough(!select.through)}
            className={cx(button, select.through && !off && pressedClass, off && "opacity-40")}
          >
            <Glyph name="selThrough" />
            {select.through && !off ? <PressedLine /> : null}
          </button>
        </Tip>
      </>
    );
  };

  return (
    // Centred by a full-width frame, not by a transform: a transformed ancestor becomes the containing block of the fixed tooltips
    // inside it (position: fixed is then relative to it, not to the window) and pushes them out of the window.
    <div ref={frameRef} className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
    {explode?.on ? (
      <ExplodePanel
        view={explode.view}
        canReset={explode.canReset}
        onReset={explode.onReset}
        onEscape={() => {
          explode.onEscape();
          // The focus was in the panel, which goes: it comes to the button that opened it.
          explodeButton.current?.focus();
        }}
        button={explodeButton}
        frame={frameRef}
      />
    ) : null}
    <div
      ref={barRef}
      role="toolbar"
      aria-label={t("main.nav.label")}
      data-testid="navbar"
      data-overlay=""
      // In a narrow view the bar wraps into rows (the view never gets less than the bar's widest button); a separator that would lead or end a row hides.
      className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-ctl border border-line bg-surface p-[3px]"
    >
      <span ref={orbitWrap} className="relative inline-flex">
        {open === "orbit" ? (
          <div
            id={menuId}
            role="menu"
            aria-label={t("main.nav.orbit")}
            onKeyDown={(e) => onMenuKey(e, "orbit")}
            data-testid="nav-orbit-menu"
            className={cx(menuClass, "left-0 w-[300px]")}
          >
            <MenuRadioGroup
              first
              onPicked={() => close("orbit")}
              group={{ id: "orbit", heading: t("main.nav.orbit"), entries: orbitEntries, current: orbitMode, onPick: onOrbitMode }}
            />
          </div>
        ) : null}
        {dragButton("orbit", orbitEntry.glyph, `${t("main.nav.orbit")} · ${orbitName}`, `${t("main.nav.orbit")}: ${orbitName}`, views?.activeLocked ? t("viewport.multi.orbitLocked") : undefined)}
        <Tip label={open === "orbit" ? "" : t("main.nav.orbitChoose")} side="top">
          <button
            type="button"
            aria-label={t("main.nav.orbitChoose")}
            aria-haspopup="menu"
            aria-expanded={open === "orbit"}
            aria-controls={open === "orbit" ? menuId : undefined}
            data-testid="nav-orbit-choose"
            onClick={() => toggleMenu("orbit")}
            onKeyDown={(e) => onTriggerKey(e, "orbit")}
            className={cx(button, "w-4 text-[11px]", open === "orbit" && "bg-surface-2 text-fg")}
          >
            <Glyph name="chevronUp" />
          </button>
        </Tip>
      </span>
      {dragButton("pan", "pan", t("main.nav.pan"))}
      {dragButton("zoom", "zoom", t("main.nav.zoom"))}
      <Tip label={t("main.nav.fit")} side="top">
        <button type="button" aria-label={t("main.nav.fit")} data-testid="nav-fit" onClick={onFit} className={button}>
          <Glyph name="fit" />
        </button>
      </Tip>
      {plain ? null : (
      <>
      <Tip label={hasSelection ? t("main.nav.fitSelection") : (fitSelectionReason ?? t("main.nav.fitSelectionNone"))} side="top">
        <button
          type="button"
          aria-label={t("main.nav.fitSelection")}
          aria-disabled={!hasSelection || undefined}
          data-testid="nav-fit-selection"
          onClick={() => hasSelection && onFitSelection()}
          className={cx(button, !hasSelection && "opacity-40")}
        >
          <Glyph name="zoomScan" />
        </button>
      </Tip>
      <span role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px flex-none bg-line-strong data-[edge]:invisible" />
      <span ref={displayWrap} className="relative inline-flex">
        <Tip label={open === "display" ? "" : displayTip} side="top">
          <button
            type="button"
            aria-label={`${t("main.nav.display")}: ${styleName}, ${projectionName}`}
            aria-haspopup="menu"
            aria-expanded={open === "display"}
            aria-controls={open === "display" ? menuId : undefined}
            data-testid="nav-display"
            onClick={() => toggleMenu("display")}
            onKeyDown={(e) => onTriggerKey(e, "display")}
            className={cx(button, "w-11 grid-flow-col gap-px", open === "display" && "bg-surface-2 text-fg")}
          >
            <Glyph name={entryOf(displayEntries, display).glyph} />
            <span className="text-[11px]">
              <Glyph name="chevronUp" />
            </span>
          </button>
        </Tip>
        {open === "display" ? (
          <div
            id={menuId}
            role="menu"
            aria-label={t("main.nav.display")}
            onKeyDown={(e) => onMenuKey(e, "display")}
            data-testid="nav-display-menu"
            // Centred with a margin, not a transform: a tooltip inside the menu is drawn against the window (position: fixed), which a transformed
            // ancestor would turn into a position inside the menu.
            className={cx(menuClass, "left-1/2 -ml-[143px] w-[286px]")}
          >
            <MenuRadioGroup
              first
              onPicked={() => close("display")}
              group={{ id: "display", heading: t("main.nav.display"), entries: displayEntries, current: display, onPick: onDisplay }}
            />
            <MenuRadioGroup
              first={false}
              onPicked={() => close("display")}
              group={{ id: "projection", heading: t("main.nav.projection"), entries: projectionEntries, current: projection, onPick: onProjection }}
            />
            {opaque ? (
              <>
                <div role="separator" className="my-1 h-px bg-line" />
                {/* Kept focusable while it is off (aria-disabled, not disabled), so the keyboard reaches its reason too. */}
                <Tip label={opaque.locked ?? (opaque.available ? t("main.nav.allOpaqueHint") : t("main.nav.allOpaqueNone"))} side="top" align="start" fixed className="w-full">
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    aria-disabled={!opaque.available}
                    data-testid="nav-all-opaque"
                    onClick={() => {
                      if (!opaque.available) return;
                      opaque.onAll();
                      close("display");
                    }}
                    className={cx(
                      "grid h-8 w-full grid-cols-[20px_minmax(0,1fr)_16px] items-center gap-2 pr-2.5 pl-3 text-left text-[13px] font-medium focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                      opaque.available ? "cursor-pointer hover:bg-surface-2" : "cursor-not-allowed opacity-55",
                    )}
                  >
                    <span className="text-[20px] text-muted">
                      <Glyph name="dropletHalf" />
                    </span>
                    <span>{t("main.nav.allOpaque")}</span>
                  </button>
                </Tip>
              </>
            ) : null}
          </div>
        ) : null}
      </span>
      <Tip label={grid ? t("main.nav.gridOn") : t("main.nav.gridOff")} side="top">
        <button
          type="button"
          aria-label={t("main.nav.grid")}
          aria-pressed={grid}
          data-testid="nav-grid"
          onClick={() => onGrid(!grid)}
          className={cx(button, grid && pressedClass)}
        >
          <Glyph name="grid" />
          {grid ? <PressedLine /> : null}
        </button>
      </Tip>
      {explode && !explode.concealed ? (
        <Tip label={explode.busy ? t("steps.explode.buttonBusy") : explode.on ? t("steps.explode.buttonOnTip") : t("steps.explode.buttonTip")} side="top">
          <button
            ref={explodeButton}
            type="button"
            aria-label={t("steps.explode.title")}
            aria-pressed={explode.on}
            aria-disabled={explode.busy || undefined}
            data-testid="nav-explode"
            onClick={() => !explode.busy && explode.onToggle()}
            className={cx(button, explode.on && pressedClass, explode.busy && "opacity-40")}
          >
            <Glyph name="fnExplode" />
            {explode.on ? <PressedLine /> : null}
          </button>
        </Tip>
      ) : null}
      <span role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px flex-none bg-line-strong data-[edge]:invisible" />
      {renderSelect()}
      {views ? (
        <>
          <span role="separator" aria-orientation="vertical" className="mx-1 h-5 w-px flex-none bg-line-strong data-[edge]:invisible" />
          <span ref={viewsWrap} className="relative inline-flex">
            <Tip label={open === "views" ? "" : (views.disabledReason ?? t("viewport.multi.layoutTip"))} side="top" align="end">
              <button
                type="button"
                aria-label={
                  views.solo
                    ? t("viewport.multi.layoutButtonSolo", { name: t(`viewport.multi.layouts.${views.solo.layout.kind}`) })
                    : t("viewport.multi.layoutButton", { name: t(`viewport.multi.layouts.${views.layout.kind}`) })
                }
                aria-haspopup="menu"
                aria-expanded={open === "views"}
                aria-disabled={views.disabledReason ? true : undefined}
                data-testid="nav-views"
                data-layout={(views.solo?.layout ?? views.layout).kind}
                data-solo={views.solo ? "" : undefined}
                onClick={() => !views.disabledReason && toggleMenu("views")}
                onKeyDown={(e) => !views.disabledReason && onTriggerKey(e, "views")}
                className={cx(button, "w-11 grid-flow-col gap-px", open === "views" && "bg-surface-2 text-fg", views.disabledReason && "opacity-40")}
              >
                <span className="text-[19px]">
                  <LayoutIcon kind={(views.solo?.layout ?? views.layout).kind} active={views.solo ? views.solo.slot : views.layout.contents.length > 1 ? views.active : -1} />
                </span>
                <span className="text-[11px]">
                  <Glyph name="chevronUp" />
                </span>
              </button>
            </Tip>
            {/* After the button, so Esc gives the focus back to the button (the first menu trigger of the wrap). */}
            {open === "views" ? (
              <div
                id={menuId}
                role="menu"
                aria-label={t("viewport.multi.layoutMenu")}
                onKeyDown={(e) => onMenuKey(e, "views")}
                data-testid="nav-views-card"
                className={cx(menuClass, "right-0 w-[340px]")}
              >
                <LayoutMenu views={views} onPicked={() => close("views")} />
              </div>
            ) : null}
          </span>
        </>
      ) : null}
      </>
      )}
    </div>
    </div>
  );
}
