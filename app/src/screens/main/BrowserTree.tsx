// The browser tree (docked on the left by default; it can be moved, docked elsewhere or float, screens/main/panels/). The active component's
// whole subtree is one band; with one component that is every row, and the structure is ready for more. Keyboard: arrows move, Right/Left
// open and close, Enter activates.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { LengthUnit } from "../../document/types.ts";
import type { MassUnit } from "../../document/settings.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { MassUnitBadge, MassUnitChip } from "./MassUnitChip.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import type { OriginPlane } from "../../document/types.ts";
import { analysisRowId, analysisRows, rowMenuOf, selectionSetRows, settingsRows, viewRows, type TreeRow, type TreeRowKind } from "./tree-model.ts";
import type { IsolationNodeProps } from "./isolation-node-props.ts";
import { IsolateButton, IsolationBar } from "./IsolationBar.tsx";
import { SelectionSetRow, SelectionSetsNodeRow, SetContextMenu } from "./SelectionSetsNode.tsx";
import type { SelectionSetsNodeProps } from "./selection-sets-node-props.ts";
import type { AnalysesNodeProps, AnalysisPropertiesProps } from "./analyses-node-props.ts";
import { AnalysesNodeRow, AnalysisContextMenu, AnalysisRow } from "./AnalysisTree.tsx";
import { AnalysisProperties } from "./AnalysisProperties.tsx";
import { RowEyeButton } from "./RowEye.tsx";
import { NameField, StateMark } from "./StepEdit.tsx";
import type { TreeEditProps } from "./step-edit-props.ts";
import { AppearanceDot } from "./AppearanceDot.tsx";
import { TransparencyMark } from "./TransparencyMark.tsx";
import { UnitSelect } from "./UnitSelect.tsx";
import { unitName, unitShort } from "./unit-labels.ts";
import { ViewContextMenu, ViewKeyPicker } from "./ViewPopovers.tsx";
import type { ViewsNodeProps } from "./views-node-props.ts";
import { ViewRow, ViewsNodeRow } from "./ViewsNode.tsx";
import { windowOf } from "../../ui/host-window.tsx";

/** Where a row's menu opens: coordinates of `host`, the window the tree is drawn in (undefined: the main window). */
export interface MenuAt {
  x: number;
  y: number;
  host?: Window | undefined;
}

/** What the mark of a failed step or a step with a warning says: the reason when it is known, else a general sentence. */
function markText(t: ReturnType<typeof useT>, row: TreeRow): string {
  if (row.state === "error") return row.reason ? t("main.stepFailure.tree", { reason: row.reason }) : t("main.tree.stepFailed");
  return row.reason ? t("main.stepFailure.treeWarning", { reason: row.reason }) : t("main.tree.stepWarning");
}

const rowGlyph: Record<TreeRowKind, GlyphName> = {
  component: "component",
  origin: "origin",
  plane: "plane",
  axis: "axis",
  folder: "folder",
  datum: "plane",
  sketch: "pencil",
  body: "body",
  settings: "document",
  units: "ruler",
  massUnits: "fnMaterial",
  views: "folder",
  view: "camera",
  analyses: "fnAnalysis",
  analysis: "fnZebra",
  selectionSets: "selectionSet",
  selectionSet: "selectionSet",
};

/** The node "Dokumenteinstellungen" above the component: the document units are chosen in its rows "Einheiten" and "Masseneinheit" (E86). */
export interface DocumentSettingsNode {
  unit: LengthUnit;
  massUnit: MassUnit;
  expanded: boolean;
  onToggle: () => void;
  onChangeUnit: (unit: LengthUnit) => void;
  onChangeMassUnit: (unit: MassUnit) => void;
  /** Why the unit cannot be changed right now (a running command), or absent. */
  unitDisabledReason?: string | undefined;
}

