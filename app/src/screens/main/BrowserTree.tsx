// The browser tree (docked on the left by default; it can be moved, docked elsewhere or float, screens/main/panels/). The active component's
// whole subtree is one band; with one component that is every row. Keyboard: arrows move, Right/Left open and close, Enter chooses a row and, on a component that
// is chosen already, makes it the active one. Bodies and components are dragged to another component (use-tree-drag.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ROOT_COMPONENT } from "../../document/components.ts";
import type { LengthUnit } from "../../document/types.ts";
import type { MassUnit } from "../../document/settings.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { MassUnitBadge, MassUnitChip } from "./MassUnitChip.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import type { OriginPlane } from "../../document/types.ts";
import { AnimationMenu, AnimationRow, AnimationsNodeRow } from "./AnimationsNode.tsx";
import type { AnimationsNodeProps } from "./animations-node-props.ts";
import type { DrawingsNodeProps } from "./drawing/drawings-node-props.ts";
import { DrawingMenuOfRow, DrawingRow, DrawingsNodeRow, DrawingViewRow } from "./DrawingsNode.tsx";
import { LampMenu, LampRow, LampsNodeRow } from "./LampsNode.tsx";
import type { LampsNodeProps } from "./lamps-node-props.ts";
import { viewTitle } from "./drawing/drawing-words.ts";
import { analysisRowId, analysisRows, animationRows, baseOfRowId, chosenIn, drawingRows, isStepRow, lampRows, rowMenuOf, selectionSetRows, settingsRows, shownRow, viewRows, type TreeRow, type TreeRowKind } from "./tree-model.ts";
import { sameTarget } from "./isolation-model.ts";
import type { IsolationNodeProps } from "./isolation-node-props.ts";
import { IsolationBar } from "./IsolationBar.tsx";
import { SelectionSetRow, SelectionSetsNodeRow, SetContextMenu } from "./SelectionSetsNode.tsx";
import type { SelectionSetsNodeProps } from "./selection-sets-node-props.ts";
import type { AnalysesNodeProps, AnalysisPropertiesProps } from "./analyses-node-props.ts";
import { AnalysesNodeRow, AnalysisContextMenu, AnalysisRow } from "./AnalysisTree.tsx";
import { AnalysisProperties } from "./AnalysisProperties.tsx";
import type { TreeEditProps } from "./step-edit-props.ts";
import { componentTip, rowStandings } from "./component-model.ts";
import type { ComponentsNodeProps } from "./components-node-props.ts";
import { DragChip } from "./TreeComponentParts.tsx";
import { DocumentRow, type MenuAt, type RowActions } from "./TreeDocumentRow.tsx";
import { UnitSelect } from "./UnitSelect.tsx";
import { unitName, unitShort } from "./unit-labels.ts";
import { ViewContextMenu, ViewKeyPicker } from "./ViewPopovers.tsx";
import { JointContextMenu, type JointsNodeProps } from "./JointsNode.tsx";
import { KIND_GLYPH } from "../../steps/joint/JointWindow.tsx";
import type { ViewsNodeProps } from "./views-node-props.ts";
import { ViewRow, ViewsNodeRow } from "./ViewsNode.tsx";
import type { ProjectionMethod } from "../../document/drawings.ts";
import { ProjectionSetting } from "./drawing/output/ProjectionRow.tsx";
import { useTreeDrag } from "./use-tree-drag.ts";
import { windowOf } from "../../ui/host-window.tsx";

export type { MenuAt } from "./TreeDocumentRow.tsx";

const rowGlyph: Record<TreeRowKind, GlyphName> = {
  component: "component",
  origin: "origin",
  plane: "plane",
  axis: "axis",
  folder: "folder",
  datum: "plane",
  sketch: "pencil",
  body: "body",
  joint: "fnJoint",
  settings: "document",
  units: "ruler",
  massUnits: "fnMaterial",
  projection: "workspaceDrawing",
  drawings: "folder",
  drawing: "workspaceDrawing",
  drawingView: "viewFromTop",
  views: "folder",
  view: "camera",
  animations: "folder",
  animation: "workspaceAnimation",
  lamps: "folder",
  lamp: "lampBulb",
  analyses: "fnAnalysis",
  analysis: "fnZebra",
  selectionSets: "selectionSet",
  selectionSet: "selectionSet",
};

/** The node "Dokumenteinstellungen" above the component: the document units are chosen in its rows "Einheiten" and "Masseneinheit". */
export interface DocumentSettingsNode {
  unit: LengthUnit;
  massUnit: MassUnit;
  expanded: boolean;
  onToggle: () => void;
  onChangeUnit: (unit: LengthUnit) => void;
  onChangeMassUnit: (unit: MassUnit) => void;
  projection: ProjectionMethod;
  onChangeProjection: (projection: ProjectionMethod) => void;
  /** Why the projection method cannot be changed right now, or absent. A drawing has no say in it, so it stays usable where the units are not. */
  projectionDisabledReason?: string | undefined;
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
  /** `add`: with Ctrl or Shift. */
  onSelect: (row: TreeRow, add: boolean) => void;
  /** The rows of the bodies that are chosen together (base ids), while looks are chosen; absent or empty: the selected row alone. */
  chosenBodies?: ReadonlySet<string> | undefined;
  onPickPlane: (plane: OriginPlane) => void;
  /** A row was clicked that stands for something a running command may be asking for (a plane, construction geometry); true: the command took it. */
  onOfferPick?: ((row: TreeRow) => boolean) | undefined;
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
  /** The menu of a sketch row or of the row of a construction step was asked for (same ways). x and y are coordinates of `host`. */
  onSketchMenu?: ((featureId: string, at: MenuAt) => void) | undefined;
  /**
   * Why nothing in the tree may change the model now (the animation workspace), or null. Rows still choose, open and close, isolate and
   * jump to saved views; renaming, deleting, hiding, activating, dragging and the context menus are refused and say this reason.
   */
  locked?: string | null | undefined;
  /** Says the reason of something that was refused (the status line). */
  onLocked?: ((reason: string) => void) | undefined;
  /** The id of the row whose thing the pointer is on in the 3D view (an origin plane or axis), or null: that row is marked. */
  hoveredId?: string | null | undefined;
  /** The document settings node; absent: the tree starts with the component. */
  documentSettings?: DocumentSettingsNode | undefined;
  /** The node "Animationen"; absent: the tree has none. It is not locked in the animation workspace. */
  animations?: AnimationsNodeProps | undefined;
  /** The node "Zeichnungen"; it shows only while the document has drawings. */
  drawings?: DrawingsNodeProps | undefined;
  /** The node "Leuchten"; absent: the document has no lamps. It is not locked in any workspace. */
  lamps?: LampsNodeProps | undefined;
  /** The node "Ansichten" with the saved camera views; absent: the tree has none. */
  views?: ViewsNodeProps | undefined;
  /** The node "Analysen" with the analysis entries; absent: the tree has none. */
  analyses?: AnalysesNodeProps | undefined;
  /** The folder "Auswahlsätze" with the selection sets; absent: the tree has none. */
  sets?: SelectionSetsNodeProps | undefined;
  /** Isolating: the isolate button of the body, sketch and component rows, the bar under the heading and the pale rows; absent: the tree cannot isolate. */
  isolation?: IsolationNodeProps | undefined;
  /** The properties of the selected analysis entry, shown under the tree; absent or null: none. */
  properties?: AnalysisPropertiesProps | null | undefined;
  /** Editing the steps behind the rows (renaming in the row, F2 and Delete, the marks of a step that is switched off); absent: the tree only shows them. */
  edit?: TreeEditProps | undefined;
  /** The components: the band of the active one, its circle, renaming, deleting and dragging; absent: the tree only shows them. */
  components?: ComponentsNodeProps | undefined;
  /** The connections: renaming and deleting in the row, their context menu; absent: the tree only shows them. */
  joints?: JointsNodeProps | undefined;
  /**
   * The header above the rows: the panel header (grip, name; it drags and docks the tree), null while the tree is a tab of a group (the tab
   * row names it). Absent: the plain title row of a fixed tree (demo scenes).
   */
  head?: ReactNode;
  /** Fills the panel it is in (a side column or a floating frame, which draw the edge and set the size); absent: the fixed 252/280 px column. */
  fill?: boolean;
}