export interface BrowserTreeProps {
  rows: readonly TreeRow[];
  selectedId: string | null;
  /** The user is choosing the plane of a new sketch: plane rows can be clicked to pick. */
  pickingPlane: boolean;
  /** Id of the sketch or extrusion step being edited. */
  editingFeatureId: string | null;
  onToggle: (id: string) => void;
  onSelect: (row: TreeRow) => void;
  onPickPlane: (plane: OriginPlane) => void;
  /** Double-click on a sketch opens it for editing. */
  onOpenSketch: (featureId: string) => void;
  /** Double-click on a body edits the extrusion that made it, or the step that failed when the row shows a failure. */
  onOpenBody: (featureId: string) => void;
  onHoverPlane: (plane: OriginPlane | null) => void;
  /** The eye of a row was clicked (or V pressed on the row): show or hide what it stands for. Only rows with an eye can call it. */
  onToggleEye?: ((row: TreeRow) => void) | undefined;
  /**
   * The menu of a body row or a component row was asked for (right button, menu key, Shift + F10); x and y are coordinates of `host`, the
   * window the tree is drawn in (the main window, or the browser's own window).
   */
  onTransparencyMenu?: ((row: TreeRow, at: MenuAt) => void) | undefined;
  /** The menu of a sketch row was asked for (same ways): "Skizzenebene neu wählen". x and y are coordinates of `host`. */
  onSketchMenu?: ((featureId: string, at: MenuAt) => void) | undefined;
  /** The id of the row whose thing the pointer is on in the 3D view (an origin plane or axis), or null: that row is marked. */
  hoveredId?: string | null | undefined;
  /** The document settings node; absent: the tree starts with the component. */
  documentSettings?: DocumentSettingsNode | undefined;
  /** The node "Ansichten" with the saved camera views; absent: the tree has none. */
  views?: ViewsNodeProps | undefined;
  /** The node "Analysen" with the analysis entries; absent: the tree has none. */
  analyses?: AnalysesNodeProps | undefined;
  /** The folder "Auswahlsätze" with the selection sets; absent: the tree has none. */
  sets?: SelectionSetsNodeProps | undefined;
  /** Isolating (E152): the isolate button of the body, sketch and component rows, the bar under the heading and the pale rows; absent: the tree cannot isolate. */
  isolation?: IsolationNodeProps | undefined;
  /** The properties of the selected analysis entry, shown under the tree; absent or null: none. */
  properties?: AnalysisPropertiesProps | null | undefined;
  /** Editing the steps behind the rows (renaming in the row, F2 and Delete, the marks of a step that is switched off); absent: the tree only shows them. */
  edit?: TreeEditProps | undefined;
  /**
   * The header above the rows: the panel header (grip, name; it drags and docks the tree), null while the tree is a tab of a group (the tab
   * row names it). Absent: the plain title row of a fixed tree (demo scenes).
   */
  head?: ReactNode;
  /** Fills the panel it is in (a side column or a floating frame, which draw the edge and set the size); absent: the fixed 252/280 px column. */
  fill?: boolean;
}