export function BrowserTree({ rows: documentRows, locked = null, onLocked, documentSettings: settingsNode, views, animations, drawings, lamps, analyses: analysisNode, sets: setNode, isolation, properties, selectedId, chosenBodies, pickingPlane, editingFeatureId, onToggle, onSelect, onPickPlane, onOfferPick, onOpenSketch, onOpenBody, onHoverPlane, onToggleEye, onTransparencyMenu, onSketchMenu, hoveredId, edit, components, joints, head, fill = false }: BrowserTreeProps) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  // While locked, whatever changes something in the analyses and the selection sets says why instead.
  const refuse = () => onLocked?.(locked ?? "");
  const analyses = locked === null || !analysisNode ? analysisNode : { ...analysisNode, addReason: locked, onStartRename: refuse, onOpenMenu: refuse, onAskDelete: refuse, onAdd: refuse };
  const sets =
    locked === null || !setNode ? setNode : { ...setNode, addReason: locked, replaceReason: locked, deleteReason: locked, onStartRename: refuse, onOpenMenu: refuse, onAskDelete: refuse, onAskReplace: refuse, onAdd: refuse };
  // The units are part of the model.
  const documentSettings = locked === null || !settingsNode ? settingsNode : { ...settingsNode, unitDisabledReason: locked };
  // The eyes show their state and cannot be switched.
  const eyesLocked = (list: readonly TreeRow[]): readonly TreeRow[] => (locked === null ? list : list.map((row) => (row.eye ? { ...row, eye: { ...row.eye, locked } } : row)));
  // The settings rows stand above the document's own rows; keys and focus treat them as rows of the same list.
  const settings = documentSettings ? settingsRows(documentSettings.expanded, { documentSettings: t("main.tree.documentSettings"), units: t("main.tree.units"), massUnit: t("steps.material.unit.label"), projection: t("main.drawingOutput.projection.row") }) : [];
  // The saved views belong to the document, not to a component: their node stands below the component rows, outside its band.
  const viewList = views ? viewRows(views.views, views.expanded, { views: t("main.tree.views") }) : [];
  const animationList = animations ? animationRows(animations.animations, animations.lost, animations.expanded, { animations: t("main.animationTools.tree.node") }) : [];
  const drawingList = drawings ? drawingRows(drawings.drawings, drawings.expanded, drawings.folded, { drawings: t("main.drawingWorkspace.tree.node"), view: (view) => viewTitle(t, view, drawings.scene) }, drawings.sheet) : [];
  const lampList = lamps ? lampRows(lamps.lamps, lamps.expanded, { lamps: t("main.lights.title") }) : [];
  const analysisList = analyses ? analysisRows(analyses.entries, analyses.expanded, { analyses: t("main.tree.analyses") }, analyses.detailOf) : [];
  // The selection sets close the tree (after the saved views and the analyses); the row of a set that is about to be made stands at the end of them.
  const setList = sets ? selectionSetRows(sets.sets, sets.expanded, { sets: t("main.sets.node"), newSet: t("main.sets.newSet") }, sets.open?.kind === "new") : [];
  const rows = [...settings, ...eyesLocked(documentRows), ...viewList, ...drawingList, ...animationList, ...lampList, ...eyesLocked(analysisList), ...setList];
  /** The menu a row has: the see-through value of a body or component, the plane of a sketch. */
  const openMenu = (row: TreeRow, at: MenuAt) => {
    const menu = rowMenuOf(row);
    if (menu !== null && locked !== null) return refuse();
    if (menu === "sketchPlane" || menu === "step") onSketchMenu?.(row.featureId!, at);
    else if (menu === "transparency") onTransparencyMenu?.(row, at);
    else if (menu === "joint") joints?.onMenu(row, at);
  };
  const toggleRow = (row: TreeRow) => (row.kind === "views" ? views?.onToggle() : row.kind === "animations" ? animations?.onToggle() : row.kind === "drawings" ? drawings?.onToggle() : row.kind === "drawing" ? drawings?.onToggleDrawing(row.drawingId!) : row.kind === "lamps" ? lamps?.onToggle() : row.kind === "analyses" ? analyses?.onToggle() : row.kind === "selectionSets" ? sets?.onToggle() : onToggle(row.id));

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

  const activate = (row: TreeRow, add = false) => {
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
    if (row.kind === "animations") {
      animations?.onToggle();
      return;
    }
    if (row.kind === "drawings") {
      drawings?.onToggle();
      return;
    }
    if (row.kind === "drawing" || row.kind === "drawingView") {
      if (row.drawingId) drawings?.onOpen(row.drawingId);
      return;
    }
    if (row.kind === "animation") {
      if (row.animationId) animations?.onChoose(row.animationId);
      return;
    }
    if (row.kind === "lamps") {
      lamps?.onToggle();
      return;
    }
    if (row.kind === "lamp") {
      if (row.lampId) lamps?.onChoose(row.lampId);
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
    if (row.kind === "units" || row.kind === "massUnits" || row.kind === "projection") {
      // The select field of the row opens (it is an own component; the tree reaches it through the page).
      const field = container.current?.querySelector<HTMLButtonElement>(row.kind === "units" ? "[data-testid='units-select']" : row.kind === "massUnits" ? "[data-testid='mass-unit-select']" : "[data-testid='projection-select']");
      field?.focus();
      field?.click();
      return;
    }
    if (row.kind === "plane" && row.plane && pickingPlane) onPickPlane(row.plane);
    else if (!((row.kind === "plane" || row.kind === "datum") && onOfferPick?.(row))) onSelect(row, add);
  };

  const assembly = components?.assembly ?? null;
  const standings = useMemo(() => rowStandings(documentRows, assembly), [documentRows, assembly]);
  // Renaming names a body or a step, not the place it is at: of several rows the chosen one gets the field, else the nearest.
  const renamed = edit?.renamingRowId ?? null;
  const renamedRowId = renamed !== null && selectedId !== null && baseOfRowId(selectedId) === renamed ? selectedId : (shownRow(documentRows, renamed, assembly?.place)?.id ?? null);
  /** A component that is not the active one yet, or is worked on at another place. The row of equal parts stands for none of them. */
  const canActivate = (row: TreeRow): boolean => row.kind === "component" && row.componentId !== undefined && !row.places && assembly !== null && (row.componentId !== assembly.active || (row.place ?? "") !== assembly.place);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: TreeRow, index: number) => {
    // Keys of a control inside the row (the unit field) are its own.
    if (event.target !== event.currentTarget) return;
    // Shift + F10 is the other way to the context menu.
    const key = event.key === "F10" && event.shiftKey ? "ContextMenu" : event.key;
    const ofDocument = row.kind === "sketch" || row.kind === "body" || row.kind === "component" || row.kind === "joint" || isStepRow(row);
    // What would rename, delete, hide or activate says why it cannot here.
    if (locked !== null && ((ofDocument && (key === "F2" || key === "Delete")) || (row.eye && (key === "v" || key === "V") && !event.ctrlKey && !event.metaKey && !event.altKey) || (key === "Enter" && row.id === selectedId && canActivate(row)))) {
      event.preventDefault();
      refuse();
      return;
    }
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
        if (event.ctrlKey || event.metaKey || event.shiftKey) activate(row, true);
        // The second Enter on a component is the double-click: it makes it the active one.
        else if (event.key === "Enter" && row.id === selectedId && canActivate(row)) components?.onActivate(row.componentId!, row.place);
        // The row of equal parts has none of its own to activate: the second Enter opens it.
        else if (event.key === "Enter" && row.id === selectedId && row.places) toggleRow(row);
        else activate(row);
        break;
      case "F2":
        // Rename in the row: a sketch or a construction step, a body and a component.
        if (edit && (row.kind === "sketch" || row.kind === "body" || isStepRow(row))) {
          event.preventDefault();
          edit.onStartRename(row);
        } else if (components && row.kind === "component") {
          event.preventDefault();
          components.onStartRename(row);
        } else if (joints && row.kind === "joint") {
          event.preventDefault();
          joints.onStartRename(row);
        }
        break;
      case "Delete":
        if (edit && (row.kind === "sketch" || row.kind === "body" || isStepRow(row))) {
          event.preventDefault();
          edit.onAskDelete(row);
        } else if (components && row.kind === "component" && row.componentId !== ROOT_COMPONENT) {
          event.preventDefault();
          components.onAskDelete(row);
        } else if (joints && row.kind === "joint") {
          event.preventDefault();
          joints.onAskDelete(row);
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

  // The rows of the document are drawn again only when they change, so what they do goes through one object whose functions read the newest state.
  const calls = {
    activate,
    select: (row: TreeRow) => onSelect(row, false),
    open: (row: TreeRow) => {
      if (locked !== null && ((row.kind === "sketch" && row.featureId) || (row.kind === "body" && row.featureId) || canActivate(row))) refuse();
      else if (row.kind === "sketch" && row.featureId) onOpenSketch(row.featureId);
      // A body that shows a failure opens the step that failed (where it is repaired), else the step that made it.
      else if (row.kind === "body" && row.featureId) onOpenBody(row.failedStepId ?? row.featureId);
      else if (canActivate(row)) components?.onActivate(row.componentId!, row.place);
      else if (row.hasChildren) onToggle(row.id);
    },
    toggle: (row: TreeRow) => onToggle(row.id),
    toggleEye: (row: TreeRow) => onToggleEye?.(row),
    isolate: (row: TreeRow) => isolation?.onToggle(row),
    menu: openMenu,
    hoverPlane: onHoverPlane,
    keyDown: (event: KeyboardEvent<HTMLDivElement>, row: TreeRow) =>
      onKeyDown(
        event,
        row,
        rows.findIndex((r) => r.id === row.id),
      ),
    makeActive: (row: TreeRow) => {
      if (locked !== null) refuse();
      else if (row.componentId) components?.onActivate(row.componentId, row.place);
    },
    restJoint: (row: TreeRow) => (locked !== null ? refuse() : joints?.onRest(row)),
    openLinked: (row: TreeRow) => (locked !== null ? refuse() : components?.onOpenLinked(row)),
    // Dragging moves a body or a component to another one: not while the tree is locked.
    pointerDown: (event: ReactPointerEvent<HTMLElement>, row: TreeRow) => {
      if (locked === null) onPointerDown(event, row);
    },
  };
  const newest = useRef(calls);
  useEffect(() => {
    newest.current = calls;
  });
  const componentOf = useMemo(() => new Map(documentRows.map((r) => [r.id, r.component])), [documentRows]);
  const componentOfRow = useCallback((id: string) => componentOf.get(id), [componentOf]);
  const { state: drag, onPointerDown } = useTreeDrag(components, componentOfRow);
  const [actions] = useState<RowActions>(() => ({
    activate: (row, add) => newest.current.activate(row, add),
    select: (row) => newest.current.select(row),
    open: (row) => newest.current.open(row),
    toggle: (row) => newest.current.toggle(row),
    toggleEye: (row) => newest.current.toggleEye(row),
    isolate: (row) => newest.current.isolate(row),
    menu: (row, at) => newest.current.menu(row, at),
    hoverPlane: (plane) => newest.current.hoverPlane(plane),
    keyDown: (event, row) => newest.current.keyDown(event, row),
    pointerDown: (event, row) => newest.current.pointerDown(event, row),
    makeActive: (row) => newest.current.makeActive(row),
    restJoint: (row) => newest.current.restJoint(row),
    openLinked: (row) => newest.current.openLinked(row),
  }));

  return (
    <aside
      aria-label={t("main.tree.label")}
      className={fill ? "flex min-h-0 w-full flex-1 flex-col bg-surface" : "flex min-h-0 w-[252px] flex-none flex-col border-r border-line bg-surface min-[1100px]:w-[280px]"}
      data-testid="browser-tree"
      data-hint="browser"
    >
      {head === undefined ? <div className="flex h-[38px] flex-none items-center border-b border-line px-3.5 text-[13px] font-semibold">{t("main.tree.label")}</div> : head}
      {isolation?.target && isolation.label !== null ? <IsolationBar label={isolation.label} onEnd={isolation.onEnd} /> : null}
      {/* The tree gives way first (a huge shrink factor against the properties'), but never below a few rows: 96 px, and in a low window (the smallest is 561 px high) 120 px, which is four rows with the padding; then the properties shrink and scroll inside themselves. */}
      <ScrollArea className="min-h-[96px] [@media(max-height:700px)]:min-h-[120px] flex-[1_100000_auto]" viewportClassName="py-1">
        <div ref={container} role="tree" aria-label={t("main.tree.label")} aria-multiselectable={chosenBodies === undefined ? undefined : true}>
          {rows.map((row, index) => {
            if (row.kind === "settings" || row.kind === "units" || row.kind === "massUnits" || row.kind === "projection") {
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
            if (row.kind === "drawings" && drawings) {
              return (
                <div key={row.id}>
                  <div aria-hidden="true" className="my-1 h-px bg-line" />
                  <DrawingsNodeRow row={row} node={drawings} onKeyDown={(e) => onKeyDown(e, row, index)} />
                </div>
              );
            }
            if (row.kind === "drawing" && drawings) {
              return <DrawingRow key={row.id} row={row} node={drawings} onKeyDown={(e) => onKeyDown(e, row, index)} />;
            }
            if (row.kind === "drawingView" && drawings) {
              return <DrawingViewRow key={row.id} row={row} node={drawings} onKeyDown={(e) => onKeyDown(e, row, index)} />;
            }
            if (row.kind === "animations" && animations) {
              return (
                <div key={row.id}>
                  <div aria-hidden="true" className="my-1 h-px bg-line" />
                  <AnimationsNodeRow row={row} node={animations} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />
                </div>
              );
            }
            if (row.kind === "animation" && animations) {
              return <AnimationRow key={row.id} row={row} node={animations} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />;
            }
            if (row.kind === "lamps" && lamps) {
              return (
                <div key={row.id}>
                  <div aria-hidden="true" className="my-1 h-px bg-line" />
                  <LampsNodeRow row={row} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />
                </div>
              );
            }
            if (row.kind === "lamp" && lamps) {
              return <LampRow key={row.id} row={row} node={lamps} onKeyDown={(e) => onKeyDown(e, row, index)} onActivate={() => activate(row)} />;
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
            const selected = row.kind === "body" && chosenBodies !== undefined && chosenBodies.size > 0 ? chosenBodies.has(baseOfRowId(row.id)) : row.id === selectedId;
            const editing = row.featureId !== undefined && row.featureId === editingFeatureId && (row.kind === "sketch" || row.kind === "body");
            // The rows that can carry the sketch: the origin planes, construction planes and the planes of a coordinate system.
            const pickable = pickingPlane && (row.kind === "plane" || (row.kind === "datum" && row.datum === "plane"));
            const marked = hoveredId !== undefined && hoveredId !== null && hoveredId === (row.originPart ?? row.id);
            const pale = isolation?.isPale(row) ?? false;
            const isolateTarget = isolation?.available ? isolation.targetOf(row) : null;
            const isolated = isolateTarget !== null && sameTarget(isolation?.target ?? null, isolateTarget);
            const editable =
              (edit !== undefined && (row.kind === "sketch" || row.kind === "body" || isStepRow(row))) ||
              (components !== undefined && row.kind === "component" && row.componentId !== ROOT_COMPONENT) ||
              (joints !== undefined && row.kind === "joint");
            const component = row.component ?? ROOT_COMPONENT;
            const isComponent = row.kind === "component" && row.componentId !== undefined;
            const { inBand, active, quiet } = standings[index - settings.length]!;
            // The chosen one of equal parts whose rows are folded away: its row stands for it, with the number.
            const chosen = chosenIn(row, selectedId);
            return (
              <DocumentRow
                key={row.id}
                row={row}
                glyph={row.datum ?? (row.mesh ? "bodyMesh" : row.jointKind ? KIND_GLYPH[row.jointKind] : rowGlyph[row.kind])}
                selected={selected || chosen !== null}
                chosenNumber={chosen?.number ?? null}
                tabbable={row.id === selectedId || chosen !== null || (selectedId === null && index === 0)}
                editing={editing}
                pickable={pickable}
                marked={marked}
                pale={pale}
                isolatable={isolateTarget !== null}
                isolated={isolated}
                editable={editable}
                renaming={edit && renamedRowId === row.id ? edit : components && components.renamingRowId === row.id ? components : joints && joints.renamingRowId === row.id ? joints : null}
                lookWords={row.look && edit ? edit.lookText(row.look) : null}
                assembly={assembly !== null}
                inBand={inBand}
                quiet={assembly !== null && quiet}
                bandLine={assembly !== null && inBand ? assembly.bandLine : null}
                bandFill={assembly !== null && inBand ? (assembly.ground?.fill ?? null) : null}
                bandHover={assembly !== null && inBand ? (assembly.ground?.hover ?? null) : null}
                line={assembly !== null && isComponent && !active && !row.inGroup ? (assembly.lines.get(component) ?? null) : null}
                activeComponent={assembly !== null && active}
                tip={assembly !== null && isComponent ? (row.places ? t("steps.occurrence.groupTip", { name: row.label, count: row.places.length }) : componentTip(t, assembly, component, row.label, active)) : null}
                drop={drag !== null && isComponent && drag.check !== null && drag.check.ok && !drag.check.same && drag.target === component}
                actions={actions}
              />
            );
          })}
        </div>
      </ScrollArea>
      {properties ? <AnalysisProperties {...properties} /> : null}
      {views?.menu ? <ViewMenuHost node={views} /> : null}
      {animations?.menu ? <AnimationMenu node={animations} /> : null}
      {drawings?.menu ? <DrawingMenuOfRow node={drawings} /> : null}
      {lamps?.menu ? <LampMenu node={lamps} /> : null}
      {sets?.menu ? <SetContextMenu node={sets} setId={sets.menu.id} /> : null}
      {analyses?.menu ? <AnalysisMenuHost node={analyses} /> : null}
      {joints?.menu ? <JointContextMenu node={joints} /> : null}
      {joints?.linkDialog}
      {views?.open?.kind === "key" ? <ViewPickerHost node={views} /> : null}
      {drag ? <DragChip drag={drag} /> : null}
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
  const closedNode = isNode && !row.expanded;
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
          "relative flex min-h-7 flex-wrap items-center gap-x-1.5 gap-y-0.5 bg-transparent pr-2 text-[13px] font-medium whitespace-nowrap",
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
        {/* The name of a fixed row wraps between its words when the tree is too narrow for it (a longer word of another language), never cut: the row grows by a line.
            A word is never broken, so it may reach 2 px into the gap (as it did when it was clipped there). What stands at the right end (the chips of the closed node, the
            field of a unit) drops under the name, still at the right, when the name and it do not fit one line. */}
        <span className="-mr-0.5 min-w-min flex-1 whitespace-normal">{row.label}</span>
        {closedNode || row.kind === "units" || row.kind === "massUnits" || row.kind === "projection" ? (
          <span className="ml-auto flex flex-none items-center gap-1.5">
            {closedNode ? (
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
            {closedNode ? <MassUnitBadge value={node.massUnit} /> : null}
            {row.kind === "units" ? <UnitSelect value={node.unit} onChange={node.onChangeUnit} disabledReason={node.unitDisabledReason} /> : null}
            {row.kind === "massUnits" ? <MassUnitChip value={node.massUnit} onChange={node.onChangeMassUnit} disabledReason={node.unitDisabledReason} /> : null}
            {row.kind === "projection" ? <ProjectionSetting value={node.projection} onChange={node.onChangeProjection} disabledReason={node.projectionDisabledReason} /> : null}
          </span>
        ) : null}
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