export function BrowserTree({ rows: documentRows, documentSettings, views, analyses, sets, isolation, properties, selectedId, pickingPlane, editingFeatureId, onToggle, onSelect, onPickPlane, onOpenSketch, onOpenBody, onHoverPlane, onToggleEye, onTransparencyMenu, onSketchMenu, hoveredId, edit, head, fill = false }: BrowserTreeProps) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  // The settings rows stand above the document's own rows; keys and focus treat them as rows of the same list.
  const settings = documentSettings ? settingsRows(documentSettings.expanded, { documentSettings: t("main.tree.documentSettings"), units: t("main.tree.units"), massUnit: t("steps.material.unit.label") }) : [];
  // The saved views belong to the document, not to a component: their node stands below the component rows, outside its band.
  const viewList = views ? viewRows(views.views, views.expanded, { views: t("main.tree.views") }) : [];
  const analysisList = analyses ? analysisRows(analyses.entries, analyses.expanded, { analyses: t("main.tree.analyses") }, analyses.detailOf) : [];
  // The selection sets close the tree (after the saved views and the analyses); the row of a set that is about to be made stands at the end of them.
  const setList = sets ? selectionSetRows(sets.sets, sets.expanded, { sets: t("main.sets.node"), newSet: t("main.sets.newSet") }, sets.open?.kind === "new") : [];
  const rows = [...settings, ...documentRows, ...viewList, ...analysisList, ...setList];
  /** The menu a row has: the see-through value of a body or component, the plane of a sketch. */
  const openMenu = (row: TreeRow, at: MenuAt) => {
    const menu = rowMenuOf(row);
    if (menu === "sketchPlane") onSketchMenu?.(row.featureId!, at);
    else if (menu === "transparency") onTransparencyMenu?.(row, at);
  };
  const toggleRow = (row: TreeRow) => (row.kind === "views" ? views?.onToggle() : row.kind === "analyses" ? analyses?.onToggle() : row.kind === "selectionSets" ? sets?.onToggle() : onToggle(row.id));

  // The entry that was made or chosen shows in the tree whatever the properties under it left of the height: its row, with its eye, is scrolled into view
  // (the tree shrinks when the properties appear, so it is done again whenever its height changes).
  const analysisId = analyses?.selectedId ?? null;
  const analysisCount = analyses?.entries.length ?? 0;
  useEffect(() => {
    if (analysisId === null) return;
    const reveal = () => {
      const list = container.current;
      const row = list?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(analysisRowId(analysisId))}"]`);
      const view = list?.parentElement;
      if (!row || !view) return;
      const a = row.getBoundingClientRect();
      const b = view.getBoundingClientRect();
      if (a.top < b.top) view.scrollTop -= b.top - a.top;
      else if (a.bottom > b.bottom) view.scrollTop += a.bottom - b.bottom;
    };
    reveal();
    // The properties under the tree change its height when they appear and when their content settles: the row is kept in view through that.
    const view = container.current?.parentElement;
    const observer = view ? new ResizeObserver(reveal) : null;
    if (view) observer?.observe(view);
    return () => observer?.disconnect();
  }, [analysisId, analysisCount]);

  const focusRow = (id: string | undefined) => {
    if (!id) return;
    container.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)?.focus();
  };

  const activate = (row: TreeRow) => {
    if (row.kind === "settings") {
      documentSettings?.onToggle();
      return;
    }
    if (row.kind === "views") {
      views?.onToggle();
      return;
    }
    if (row.kind === "view") {
      if (row.viewId) views?.onJump(row.viewId);
      return;
    }
    if (row.kind === "analyses") {
      analyses?.onToggle();
      return;
    }
    if (row.kind === "analysis") {
      if (row.analysisId) analyses?.onSelect(row.analysisId);
      return;
    }
    if (row.kind === "selectionSets") {
      sets?.onToggle();
      return;
    }
    if (row.kind === "selectionSet") {
      if (row.setId) sets?.onSelect(row.setId);
      return;
    }
    if (row.kind === "units" || row.kind === "massUnits") {
      // The select field of the row opens (it is an own component; the tree reaches it through the page).
      const field = container.current?.querySelector<HTMLButtonElement>(row.kind === "units" ? "[data-testid='units-select']" : "[data-testid='mass-unit-select']");
      field?.focus();
      field?.click();
      return;
    }
    if (row.kind === "plane" && row.plane && pickingPlane) onPickPlane(row.plane);
    else onSelect(row);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: TreeRow, index: number) => {
    // Keys of a control inside the row (the unit field) are its own.
    if (event.target !== event.currentTarget) return;
    // Shift + F10 is the other way to the context menu.
    const key = event.key === "F10" && event.shiftKey ? "ContextMenu" : event.key;
    switch (key) {
      case "ArrowDown":
        event.preventDefault();
        focusRow(rows[index + 1]?.id);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusRow(rows[index - 1]?.id);
        break;
      case "ArrowRight":
        if (row.hasChildren && !row.expanded) {
          event.preventDefault();
          toggleRow(row);
        } else if (row.expanded) {
          event.preventDefault();
          focusRow(rows[index + 1]?.id);
        }
        break;
      case "ArrowLeft":
        if (row.hasChildren && row.expanded) {
          event.preventDefault();
          toggleRow(row);
        }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        activate(row);
        break;
      case "F2":
        // Rename in the row: a sketch (its step) and a body.
        if (edit && (row.kind === "sketch" || row.kind === "body")) {
          event.preventDefault();
          edit.onStartRename(row);
        }
        break;
      case "Delete":
        if (edit && (row.kind === "sketch" || row.kind === "body")) {
          event.preventDefault();
          edit.onAskDelete(row);
        }
        break;
      case "ContextMenu":
        if (rowMenuOf(row) !== null) {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          openMenu(row, { x: rect.left + 60, y: rect.bottom, host: windowOf(event.currentTarget) });
        }
        break;
      case "v":
      case "V":
        // The keyboard way to the eye of the row (the eye button itself is not in the tab order, like the chevron).
        if (row.eye && !row.eye.covered && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault();
          onToggleEye?.(row);
        }
        break;
    }
  };

  return (
    <aside
      aria-label={t("main.tree.label")}
      className={fill ? "flex min-h-0 w-full flex-1 flex-col bg-surface" : "flex min-h-0 w-[252px] flex-none flex-col border-r border-line bg-surface min-[1100px]:w-[280px]"}
      data-testid="browser-tree"
    >
      {head === undefined ? <div className="flex h-[38px] flex-none items-center border-b border-line px-3.5 text-[13px] font-semibold">{t("main.tree.label")}</div> : head}
      {isolation?.target && isolation.label !== null ? <IsolationBar label={isolation.label} onEnd={isolation.onEnd} /> : null}
      {/* The tree gives way first (a huge shrink factor against the properties'), but never below a few rows: 96 px, and in a low window (the smallest is 561 px high) 120 px, which is four rows with the padding; then the properties shrink and scroll inside themselves. */}
      <ScrollArea className="min-h-[96px] [@media(max-height:700px)]:min-h-[120px] flex-[1_100000_auto]" viewportClassName="py-1">
        <div ref={container} role="tree" aria-label={t("main.tree.label")}>
          {rows.map((row, index) => {
            if (row.kind === "settings" || row.kind === "units" || row.kind === "massUnits") {
              return (
                <SettingsRow
                  key={row.id}
                  row={row}
                  index={index}
                  tabbable={selectedId === null && index === 0}
                  node={documentSettings!}
                  onActivate={() => activate(row)}
                  onKeyDown={(e) => onKeyDown(e, row, index)}
                  separatorBelow={row === settings[settings.length - 1]}
                />
              );
            }
            if (row.kind === "views" && views) {
              return (
                <div key={row.id}>
                  <div aria-hidden="true" className="my-1 h-px bg-line" />
                  <ViewsNodeRow row={row} node={views} tabbable={false} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />
                </div>
              );
            }
            if (row.kind === "view" && views) {
              return <ViewRow key={row.id} row={row} node={views} tabbable={false} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />;
            }
            if (row.kind === "analyses" && analyses) {
              return (
                <div key={row.id}>
                  <div aria-hidden="true" className="my-1 h-px bg-line" />
                  <AnalysesNodeRow row={row} node={analyses} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />
                </div>
              );
            }
            if (row.kind === "selectionSets" && sets) {
              return (
                <div key={row.id}>
                  <div aria-hidden="true" className="my-1 h-px bg-line" />
                  <SelectionSetsNodeRow row={row} node={sets} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />
                </div>
              );
            }
            if (row.kind === "selectionSet" && sets) {
              return <SelectionSetRow key={row.id} row={row} node={sets} tabbable={false} onKeyDown={(e) => onKeyDown(e, row, index)} />;
            }
            if (row.kind === "analysis" && analyses) {
              return <AnalysisRow key={row.id} row={row} node={analyses} tabbable={false} onKeyDown={(e) => onKeyDown(e, row, index)} onToggleEye={() => onToggleEye?.(row)} />;
            }
            const selected = row.id === selectedId;
            const editing = row.featureId !== undefined && row.featureId === editingFeatureId && (row.kind === "sketch" || row.kind === "body");
            const pickable = pickingPlane && row.kind === "plane";
            const marked = hoveredId === row.id;
            const pale = isolation?.isPale(row) ?? false;
            const isolateTarget = isolation?.available ? isolation.targetOf(row) : null;
            const isolated = isolateTarget !== null && isolation?.target?.kind === isolateTarget.kind && isolation.target.id === isolateTarget.id;
            return (
              <div
                key={row.id}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-selected={selected}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                tabIndex={selected || (selectedId === null && index === 0) ? 0 : -1}
                data-row-id={row.id}
                data-testid={`tree-row-${row.id}`}
                data-state={row.state}
                data-look={row.look?.kind}
                data-transparency={row.transparency}
                data-pale={pale ? "true" : undefined}
                data-isolated={isolated ? "true" : undefined}
                onClick={() => activate(row)}
                onDoubleClick={() => {
                  if (row.kind === "sketch" && row.featureId) onOpenSketch(row.featureId);
                  // A body that shows a failure opens the step that failed (where it is repaired), else the step that made it.
                  else if (row.kind === "body" && row.featureId) onOpenBody(row.failedStepId ?? row.featureId);
                  else if (row.hasChildren) onToggle(row.id);
                }}
                onKeyDown={(e) => onKeyDown(e, row, index)}
                onContextMenu={(e) => {
                  // No menu of the browser; a body or a component row has the menu of the see-through value, a sketch row its plane menu.
                  e.preventDefault();
                  if (rowMenuOf(row) === null) return;
                  onSelect(row);
                  openMenu(row, { x: e.clientX, y: e.clientY, host: windowOf(e.currentTarget) });
                }}
                onPointerEnter={() => row.kind === "plane" && pickingPlane && row.plane && onHoverPlane(row.plane)}
                onPointerLeave={() => row.kind === "plane" && onHoverPlane(null)}
                style={{ paddingLeft: 10 + row.depth * 18 }}
                className={cx(
                  "group relative flex cursor-pointer items-center gap-1.5 pr-2 text-[13px] whitespace-nowrap",
                  row.endedBy ? "min-h-7 py-[3px]" : "h-7",
                  "before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
                  pickable ? "bg-surface hover:shadow-[inset_0_0_0_1px_var(--c-primary)]" : marked ? "bg-surface shadow-[inset_0_0_0_1px_var(--c-primary)]" : selected ? "bg-surface shadow-[inset_0_0_0_1px_var(--c-line-strong)]" : "bg-primary-soft hover:bg-surface-2",
                  editing || marked ? "font-semibold" : "font-medium",
                )}
                data-marked={marked ? "true" : undefined}
                aria-keyshortcuts={[row.eye && !row.eye.covered ? "V" : "", edit && (row.kind === "sketch" || row.kind === "body") ? "F2 Delete" : ""].filter(Boolean).join(" ") || undefined}
              >
                {row.hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={row.expanded ? t("main.tree.collapse") : t("main.tree.expand")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggle(row.id);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="inline-grid size-[18px] cursor-pointer place-items-center rounded-sm text-[14px] text-muted hover:text-fg"
                  >
                    <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
                  </button>
                ) : (
                  <span aria-hidden="true" className="inline-block size-[18px]" />
                )}
                {row.kind === "component" ? (
                  <span
                    role="img"
                    aria-label={t("main.tree.activeComponent")}
                    data-testid="active-component-mark"
                    className="grid size-3 flex-none place-items-center rounded-full border-[1.5px] border-primary after:size-1.5 after:rounded-full after:bg-primary after:content-['']"
                  />
                ) : null}
                <span className={cx("text-[16px]", editing ? "text-primary" : "text-muted", pale && "opacity-55")}>
                  <Glyph name={row.datum ?? (row.mesh ? "bodyMesh" : rowGlyph[row.kind])} />
                </span>
                {row.kind === "body" ? <AppearanceDot row={row} /> : null}
                {edit && edit.renamingRowId === row.id ? (
                  <NameField
                    key={row.id}
                    initial={row.label}
                    ariaLabel={t("steps.timeline.renameLabel", { name: row.label })}
                    testId="tree-rename"
                    issue={(draft) => edit.nameIssue(row, draft)}
                    onCommit={(draft, focusBack) => edit.onRename(row, draft, focusBack)}
                    onCancel={edit.onCancelRename}
                  />
                ) : (
                  <span className={cx("min-w-0 flex-1", !row.endedBy && "overflow-hidden", (row.eye?.covered || pale) && "opacity-55", (row.look || row.endedBy) && "text-muted")}>
                    {row.label}
                    {/* What ended the body stands under its name, whole: beside the name it did not fit the width of the tree and cut the name. */}
                    {row.endedBy ? (
                      <span data-testid="body-ended-by" data-step-id={row.endedBy.stepId} className="block text-[11px] leading-[14px] font-medium whitespace-normal text-muted">
                        {t(row.endedBy.how === "removed" ? "main.tree.endedByRemoved" : "main.tree.endedBy", { step: row.endedBy.stepName })}
                      </span>
                    ) : null}
                  </span>
                )}
                {row.mesh && edit?.renamingRowId !== row.id ? (
                  <span data-testid="mesh-body-tag" className="flex-none text-[11px] font-medium text-muted">
                    {t("steps.meshImport.bodyTag")}
                  </span>
                ) : null}
                {row.look && edit ? (
                  <Tip label={`${row.label}, ${edit.lookText(row.look)}`} align="start" fixed>
                    <span role="img" aria-label={edit.lookText(row.look)} data-testid="step-look-mark" data-look={row.look.kind} className="text-[15px] text-fg">
                      <StateMark kind={row.look.kind} />
                    </span>
                  </Tip>
                ) : null}
                {row.state === "error" || row.state === "warning" ? (
                  <Tip label={markText(t, row)} align="start" fixed>
                    <span
                      role="img"
                      aria-label={markText(t, row)}
                      data-testid="step-failed-mark"
                      className={cx("text-[15px]", row.state === "error" ? "text-error" : "text-warning")}
                    >
                      <Glyph name="warning" />
                    </span>
                  </Tip>
                ) : null}
                <TransparencyMark row={row} />
                {isolateTarget && isolation ? <IsolateButton row={row} isolated={isolated} tabbable={selected} onToggle={() => isolation.onToggle(row)} /> : null}
                {row.eye ? <RowEyeButton row={row} onToggle={() => onToggleEye?.(row)} /> : null}
              </div>
            );
          })}
        </div>
      </ScrollArea>
      {properties ? <AnalysisProperties {...properties} /> : null}
      {views?.menu ? <ViewMenuHost node={views} /> : null}
      {sets?.menu ? <SetContextMenu node={sets} setId={sets.menu.id} /> : null}
      {analyses?.menu ? <AnalysisMenuHost node={analyses} /> : null}
      {views?.open?.kind === "key" ? <ViewPickerHost node={views} /> : null}
    </aside>
  );
}

/**
 * The rows above the component. They are plain rows (no band): the node opens and closes (when closed it shows the units as small
 * chips), the rows "Einheiten" and "Masseneinheit" carry the select fields. A thin line separates them from the component below.
 */
function SettingsRow({
  row,
  index,
  tabbable,
  node,
  onActivate,
  onKeyDown,
  separatorBelow,
}: {
  row: TreeRow;
  index: number;
  tabbable: boolean;
  node: DocumentSettingsNode;
  onActivate: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  separatorBelow: boolean;
}) {
  const t = useT();
  const isNode = row.kind === "settings";
  return (
    <>
      <div
        role="treeitem"
        aria-level={row.depth + 1}
        aria-selected={false}
        aria-expanded={isNode ? row.expanded : undefined}
        tabIndex={tabbable ? 0 : -1}
        data-row-id={row.id}
        data-testid={`tree-row-${row.id}`}
        onClick={isNode ? onActivate : undefined}
        onKeyDown={onKeyDown}
        style={{ paddingLeft: 10 + row.depth * 18 }}
        className={cx(
          "relative flex h-7 items-center gap-1.5 bg-transparent pr-2 text-[13px] font-medium whitespace-nowrap",
          isNode && "cursor-pointer hover:bg-surface-2",
        )}
        data-index={index}
      >
        {isNode ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={row.expanded ? t("main.tree.collapse") : t("main.tree.expand")}
            onClick={(e) => {
              e.stopPropagation();
              onActivate();
            }}
            className="inline-grid size-[18px] cursor-pointer place-items-center rounded-sm text-[14px] text-muted hover:text-fg"
          >
            <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
          </button>
        ) : (
          <span aria-hidden="true" className="inline-block size-[18px]" />
        )}
        <span className="text-[16px] text-muted">
          <Glyph name={row.datum ?? rowGlyph[row.kind]} />
        </span>
        <span className="min-w-0 flex-1 overflow-hidden">{row.label}</span>
        {isNode && !row.expanded ? (
          <span
            role="img"
            aria-label={t("main.tree.unitChip", { unit: unitName(t, node.unit) })}
            data-testid="units-chip"
            className="mono inline-flex h-5 items-center gap-1 rounded-ctl border border-line bg-bg px-[7px] text-[11.5px] font-semibold text-fg"
          >
            <span className="text-[13px] text-muted">
              <Glyph name="ruler" />
            </span>
            {unitShort(t, node.unit)}
          </span>
        ) : null}
        {isNode && !row.expanded ? <MassUnitBadge value={node.massUnit} /> : null}
        {row.kind === "units" ? <UnitSelect value={node.unit} onChange={node.onChangeUnit} disabledReason={node.unitDisabledReason} /> : null}
        {row.kind === "massUnits" ? <MassUnitChip value={node.massUnit} onChange={node.onChangeMassUnit} disabledReason={node.unitDisabledReason} /> : null}
      </div>
      {separatorBelow ? <div aria-hidden="true" className="my-1 h-px bg-line" /> : null}
    </>
  );
}

/** The context menu of the view the node says it is open for (nothing when that view is gone). */
function ViewMenuHost({ node }: { node: ViewsNodeProps }) {
  const view = node.views.find((v) => v.id === node.menu?.id);
  return view ? <ViewContextMenu node={node} view={view} /> : null;
}

/** The context menu of the analysis entry the node says it is open for (nothing when that entry is gone). */
function AnalysisMenuHost({ node }: { node: AnalysesNodeProps }) {
  const entry = node.entries.find((a) => a.id === node.menu?.id);
  return entry ? <AnalysisContextMenu node={node} entry={entry} /> : null;
}

/** The key picker of the view the node says it is open for. */
function ViewPickerHost({ node }: { node: ViewsNodeProps }) {
  const view = node.views.find((v) => v.id === node.open?.id);
  return view ? <ViewKeyPicker node={node} view={view} /> : null;
}
