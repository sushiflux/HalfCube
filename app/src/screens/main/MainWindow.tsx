// The main window (focus layout): title row, toolbar with tabs and tool groups, the browser tree on
// the left, the 3D view with its context badge, axis navigator and navigation bar in the middle, the timeline at the bottom
// and the status bar. It talks to the model layer only (HalfCubeModel, SketchEditor); never to the engine client.
//
// The open sketch belongs to the command workspace (commands/workspace.ts): the window opens and finishes sketches through
// the sketch commands and shows whatever sketch the workspace has open, also one a command or a test opened. Undo inside a
// sketch is the workspace's too, so there is one editor and one undo count per sketch.
//
// Where the user is stays in the URL (screen, open sketch, settings dialog), so a reload (F5) brings them back to the same
// place; the working document survives in the tab's session storage (autosave.ts).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { EngineSession } from "../../engine/index.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { branding } from "../../branding.ts";
import { FILE_COMMAND, fileShortcut, worksInTextFields } from "../../files/menu-model.ts";
import { getFileServices, useFileState, useLinkWatch, useSavingSince } from "../../files/host.ts";
import { THUMBNAIL_MAX_SIDE } from "../../files/flow.ts";
import { formatBytes } from "../../files/when.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { chordOf } from "../../keys/chord.ts";
import { FIXED_CHORD } from "../../keys/keymap-schema.ts";
import { useKeymap } from "../../keys/keymap-runtime.ts";
import { massUnitOf, type MassUnit } from "../../document/settings.ts";
import type { AnimationMove, LengthUnit, OriginPlane, SketchFeature } from "../../document/types.ts";
import { problemText, recalculatedText } from "../../model/index.ts";
import { stepFailures } from "../../model/step-failures.ts";
import { effectiveGraphics } from "../../prefs/graphics-settings.ts";
import { settingsStore, useSettings } from "../../prefs/settings-runtime.ts";
import { resolveSketchColour } from "../../prefs/settings.ts";
import { useTheme } from "../../theme/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { keysBelongToTarget, undoBelongsToTarget } from "../../ui/typing-target.ts";
import { describeDocumentId } from "../sketch/describe.ts";
import { useSketchReject } from "../sketch/reject.tsx";
import { SketchSession } from "../sketch/session.ts";
import { viewportBodyPicker } from "../sketch/project/view-picker.ts";
import { SketchMode } from "../sketch/SketchMode.tsx";
import { SketchColumn } from "../sketch/SketchColumn.tsx";
import { layerDisplayOf, SHOWN_ALL, withShown, type SketchShown, type SketchShownKey } from "../sketch/display-model.ts";
import { SketchToolbar } from "../sketch/SketchToolbar.tsx";
import { isRepeatableTool } from "../sketch/tools.ts";
import { systemPartWord } from "../../steps/coordinateSystem/part-words.ts";
import type { FaceLookup, StepUiContext } from "../../steps/ui-types.ts";
import { commandErrorText } from "../../commands/common.ts";
import { refusesMeshBodies, useMeshPickGuard, useSelectionForSteps } from "../../steps/meshImport/pick-guard.ts";
import { useStepCommands } from "../../steps/use-step-commands.ts";
import type { SketchLayer, SketchLayerOptions } from "../../viewport/sketch/types.ts";
import type { ViewState } from "../../viewport/camera.ts";
import { useGroupSnapshot, ViewportView, type PaneOverlayInfo } from "../../viewport/ViewportView.tsx";
import type { EntityRef } from "../../viewport/index.ts";
import { refKey } from "../../viewport/types.ts";
import type { ViewGroup } from "../../viewport/view-group.ts";
import { createDocumentView, inDocument } from "../../viewport/document-view.ts";
import { documentRefOf, sceneRefOf } from "../../viewport/scene-id.ts";
import { hiddenBodiesInSpace, hiddenStepsInSpace, PLAIN, scenePlaces } from "./scene-places.ts";
import { SINGLE_LAYOUT, formatLayout, layoutsEqual, parseLayout, type ViewLayout } from "../../viewport/view-layout.ts";
import { OriginAxisLabels } from "../../viewport/OriginAxisLabels.tsx";
import { OriginHoverTip } from "../../viewport/OriginHoverTip.tsx";
import { AnalysisLegend } from "./AnalysisLegend.tsx";
import { AnalysisMenu } from "./AnalysisMenu.tsx";
import { AppearanceHost } from "./AppearanceDialog.tsx";
import { BomHost } from "./BomDialog.tsx";
import { BrowserTree } from "./BrowserTree.tsx";
import { componentCount, paleBodies } from "./component-model.ts";
import { ContextBar } from "./ContextBar.tsx";
import { ClipboardNotice } from "../../clipboard/ClipboardNotice.tsx";
import { loadOpenRows, saveOpenRows } from "./tree-memory.ts";
import { activePlaceOf, pathsOf } from "../../document/active-place.ts";
import { movingSide } from "../../document/joints.ts";
import { placeNames } from "../../model/occurrence-edit.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { ExplodeHandles } from "./ExplodeHandles.tsx";
import { ExplodeStatus } from "./ExplodeStatus.tsx";
import { useExplode, useExplodeView } from "./use-explode.ts";
import { PartHandles } from "./PartHandles.tsx";
import { partOfRef, partsText, partUnder, refsOfPart } from "./part-pick.ts";
import { alsoReaches, alsoWhere, partOfTreeRow, partPlacesOf } from "./part-rows.ts";
import { usePartChoice, type PartChoice } from "./use-part-choice.ts";
import type { PartsLink } from "./use-part-actions.ts";
import { useClipboard, type PartAt } from "../../clipboard/use-clipboard.ts";
import { EngineBusyNotice } from "./EngineBusyNotice.tsx";
import { ExportHost } from "./ExportDialog.tsx";
import { existingBodyIds } from "../../export/export-file.ts";
import { getDesktopBridge } from "../../platform.ts";
import { lockedReason } from "../../platform-limits.ts";
import { animationById, moveById } from "../../document/animations.ts";
import { AnimationBadge } from "./animation/AnimationBadge.tsx";
import { AnimationJointBar } from "./animation/AnimationJointBar.tsx";
import { AnimationPartHandles } from "./animation/AnimationPartHandles.tsx";
import { AnimationText } from "./animation/AnimationText.tsx";
import { AnimationTools } from "./animation/AnimationTools.tsx";
import { AnimationTrail } from "./animation/AnimationTrail.tsx";
import type { AnimationToolWiring } from "./animation/tool-wiring.ts";
import { firstMovedPart } from "./animation/trail-model.ts";
import { useAnimationsNode } from "./animation/use-animations-node.ts";
import { DrawingButton } from "./drawing/DrawingButton.tsx";
import { useRefusals } from "./drawing/edit/refusals.ts";
import { useDrawingEdit } from "./drawing/edit/use-drawing-edit.ts";
import { useSheetHolder } from "./drawing/edit/use-sheet-holder.ts";
import { useSymbols } from "./drawing/symbols/use-symbols.ts";
import { DrawingMenus } from "./drawing/DrawingMenus.tsx";
import { ByHandMenu } from "./drawing/by-hand/ByHandMenu.tsx";
import { useByHand } from "./drawing/by-hand/use-by-hand.ts";
import { DrawingStage } from "./drawing/DrawingStage.tsx";
import type { LineType } from "../../model/sketch-linetype.ts";
import { handSearchTools } from "./drawing/hand-search.ts";
import { afterSheetSketch } from "./drawing/sketch/finish-first.ts";
import type { SheetSketchDesk } from "./drawing/sketch/SheetSketchMode.tsx";
import { placeWords, sketchName } from "./drawing/sketch/sketch-names.ts";
import { useSheetSketch } from "./drawing/sketch/use-sheet-sketch.ts";
import { offeredOnSheet, SHEET_SHOWN_ROWS } from "../sketch/sheet-tools.ts";
import { OutputButton } from "./drawing/output/OutputButton.tsx";
import { useParts } from "./drawing/parts/use-parts.ts";
import { SheetTabs } from "./drawing/sheets/SheetTabs.tsx";
import { useSmall } from "./drawing/small/use-small.ts";
import { commandErrorWords } from "../../commands/common.ts";
import { projectionOf } from "../../document/drawings.ts";
import { drawsPart, useDrawingWorkspace } from "./drawing/use-drawing-workspace.ts";
import { AnimationTimeline } from "./animation/AnimationTimeline.tsx";
import { renderSetupOf } from "../../document/render-setup.ts";
import { toggled, wholeBodies, wholeBody } from "./surfaces/whole-body.ts";
import { RenderHandle } from "./render/RenderHandle.tsx";
import { RenderPanel } from "./render/RenderPanel.tsx";
import { RenderButton } from "./render/RenderButton.tsx";
import { RenderChip } from "./render/RenderChip.tsx";
import { FilmChip } from "./film/FilmChip.tsx";
import { FilmPreview } from "./film/FilmPreview.tsx";
import { RenderMenus } from "./render/RenderMenus.tsx";
import { RenderFrame, RenderStage } from "./render/RenderStage.tsx";
import { RenderStrip } from "./render/RenderStrip.tsx";
import { needsPerspective } from "./render/render-model.ts";
import { useRenderWorkspace } from "./render/use-render-workspace.ts";
import { useLampsNode } from "./render/lights/use-lamps-node.ts";
import { useAnimationContext, useAnimationController } from "./animation/use-animation.ts";
import { VideoButton } from "./animation/VideoButton.tsx";
import { VideoHost } from "./animation/VideoHost.tsx";
import { contentOf } from "./animation/video-model.ts";
import type { PictureView } from "../../viewport/picture-view.ts";
import { workspaceAllows } from "./workspace-lock.ts";
import { useWorkspaceSwitch } from "./use-workspace-switch.ts";
import type { Workspace } from "./workspace-lock.ts";
import { PrintButton } from "../../print/PrintButton.tsx";
import { PrintHost } from "../../print/PrintHost.tsx";
import { ImportDrop } from "./ImportDrop.tsx";
import { ImportHost } from "./ImportDialog.tsx";
import { useDocument, useModelView, useOpenSketch, useProfileCatalogue, useSketchView, useWorkspaceState } from "./hooks.ts";
import { getMainModel, type DevHooks } from "./main-model.ts";
import { useJointsInView } from "./use-joints.ts";
import { jointSigns, type JointSign } from "./joint-signs.ts";
import { JointSigns } from "./JointSigns.tsx";
import { JOINT } from "../../steps/joint/tool.ts";
import { useJointRows } from "./use-joint-rows.tsx";
import { MaterialHost } from "./MaterialDialog.tsx";
import { MaterialsHost } from "./MaterialsDialog.tsx";
import { NavBar, type DisplayStyle, type DragMode, type OrbitMode, type Projection } from "./NavBar.tsx";
import { SelectionOverlay } from "./SelectionOverlay.tsx";
import { RepeatMemory } from "./repeat-last-model.ts";
import { buildBodyRing, buildSketchRing } from "./ring/ring-content.ts";
import { useRingMenu } from "./ring/use-ring-menu.tsx";
import { filterEntries } from "./select-bar-model.ts";
import { selectNamesOf, summarizeSelection } from "./select-labels.ts";
import { useSelection } from "./use-selection.ts";
import { useViewHistory } from "./use-view-history.ts";
import { failureWords, markerReason, warningReason } from "./step-failure-text.ts";
import { useSketchPlanePick } from "./use-sketch-plane-pick.ts";
import type { PlanePick } from "./sketch-plane-pick.ts";
import { useReportFailure, type Failure } from "./report.tsx";
import { sketchOpenFailure } from "./sketch-open-failure.ts";
import { SettingsDialog, type SettingsFocus } from "./SettingsDialog.tsx";
import { useViewAreaLineVars } from "../../theme/line-styles-runtime.ts";
import { CommandSearch } from "./search/CommandSearch.tsx";
import { recents as commandRecents } from "./search/recents-runtime.ts";
import { buildCatalog } from "./search/search-catalog.ts";
import type { Point as SearchPoint } from "./search/search-model.ts";
import { createSearchStore } from "./search/search-store.ts";
import type { SettingsTarget } from "./search/settings-index.ts";
import { individualOptionsMemory } from "../../prefs/graphics-settings.ts";
import { StatusBar } from "./StatusBar.tsx";
import { PaleHint } from "./PaleHint.tsx";
import { Timeline } from "./Timeline.tsx";
import { stepsOfChosen, timelineAssembly } from "./timeline-assembly.ts";
import { filterSteps } from "./timeline-filter.ts";
import { faceReferenceOf, restingProfiles } from "./profile-bridge.ts";
import { profileNumber } from "./profile-catalogue.ts";
import { buildTimeline, keepTimelineStatuses, problemSteps } from "./timeline-model.ts";
import { createTimelineText } from "./timeline-text.ts";
import { TitleBar } from "./TitleBar.tsx";
import { useHelpDialogs } from "../../help/dialog-open.ts";
import { helpAnchorFor, type HelpContext } from "../../help/help-context.ts";
import { useHelpState } from "../../help/help-store.ts";
import { helpStore } from "../../help/help-runtime.ts";
import { HelpDock } from "../../help/HelpPanel.tsx";
import { LiveHelperHost } from "../../help/LiveHelperHost.tsx";
import type { HelperGate, HintView } from "../../help/live-helper-model.ts";
import { helperStore } from "../../help/live-helper-runtime.ts";
import { ToolHelpHost, type ToolHelpHandle } from "../../help/ToolHelp.tsx";
import { useSessionState } from "../sketch/use-session.ts";
import { BrokenReferencesBack } from "./BrokenReferencesBack.tsx";
import { BrokenReferencesHost } from "./BrokenReferencesDialog.tsx";
import { ParametersBack } from "./ParametersBack.tsx";
import { ParametersHost } from "./ParametersDialog.tsx";
import { createParametersBack, type ShowPlace, type ShowResult } from "./parameters-return.ts";
import { requestBrokenReferencesDialog } from "../../commands/builtin-broken-references.ts";
import { Toolbar } from "./Toolbar.tsx";
import type { ToolbarWiring } from "./toolbar-types.ts";
import { COORDINATE_SYSTEM_PARTS, type CoordinateSystemPart } from "../../viewport/construction-pick.ts";
import { atPlace, baseOfRowId, buildTree, componentOfRowId, JOINTS_FOLDER_ID, jointRowId, equalRowId, expandedFor, eyeStepsOfRow, fitTargetOfRow, focusTreeRow, inComponent, initiallyExpanded, partRowId, pickRefOfRow, selectedRowGone, SETTINGS_ROW_ID, shownRow, treeRowElement, viewRefOfRow, wayUp, type TreeRow, type TreeText } from "./tree-model.ts";
import { unitShort } from "./unit-labels.ts";
import { atRest, restValuesOf, valueKindsOf } from "../../assembly/joint-drive.ts";
import { JointBar } from "./JointBar.tsx";
import { JointLimitMarks } from "./JointLimitMarks.tsx";
import { jointOfPart, motionMarks } from "./joint-motion-marks.ts";
import { valueText } from "./joint-motion-text.ts";
import { useJointMotion } from "./use-joint-motion.ts";
import { bodiesOfRef, bodiesOfSelection } from "./transparency-model.ts";
import { useComponents } from "./use-components.tsx";
import { useOriginEyes } from "./use-origin-eyes.ts";
import { useIsolation } from "./use-isolation.ts";
import { LinkedFilesNote } from "./LinkedSign.tsx";
import { linkedFileCounts, linkedPartHolding } from "./linked-part-model.ts";
import { timelinePartsOf } from "./timeline-parts.ts";
import { useLinkedParts } from "./use-linked-parts.tsx";
import { useSelectionSets } from "./use-selection-sets.tsx";
import { NewStepComponent } from "../../steps/common/new-step-component.ts";
import { hiddenBodiesUnder, isolatedPlaces, sketchShownUnder } from "./isolation-model.ts";
import { withPlaybackEyes } from "./timeline-play-model.ts";
import { useBodyTransparency } from "./use-body-transparency.tsx";
import { useBrokenReferences } from "./use-broken-references.ts";
import { useTimelineEdit } from "./use-timeline-edit.tsx";
import { componentOf, componentOfBody, componentPath, ROOT_COMPONENT } from "../../document/components.ts";
import { drawingsOf } from "../../document/drawings.ts";
import { opacityOfTransparency, transparencyOf } from "../../document/body-transparency.ts";
import { withConstructionVisible } from "../../document/construction-visible.ts";
import { sketchScopeProvider } from "../../document/expression-bindings.ts";
import { isOriginPlane, planeBody, planeConstructionStep } from "../../document/sketch-plane.ts";
import { useAnalyses } from "./use-analyses.tsx";
import { useViews } from "./use-views.ts";
import { useStartView } from "./use-start-view.ts";
import { useUnreadableModel } from "./use-unreadable-model.ts";
import { useRepeatLast } from "./use-repeat-last.ts";
import { lineTypeChoice } from "../sketch/line-type-model.ts";
import { toolViews } from "./toolbar-registry.ts";
import { useBodyToolKeys } from "./body-tool-keys.ts";
import { viewStatus } from "../../viewport/pane-chrome.ts";
import { viewStatusReserve, viewStatusText } from "./view-status.ts";
import { patchUrl, readUrlState, isSettingsTab, type SettingsTab } from "./url-state.ts";
import { OPEN_SETTINGS_EVENT } from "../../updates/actions.ts";
import { workStore } from "../../updates/work.ts";
import { bodyData, bodyNameOf, committedBodies, finishedSketchData } from "./view-bridge.ts";
import { constructionPickablesOf } from "./construction-pickables.ts";
import { cosmeticThreadsOf } from "./cosmetic-threads.ts";
import { PanelDock, PanelHead, type PanelSpec } from "./panels/PanelDock.tsx";
import { locatePanel, setActiveTab, type PanelId } from "./panels/panel-layout.ts";
import { panelLayoutStore } from "./panels/panel-runtime.ts";
import { usePanelLayout } from "./panels/panel-store.ts";

export interface MainWindowProps {
  /** The engine session, or null in scenes that run without an engine. */
  session: EngineSession | null;
  /** The engine answers requests right now. */
  engineReady: boolean;
  /** The loading screen's logo has arrived in the title row. */
  arrived: boolean;
  /** Overlays over the work area: the loading panel, demo scenes. */
  overlay?: ReactNode;
  /** The loading screen and the welcome screen are over: the live helper (intro and hints) may open by itself. False in scenes without them. */
  helperReady?: boolean;
}

const DRAG_SENSITIVITY_ZOOM = 0.01;
/** How long a save waits for the picture of the view before it writes the file without one. */
const THUMBNAIL_WAIT_MS = 2000;

export function MainWindow({ session, engineReady, arrived, overlay, helperReady = false }: MainWindowProps) {
  const { t, language } = useI18n();
  const settings = useSettings();
  // The colour of "fully constrained": the user's choice, or while there is none the start colour of the active theme and mode.
  const { theme: themeKey, mode: themeMode } = useTheme();
  const sketchColour = resolveSketchColour(settings.sketchColour, themeKey, themeMode);
  const languageRef = useRef(language);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  const report = useReportFailure();
  const model = useMemo(() => getMainModel(session), [session]);
  const doc = useDocument(model);
  const modelView = useModelView(model);
  // The component the user works in: a state of the window, like the model keeps it for the commands (new steps go there).
  const activeComponent = useSyncExternalStore(model.document.subscribeActive, () => model.document.activeComponent);
  const activePlace = useSyncExternalStore(model.document.subscribeActive, () => model.document.activePlace);
  const modelSteps = modelView.steps;
  const modelBodies = modelView.bodies;
  const workspace = model.commands.workspace;
  const workspaceState = useWorkspaceState(workspace);
  // The animation workspace never changes the model: what it does not allow (workspace-lock.ts) is locked with this reason everywhere.
  const animating = workspaceState.mode === "animation";
  const rendering = workspaceState.mode === "render";
  const drafting = workspaceState.mode === "drawing";
  const outsideDesign = workspaceState.mode === "design" ? null : t("main.workspace.locked");
  // Outside React: the chosen animation and bar, the play head and the player.
  const animation = useAnimationController(model);
  const animationId = useSyncExternalStore(animation.subscribe, () => animation.get().animation);
  const [videoOpen, setVideoOpen] = useState(false);
  // Dev channel only: the tests take the graphics device away from the view that draws a video.
  const notePictureView = useMemo(() => {
    const hooks = (window as unknown as DevHooks).__halfcube;
    return hooks ? (view: PictureView) => void (hooks.pictureView = view) : undefined;
  }, []);

  // The 3D view: one or (multi-view) up to four views behind one Viewport; camera commands act on the active one. `scene` is the view itself, in which a part that
  // is shown at several places is several things; everything that works with the document gets `viewport`, the same view in the ids of the document.
  const [scene, setScene] = useState<ViewGroup | null>(null);
  const viewport = useMemo(() => scene && createDocumentView(scene, PLAIN), [scene]);
  const viewportRef = useRef(viewport);
  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);
  // The camera as it was before the open sketch turned it to the plane (null: no sketch open): a body command started from the sketch turns back to it.
  const viewBeforeSketch = useRef<{ editor: unknown; view: ViewState } | null>(null);
  // The layout of the views survives a reload through the address bar (never the document): read once, written on every change.
  const [initialLayout] = useState<ViewLayout>(() => parseLayout(readUrlState().views) ?? SINGLE_LAYOUT);
  const onLayout = useCallback((layout: ViewLayout) => patchUrl({ views: layoutsEqual(layout, SINGLE_LAYOUT) ? null : formatLayout(layout) }), []);
  const viewSnap = useGroupSnapshot(scene, initialLayout);
  // Tests and diagnosis can force the WebGL2 fallback of the 3D view with ?renderer=webgl2 (read once, when the window opens).
  const [renderer] = useState<"auto" | "webgl2">(() => (new URLSearchParams(window.location.search).get("renderer") === "webgl2" ? "webgl2" : "auto"));
  /** The sketch the command workspace has open, whoever opened it: one of the part, or one on a sheet of a drawing, which has nothing to do with the 3D view and the timeline. */
  const openEditor = useOpenSketch(workspace);
  const sheetSketchAt = workspaceState.sheetSketch ?? null;
  const editor = sheetSketchAt ? null : openEditor;
  const sketchView = useSketchView(editor);
  // The open choice of a sketch plane (a new sketch, or another plane for an existing one); null: none. See use-sketch-plane-pick.ts.
  const [planePick, setPlanePick] = useState<PlanePick | null>(null);
  const pickingPlane = planePick !== null;
  const [finishing, setFinishing] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(() => readUrlState().settings ?? null);
  // The row of the settings dialog the command search asked for (the dialog scrolls to it and marks it, SettingsDialog.tsx); `n` counts the requests.
  const [settingsFocus, setSettingsFocus] = useState<SettingsFocus | null>(null);
  const viewAreaLineVars = useViewAreaLineVars();
  // The command search: the key S and the field of the title bar open it; its state lives outside this component, so typing in it does not render the window.
  const [searchStore] = useState(createSearchStore);

  const [treeExpanded, setTreeExpanded] = useState<ReadonlySet<string>>(() => new Set(loadOpenRows(doc.documentId) ?? [...initiallyExpanded, SETTINGS_ROW_ID]));
  useEffect(() => saveOpenRows(doc.documentId, treeExpanded), [doc.documentId, treeExpanded]);
  const [timelineExpanded, setTimelineExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);

  // ---- the file functions: the Datei menu, the shortcuts, the document's name and unsaved dot -----------------------------------

  const files = useMemo(() => getFileServices(model, session), [model, session]);
  const fileState = useFileState(files?.flow ?? null);
  const savingSince = useSavingSince(files?.flow ?? null);
  const linkWatch = useLinkWatch(files?.links ?? null);
  // "Other file…" in the import dialog asks for another file the same way the command does.
  const pickAnotherImport = useCallback(() => (files ? files.flow.pickImport() : Promise.resolve(null)), [files]);
  const dirty = useSyncExternalStore(model.document.subscribeDirty, () => model.document.isDirty);
  const documentName = fileState.displayName ?? t("main.title.untitled");

  const catalogue = useProfileCatalogue(model, doc, editor?.sketchId ?? null, engineReady, savingSince !== null);
  // Says in the status line why something this build does not have did nothing (filled below, once the status line exists).
  const sayLocked = useRef<(reason: string) => void>(() => undefined);
  // Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S, from anywhere in the window. Save also works while a text field has the focus (it
  // types nothing); New and Open leave typing alone. A dialog on top keeps its keys (the page behind is inert then).
  useEffect(() => {
    if (!files) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const key = fileShortcut(event);
      if (!key) return;
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      if (keysBelongToTarget(event.target) && !worksInTextFields(key)) return;
      event.preventDefault();
      const locked = lockedReason("file", key);
      if (locked === undefined) void files.run(FILE_COMMAND[key], "shortcut");
      else sayLocked.current(locked);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [files]);

  const [navMode, setNavMode] = useState<DragMode | null>(null);
  // The navigation bar's switches only change this window. They start from the settings dialog's start values, read once when the
  // window opens (a later change of a start value applies to the next window, not to this one).
  const [display, setDisplay] = useState<DisplayStyle>(() => settingsStore.getState().startDisplayStyle);
  const [projection, setProjection] = useState<Projection>(() => settingsStore.getState().startProjection);
  const [orbitMode, setOrbitMode] = useState<OrbitMode>(() => settingsStore.getState().startOrbitMode);
  const [grid, setGrid] = useState(() => settingsStore.getState().startGrid === "on");
  // The display checkboxes of the sketch palette: work switches of this window like the ones above, all on at the start (display-model.ts).
  const [sketchShown, setSketchShown] = useState<SketchShown>(SHOWN_ALL);
  const showSketchPart = useCallback((key: SketchShownKey, on: boolean) => setSketchShown((shown) => withShown(shown, key, on)), []);
  const [sketchSession, setSketchSession] = useState<SketchSession | null>(null);
  // The last command the user started, one for the part and one for an open sketch: the Space bar starts it again (use-repeat-last.ts).
  const [repeatMemory] = useState(() => new RepeatMemory());
  // The element of the 3D view the ring menu listens in (holding the right mouse button, use-ring-menu.tsx).
  const [viewArea, setViewArea] = useState<HTMLElement | null>(null);
  // Ctrl + digit saves the camera view on a key, the digit alone jumps there (not while a sketch tool takes digits as typed values).
  const sketchSessionRef = useRef(sketchSession);
  useEffect(() => {
    sketchSessionRef.current = sketchSession;
  }, [sketchSession]);
  const sketchToolRunning = useCallback(() => sketchSessionRef.current?.getState().inProgress ?? false, []);
  const { statusMessage, show: showStatus, dropStatus, holdStatus, tree: viewsNode } = useViews({ model, doc, viewport, sketchToolRunning, report });
  useEffect(() => {
    sayLocked.current = (text) => showStatus({ text, tone: "warning" });
  }, [showStatus]);
  // The start view of the document: the 3D view's Home goes there; the menu of the Home button sets and resets it.
  const homeMenu = useStartView({ model, doc, viewport, show: showStatus, report });
  // Engine watch: a changed state whose computation stopped the engine twice is not computed again (HC-MAIN-026). A
  // just opened document is the file flow's business (files/host.ts); a cancelled change was taken back by ModelSync already.
  useEffect(
    () =>
      model.sync.onEngineEvent((event) => {
        if (event.kind !== "refused" || event.context !== "model") return;
        void report({
          title: t("engineWatch.refused.changeHeadline"),
          code: "HC-MAIN-026",
          text: t("engineWatch.refused.changeText", { what: t("engineWatch.refused.whatModel") }),
          error: event.error,
        });
      }),
    [model, report, t],
  );
  useUnreadableModel(model, report);
  // A document, or the model computed of it, that is larger than one message between the window and the engine may be.
  useEffect(
    () =>
      model.sync.onTooLarge((event) => {
        const sizes = { actual: formatBytes(event.bytes, language), allowed: formatBytes(event.allowed, language) };
        void report({
          title: t("engineWatch.tooLarge.headline"),
          code: "HC-MAIN-051",
          text: event.direction === "answer" ? t("engineWatch.tooLarge.answerText", sizes) : t("engineWatch.tooLarge.requestText", sizes),
          error: event.error,
        });
      }),
    [model, report, t, language],
  );
  // Finishing a sketch can set constraints by itself (the setting of the sketch page): the window says how many, in the status bar.
  useEffect(() => {
    workspace.provideAutoConstrainNote((count) => showStatus({ text: count === 1 ? t("main.sketch.autoFinishedOne") : t("main.sketch.autoFinishedMany", { count }), tone: "info" }));
    return () => workspace.provideAutoConstrainNote(null);
  }, [workspace, showStatus, t]);

  const onEngineRestarted = useCallback(() => showStatus({ text: t("engineWatch.busy.restarted"), tone: "warning" }), [showStatus, t]);
  // What is selected in the 3D view, for the start of a sketch, an extrusion or an analysis (the selection hook is set up further down; the ref is
  // read when the command starts, never while rendering).
  const viewSelectionRef = useRef<readonly EntityRef[]>([]);
  // The analysis displays: the entries of the node "Analysen", their properties, the "Analyse" menu and what the 3D view draws for them.
  const selectedSketchId = doc.timeline.some((f) => f.id === selectedStepId && f.type === "sketch") ? selectedStepId : null;
  // Whether the clicks in the view are free for an analysis; set further down, once the commands are there.
  const beginPickRef = useRef<() => boolean>(() => true);
  const beginPick = useCallback(() => beginPickRef.current(), []);
  // Isolating: only a state of this window. What the 3D view is given below leaves out what the isolation hides; the eyes stay as the document has them.
  // Before the analyses: what the view does not show of the bodies, the analyses do not draw on either.
  const isolation = useIsolation({ model, doc, hasView: viewport !== null, show: showStatus, report });
  // The exploded view: only a state of this window too. While it is on the bodies are not where they belong, so what is drawn on them pauses.
  const { view: explosion, on: exploded, apart } = useExplodeView();
  const analyses = useAnalyses({ model, doc, modelView, viewport, display, onDisplay: setDisplay, show: showStatus, report, selectedSketchId, selectionRef: viewSelectionRef, beginPick, isolation: isolation.isolation, paused: exploded || outsideDesign !== null, activeComponent, activePlace });
  // The eyes of the node "Ursprung": what the document hides is given to the 3D view, a click on an eye is a command.
  const originEyes = useOriginEyes({ model, doc, viewport, apart: apart || rendering, show: showStatus, report });
  // The eye of a sketch row: shows or hides the sketch (one undo step, the command the AI interface calls too); a new extrusion of its areas
  // hides it by itself (steps/extrude/extrude-editor.ts).
  const toggleSketchEye = useCallback(
    async (row: TreeRow) => {
      if (!row.eye || !row.featureId) return;
      const answer = await model.commands.run("sketch.setVisible", { sketch: row.featureId, visible: !row.eye.shown });
      if (answer.ok) return;
      if (answer.error.code === "busy") {
        showStatus({ text: t("main.tree.eyeBusy"), tone: "warning" });
        return;
      }
      void report({ title: t("main.errors.originEyeTitle", { name: row.label }), code: "HC-MAIN-025", text: t("main.errors.originEyeText"), error: new Error(answer.error.message) });
    },
    [model, showStatus, report, t],
  );
  // The eye of a body row: shows or hides the body (one undo step, the command the AI interface calls too). A hidden body is left out of the
  // 3D view (see the effect that gives the bodies to the view) but stays in the model.
  const toggleBodyEye = useCallback(
    async (row: TreeRow) => {
      if (!row.eye || !row.bodyId) return;
      const answer = await model.commands.run("body.setVisible", { bodies: [row.bodyId], visible: !row.eye.shown });
      if (answer.ok) return;
      if (answer.error.code === "busy") {
        showStatus({ text: t("main.tree.eyeBusy"), tone: "warning" });
        return;
      }
      void report({ title: t("main.errors.originEyeTitle", { name: row.label }), code: "HC-MAIN-025", text: t("main.errors.originEyeText"), error: new Error(answer.error.message) });
    },
    [model, showStatus, report, t],
  );
  // The eye of the folder "Konstruktion" (its construction steps), of the folder "3D-Kurven" (its curves) and of one of their rows: the same command, one
  // undo step.
  const toggleConstructionEye = useCallback(
    async (row: TreeRow) => {
      if (!row.eye) return;
      const steps = eyeStepsOfRow(row, model.document.getSnapshot());
      const params = steps ? { steps, visible: !row.eye.shown } : { visible: !row.eye.shown };
      const answer = await model.commands.run("construction.setVisible", params);
      if (answer.ok) return;
      if (answer.error.code === "busy") {
        showStatus({ text: t("main.tree.eyeBusy"), tone: "warning" });
        return;
      }
      void report({ title: t("main.errors.originEyeTitle", { name: row.label }), code: "HC-MAIN-025", text: t("main.errors.originEyeText"), error: new Error(answer.error.message) });
    },
    [model, showStatus, report, t],
  );
  const sketchNameOf = useCallback((id: string) => doc.timeline.find((f) => f.id === id)?.name, [doc]);
  const rejectSketch = useSketchReject(doc.settings, sketchNameOf);
  const rejectRef = useRef(rejectSketch);
  useEffect(() => {
    rejectRef.current = rejectSketch;
  }, [rejectSketch]);
  // The sketch layer of the 3D view: draws the open sketch and tells the tools what lies under the pointer.
  const layer = useMemo<SketchLayer | null>(() => (viewport ? viewport.sketchLayer() : null), [viewport]);
  const layerOptions = useMemo<SketchLayerOptions>(
    () => ({ highlight: settings.sketchFill, colour: sketchColour, ...layerDisplayOf(sketchShown), liveDimensions: settings.fieldLook === "dimension" }),
    [settings.sketchFill, sketchColour, settings.fieldLook, sketchShown],
  );
  const optionsRef = useRef(layerOptions);
  useEffect(() => {
    optionsRef.current = layerOptions;
  }, [layerOptions]);

  // ---- texts and derived lists ------------------------------------------------------------------------------------

  const planeLabels = useMemo<Record<OriginPlane, string>>(
    () => ({ xy: t("main.tree.planeXy"), xz: t("main.tree.planeXz"), yz: t("main.tree.planeYz") }),
    [t],
  );
  // The parts where their connections put them after the last rebuild (no undo step, no change of the document), the states and the frames of the connections.
  const joints = useJointsInView(model, doc, modelView, engineReady);
  // Jointed parts move apart along their joints in an exploded view of a drawing too.
  useEffect(() => model.drawings?.setJointFrames(joints.frames), [model, joints.frames]);
  const lengthUnit = doc.settings.lengthUnit;
  // The connection the bar at the top of the view moves: the one whose row is chosen, else the one of the part chosen in the view (set further down).
  const [partJointId, setPartJointId] = useState<string | null>(null);
  const treeJointId = selectedTreeId !== null && baseOfRowId(selectedTreeId).startsWith("joint:") ? baseOfRowId(selectedTreeId).slice("joint:".length) : null;
  const motion = useJointMotion({
    t,
    model,
    doc,
    frames: joints.frames,
    modelView,
    jointId: treeJointId ?? partJointId,
    unit: lengthUnit,
    unitLabel: unitShort(t, lengthUnit),
    decimalComma: usesDecimalComma(language),
    show: showStatus,
    report,
  });
  const treeText = useMemo<TreeText>(
    () => ({
      origin: t("main.tree.origin"),
      planes: planeLabels,
      axes: { x: t("main.tree.axisX"), y: t("main.tree.axisY"), z: t("main.tree.axisZ") },
      sketches: t("main.tree.sketches"),
      bodies: t("main.tree.bodies"),
      construction: t("main.tree.construction"),
      curves3d: t("main.tree.curves3d"),
      systemParts: Object.fromEntries(COORDINATE_SYSTEM_PARTS.map((part) => [part, systemPartWord(t, part)])) as Record<CoordinateSystemPart, string>,
      joints: {
        folder: t("steps.joint.folder"),
        kinds: {
          rigid: t("steps.joint.kind.rigid"),
          revolute: t("steps.joint.kind.revolute"),
          slider: t("steps.joint.kind.slider"),
          cylindrical: t("steps.joint.kind.cylindrical"),
          pinSlot: t("steps.joint.kind.pinSlot"),
          planar: t("steps.joint.kind.planar"),
          ball: t("steps.joint.kind.ball"),
        },
        trouble: { lost: t("steps.joint.lost"), conflicting: t("steps.joint.conflicting"), skipped: t("steps.joint.conflicting") },
        suppressed: t("steps.joint.motion.suppressedDetail"),
        position: (j) => {
          if (atRest(j)) return null;
          const kinds = valueKindsOf(j);
          const say = (values: readonly number[]) => values.map((v, i) => valueText(v, kinds[i] ?? "length", lengthUnit, unitShort(t, lengthUnit), usesDecimalComma(language))).join(" · ");
          return { now: say(j.values), rest: say(restValuesOf(j)) };
        },
      },
    }),
    [t, planeLabels, lengthUnit, language],
  );
  const timelineText = useMemo(() => createTimelineText(t, usesDecimalComma(language), doc.settings), [t, language, doc.settings]);

  const pickingOrigin = pickingPlane;
  const expandedForTree = useMemo(() => {
    // While the user is choosing a plane the origin is open, so the three planes can be clicked in the tree as well.
    if (!pickingOrigin) return treeExpanded;
    return new Set([...treeExpanded, "origin", atPlace(doc, inComponent("origin", activeComponent), model.document.activePlace)]);
  }, [treeExpanded, pickingOrigin, activeComponent, doc, model]);
  // A component that becomes the active one is opened in the tree, with the way down to it.
  useEffect(
    () =>
      model.document.subscribeActive(() => {
        const open = expandedFor(model.document.getSnapshot(), model.document.activeComponent, model.document.activePlace);
        setTreeExpanded((now) => (open.every((id) => now.has(id)) ? now : new Set([...now, ...open])));
      }),
    [model],
  );

  // Why each failed step failed, in words, and for a step that only fails because of an earlier one, which step to fix.
  const failureWordsOf = useMemo(() => {
    const nameOf = (id: string) => describeDocumentId(t, doc, id, usesDecimalComma(language));
    const format = { settings: doc.settings, decimalComma: usesDecimalComma(language) };
    return new Map(stepFailures(modelView.steps).map((f) => [f.featureId, failureWords(t, f, nameOf, format)] as const));
  }, [modelView.steps, doc, t, language]);
  // What the warning of each step with one says (a sketch whose face turned, constraints on edges the face lost).
  const warningWordsOf = useMemo(() => {
    const nameOf = (id: string) => describeDocumentId(t, doc, id, usesDecimalComma(language));
    const format = { settings: doc.settings, decimalComma: usesDecimalComma(language) };
    return new Map(modelView.steps.flatMap((s) => (s.state === "warning" && s.problem ? [[s.featureId, warningReason(t, s.problem, nameOf, format)] as const] : [])));
  }, [modelView.steps, doc, t, language]);
  // The failure dialog of one step with a problem: its name and reason as the headline, the cause step when it is another one, the engine's own
  // text as the technical detail, and the code HC-STEP-<problem code>. The list of all problems and the entry "Fehler anzeigen" of the step menu
  // open the same text, so what is shown and copied is the same everywhere.
  const failureOfStatus = useCallback(
    (s: StepStatus): Failure => {
      const name = doc.timeline.find((f) => f.id === s.featureId)?.name ?? s.featureId;
      const problem = s.problem;
      const words = failureWordsOf.get(s.featureId);
      let text = problem?.message ?? "";
      if (problem) {
        try {
          text = problemText(t, problem, (id) => describeDocumentId(t, doc, id, usesDecimalComma(language)), { settings: doc.settings, decimalComma: usesDecimalComma(language) });
        } catch {
          text = problem.message;
        }
      }
      return {
        title: `${name}: ${words?.reason ?? text}`,
        ...(words?.detail ? { text: words.detail } : {}),
        code: `HC-STEP-${(problem?.code ?? s.state).toUpperCase()}`,
        ...(problem ? { error: new Error(problem.message) } : {}),
      };
    },
    [doc, failureWordsOf, t, language],
  );
  const showStepError = useCallback(
    (featureId: string) => {
      const status = modelView.steps.find((s) => s.featureId === featureId);
      if (status) void report(failureOfStatus(status));
    },
    [modelView.steps, failureOfStatus, report],
  );
  const treeRows = useMemo(
    () => buildTree({ doc, steps: modelView.steps, endedBodies: modelView.endedBodies, expanded: expandedForTree, text: treeText, jointStates: joints.states, linkedFiles: linkWatch.parts }),
    [doc, modelView.steps, modelView.endedBodies, expandedForTree, treeText, joints.states, linkWatch.parts],
  );
  const rows = useMemo(
    () =>
      treeRows.map((r) => {
        if (r.state === "error" && failureWordsOf.has(r.failedStepId ?? r.featureId ?? "")) return { ...r, reason: markerReason(failureWordsOf.get(r.failedStepId ?? r.featureId ?? "")!) };
        if (r.state === "warning" && r.featureId !== undefined && warningWordsOf.has(r.featureId)) return { ...r, reason: warningWordsOf.get(r.featureId)! };
        return r;
      }),
    [treeRows, failureWordsOf, warningWordsOf],
  );
  const failed = useMemo(() => problemSteps(modelView.steps), [modelView.steps]);

  const componentName = componentOf(doc, activeComponent)?.name ?? "";
  const editingFeature = editor ? (doc.timeline.find((f) => f.id === editor.sketchId) as SketchFeature | undefined) : undefined;

  // ---- the sketch: start, open, finish ----------------------------------------------------------------------------

  // Whoever opened the sketch (the plane pick, the tree, a command, a test, the reload), the window goes into sketch mode for
  // it: the sketch is selected and a navigation mode ends. The view turns to the sketch plane once the layer has the sketch
  // (see the session effect).
  useEffect(() => {
    let shown = workspace.sketch;
    return workspace.subscribe(() => {
      const opened = workspace.sketch;
      if (opened === shown) return;
      shown = opened;
      if (!opened || workspace.sheetSketch) return;
      setSelectedStepId(opened.sketchId);
      setSelectedTreeId(`sketch:${opened.sketchId}`);
      setNavMode(null);
      setPlanePick(null);
    });
  }, [workspace]);

  /**
   * Runs a command for an action of the window. A failure is shown with the window's own error code; "busy" (a gesture or
   * a dialog is in progress) ignores the input, like any input while the program is busy. Never throws. failure also gets the details of
   * the command error (a refusal of the engine client, for example), to choose the window's own words.
   */
  const runCommand = useCallback(
    async (id: string, params: Record<string, unknown>, failure: (error: Error, details?: Record<string, unknown>) => Failure): Promise<boolean> => {
      const answer = await model.commands.run(id, params);
      if (answer.ok) return true;
      if (answer.error.code === "busy") {
        console.warn(answer.error.message);
        return false;
      }
      void report(failure(new Error(commandErrorText(t, answer.error)), answer.error.details));
      return false;
    },
    [model, report, t],
  );

  const runCommandAnswer = useCallback((id: string, params: Record<string, unknown>) => model.commands.run(id, params), [model]);

  // The faces of the bodies as the last answer of the engine has them: a face of the view's selection or pick becomes the name a new
  // reference stores here (its reference name where it has a shorter one, else its persistent name).
  const faceLookup = useCallback<FaceLookup>(
    (bodyId, faceId) => faceReferenceOf(modelView.bodies, bodyId, faceId),
    [modelView],
  );
  const endAnalysisPick = analyses.endPick;
  const endModes = useCallback(() => {
    setNavMode(null);
    setPlanePick(null);
    endAnalysisPick();
  }, [endAnalysisPick]);
  /** Before the plane of a sketch is chosen. */
  const endOtherPicks = useCallback(() => {
    setNavMode(null);
    endAnalysisPick();
  }, [endAnalysisPick]);
  const selectStep = useCallback((stepId: string, treeRowId: string | null) => {
    setSelectedStepId(stepId);
    setSelectedTreeId(treeRowId);
    setSelectedSubId(null);
  }, []);
  const functionSelectionRef = useSelectionForSteps(viewSelectionRef, model.document);
  // The function commands of the step kinds (steps/<kind>/ui.tsx): the extrusion today. The window only asks whether one runs.
  const stepContext: StepUiContext = {
    model,
    workspace,
    doc,
    modelView,
    engineReady,
    t,
    decimalComma: usesDecimalComma(language),
    viewport,
    viewportRef,
    catalogue,
    editor,
    sketchView,
    finishing,
    setFinishing,
    viewBeforeSketch,
    selectedStepId,
    viewSelectionRef: functionSelectionRef,
    fullSelectionRef: viewSelectionRef,
    faceLookup,
    showStatus,
    report,
    runCommand,
    runCommandAnswer,
    endModes,
    selectStep,
  };
  const stepCommands = useStepCommands(stepContext);
  const commandRunning = stepCommands.active !== null;
  // While a rib or a web is chosen, finished sketches also show the curves their projections bring in: the wall may run along one.
  const wallRunning = stepCommands.active?.type === "rib" || stepCommands.active?.type === "web";
  const { giveWay } = stepCommands;
  // At which places the view shows things, set before the bodies and sketches are given to it below. What a command is about to add lies where its step does.
  const stepIn = (stepCommands.editingId === null ? undefined : doc.timeline.find((f) => f.id === stepCommands.editingId)?.component) ?? activeComponent;
  const sketchId = editor?.sketchId;
  const roomOf = useMemo(() => (sketchId === undefined ? undefined : doc.timeline.find((f) => f.id === sketchId)?.component) ?? stepIn, [doc, sketchId, stepIn]);
  // While a slider or a diamond is dragged, or the motion is checked or played, the view shows the parts where the bar puts them.
  const jointDoc = motion.previewDoc ?? joints.viewDoc;
  const places = useMemo(() => {
    const isolated = isolatedPlaces(isolation.isolation, doc);
    // The view works in the coordinates of the part that is worked on, so a sketch, the handles of a step, the grid and the origin are where its numbers say.
    const view = activePlaceOf(doc, roomOf, activePlace);
    return scenePlaces(jointDoc, { draftIn: stepIn, view, ...(activePlace === "" ? {} : { worked: activePlace }), ...(isolated ? { isolated } : {}) });
  }, [doc, jointDoc, stepIn, roomOf, activePlace, isolation.isolation]);
  // Before the effects of the sketch and the commands, which turn the camera to a plane of the part.
  useLayoutEffect(() => {
    viewport?.setPlaces(places);
  }, [viewport, places]);
  // The render workspace: its pictures, its tools and what it does to the 3D view.
  const filmContext = useCallback(() => ({ motion: animation.source(), project: fileState.displayName ?? "" }), [animation, fileState.displayName]);
  const render = useRenderWorkspace({ t, model, doc, on: rendering, scene, places, explosion, dirty, show: showStatus, filmContext });
  const renderDesk = render.desk;
  // The drawing workspace: the sheet of a part, its menus and the drawings in the tree. It opens itself through the workspace switch, which is made further down.
  const sheetPicture = useCallback((checksum: string) => model.meshes.bytesOf(checksum), [model]);
  const confirmAsk = useConfirm();
  const enterDrawing = useRef<() => boolean>(() => false);
  const enterDrawingNow = useCallback(() => enterDrawing.current(), []);
  const saySheet = useRefusals(showStatus, dropStatus);
  const drafts = useDrawingWorkspace({ t, model, doc, on: drafting, locked: animating || rendering ? t("main.workspace.locked") : null, confirm: confirmAsk, show: saySheet, enter: enterDrawingNow });
  // Changing the sheet itself: what is chosen on it, its tools and dragging.
  const sheetEdit = useDrawingEdit({ t, model, doc, on: drafting, drawing: drafts, bodies: modelBodies, show: saySheet });
  const sheetHolder = useSheetHolder();
  const sheetParts = useParts({ t, model, drawing: drafts, edit: sheetEdit, hold: sheetHolder.parts, show: saySheet });
  const sheetSmall = useSmall({ t, model, drawing: drafts, edit: sheetEdit, hold: sheetHolder.small, bodies: modelBodies, show: saySheet });
  const sheetHand = useByHand({ t, model, drawing: drafts, edit: sheetEdit, hold: sheetHolder.hand, sketching: sheetSketchAt !== null, show: saySheet });
  const sheetSymbols = useSymbols({ t, model, drawing: drafts, edit: sheetEdit, hold: sheetHolder.symbols, show: saySheet });
  const showSurfacesTab = useCallback(() => {
    renderDesk.show(null);
    renderDesk.setPanel("surfaces");
  }, [renderDesk]);
  const showSurfaces = rendering ? showSurfacesTab : undefined;
  // While a step is made, the view offers only what lies in the same space as the step: the one place where that rule is applied (document-view.ts).
  // "Verbinden" makes no step: it takes points on the parts in the active component, each in a space of its own.
  const makesStep = (stepCommands.holds && stepCommands.active?.type !== JOINT) || pickingPlane || editor !== null;
  useEffect(() => {
    viewport?.setRoom(makesStep ? places.spaceOf("component", roomOf) : null);
  }, [viewport, makesStep, places, roomOf]);
  useEffect(() => {
    beginPickRef.current = () => {
      if (!giveWay()) {
        showStatus({ text: t("main.title.undoInCommand"), tone: "warning" });
        return false;
      }
      setPlanePick(null);
      return true;
    };
  }, [giveWay, showStatus, t]);
  useMeshPickGuard({ viewport, store: model.document, active: refusesMeshBodies(stepCommands.active?.type ?? null) || planePick !== null, t, showStatus });
  // Some of the commands as plain functions (stable between renders), so effects and callbacks depend on them and not on the whole object.
  const { isRunning: isCommandRunning, isHolding: isCommandHolding, cancelActive: cancelCommand, edit: editStepOfKind } = stepCommands;
  const draftId = stepCommands.draft?.featureId;
  const draftName = stepCommands.draft?.label;
  const draftType = stepCommands.draft?.type;
  const draftGlyph = stepCommands.draft?.glyph;
  // The answer of a rebuild brings a new list of step states that mostly says what the last one said; only a difference builds the steps again.
  const [keepStatuses] = useState(keepTimelineStatuses);
  const timelineStatuses = useMemo(() => keepStatuses(modelView.steps), [keepStatuses, modelView.steps]);
  const timelineSteps = useMemo(
    () => buildTimeline(doc, timelineStatuses, timelineText, draftId && draftName && draftType ? { featureId: draftId, label: draftName, type: draftType, ...(draftGlyph ? { glyph: draftGlyph } : {}) } : null),
    [doc, timelineStatuses, timelineText, draftId, draftName, draftType, draftGlyph],
  );
  const steps = useMemo(
    () =>
      timelineSteps.map((s) => {
        if (s.state === "error" && failureWordsOf.has(s.featureId)) return { ...s, reason: markerReason(failureWordsOf.get(s.featureId)!) };
        if (s.state === "warning" && warningWordsOf.has(s.featureId)) return { ...s, reason: warningWordsOf.get(s.featureId)! };
        return s;
      }),
    [timelineSteps, failureWordsOf, warningWordsOf],
  );

  // Closes the windows of a part from a file (filled below, where they are made): their preview belongs to the document that goes.
  const endLinked = useRef<() => void>(() => undefined);
  // The picture for a file saved while the view shows a state nobody has taken over (filled below as well).
  const keptPicture = useRef<() => { bytes: Uint8Array | null } | null>(() => null);
  // The picture of the view as it stands. A frame that never comes (a minimised window) must not keep a save waiting.
  const takePicture = useCallback(
    async (maxSide: number): Promise<Uint8Array | null> => {
      if (!viewport) return null;
      const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), THUMBNAIL_WAIT_MS));
      return Promise.race([viewport.capture(maxSide), timeout]);
    },
    [viewport],
  );
  // What the file flow needs from this window: the picture of the view for the file's thumbnail, and ending what is open
  // (a sketch, a running command) before another document replaces this one. Neither ever throws.
  useEffect(() => {
    if (!files) return;
    return files.flow.attachHost({
      thumbnail: async (maxSide) => {
        const kept = keptPicture.current();
        return kept !== null ? kept.bytes : takePicture(maxSide);
      },
      prepareReplace: async () => {
        endLinked.current();
        cancelCommand();
        // Directly on the workspace, not through sketch.finish: this runs inside a file command, and the registry runs one
        // command after the other, so a nested command would wait for the one that waits for it. Without the automatic constraints
        // (the setting is for sketches the user finishes; this one is discarded with the document).
        try {
          await workspace.finishSketch({ auto: false });
        } catch (error) {
          console.warn("The open sketch could not be finished before the document was replaced.", error);
        }
        setPlanePick(null);
        setSelectedTreeId(null);
        setSelectedStepId(null);
        setSelectedSubId(null);
        workspace.setMode("design");
      },
      // Values of the opened document that differed from their formulas were calculated again: a quiet line in the status bar.
      recalculated: (count) => showStatus({ text: recalculatedText(t, count), tone: "info" }),
    });
  }, [files, takePicture, cancelCommand, workspace, showStatus, t]);

  // Choosing the plane of a sketch: "Neue Skizze" (origin planes and flat body faces), "Skizzenebene neu wählen", and the menu of a sketch.
  const planeChoice = useSketchPlanePick({
    model,
    doc,
    viewport,
    pick: planePick,
    setPick: setPlanePick,
    sketchOpen: editor !== null,
    extruding: commandRunning,
    closed: outsideDesign !== null,
    faceLookup,
    selectionRef: functionSelectionRef,
    show: showStatus,
    report,
    onBegin: endOtherPicks,
  });
  const { repickIfLost } = planeChoice;

  // The components: which one is active, how the tree draws them, their menus, the window that makes one, the questions (use-components.tsx).
  const partsLink = useRef<PartsLink | null>(null);
  // The parts that come from a file: a newer state, detaching, and what a double-click on one says (use-linked-parts.tsx).
  const linkedPicture = useCallback(() => takePicture(THUMBNAIL_MAX_SIDE), [takePicture]);
  const linked = useLinkedParts({ model, doc, show: showStatus, picture: linkedPicture, links: files?.links ?? null, watch: linkWatch });
  useEffect(() => {
    endLinked.current = linked.dismiss;
    keptPicture.current = linked.keptPicture;
  }, [linked.dismiss, linked.keptPicture]);
  const components = useComponents({
    linked,
    parts: partsLink,
    model,
    doc,
    band: settings.componentBand,
    sketchOpen: editor !== null,
    commandRunning,
    selectedBodies: () => bodiesOfSelection(model.document.getSnapshot(), viewSelectionRef.current),
    isolated: isolation.isolation?.target.kind === "component" ? isolation.isolation.target : null,
    onIsolate: ({ id, at }) => isolation.toggle({ kind: "component", id, ...(at === undefined ? {} : { at }) }, componentOf(doc, id)?.name ?? id),
    show: showStatus,
    report,
  });
  const { assembly, activate: activateComponent, prepareMove } = components;
  // The signs of the connections in the view; a click on one chooses its row in the browser, with the way down to it opened.
  const jointSignList = useMemo(() => jointSigns(jointDoc, joints.frames, joints.states, activePlace), [jointDoc, joints.frames, joints.states, activePlace]);
  // The limits of the connection of the bar in the picture, at the parts as the view shows them.
  const limitMarks = useMemo(
    () => (motion.joint ? motionMarks(jointDoc, joints.frames, motion.joint.id, activePlace, (id) => modelBodies.find((b) => b.id === id)?.bbox) : []),
    [motion.joint, jointDoc, joints.frames, activePlace, modelBodies],
  );
  const selectedJointId = treeJointId ?? partJointId;
  const selectJointSign = useCallback(
    (sign: JointSign) => {
      const now = model.document.getSnapshot();
      const rowId = atPlace(now, jointRowId(sign.id), sign.place);
      const open = [...expandedFor(now, sign.component, sign.place), atPlace(now, inComponent(JOINTS_FOLDER_ID, sign.component), sign.place)];
      setTreeExpanded((rows) => (open.every((id) => rows.has(id)) ? rows : new Set([...rows, ...open])));
      setSelectedTreeId(rowId);
      setSelectedStepId(null);
      setSelectedSubId(null);
    },
    [model],
  );
  // The connections in the browser: renaming, deleting and their menu.
  const jointBlocked = useCallback(() => (editor !== null ? t("steps.component.reasonSketch") : commandRunning ? t("steps.component.reasonCommand") : null), [editor, commandRunning, t]);
  const jointRows = useJointRows({ t, doc, runCommand, show: showStatus, blocked: jointBlocked, decimalComma: usesDecimalComma(language) });
  // The timeline shows the steps of the active component and of what is below it; a step that is still being made is always there.
  const stepFilter = useMemo(() => filterSteps(doc, activeComponent), [doc, activeComponent]);
  const shownSteps = useMemo(() => (stepFilter.all ? steps : steps.filter((s) => s.draft || stepFilter.visible.has(s.featureId))), [steps, stepFilter]);

  // Editing the timeline: the menu of a step, renaming, deleting, switching steps off and the rollback marker (use-timeline-edit.tsx).
  const timelineEdit = useTimelineEdit({
    model,
    doc,
    filter: stepFilter,
    steps: modelView.steps,
    sketchOpen: editor !== null,
    commandRunning,
    groupsShown: settings.timelineGroups === "on",
    showGroups: () => settingsStore.set("timelineGroups", "on"),
    beginRepick: planeChoice.beginRepick,
    canRepick: stepCommands.canRepick,
    repick: stepCommands.repick,
    show: showStatus,
    report,
    showStepError,
    fromGroup: components.fromGroup,
  });
  const { openBlock } = timelineEdit;

  /** Opens an existing step in the dialog of its kind (a double-click in the tree or the timeline); a step that is not built is not opened. */
  const { openHint: openLinkedHint } = linked;
  const linkedSteps = useMemo(() => timelinePartsOf(doc), [doc]);
  const openStep = useCallback(
    (featureId: string) => {
      // A step of a part that comes from a file is not edited here: the window says which file it is.
      if (model.commands.linkedRefusal("sketch.edit", { sketch: featureId }) !== null && openLinkedHint(featureId)) return;
      const blocked = openBlock(featureId);
      if (blocked) {
        showStatus({ text: blocked, tone: "warning" });
        return;
      }
      const feature = model.document.getSnapshot().timeline.find((f) => f.id === featureId);
      if (feature) editStepOfKind(featureId, feature.type);
    },
    [model, editStepOfKind, openBlock, openLinkedHint, showStatus],
  );

  const openSketch = useCallback(
    async (featureId: string) => {
      if (editor || isCommandRunning()) return;
      const feature = model.document.getSnapshot().timeline.find((f) => f.id === featureId);
      if (!feature || feature.type !== "sketch") return;
      if (model.commands.linkedRefusal("sketch.edit", { sketch: featureId }) !== null && openLinkedHint(featureId)) return;
      // A sketch that is switched off, or lies behind the rollback marker, is not built: it opens again once it counts.
      const blocked = openBlock(featureId);
      if (blocked) {
        showStatus({ text: blocked, tone: "warning" });
        return;
      }
      // A sketch whose face the model has lost cannot be opened: a double-click asks for another plane (or, when an earlier step failed, says which).
      if (model.sketchPlane(featureId)?.state === "failed") {
        if (repickIfLost(featureId)) return;
        const words = failureWordsOf.get(featureId);
        if (words) {
          showStatus({ text: markerReason(words), tone: "warning" });
          return;
        }
      }
      setPlanePick(null);
      await runCommand("sketch.edit", { sketch: featureId }, (error, details) => sketchOpenFailure(t, error, details));
    },
    [editor, isCommandRunning, model, repickIfLost, openBlock, openLinkedHint, failureWordsOf, showStatus, runCommand, t],
  );

  const finishSketch = useCallback(async () => {
    if (!openEditor || finishing) return;
    setFinishing(true);
    try {
      await runCommand("sketch.finish", {}, (error) => ({ title: t("main.errors.sketchFinishTitle"), code: "HC-MAIN-003", text: t("main.errors.sketchFinishText"), error }));
    } finally {
      setFinishing(false);
    }
  }, [openEditor, finishing, runCommand, t]);

  // ---- the parameter dialog shows a place of the model: a dimension in its sketch, the step of a field ----------------

  /** The row the user came from after a jump; the control "Zurück zu Parameter ändern" over the view leads back. */
  const [parametersBack] = useState(createParametersBack);
  // The list of broken references: its count for the status bar, the way back over the view and the start of a repair, which is the one the step's menu gives.
  const broken = useBrokenReferences({
    doc,
    steps: modelView.steps,
    sketchOpen: editor !== null,
    isCommandRunning,
    beginSketchRepick: planeChoice.beginRepick,
    canRepick: stepCommands.canRepick,
    repick: stepCommands.repick,
    openStep,
  });
  /** A dimension to select as soon as the session of the sketch that was just opened exists. */
  const pendingFocus = useRef<{ sketchId: string; ids: readonly string[] } | null>(null);
  const showPlace = useCallback(
    async (place: ShowPlace): Promise<ShowResult> => {
      const gone: ShowResult = { ok: false, reason: t("main.parameters.jumpGone") };
      const snapshot = model.document.getSnapshot();
      if (place.kind === "field") {
        if (!snapshot.timeline.some((f) => f.id === place.step)) return gone;
        // The same as a click on the step in the timeline; the timeline scrolls to it.
        setSelectedStepId(place.step);
        setSelectedSubId(null);
        setSelectedTreeId(rows.find((r) => r.featureId === place.step && r.kind === "sketch")?.id ?? null);
        requestAnimationFrame(() => document.querySelector(`[data-testid="timeline-step-${place.step}"]`)?.scrollIntoView({ block: "nearest", inline: "center" }));
        return { ok: true };
      }
      const feature = snapshot.timeline.find((f) => f.id === place.sketch);
      if (!feature || feature.type !== "sketch" || !feature.sketch.constraints.some((c) => c.id === place.constraint)) return gone;
      // The sketch is open already: the dimension is selected there and brought into sight.
      if (sketchSession && sketchSession.sketchId === place.sketch) {
        sketchSession.focusFact([place.constraint]);
        return { ok: true };
      }
      if (isCommandRunning()) return { ok: false, reason: t("main.parameters.jumpBusy") };
      // Another sketch is open: it is finished first, the way "Skizze beenden" does it.
      if (editor) {
        await finishSketch();
        if (workspace.sketch !== null) return { ok: false, reason: t("main.parameters.jumpFailed", { reason: t("main.errors.sketchFinishText") }) };
      }
      const blocked = openBlock(place.sketch);
      if (blocked) return { ok: false, reason: blocked };
      if (model.sketchPlane(place.sketch)?.state === "failed") {
        const words = failureWordsOf.get(place.sketch);
        return { ok: false, reason: words ? markerReason(words) : t("main.parameters.jumpFailed", { reason: feature.name }) };
      }
      setPlanePick(null);
      pendingFocus.current = { sketchId: place.sketch, ids: [place.constraint] };
      const answer = await model.commands.run("sketch.edit", { sketch: place.sketch });
      if (answer.ok) return { ok: true };
      pendingFocus.current = null;
      return { ok: false, reason: answer.error.code === "busy" ? t("main.parameters.jumpBusy") : t("main.parameters.jumpFailed", { reason: commandErrorText(t, answer.error) }) };
    },
    [model, workspace, editor, sketchSession, isCommandRunning, finishSketch, openBlock, failureWordsOf, rows, t],
  );
  // The sketch opened for a jump has its session: the dimension is selected there (the session of an earlier sketch does not count).
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending || !sketchSession || sketchSession.sketchId !== pending.sketchId) return;
    pendingFocus.current = null;
    sketchSession.focusFact(pending.ids);
  }, [sketchSession]);

  // A reload while a sketch was open: open it again once the engine answers. A failure is shown in our own dialog (with the id from
  // the address and the technical error under the details) and the page starts without the sketch.
  const [sketchFromUrl] = useState(() => readUrlState().sketch);
  const restoreStarted = useRef(false);
  const sheetPhase = drafts.state.phase;
  const [restored, setRestored] = useState(sketchFromUrl === undefined);
  useEffect(() => {
    const id = sketchFromUrl;
    if (restored || restoreStarted.current || !id || !engineReady || !viewport) return;
    const opened = model.document.getSnapshot();
    const onSheet = drawingsOf(opened).find((d) => d.sheets.some((s) => s.sketches?.some((x) => x.id === id)));
    // A sketch on a sheet is opened in the drawing workspace, which is entered first, and one on a view needs the edges of the view.
    if (onSheet && sheetPhase !== "ready" && sheetPhase !== "failed") return;
    restoreStarted.current = true;
    if (onSheet || (workspace.mode === "drawing" && !workspace.sketch)) {
      // A sketch on a sheet. One that was still empty is in no document, and nothing is lost with it.
      const again = onSheet && !workspace.sketch ? model.commands.run("drawing.sketch.edit", { id: onSheet.id, sketch: id }) : null;
      void Promise.resolve(again).then((answer) => {
        setRestored(true);
        if (answer && !answer.ok) showStatus({ text: commandErrorWords(t, answer.error) ?? answer.error.message, tone: "warning" });
      });
      return;
    }
    const feature = opened.timeline.find((f) => f.id === id);
    const opening: Promise<void> =
      workspace.sketch?.sketchId === id
        ? Promise.resolve() // still open in the workspace (the window was built again without a reload)
        : feature && feature.type === "sketch"
          ? model.commands.run("sketch.edit", { sketch: id }).then((answer) => {
              if (!answer.ok) throw new Error(answer.error.message);
            })
          : Promise.reject(new Error(`The sketch "${id}" from the address is not in the document.`));
    opening.then(
      () => setRestored(true),
      (error: unknown) => {
        console.warn("The open sketch could not be restored after the reload; starting without it.", error);
        setRestored(true);
        void report(
          feature && feature.type === "sketch"
            ? { title: t("main.errors.sketchRestoreFailedTitle"), code: "HC-MAIN-007", text: t("main.errors.sketchRestoreFailedText", { name: feature.name }), error }
            : { title: t("main.errors.sketchRestoreMissingTitle"), code: "HC-MAIN-006", text: t("main.errors.sketchRestoreMissingText", { id }), error },
        );
      },
    );
  }, [restored, sketchFromUrl, engineReady, viewport, sheetPhase, model, workspace, report, showStatus, t]);

  // The open sketch on a sheet: the same tools on another surface (drawing/sketch/). Its paper is white in every theme, so the light colours apply.
  const sheetColour = resolveSketchColour(settings.sketchColour, themeKey, "light");
  const sheetOptions = useMemo<SketchLayerOptions>(() => ({ ...layerOptions, colour: sheetColour, showProfile: true, showProjected: true }), [layerOptions, sheetColour]);
  const sheetSketch = useSheetSketch({
    workspace,
    editor: sheetSketchAt ? openEditor : null,
    at: sheetSketchAt,
    options: sheetOptions,
    decimalComma: usesDecimalComma(language),
    reject: rejectSketch,
    onTool: (id) => {
      if (isRepeatableTool(id)) repeatMemory.note("sketch", id);
    },
    onNotOffered: () => showStatus({ text: t("main.drawing.refused.sketchTool"), tone: "warning" }),
  });

  // A view with too many edges offers none; the sketch opens all the same, so it has to be said.
  const edgesLeftOut = sheetSketchAt?.edgesLeftOut;
  useEffect(() => {
    if (edgesLeftOut !== undefined) showStatus({ text: t("model.problem.sheet_sketch_edges_left_out", { count: edgesLeftOut }), tone: "warning" });
  }, [edgesLeftOut, showStatus, t]);

  // The session of the open sketch: tools, selection, typed values and the messages of refused edits.
  useEffect(() => {
    if (!editor || !layer) return;
    const opened = new SketchSession({
      editor,
      layer,
      options: optionsRef.current,
      reject: (rejection) => rejectRef.current(rejection),
      decimalComma: usesDecimalComma(languageRef.current),
      // The unit and decimals of the document, read at every use: changing the unit while a sketch is open applies at once.
      settings: () => model.document.getSnapshot().settings,
      // The parameters and dimensions a formula typed into a value may use.
      scope: sketchScopeProvider(() => model.document.getSnapshot(), editor.sketchId),
      // The tool the user chose last (a button, a key, the repeat key) is what the Space bar starts again.
      onLocked: (reason) => sayLocked.current(reason),
      onTool: (id) => {
        if (isRepeatableTool(id)) repeatMemory.note("sketch", id);
      },
      // The bodies of the 3D view for "Projizieren" and "Schnittmenge".
      bodies: viewportBodyPicker(() => viewportRef.current, () => model.getModelView().bodies),
    });
    setSketchSession(opened);
    // The view of this moment (where the camera is heading, when it is moving) is what the user had before the sketch; kept once per opened sketch.
    const before = viewportRef.current && inDocument(viewportRef.current).getTargetView();
    if (before && viewBeforeSketch.current?.editor !== editor) viewBeforeSketch.current = { editor, view: before };
    layer.alignToSketch(true);
    return () => {
      opened.dispose();
      setSketchSession(null);
    };
  }, [editor, layer, model, repeatMemory]);
  useEffect(() => {
    if (!editor) viewBeforeSketch.current = null;
  }, [editor]);
  useEffect(() => {
    sketchSession?.setOptions(layerOptions);
  }, [sketchSession, layerOptions]);

  // Dev channel only: the open editor and the 3D view are reachable for the end-to-end tests next to the model (see main-model.ts).
  useEffect(() => {
    const hooks = (window as unknown as DevHooks).__halfcube;
    if (hooks) {
      hooks.editor = openEditor;
      hooks.session = sheetSketchAt ? sheetSketch.session : sketchSession;
      hooks.layer = sheetSketchAt ? sheetSketch.layer : layer;
      hooks.viewport = scene;
      hooks.documentView = viewport;
      hooks.prepareMove = prepareMove;
      hooks.explosion = explosion;
      hooks.animation = animation;
    }
  }, [openEditor, sheetSketchAt, sheetSketch.session, sheetSketch.layer, sketchSession, layer, scene, viewport, prepareMove, explosion, animation]);

  // ---- the address bar -----------------------------------------------------------------------------------------------

  useEffect(() => {
    if (restored) patchUrl({ sketch: openEditor?.sketchId ?? null });
  }, [restored, openEditor]);
  useEffect(() => {
    // The chosen line type belongs to the page "Darstellung → Linien" only (that page writes it); elsewhere it leaves the address.
    patchUrl({ settings: settingsTab, ...(settingsTab === "lines" ? {} : { line: null }) });
  }, [settingsTab]);

  // What a restart for an update would lose: the unsaved changes of the document (updates/work.ts).
  const stepCount = doc.timeline.length;
  useEffect(() => {
    workStore.set(dirty ? { name: documentName, steps: stepCount } : null);
  }, [dirty, documentName, stepCount]);
  useEffect(() => () => workStore.set(null), []);

  // The window title follows the document: name, a dot while it is unsaved, the product name (the main process puts the version behind it).
  useEffect(() => {
    document.title = `${documentName}${dirty ? " ●" : ""} – ${branding.name}`;
  }, [documentName, dirty]);

  // The update views ask for a settings tab ("Einstellungen für Updates"); the dialog's state lives here.
  useEffect(() => {
    const onOpenSettings = (event: Event) => {
      const tab = (event as CustomEvent<unknown>).detail;
      setSettingsTab(isSettingsTab(tab) ? tab : null);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpenSettings);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpenSettings);
  }, []);

  // ---- choosing the plane of a sketch (the pick mode of the view and the clicks are in use-sketch-plane-pick.ts) -----------------------

  const hoverPlane = useCallback(
    (plane: OriginPlane | null) => {
      const ref: EntityRef | null = plane ? { kind: "plane", plane } : null;
      viewport?.setHover(ref);
    },
    [viewport],
  );

  // ---- what the 3D view shows ------------------------------------------------------------------------------------------

  // The component each body belongs to, so the filter "Komponente" can select by it. A key (not the map) decides when the bodies are
  // given to the view again: a change of the document that leaves the components alone must not upload them anew.
  const componentKey = JSON.stringify(doc.components.map((c) => [c.id, c.bodies.map((b) => b.id)]));
  // The bodies the eye hides are left out of the list the view gets: so they are not drawn, cannot be picked, are not cut by a section and do not
  // count for the fit. The bodies that stay keep their meshes (the view reuses the buffers of a body that comes with the same arrays).
  const hiddenKey = JSON.stringify(hiddenBodiesUnder(isolation.isolation, hiddenBodiesInSpace(doc)));
  useEffect(() => {
    const componentOf = new Map<string, string>();
    for (const [id, bodies] of JSON.parse(componentKey) as [string, string[]][]) for (const b of bodies) componentOf.set(b, id);
    // The document's see-through values are read from the store at this moment (a change of one alone never uploads the bodies again).
    const stored = new Map(model.document.getSnapshot().components.flatMap((c) => c.bodies).map((b) => [b.id, opacityOfTransparency(transparencyOf(b))]));
    viewport?.setBodies(committedBodies(modelView, componentOf, (id) => stored.get(id), new Set(JSON.parse(hiddenKey) as string[])));
  }, [viewport, modelView, componentKey, hiddenKey, model]);
  // The animation draws on top of what the view just got, so this stands behind the effects that give it bodies and places.
  const animationBoxOf = useCallback((body: string) => modelView.bodies.find((b) => b.id === body)?.bbox, [modelView]);
  const redrawn = useMemo(() => ({ modelView, componentKey, hiddenKey, places }), [modelView, componentKey, hiddenKey, places]);
  useAnimationContext(animation, { doc: joints.viewDoc, frames: joints.frames, boxOf: animationBoxOf, animating, baseName: t("main.workspace.animation"), viewport, session, model, redrawn });

  // While the marker is played or stepped, the sketches and construction steps it has just passed are drawn although their eye is closed (display only: the
  // document, the eyes and the tree keep saying what is stored). It is the document the view reads for them, never given back to the store.
  const playShown = timelineEdit.playShown;
  // A hidden component covers the eyes of everything in it: its sketches and its construction geometry are not drawn either, also while the marker plays.
  const coveredSteps = useMemo(() => hiddenStepsInSpace(doc), [doc]);
  const viewDoc = useMemo(() => withPlaybackEyes(doc, playShown), [doc, playShown]);
  useEffect(() => {
    if (!viewport) return;
    const finished = finishedSketchData(
      viewDoc.timeline.filter((f): f is SketchFeature => f.type === "sketch" && sketchShownUnder(isolation.isolation, f) && !coveredSteps.has(f.id) && f.id !== editor?.sketchId),
      modelSteps,
      wallRunning,
    );
    // The open sketch is drawn by the sketch layer (sketch/session.ts); the view itself only draws the finished ones (a sketch on a
    // body face on the frame of the shown model).
    // In the exploded view the areas and curves would stand where the parts are not.
    viewport.setSketches(exploded || rendering ? [] : finished);
    const hooks = (window as unknown as DevHooks).__halfcube;
    if (hooks) hooks.drawn = { sketches: finished.map((s) => s.id), construction: hooks.drawn?.construction ?? [] };
  }, [viewport, viewDoc, coveredSteps, editor, modelSteps, wallRunning, isolation.isolation, exploded, rendering]);

  // The construction planes, axes and points of the shown model: drawn by the view and pickable (as references of a dialog, a sketch plane). Their size
  // follows the bodies (a plane on a face sits centred on it), so a changed model gives them again.
  useEffect(() => {
    // An isolation hides the construction geometry as well (the origin and the grid stay).
    const off = [...(isolation.isolation?.hiddenConstruction ?? []), ...coveredSteps];
    const shown = off.length > 0 ? withConstructionVisible(viewDoc, off, false) : viewDoc;
    const pickables = exploded || rendering ? [] : constructionPickablesOf(shown, modelSteps, undefined, modelBodies);
    viewport?.setConstructionPickables(pickables);
    const hooks = (window as unknown as DevHooks).__halfcube;
    if (hooks) hooks.drawn = { sketches: hooks.drawn?.sketches ?? [], construction: [...new Set(pickables.map((p) => p.stepId.split(":")[0]!))] };
  }, [viewport, viewDoc, coveredSteps, modelSteps, modelBodies, isolation.isolation, exploded, rendering]);

  // What belongs to the other components is drawn pale while one of them is active; with the top component active everything is drawn as it is.
  const pale = useMemo(() => {
    const within = activeComponent === ROOT_COMPONENT ? null : components.assembly?.band;
    return {
      bodies: paleBodies(doc, activeComponent),
      sketches: new Set(within ? doc.timeline.filter((f) => f.type === "sketch" && !within.has(f.component)).map((f) => f.id) : []),
    };
  }, [doc, activeComponent, components.assembly]);
  useEffect(() => {
    viewport?.setPale(pale);
  }, [viewport, pale]);

  // The cosmetic threads of the shown model (a thread step that does not cut the body): drawn by the view in fine lines, from what the engine reported.
  useEffect(() => {
    // The threads sit on faces of bodies: a body the eye or an isolation hides takes its threads with it (the same list the bodies are given).
    viewport?.setCosmeticThreads(cosmeticThreadsOf(doc, modelSteps, new Set(JSON.parse(hiddenKey) as string[])));
  }, [viewport, doc, modelSteps, hiddenKey]);

  // ---- the preview body of a running command -------------------------------------------------------------------------------

  const previewBodies = useMemo(() => modelView.bodies.filter((b) => b.preview).map(bodyData), [modelView]);
  useEffect(() => {
    // Shown for as long as the engine's answer holds a preview body: after OK or Cancel it goes away with the answer for the
    // committed document, so the body never flashes out in between.
    viewport?.setPreview(previewBodies.length > 0 ? { bodies: previewBodies } : null);
  }, [viewport, previewBodies]);

  // ---- selecting in the 3D view: click, frame, freehand loop, brush, filters, "Durch auswählen" ----------------------------------------

  // The view's mouse belongs to the selection only while nothing else uses it: no open sketch, no command that picks (the extrusion, the plane
  // of a new sketch, the targets of an analysis). A navigation mode of the bar catches the left button before the view sees it.
  const analysisPicking = Boolean(analyses.properties?.pickMode);
  const placingLamp = useSyncExternalStore(renderDesk.lights.subscribe, () => renderDesk.lights.getState().placing !== null);
  const selectEnabled = !editor && !commandRunning && !pickingPlane && !analysisPicking && !placingLamp;
  // What the tools of the body tab need to know of the window; the toolbar draws them, and the repeat key reads the same state.
  const partMove = useRef<(() => void) | null>(null);
  // The tools of the animation tab are done by AnimationTools, which knows what is chosen.
  const animationActions = useRef<AnimationToolWiring>(null);
  const [viewMenu, setViewMenu] = useState<DOMRect | null>(null);
  const toolbarWiring: ToolbarWiring = {
    engineReady,
    commands: stepCommands,
    pickingPlane,
    onNewSketch: planeChoice.toggleNew,
    analysisMenuOpen: analyses.menuAnchor !== null,
    onAnalysisMenu: analyses.openMenu,
    moveChosenParts: () => partMove.current,
    onToolStarted: (id) => repeatMemory.note("part", id),
    dialog: workspaceState.dialog,
    workspace: workspaceState.mode,
    onToolRefused: (text) => showStatus({ text, tone: "warning" }),
    animationTools: animating
      ? {
          openClose: () => animationActions.current?.openClose(),
          explode: () => animationActions.current?.explode(),
          assemble: () => animationActions.current?.assemble(),
          turntable: () => animationActions.current?.turntable(),
          openViews: (anchor) => animationActions.current?.openViews(anchor),
          viewsOpen: viewMenu !== null,
          text: () => animationActions.current?.text(),
          fade: () => animationActions.current?.fade(),
        }
      : undefined,
    renderTools: render.tools,
    drawingTools: drafting
      ? {
          ready: drafts.sheet !== undefined,
          menu: drafts.menu,
          toggle: drafts.toggleMenu,
          paper: drafts.sheet ? t(drafts.sheet.landscape ? "main.drawingWorkspace.paper.landscape" : "main.drawingWorkspace.paper.portrait", { paper: drafts.sheet.paper }) : undefined,
          upright: drafts.sheet?.landscape === false,
          scale: drafts.state.scene ? `${drafts.state.scene.scale.paper}:${drafts.state.scene.scale.model}` : undefined,
          active: sheetEdit.tool,
          grain: drafts.sheet?.views.some((v) => v.grain !== undefined && !v.off) === true,
          toggleTool: sheetEdit.toggleTool,
          toggleGrain: sheetEdit.toggleGrain,
          addNote: sheetEdit.addNote,
          hasList: drafts.hasList,
          partsList: drafts.partsList,
          handReady: sheetHand.ready,
          handMenu: sheetHand.menuOpen,
          hand: sheetHand.tool !== null,
          toggleHand: sheetHand.toggleMenu,
        }
      : undefined,
  };
  // The keys of the key map re-render the window when they change (tooltips of the toolbar, the ring menu); the body tools' keys start their tools.
  useKeymap();
  useBodyToolKeys({
    inSketch: openEditor !== null,
    views: () => {
      const views = toolViews("body", { ...toolbarWiring, t });
      // In the animation workspace the Move key still opens the value of a free part that is chosen: it makes a movement there.
      if (!animating || chosenParts.length !== 1 || animation.stage()?.holdOf(chosenParts[0]!.path.split("/").at(-1)!)) return views;
      return views.map((v) => (v.id === "move" ? { ...v, state: { run: () => askMoveParts(chosenParts) } } : v));
    },
    notYet: t("main.toolbar.notYet"),
    refuse: (text) => showStatus({ text, tone: "warning" }),
  });
  // The Space bar starts the last command again, never while a command is under way (a function or a dialog that holds the window, a plane or a target being chosen, a toolbar menu).
  const repeatLast = useRepeatLast({
    memory: repeatMemory,
    inSketch: openEditor !== null,
    session: sheetSketchAt ? sheetSketch.session : sketchSession,
    offers: sheetSketchAt ? offeredOnSheet : undefined,
    wiring: toolbarWiring,
    t,
    partBusy: commandRunning || workspaceState.dialog !== null || pickingPlane || analysisPicking || analyses.menuAnchor !== null,
    finishing,
    creating: stepCommands.creating,
    closed: outsideDesign !== null && sheetSketchAt === null,
    show: showStatus,
  });
  const selectionContent = useMemo(() => ({ modelView, doc }), [modelView, doc]);
  // In an assembly a click is about the part that lies directly in the active component (use-part-choice.ts).
  const widenPick = useRef<PartChoice["widen"]>((hit) => [hit]);
  // In the exploded view Esc lets go of what is selected first, then the view goes together.
  const escapeView = useCallback(() => {
    // In the animation workspace Esc stops the playing first, then lets go of the chosen bar and joint (the selection of the view goes with it).
    if (rendering && renderDesk.getState().shown !== null) {
      renderDesk.show(null);
      return true;
    }
    // Then the chosen lamp is let go of.
    if (rendering && renderDesk.lights.escape()) return true;
    if (animating) {
      const { playing, waiting } = animation.player.get();
      if (playing || waiting) {
        animation.pause();
        return true;
      }
      if (animation.get().selected !== null || treeJointId !== null) {
        animation.select(null);
        setSelectedTreeId(null);
        return false;
      }
    }
    // The exploded view stays in the render workspace: it is what the picture is of.
    if (!explosion.isOn() || rendering) return isolation.escape();
    if (scene && scene.getSelection().length > 0) return false;
    explosion.close();
    return true;
  }, [explosion, isolation, scene, animating, rendering, renderDesk, animation, treeJointId]);
  const selection = useSelection({ viewport: scene, enabled: selectEnabled, content: selectionContent, onEscape: escapeView, widen: (hit, before, mode) => widenPick.current(hit, before, mode) });
  // What is selected as the document names it: a part that is selected at two places is one thing for whoever works with the document.
  const selected = useMemo<readonly EntityRef[]>(() => [...new Map(selection.selection.map(documentRefOf).map((ref) => [refKey(ref), ref])).values()], [selection.selection]);
  const { select: selectInScene } = selection;
  const select = useCallback((refs: readonly EntityRef[]) => selectInScene(viewport?.sceneRefs(refs) ?? []), [viewport, selectInScene]);
  useEffect(() => {
    viewSelectionRef.current = selected;
  }, [selected]);
  // A click in the view chooses the row of what it is about; a click on something else lets go of that row again, never of one that was chosen in the tree.
  const rowFromView = useRef<string | null>(null);
  const followView = useCallback((rowId: string | null) => {
    const before = rowFromView.current;
    rowFromView.current = rowId;
    if (rowId === null) return setSelectedTreeId((chosen) => (chosen === before ? null : chosen));
    setSelectedTreeId(rowId);
    setSelectedStepId(null);
    setSelectedSubId(null);
    requestAnimationFrame(() => treeRowElement(rowId)?.scrollIntoView({ block: "nearest" }));
  }, []);
  // The "clear" of a dialog's target: the selection of the view goes, and with it the row a click in the view chose (a row chosen in the tree stays).
  const clearTarget = useCallback(() => {
    select([]);
    followView(null);
  }, [select, followView]);
  const partChoice = usePartChoice({
    offered: components.assembly !== null,
    doc,
    view: viewport,
    places,
    content: modelView,
    active: activeComponent,
    place: components.assembly?.place ?? "",
    enabled: selectEnabled,
    selection: selection.selection,
    select: selectInScene,
    onRow: followView,
  });
  const { parts: chosenParts, choose: chooseParts, askMove } = partChoice;
  // Moving a part changes the real places, so the exploded view goes together before.
  const askMoveParts = useCallback(
    (parts: Parameters<typeof askMove>[0]) => {
      explosion.collapse();
      askMove(parts);
    },
    [explosion, askMove],
  );
  const explode = useExplode({
    view: explosion,
    on: exploded,
    model,
    viewport: scene,
    doc,
    places,
    active: activeComponent,
    activePath: activePlace,
    bodies: modelBodies,
    frames: joints.frames,
    busy: !selectEnabled || motion.run !== null,
    show: showStatus,
    onEscape: () => {
      if (scene && scene.getSelection().length > 0) clearTarget();
      else explosion.close();
    },
  });
  // A click on one part that a connection moves shows the bar of that connection (the part's own side B first, else side A).
  const chosenJoint = useMemo(() => (chosenParts.length === 1 ? jointOfPart(doc, chosenParts[0]!.path) : null), [doc, chosenParts]);
  if (chosenJoint !== partJointId) setPartJointId(chosenJoint);
  useEffect(() => {
    widenPick.current = rendering && components.assembly === null ? wholeBody : partChoice.widen;
    partMove.current = chosenParts.length === 0 ? null : () => askMoveParts(chosenParts);
  });
  // A bar chosen in the animation's timeline chooses what it moves, so its joint bar or arrows stand in the view.
  const pickMove = useCallback(
    (move: AnimationMove) => {
      const joint = move.kind === "joint" ? doc.joints?.find((j) => j.id === move.joint) : undefined;
      const moved = move.kind === "place" ? move.part : joint && movingSide(joint).path[0];
      const occurrence = doc.occurrences?.find((o) => o.id === moved);
      const path = occurrence && pathsOf(doc, occurrence.component).find((x) => x.split("/").at(-1) === occurrence.id);
      // Like a click on the part, so it is marked in the view; a joint the part's own bar would not show is chosen in the tree instead.
      if (occurrence && path !== undefined && (!joint || jointOfPart(doc, path) === joint.id)) {
        clearTarget();
        setSelectedTreeId(partRowId(doc, occurrence.component, path));
        chooseParts([{ component: occurrence.component, path }]);
      } else if (joint) {
        selectInScene([]);
        setSelectedTreeId(jointRowId(joint.id));
      }
    },
    [doc, selectInScene, clearTarget, chooseParts],
  );
  // Playing lets go of what is chosen, so nothing is marked while the parts move.
  useEffect(() => {
    let was = false;
    return animation.player.subscribe(() => {
      const { playing, waiting } = animation.player.get();
      const now = playing || waiting;
      if (now && !was) {
        clearTarget();
        setSelectedTreeId(null);
      }
      was = now;
    });
  }, [animation, clearTarget]);
  // Another part or joint chosen than the one of the chosen bar: the bar is let go.
  const chosenKey = treeJointId ?? partJointId ?? chosenParts.map((p) => p.path.split("/").at(-1)).join();
  useEffect(() => {
    const selected = animation.get().selected;
    if (selected === null || chosenKey === "") return;
    const found = moveById(model.document.getSnapshot(), selected)?.move;
    if (!found) return;
    const own = found.kind === "joint" ? found.joint : found.kind === "place" ? found.part : null;
    if (own !== null && own !== chosenKey) animation.select(null);
  }, [chosenKey, animation, model]);
  // The part whose row is chosen in the tree, for the keys and the search.
  const chosenPart = useMemo(() => partOfTreeRow(doc, selectedTreeId, components.assembly?.place ?? ""), [doc, selectedTreeId, components.assembly]);
  /** A part was put in: its row is the chosen one, and what it lies in is open; among equal parts that are folded their row says which one it is. */
  const placedPart = useCallback(
    ({ component, path }: PartAt, focus: boolean) => {
      const now = model.document.getSnapshot();
      const rowId = partRowId(now, component, path);
      const around = wayUp(now, component, path)[1];
      const open = around ? expandedFor(now, around.component, around.place) : [];
      setTreeExpanded((rows) => new Set([...rows, ...open]));
      setSelectedTreeId(rowId);
      setSelectedStepId(null);
      setSelectedSubId(null);
      if (focus) focusTreeRow(rowId, equalRowId(now, component, path));
      chooseParts([{ component, path }]);
    },
    [model, chooseParts],
  );
  // Ctrl+C and Ctrl+V: copies bodies or the elements of the open sketch and pastes the copy at the pointer; the keys are not used while a function
  // dialog, the choice of a plane or a target is under way, nor in text fields.
  const clipboard = useClipboard({
    model,
    doc,
    modelView,
    viewport,
    viewSelectionRef,
    select,
    selectStep,
    sketchSession,
    sketchView,
    busy: commandRunning || pickingPlane || analysisPicking || analyses.menuAnchor !== null,
    pasteBlocked: exploded ? t("steps.explode.pasteClosed") : null,
    locked: outsideDesign,
    partOfTree: () => chosenPart,
    partOfView: () => (chosenParts.length === 1 ? chosenParts[0]! : null),
    viewAt: () => places.view.at,
    onPartPlaced: placedPart,
    show: showStatus,
    report,
  });
  useEffect(() => {
    partsLink.current = {
      ...clipboard,
      onPlaced: placedPart,
      movePart: (part) => askMoveParts(partPlacesOf(doc, part)),
      selectEqual: (part) => {
        chooseParts(pathsOf(doc, part.component).map((path) => ({ component: part.component, path })));
        setSelectedTreeId(equalRowId(doc, part.component, part.path));
        showStatus({ text: t("steps.occurrence.selectedAll", { count: pathsOf(doc, part.component).length }), tone: "info" });
      },
    };
  });
  // The closed areas of the shown finished sketches can be hovered and selected while selecting (no fill at rest): one lying on a body
  // face wins over that face like in the extrude command, so a click into a circle drawn on a face selects the circle, and E then
  // extrudes it, not the whole face. Declared after useSelection: its cleanup takes its selection out before the areas go.
  const restProfiles = useMemo(() => restingProfiles(catalogue, doc), [catalogue, doc]);
  useEffect(() => {
    if (!viewport || !selectEnabled || exploded || outsideDesign !== null) return;
    return () => viewport.setProfiles(null);
  }, [viewport, selectEnabled, exploded, outsideDesign]);
  // Replaced without clearing first, so a selected area that is still there stays selected.
  useEffect(() => {
    if (viewport && selectEnabled && !exploded && outsideDesign === null) viewport.setProfiles(restProfiles, { quiet: true });
  }, [viewport, selectEnabled, exploded, outsideDesign, restProfiles]);
  // The context menu of bodies and components (tree and view): the slider, the preview in every view, the one undo step.
  const bodyTransparency = useBodyTransparency({ model, doc, viewport, modelRevision: modelView, enabled: selectEnabled && outsideDesign === null, selection: selected, select, extraEntries: timelineEdit.bodyEntries, componentEntries: components.menuEntries, onEmptyComponent: components.openMenu, partOfView: partChoice.partOfView, show: showStatus, report });
  // A click on something pale only chooses it as a reference; the line at the top of the view says so, and a double-click makes its component the active one.
  const paleRef = selectEnabled && selected.length === 1 ? bodiesOfRef(doc, selected[0]!) : [];
  const paleBody = paleRef.length > 0 && pale.bodies.has(paleRef[0]!) ? componentOfBody(doc, paleRef[0]!) : undefined;
  const activateAt = (event: React.MouseEvent): void => {
    if (!viewport || !selectEnabled || navMode || outsideDesign !== null) return;
    if (!(event.target instanceof HTMLCanvasElement)) return;
    const nothingPale = pale.bodies.size + pale.sketches.size === 0;
    const ref = viewport.pick(event.clientX, event.clientY)?.ref;
    if (!ref) return;
    // A part opens at the place that was clicked, also one that is not pale.
    const part = components.assembly ? partOfRef(doc, sceneRefOf(ref, viewport.placeOf(ref)), { component: activeComponent, path: components.assembly.place }) : null;
    if (part) return activateComponent(part.part.component, part.part.path);
    if (nothingPale) return;
    const body = bodiesOfRef(doc, ref)[0];
    const sketch = "sketchId" in ref ? ref.sketchId : undefined;
    const target = body !== undefined ? componentOfBody(doc, body)?.id : doc.timeline.find((f) => f.id === sketch)?.component;
    if (target !== undefined && !components.assembly?.band.has(target)) activateComponent(target);
  };
  // Changing the workspace: refused while a sketch is open or a command runs; what only the design has closes on the way.
  const workspaceSwitch = useWorkspaceSwitch({
    workspace,
    store: model.document,
    mode: workspaceState.mode,
    sketchOpen: editor !== null,
    commandRunning: stepCommands.holds || workspaceState.dialog !== null || pickingPlane || finishing,
    finishFirst: (then) => afterSheetSketch(workspace, then),
    onEnter: (mode) => {
      // A measurement, the choice of an analysis target and the bar of a connection end here; the exploded view stays for a picture of it.
      cancelCommand();
      analyses.closeMenu();
      endAnalysisPick();
      if (mode === "animation") explosion.close();
      setNavMode(null);
      motion.stop();
      if (motion.joint) {
        clearTarget();
        setSelectedTreeId(null);
      }
    },
    // Back in the design workspace nothing is chosen, so no bar of a connection opens there and moves the model by accident.
    onLeave: (mode) => {
      clearTarget();
      setSelectedTreeId(null);
      if (mode !== "animation") return;
      animation.select(null);
      setViewMenu(null);
    },
  });
  // Choosing "Zeichnung" is the one click: the drawing of the part that was worked on opens, or is made. The part is read before the change, which shows the
  // whole assembly again.
  const changeWorkspace = (next: Workspace): void => {
    if (next !== "drawing") return workspaceSwitch.change(next);
    if (workspaceSwitch.blocked !== null) return showStatus({ text: workspaceSwitch.blocked, tone: "warning" });
    const from = workspaceState.mode;
    const part = model.document.activeComponent;
    // Nothing has to be finished first on the way into the drawing workspace, so the change is made at once.
    workspaceSwitch.change("drawing");
    if (workspace.mode !== "drawing" || from === "drawing") return;
    if (from === "design" || drawingsOf(model.document.getSnapshot()).length === 0) drafts.openFor(part);
  };
  useLayoutEffect(() => {
    enterDrawing.current = () => {
      if (workspaceSwitch.blocked !== null) {
        showStatus({ text: workspaceSwitch.blocked, tone: "warning" });
        return false;
      }
      workspaceSwitch.change("drawing");
      return workspace.mode === "drawing";
    };
  });
  // The way of a part ("Bewegungsspur"): of the part chosen now, else of the one looked at before, else of the first the animation moves.
  const [trail, setTrail] = useState(false);
  const [trailPart, setTrailPart] = useState<string | null>(null);
  const trailJoint = doc.joints?.find((j) => j.id === (treeJointId ?? partJointId));
  const trailChosen = chosenParts[0]?.path.split("/").at(-1) ?? (trailJoint ? movingSide(trailJoint).path[0] : undefined) ?? null;
  if (animating && trailChosen !== null && trailChosen !== trailPart) setTrailPart(trailChosen);
  const shownAnimation = animationId === null ? undefined : animationById(doc, animationId);
  const partExists = (id: string): boolean => (doc.occurrences ?? []).some((o) => o.id === id) || doc.components.some((c) => c.bodies.some((b) => b.id === id));
  const trailSubject = trailPart !== null && partExists(trailPart) ? trailPart : shownAnimation ? firstMovedPart(doc, shownAnimation) : null;
  const switchTrail = (on: boolean): void => {
    setTrail(on);
    if (!on || trailChosen !== null) return;
    if (trailSubject === null) return showStatus({ text: t("main.animationTools.trail.none"), tone: "info" });
    const name = placeNames(doc).get(trailSubject) ?? doc.components.flatMap((c) => c.bodies).find((b) => b.id === trailSubject)?.name ?? "";
    showStatus({ text: t("main.animationTools.trail.of", { name }), tone: "info" });
  };
  const animationsNode = useAnimationsNode({
    t,
    doc,
    commands: model.commands,
    confirm: confirmAsk,
    animating,
    shown: animationId,
    choose: (id) => animation.choose(id),
    enter: () => {
      if (workspaceSwitch.blocked !== null) showStatus({ text: workspaceSwitch.blocked, tone: "warning" });
      else workspaceSwitch.change("animation");
    },
    show: showStatus,
  });
  const lampsNode = useLampsNode({
    t,
    model,
    doc,
    bodies: modelBodies,
    desk: renderDesk,
    rendering,
    enter: () => {
      if (workspaceSwitch.blocked !== null) showStatus({ text: workspaceSwitch.blocked, tone: "warning" });
      else workspaceSwitch.change("render");
    },
    show: showStatus,
  });
  const selectNames = useMemo(() => selectNamesOf(doc, (sketchId, regionId) => profileNumber(catalogue, { sketchId, regionId })?.n ?? null), [doc, catalogue]);
  // Chosen parts are named as parts: the one by the name of its place ("Halter:2"), several by their number.
  const selectionText = useMemo(
    () => (chosenParts.length > 0 ? partsText(doc, chosenParts, t) : summarizeSelection(selection.selection.map(documentRefOf), selectNames, t)),
    [chosenParts, doc, selection.selection, selectNames, t],
  );
  const selectNote = useMemo(() => {
    const parts: string[] = [];
    if (Object.values(selection.filter).some((on) => !on)) {
      const kinds = filterEntries.filter((e) => selection.filter[e.key]).map((e) => t(e.label)).join(", ") || t("main.select.filterNone");
      parts.push(t("main.select.statusFilter", { kinds }));
    }
    if (selection.through) parts.push(t("main.select.statusThrough"));
    if (selection.tool === "paint") parts.push(t("main.select.statusBrush", { size: selection.brush }));
    return parts.length > 0 ? parts.join(" · ") : null;
  }, [selection.filter, selection.through, selection.tool, selection.brush, t]);

  useEffect(() => {
    viewport?.setSurfacePictures(model.surfacePictures ?? null);
  }, [viewport, model]);
  // Where looks are chosen, a tint over the marked body would hide the very thing that is looked at.
  const looksMatter = rendering || workspaceState.dialog === "appearance";
  useEffect(() => {
    viewport?.setMarkFill(!looksMatter);
  }, [viewport, looksMatter]);
  useEffect(() => {
    viewport?.setGridVisible(grid && !rendering);
  }, [viewport, grid, rendering]);
  // The lens of a picture shows in the view as long as the render workspace is open; afterwards the view has its own projection again.
  const pictureLens = rendering && needsPerspective(renderSetupOf(doc));
  useEffect(() => {
    viewport?.setDisplayStyle(rendering ? "shaded" : display);
  }, [viewport, display, rendering]);
  useEffect(() => {
    viewport?.setProjection(pictureLens ? "perspective" : projection, false);
  }, [viewport, projection, pictureLens]);
  // The projection belongs to each view: the bar shows the one of the active view (another view, or a layout change, may differ).
  const activeSlot = viewSnap.active;
  const viewLayout = viewSnap.layout;
  const activeLocked = viewSnap.panes[activeSlot]?.locked ?? false;
  // The status bar's line about the active view; its room is reserved for the longest text of the language.
  const activeTitle = viewSnap.panes[activeSlot]?.title ?? "perspective";
  const paneTotal = viewSnap.panes.length;
  const viewReserve = useMemo(() => viewStatusReserve(t), [t]);
  const viewLine = viewport ? { text: viewStatusText(t, viewStatus({ title: activeTitle, slot: activeSlot, count: paneTotal, locked: activeLocked })), reserve: viewReserve } : null;
  const sheetLine =
    drafts.sheet && drafts.state.scene
      ? {
          text: t("main.drawingWorkspace.sheet.status", {
            format: t(drafts.sheet.landscape ? "main.drawingWorkspace.paper.landscape" : "main.drawingWorkspace.paper.portrait", { paper: drafts.sheet.paper }),
            scale: `${drafts.state.scene.scale.paper}:${drafts.state.scene.scale.model}`,
          }),
          reserve: t("main.drawingWorkspace.sheet.reserve"),
        }
      : null;
  // Layouts with several views (and one view shown alone) have a header of 30 px over every view: what the window draws at the top of the
  // view area keeps below it.
  const headerRows = paneTotal > 1 || viewSnap.solo !== null;
  // How far below the top of the view body the context badge reaches (its lower edge plus the gap, 0 without a badge): what opens at the top starts under it.
  const [badgeClearance, setBadgeClearance] = useState(0);
  // (State adjusted while rendering, when the views, the active one or the layout changed.)
  const [seenViews, setSeenViews] = useState({ viewport, activeSlot, viewLayout, activeLocked });
  if (seenViews.viewport !== viewport || seenViews.activeSlot !== activeSlot || seenViews.viewLayout !== viewLayout || seenViews.activeLocked !== activeLocked) {
    setSeenViews({ viewport, activeSlot, viewLayout, activeLocked });
    if (viewport) setProjection(viewport.getProjection());
    // A coupled view cannot orbit: the orbit drag mode ends when such a view becomes the active one.
    if (activeLocked && navMode === "orbit") setNavMode(null);
  }
  useEffect(() => {
    viewport?.setOrbitMode(orbitMode, false);
  }, [viewport, orbitMode]);
  // The navigation settings that apply at once (the input device itself goes to the view as a prop).
  const orbitPivot = settings.orbitPivot;
  useEffect(() => {
    viewport?.setOrbitPivotMode(orbitPivot);
  }, [viewport, orbitPivot]);
  const viewHistory = useViewHistory(viewport, t, showStatus);
  // The graphics options (settings tab "Grafik"): the level or the own set, applied to the open view by ViewportView whenever they change.
  const graphics = useMemo(() => effectiveGraphics(settings), [settings]);
  // ---- navigation modes: a drag with the left button orbits, pans or zooms while a mode is on -----------------------------

  // `orbit`: the drag is an orbit that was announced to the view (beginOrbit), so it is ended there (endOrbit) however the drag stops.
  const drag = useRef<{ id: number; x: number; y: number; orbit: boolean } | null>(null);
  const endDrag = (event: { pointerId: number; currentTarget: Element }) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (d.orbit) viewport?.endOrbit();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  useEffect(() => {
    if (!navMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navMode]);

  // ---- tree, timeline, history -----------------------------------------------------------------------------------------

  const toggle = (set: ReadonlySet<string>, id: string): Set<string> => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  // What a click on a tree row put into the view's selection (as a key); it is taken out again by the next click on a row without construction
  // geometry, as long as it is still what the view selects.
  const treeMark = useRef("");
  // A click on the row of a construction step, a coordinate system or one of its parts marks that geometry in the 3D view as selected. While a
  // command owns the view's selection nothing is changed. Only a click does this: a step that was just made is not marked.
  const partsOfRow = (row: TreeRow) => {
    const part = row.kind === "component" ? partOfTreeRow(doc, row.id, row.place ?? "") : null;
    const active = { component: activeComponent, path: components.assembly?.place ?? "" };
    return part ? partPlacesOf(doc, part).filter((p) => partUnder(doc, p, active)?.kind === "part") : [];
  };
  const markTreeRow = (row: TreeRow) => {
    if (!viewport || !selectEnabled) return;
    const mark = viewRefOfRow(row);
    if (mark) {
      treeMark.current = refKey(mark);
      select([mark]);
      return;
    }
    // The row of a part chooses the part in the view, at the place the row stands for.
    const chosen = partsOfRow(row);
    if (chosen.length > 0 || chosenParts.length > 0) return partChoice.show(chosen);
    const own = treeMark.current;
    treeMark.current = "";
    if (own !== "" && viewport.getSelection().map(refKey).join("|") === own) select([]);
  };

  /** A plane or construction geometry chosen by its row while a command asks for something in the view: the command gets it like a click in the view. */
  const offerRow = (row: TreeRow): boolean => {
    const ref = pickRefOfRow(row);
    if (!viewport || ref === null) return false;
    // A step that is being edited cannot build on itself or on a later one.
    const editing = stepCommands.editingId;
    const order = doc.timeline.map((f) => f.id);
    if (editing !== null && row.featureId !== undefined && order.indexOf(editing) >= 0 && order.indexOf(row.featureId) >= order.indexOf(editing)) return false;
    return viewport.offerPick(ref);
  };

  /** What a row stands for in the view while looks are chosen: its body or its part; nothing for the others. */
  const looksOfRow = (row: TreeRow) =>
    row.kind === "body" ? (viewport?.sceneRefs([{ kind: "body", bodyId: baseOfRowId(row.id).slice("body:".length) }]) ?? []) : partsOfRow(row).flatMap((p) => refsOfPart(doc, p));

  /** A body chosen in the tree has its outline in the view while looks are chosen, like one that was clicked there. */
  const markBody = useCallback(
    (rowId: string) => {
      const mark: EntityRef = { kind: "body", bodyId: baseOfRowId(rowId).slice("body:".length) };
      treeMark.current = refKey(mark);
      select([mark]);
    },
    [select],
  );

  const selectRow = (row: TreeRow, add = false) => {
    analyses.node.onSelect(null);
    if (looksMatter && selectEnabled) {
      // Ctrl or Shift takes one more, or lets go of it.
      const refs = add ? looksOfRow(row) : [];
      if (refs.length > 0) {
        const next = toggled(wholeBodies(selection.selection), refs), gone = next.length < selection.selection.length;
        treeMark.current = "";
        selectInScene(next);
        setSelectedTreeId((now) => (gone ? (now === row.id ? null : now) : row.id));
        setSelectedStepId(gone ? null : (row.featureId ?? null));
        setSelectedSubId(null);
        return;
      }
      // The looks are for what was clicked last, in the view or in the tree.
      select([]);
    }
    markTreeRow(row);
    if (looksMatter && selectEnabled && row.kind === "body") markBody(row.id);
    setSelectedTreeId(row.id);
    setSelectedStepId(row.featureId ?? null);
    setSelectedSubId(null);
    // A component: its steps are outlined in the timeline and the first one comes into sight; when none of them is there, the status line says so.
    if (row.kind !== "component" || !row.componentId) return;
    const all = stepsOfChosen(doc, row.componentId, activeComponent);
    const first = shownSteps.find((s) => all.has(s.featureId));
    if (first) requestAnimationFrame(() => document.querySelector(`[data-testid="timeline-step-${first.featureId}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
    else if (all.size > 0) showStatus({ text: t("steps.component.noStepsHere", { name: row.label }), tone: "info" });
  };
  const chosenComponent = selectedTreeId !== null ? componentOfRowId(selectedTreeId) : null;
  // The words and colours of the timeline in an assembly; undefined for a single part.
  const timelineParts = useMemo(
    () =>
      timelineAssembly({
        t,
        doc,
        assembly,
        filter: stepFilter,
        statuses: modelView.steps,
        chosen: chosenComponent,
        onShowStep: (component, step) => {
          activateComponent(component);
          selectStep(step, null);
          requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(`[data-testid="timeline-step-${step}"]`)?.scrollIntoView({ block: "nearest", inline: "center" })));
        },
      }),
    [t, doc, assembly, stepFilter, modelView.steps, chosenComponent, activateComponent, selectStep],
  );

  // A step or a body that is gone (a delete, an undo) is no longer selected. (State adjusted while rendering, when the document changed.)
  const [seenDoc, setSeenDoc] = useState(doc);
  if (seenDoc !== doc) {
    setSeenDoc(doc);
    if (selectedStepId !== null && !doc.timeline.some((f) => f.id === selectedStepId)) {
      setSelectedStepId(null);
      setSelectedSubId(null);
    }
    if (selectedTreeId !== null && selectedRowGone(selectedTreeId, doc)) {
      setSelectedTreeId(null);
    }
  }

  const selectedLabel = useMemo(() => {
    const row = shownRow(rows, selectedTreeId);
    if (row) return row.label;
    const step = steps.find((s) => s.featureId === selectedStepId);
    return step?.label ?? null;
  }, [rows, steps, selectedTreeId, selectedStepId]);

  // "Zoom auf Auswahl": what is selected in the view wins; otherwise the item selected in the tree, when it has an extent in the view.
  const treeRow = shownRow(rows, selectedTreeId, model.document.activePlace) ?? undefined;
  const treeFitTarget = fitTargetOfRow(treeRow, doc);
  // The body that was chosen in the tree before is marked too; afterwards the view has its own selection again.
  const lookedAt = looksMatter && selectEnabled && treeRow?.kind === "body" ? treeRow.id : null;
  const nothingMarked = selection.selection.length === 0;
  // The row that was chosen while something was marked: when the view lets go of everything, it goes too.
  const rowOfMarks = useRef<string | null>(null);
  const looksRow = looksMatter && selectEnabled && (treeRow?.kind === "body" || treeRow?.kind === "component") ? treeRow.id : null;
  useEffect(() => {
    const before = rowOfMarks.current;
    rowOfMarks.current = nothingMarked ? null : looksRow;
    if (nothingMarked && looksRow !== null && looksRow === before) return setSelectedTreeId(null);
    if (lookedAt === null || !nothingMarked || !viewport) return;
    markBody(lookedAt);
  }, [lookedAt, looksRow, nothingMarked, viewport, markBody]);
  // Faces of several bodies, or a face beside a whole body, stand for the bodies: the view marks what will change.
  const marks = selection.selection;
  useEffect(() => {
    if (!looksMatter || !selectEnabled) return;
    const whole = wholeBodies(marks);
    if (whole !== marks) selectInScene(whole);
  }, [looksMatter, selectEnabled, marks, selectInScene]);
  const chosenBodies = useMemo(() => (looksMatter ? new Set(selected.flatMap((ref) => ("bodyId" in ref ? [`body:${ref.bodyId}`] : []))) : undefined), [looksMatter, selected]);
  useEffect(() => {
    if (!looksMatter || !viewport) return;
    return () => {
      if (treeMark.current !== "" && viewport.getSelection().map(refKey).join("|") === treeMark.current) select([]);
      treeMark.current = "";
    };
  }, [looksMatter, viewport, select]);

  // The folder "Auswahlsätze": sets of what is selected, selected again by a click; the commands reach the view state through the workspace.
  const selectionSets = useSelectionSets({ model, doc, bodies: modelBodies, selection: selected, select, selectEnabled, selectedRow: treeRow, isolation, show: showStatus, report });

  const fitSelectionReason = selected.length > 0 || treeFitTarget ? null : treeRow ? t("main.nav.fitSelectionNoExtent") : t("main.nav.fitSelectionNone");

  const showProblems = () => {
    void report(failed.map(failureOfStatus));
  };

  // Inside a sketch undo and redo reach back only as far as the steps made in it; outside it is the document's. The workspace
  // counts both (the same counting the edit.undo and edit.redo commands use).
  const canUndo = !stepCommands.holds && workspaceState.canUndo;
  const canRedo = !stepCommands.holds && workspaceState.canRedo;
  const undo = useCallback(() => {
    if (isCommandHolding()) return; // a running function command is confirmed or cancelled first
    if (workspace.undo()) (sheetSketch.session ?? sketchSession)?.resetTool();
  }, [workspace, sheetSketch.session, sketchSession, isCommandHolding]);
  const redo = useCallback(() => {
    if (isCommandHolding()) return;
    if (workspace.redo()) (sheetSketch.session ?? sketchSession)?.resetTool();
  }, [workspace, sheetSketch.session, sketchSession, isCommandHolding]);
  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  useEffect(() => {
    undoRef.current = undo;
    redoRef.current = redo;
  }, [undo, redo]);
  // The ring menu: holding the right mouse button in the 3D view (a short click keeps its old meaning: the body menu, cancelling in a sketch). Its fields are the
  // toolbar's own tools or the sketch's tools, its centre the repeat key, its list the entries of the body menu or the sketch palette.
  // The command search: its entries are the toolbar's tools, the sketch's tools, the Datei menu with undo and redo, and the rows of the settings dialog, with the
  // state the window has now (search/search-catalog.ts). Built only while the list is open.
  const openSettingsFor = (target: SettingsTarget) => {
    // A row inside the folded section of the graphics tab is only there once the section is open (it stays open, like after the user opened it).
    if (target.insideGraphicsSection) individualOptionsMemory.set(true);
    setSettingsFocus((current) => ({ row: target.row, n: (current?.n ?? 0) + 1 }));
    setSettingsTab(target.tab);
  };
  // The manual panel beside the view: what the reader is doing decides which section the book and F1 open (help/help-context.ts); the panel never follows it by itself.
  const helpDialogs = useHelpDialogs();
  const helpState = useHelpState(helpStore);
  const sketchState = useSessionState(sheetSketch.session ?? sketchSession);
  // A part from a file, chosen as its row, its step or in the view: the manual opens at its chapter.
  const fromFileChosen = [selectedTreeId === null ? null : (componentOfRowId(selectedTreeId) ?? /^body:([^@:]+)/.exec(selectedTreeId)?.[1] ?? null), selectedStepId, ...selected.map((ref) => ("bodyId" in ref ? ref.bodyId : null))].some(
    (id) => id !== null && linkedPartHolding(doc, id) !== null,
  );
  const helpContext: HelpContext = {
    settings: settingsTab !== null,
    linkedPart: linked.window !== null || fromFileChosen,
    parameters: helpDialogs.parameters,
    importing: helpDialogs.importing,
    exporting: helpDialogs.exporting,
    command: stepCommands.active?.type ?? null,
    sketch: openEditor !== null,
    sketchTool: openEditor !== null && sketchState.tool !== "select" ? sketchState.tool : null,
    exploded,
    animating,
    rendering,
    technicalDrawing: drafting,
    video: videoOpen,
  };
  const helpContextRef = useRef(helpContext);
  useEffect(() => {
    helpContextRef.current = helpContext;
  });
  const toolHelp = useRef<ToolHelpHandle | null>(null);
  const setToolHelp = useCallback((handle: ToolHelpHandle | null) => {
    toolHelp.current = handle;
  }, []);
  // The live helper (help/LiveHelperHost.tsx): the hints belong to the view on the screen, and it waits while a dialog, a running command or a flow the user is in the middle of owns the screen.
  const helperView: HintView = editor !== null ? "sketch" : rendering ? "render" : drafting ? "drawing" : "main";
  const helperGate: HelperGate = {
    ready: helperReady,
    dialogOpen: settingsTab !== null || helpDialogs.parameters || helpDialogs.importing || helpDialogs.exporting || workspaceState.dialog !== null || components.window !== null,
    busy: commandRunning || placingLamp || sheetSketchAt !== null || planeChoice.hint !== null,
  };
  const hintsWaiting = helperGate.dialogOpen || helperGate.busy;
  const showHints = useCallback(() => {
    helperStore.requestHints();
  }, []);
  /** The book and F1: a card that is shown opens the manual at its tool; otherwise the section of the moment (open there already: the panel closes). */
  const pressHelp = useCallback(() => {
    const locked = lockedReason("help", "manual");
    if (locked !== undefined) return sayLocked.current(locked);
    if (toolHelp.current?.openShown()) return;
    helpStore.press(helpAnchorFor(helpContextRef.current));
  }, []);
  const openManualAt = useCallback((anchor: string) => {
    const locked = lockedReason("help", "manual");
    if (locked === undefined) helpStore.openAt(anchor);
    else sayLocked.current(locked);
  }, []);
  const buildSearch = () =>
    buildCatalog({
      t,
      inSketch: openEditor !== null,
      offers: sheetSketchAt ? offeredOnSheet : undefined,
      outsideDesign,
      bodyViews: toolViews("body", { ...toolbarWiring, t }),
      sketchViews: toolViews("sketch", { ...toolbarWiring, t }),
      animationViews: animating ? toolViews("animation", { ...toolbarWiring, t }) : [],
      renderViews: rendering ? toolViews("render", { ...toolbarWiring, t }) : [],
      drawingViews: drafting ? toolViews("drawing", { ...toolbarWiring, t }) : [],
      drawingHand: handSearchTools(t, sheetHand),
      session: sheetSketchAt ? sheetSketch.session : sketchSession,
      anchorAt: (at) => new DOMRect(at.x, at.y, 0, 0),
      menu: {
        files: files !== null,
        canSave: dirty || fileState.token === null,
        run: (key) => void files?.run(FILE_COMMAND[key]),
        canUndo,
        canRedo,
        undoReason: openEditor ? t("main.title.undoAtSketchStart") : stepCommands.holds ? t("main.title.undoInCommand") : null,
        redoReason: stepCommands.holds ? t("main.title.undoInCommand") : null,
        undo,
        redo,
      },
      views: viewHistory,
      openSettings: openSettingsFor,
      help: { open: pressHelp },
      parts: outsideDesign !== null ? [] : components.partEntries(chosenPart),
      runPart: (action) => components.performPart(action, chosenPart),
      hints: { show: showHints, waiting: hintsWaiting ? t("main.liveHelper.searchWaits") : null },
    });
  /** Opens the command search at a point (the ring menu's entry); the focus goes back to what had it when the list closes. */
  const openSearchAt = (at: SearchPoint) => searchStore.openAt(at, document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  const ringMenu = useRingMenu({
    area: viewArea,
    viewport,
    inSketch: editor !== null,
    t,
    show: showStatus,
    build: (pick) => {
      const repeat = repeatLast.peek();
      if (editor !== null) {
        const state = sketchSession?.getState();
        return buildSketchRing({
          t,
          session: sketchSession,
          repeat,
          lineType: sketchView && state ? lineTypeChoice(sketchView, state.selection) : null,
          undoReason: canUndo ? null : t("main.title.undoAtSketchStart"),
          actions: {
            finish: () => void finishSketch(),
            lineType: (ids, type) => void runCommand("sketch.element.linetype", { ids, type }, (error) => ({ title: t("sketch.palette.lineTypeFailed"), code: "HC-MAIN-031", text: t("main.errors.lineTypeText"), error })),
            align: () => layer?.alignToSketch(true),
            undo,
            repeat: () => void repeatLast.run(),
            search: openSearchAt,
          },
        });
      }
      const target = bodyTransparency.targetOfView(pick);
      return buildBodyRing({
        t,
        views: toolViews("body", { ...toolbarWiring, t }),
        repeat,
        target: target
          ? { name: target.name, kind: t(target.kind === "component" ? "main.ring.headComponent" : target.kind === "bodies" ? "main.ring.headBodies" : "main.ring.headBody"), transparency: target.value }
          : null,
        listReason: null,
        anchorAt: (at) => new DOMRect(at.x, at.y, 0, 0),
        actions: {
          transparency: (at) => bodyTransparency.openForView(pick, at),
          dialog: (kind) => bodyTransparency.dialogForView(kind, pick),
          repeat: () => void repeatLast.run(),
          search: openSearchAt,
        },
      });
    },
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // Text fields and dialogs keep Ctrl+Z; a checkbox of the sketch palette does not (it stays focused after a click), nor a field that shows what is applied.
      if (undoBelongsToTarget(event.target)) return;
      // With a dialog on top and the focus on nothing in it, the key would change the model behind the dialog.
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      // The fixed keys of undo and redo, read as chords like every key (keys/chord.ts: the letter on the key cap, so Ctrl+Z is the Z key on a German keyboard too).
      const chord = chordOf(event);
      if (chord === FIXED_CHORD.undo) undoRef.current();
      else if (chord === FIXED_CHORD.redo || chord === FIXED_CHORD.redoAlt) redoRef.current();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // F1 opens the manual (also over a dialog and in a text field: it types nothing).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F1" || event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
      event.preventDefault();
      pressHelp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pressHelp]);

  // The unit of the document is chosen in the tree: the settings command makes it one undo step.
  const changeUnit = useCallback(
    (lengthUnit: LengthUnit) => {
      void model.commands.run("document.setUnits", { lengthUnit }).then((result) => {
        if (!result.ok) void report({ title: t("main.errors.unitsTitle"), code: "HC-MAIN-008", text: t("main.errors.unitsText"), error: new Error(result.error.message) });
      });
    },
    [model, report, t],
  );

  // The mass unit is a document value like the length unit: one undo step through the settings command.
  const changeMassUnit = useCallback(
    (unit: MassUnit) => {
      void model.commands.run("document.setMassUnit", { unit }).then((result) => {
        if (!result.ok) void report({ title: t("main.errors.unitsTitle"), code: "HC-MAIN-008", text: t("main.errors.unitsText"), error: new Error(result.error.message) });
      });
    },
    [model, report, t],
  );

  // A sketch on a body face names the body: "Fläche von Körper1" in the palette, "auf Fläche von Körper1" in the context badge.
  // A sketch on a construction plane names that step: "Konstruktionsebene Ebene 1".
  const faceBodyId = editingFeature ? planeBody(editingFeature.plane) : null;
  const faceBody = faceBodyId !== null ? bodyNameOf(doc, faceBodyId) : "";
  const constructionId = editingFeature ? planeConstructionStep(editingFeature.plane) : null;
  const constructionName = constructionId !== null ? (doc.timeline.find((f) => f.id === constructionId)?.name ?? constructionId) : "";
  // A sketch on a plane of a coordinate system says which plane of which system ("XY-Ebene von Koordinatensystem1"), not "Konstruktionsebene".
  const systemPart = editingFeature?.plane.kind === "coordinateSystem" ? editingFeature.plane.part : null;
  const systemPlane = systemPart !== null ? systemPartWord(t, systemPart) : "";
  const sketchLabel = editingFeature
    ? {
        name: editingFeature.name,
        planeLabel: isOriginPlane(editingFeature.plane)
          ? planeLabels[editingFeature.plane.plane]
          : systemPart !== null
            ? t("main.sketchPlane.systemLabel", { plane: systemPlane, name: constructionName })
            : constructionId !== null
              ? t("main.sketchPlane.constructionLabel", { name: constructionName })
              : t("main.sketchPlane.faceLabel", { body: faceBody }),
        contextPlane: isOriginPlane(editingFeature.plane)
          ? t("main.context.onPlane", { plane: planeLabels[editingFeature.plane.plane] })
          : systemPart !== null
            ? t("main.context.onSystem", { plane: systemPlane, name: constructionName })
            : constructionId !== null
              ? t("main.context.onConstruction", { name: constructionName })
              : t("main.context.onFace", { body: faceBody }),
      }
    : null;

  // The movable panels (browser tree, sketch palette; panels/): where they are, and the palette's header. The palette has something to show only
  // while a sketch is open; at its home place it stands under the axis navigator of the sketch's view (SketchMode), elsewhere the panel frame draws it.
  const panelLayout = usePanelLayout(panelLayoutStore);
  const paletteHome = locatePanel(panelLayout, "palette").where === "home";
  const paletteReady = editor !== null && sketchView !== null && layer !== null && sketchSession !== null && sketchLabel !== null;
  const sheetSketchName = sketchName(t, drafts.sheet, sheetSketchAt?.id ?? "");
  const sheetSketchPlace = placeWords(t, drafts.sheet, sheetSketch.at?.view, drafts.state.scene);
  const sheetPaletteReady = sheetSketch.view !== null && sheetSketch.session !== null;
  const paletteTitle = sheetSketchAt ? sheetSketchName : sketchLabel?.name, paletteSub = sheetSketchAt ? sheetSketchPlace.short : sketchLabel?.planeLabel;
  const setLineType = (ids: string[], type: LineType) => void runCommand("sketch.element.linetype", { ids, type }, (error) => ({ title: t("sketch.palette.lineTypeFailed"), code: "HC-MAIN-031", text: t("main.errors.lineTypeText"), error }));
  const paletteHead = (kind: "home" | "dock" | "float") =>
    sheetSketchAt ? <PanelHead id="palette" kind={kind} title={sheetSketchName} sub={sheetSketchPlace.short} icon="pencil" titleTestId="sketch-palette-name" className="pl-2.5" /> :
    sketchLabel ? <PanelHead id="palette" kind={kind} title={sketchLabel.name} sub={sketchLabel.planeLabel} icon="pencil" titleTestId="sketch-palette-name" className="pl-2.5" /> : null;
  // A sketch that opens shows the palette's tab when the palette is a tab of a group.
  useEffect(() => {
    if (openEditor) panelLayoutStore.update((l) => setActiveTab(l, "palette"));
  }, [openEditor]);

  // What each view of the 3D view draws over its canvas: the tags of the origin axes (not where a sketch is open, the origin is not drawn
  // there) and, in the view the sketch was opened in, the sketch mode with its prompt, palette and input. The sketch mode measures in
  // its parent, the cell, so its coordinates are those of that view's canvas.
  const sketchSlot = viewSnap.sketchSlot ?? viewSnap.active;
  const paneOverlay = (pane: PaneOverlayInfo): ReactNode => {
    const sketchHere = editor !== null && pane.slot === sketchSlot;
    return (
      <>
        <OriginAxisLabels viewport={pane.viewport} labels={settings.axisLabels} visible={grid && !sketchHere && !rendering && originEyes.drawn} axes={originEyes.visibility.axes} />
        {/* The context badge floats in the top-left view (slot 0), under its header when there is one, so it never covers another view's navigator; ContextBar.tsx says what keeps clear of it. It names the component that is edited, so the animation workspace has none. */}
        {pane.slot === 0 && rendering && !render.covered ? <RenderFrame model={model} desk={render.desk} /> : null}
        {pane.slot === 0 && animating ? (
          <AnimationBadge t={t} name={(animationId === null ? undefined : animationById(doc, animationId)?.name) ?? null} onClearance={setBadgeClearance} />
        ) : null}
        {pane.slot === 0 && outsideDesign === null ? (
          <ContextBar
            componentName={componentName}
            assembly={assembly ? { line: assembly.bandLine, path: componentPath(doc, activeComponent).map((c) => c.name), count: componentCount(doc), onToAssembly: () => activateComponent(ROOT_COMPONENT), also: alsoReaches(t, doc, activeComponent), alsoWhere: alsoWhere(t, doc, activeComponent, components.assembly?.place ?? "") } : undefined}
            sketch={sketchLabel}
            onClearance={setBadgeClearance}
          />
        ) : null}
        {sketchHere && sketchView && layer && sketchSession && sketchLabel ? (
          <SketchMode
            session={sketchSession}
            layer={layer}
            view={sketchView}
            options={layerOptions}
            colour={sketchColour}
            fieldLook={settings.fieldLook}
            settings={doc.settings}
            shown={sketchShown}
            onShow={showSketchPart}
            onLineType={setLineType}
            onFinish={() => void finishSketch()}
            finishing={finishing}
            palette={paletteHome ? { head: paletteHead("home") } : null}
            badgeHere={pane.slot === 0}
          />
        ) : null}
      </>
    );
  };

  const sheetDesk: SheetSketchDesk | null = sheetSketchAt
    ? {
        ...sheetSketch,
        name: sheetSketchName,
        phrase: sheetSketchPlace.phrase,
        colour: sheetColour,
        fieldLook: settings.fieldLook,
        settings: doc.settings,
        shown: sketchShown,
        onShow: showSketchPart,
        onLineType: setLineType,
        onFinish: () => void finishSketch(),
        finishing,
        palette: paletteHome ? { head: paletteHead("home") } : null,
      }
    : null;

  const panels: Record<PanelId, PanelSpec> = {
    browser: {
      name: t("main.tree.label"),
      title: t("main.tree.label"),
      present: true,
      render: (head) => (
        <BrowserTree
          head={head}
          fill
          rows={rows}
          selectedId={treeRow?.id ?? selectedTreeId}
          chosenBodies={chosenBodies}
          pickingPlane={pickingPlane}
          editingFeatureId={editor?.sketchId ?? stepCommands.editingId}
          onToggle={(id) => setTreeExpanded((s) => toggle(s, id))}
          onSelect={selectRow}
          onPickPlane={planeChoice.choosePlane}
          onOfferPick={offerRow}
          onSketchMenu={timelineEdit.openTreeMenu}
          edit={timelineEdit.tree}
          onOpenSketch={(id) => void openSketch(id)}
          onOpenBody={openStep}
          onHoverPlane={hoverPlane}
          locked={outsideDesign}
          onLocked={(text) => showStatus({ text, tone: "warning" })}
          onTransparencyMenu={bodyTransparency.openForRow}
          onToggleEye={(row) => (row.kind === "joint" ? jointRows.toggleEye(row) : row.kind === "analysis" && row.analysisId ? analyses.setVisible(row.analysisId, !row.eye?.shown) : row.kind === "sketch" ? void toggleSketchEye(row) : row.kind === "body" ? void toggleBodyEye(row) : row.kind === "component" ? void components.toggleEye(row) : eyeStepsOfRow(row, doc) !== null ? void toggleConstructionEye(row) : void originEyes.toggle(row))}
          hoveredId={originEyes.hoveredId}
          views={viewsNode}
          animations={animating || animationsNode.animations.length > 0 ? animationsNode : undefined}
          drawings={
            lockedReason("workspace", "drawing") === undefined
              ? {
                  ...drafts.node,
                  scene: drafting ? drafts.state.scene : null,
                  selectedView: sheetEdit.selection?.kind === "view" ? sheetEdit.selection.id : null,
                  onOpen: (id, view) => {
                    // A row of a view of the sheet that is open also chooses the view there.
                    if (view !== undefined && drafting && id === drafts.shownId) sheetEdit.select({ kind: "view", id: view });
                    drafts.node.onOpen(id);
                  },
                }
              : undefined
          }
          lamps={lampsNode.lamps.length > 0 ? lampsNode : undefined}
          sets={selectionSets.node}
          isolation={isolation.tree}
          components={components.tree}
          joints={jointRows}
          analyses={{
            ...analyses.node,
            onSelect: (id) => {
              analyses.node.onSelect(id);
              if (id) {
                setSelectedTreeId(null);
                setSelectedStepId(null);
                setSelectedSubId(null);
              }
            },
          }}
          properties={outsideDesign !== null ? undefined : analyses.properties}
          documentSettings={{
            unit: doc.settings.lengthUnit,
            expanded: treeExpanded.has(SETTINGS_ROW_ID),
            onToggle: () => setTreeExpanded((s) => toggle(s, SETTINGS_ROW_ID)),
            onChangeUnit: changeUnit,
            massUnit: massUnitOf(doc.settings),
            onChangeMassUnit: changeMassUnit,
            projection: projectionOf(doc.settings),
            onChangeProjection: (projection) => void model.commands.run("drawing.setProjection", { projection }, { source: "ui" }).then((r) => (r.ok ? undefined : showStatus({ text: commandErrorWords(t, r.error) ?? r.error.message, tone: "warning" }))),
            projectionDisabledReason: stepCommands.holds ? t("main.title.undoInCommand") : animating || rendering ? t("main.workspace.locked") : undefined,
            // The extrude field holds a number in the unit it opened with: the unit waits until the command is confirmed or cancelled.
            unitDisabledReason: stepCommands.holds ? t("main.title.undoInCommand") : undefined,
          }}
        />
      ),
    },
    palette: {
      name: t("main.panels.palette"),
      title: paletteTitle ?? t("main.panels.palette"),
      sub: paletteSub,
      icon: "pencil",
      titleTestId: "sketch-palette-name",
      present: paletteReady || sheetPaletteReady,
      render: (head) =>
        sheetSketch.view && sheetSketch.session ? (
          <SketchColumn
            session={sheetSketch.session}
            view={sheetSketch.view}
            colour={sheetColour}
            settings={doc.settings}
            shown={sketchShown}
            onShow={showSketchPart}
            rows={SHEET_SHOWN_ROWS}
            onLineType={setLineType}
            onFinish={() => void finishSketch()}
            finishing={finishing}
            head={head}
            placement={{ kind: "panel" }}
          />
        ) : paletteReady && sketchSession && sketchView ? (
          <SketchColumn
            session={sketchSession}
            view={sketchView}
            colour={sketchColour}
            settings={doc.settings}
            shown={sketchShown}
            onShow={showSketchPart}
            onLineType={setLineType}
            onFinish={() => void finishSketch()}
            finishing={finishing}
            head={head}
            placement={{ kind: "panel" }}
          />
        ) : null,
    },
  };

  return (
    <NewStepComponent value={stepIn}>
    <div className="flex h-full flex-col bg-bg text-fg" data-testid="main-window" aria-label={t("main.windowLabel")}>
      <TitleBar
        arrived={arrived}
        documentName={documentName}
        unsaved={dirty}
        fileMenu={
          files
            ? {
                availability: {
                  available: true,
                  canSave: dirty || fileState.token === null,
                  locked: (key) => (workspaceAllows(workspaceState.mode, "file", key) ? undefined : (outsideDesign ?? undefined)),
                },
                onRun: (key) => void files.run(FILE_COMMAND[key]),
              }
            : undefined
        }
        canUndo={canUndo}
        canRedo={canRedo}
        undoLimit={openEditor ? t("main.title.undoAtSketchStart") : stepCommands.holds ? t("main.title.undoInCommand") : undefined}
        onUndo={undo}
        onRedo={redo}
        onSettings={() => setSettingsTab((tab) => tab ?? "display")}
        helpOpen={helpState.open}
        onHelp={pressHelp}
        onHints={showHints}
        hintsWaiting={hintsWaiting}
        search={searchStore}
      />
      <ToolHelpHost onHandle={setToolHelp} onOpenManual={openManualAt}>
        <Toolbar
          tab={openEditor ? "sketch" : "body"}
          wiring={toolbarWiring}
          onFinishSketch={() => void finishSketch()}
          finishing={finishing}
          sketchTools={sheetSketchAt ? <SketchToolbar session={sheetSketch.session} offers={offeredOnSheet} /> : <SketchToolbar session={sketchSession} wiring={toolbarWiring} />}
          onWorkspace={changeWorkspace}
          workspaceBlocked={workspaceSwitch.blocked}
          tabRowEnd={
            // Printing belongs to the design; the animation has its video at the same place, the render workspace its button in the row below.
            rendering || drafting ? undefined : animating ? (
              <VideoButton
                unavailable={
                  !getDesktopBridge()?.video
                    ? t("steps.video.unavailableDesktop")
                    : !viewport
                      ? t("steps.video.unavailableView")
                      : contentOf(joints.viewDoc, animationId, "this").animations.length === 0
                        ? t("steps.video.unavailableEmpty")
                        : undefined
                }
                onOpen={() => {
                  animation.pause();
                  setVideoOpen(true);
                }}
              />
            ) : (
              <>
                <DrawingButton
                  unavailable={lockedReason("workspace", "drawing") ?? (existingBodyIds(doc, modelView).length === 0 && drawingsOf(doc).length === 0 ? t("main.drawingWorkspace.empty.noBodiesText") : undefined)}
                  exists={drawingsOf(doc).some((d) => drawsPart(doc, d, activeComponent))}
                  onOpen={() => changeWorkspace("drawing")}
                />
                <PrintButton
                  unavailable={lockedReason("file", "print") ?? (!getDesktopBridge()?.print ? t("steps.print.unavailableDesktop") : existingBodyIds(doc, modelView).length === 0 ? t("steps.print.unavailableBodies") : undefined)}
                  onRefused={(reason) => showStatus({ text: reason, tone: "warning" })}
                />
              </>
            )
          }
          rowEnd={rendering ? <RenderButton model={model} desk={render.desk} blocked={workspaceState.dialog !== null ? t("main.toolbar.commandRunning") : existingBodyIds(doc, modelView).length === 0 ? t("main.render.noBodies") : undefined} onStart={render.start} films={render.films} /> : drafting && !sheetSketchAt ? <OutputButton model={model} drawing={drafts} doc={doc} picture={sheetPicture} selectedView={sheetEdit.selection?.kind === "view" ? sheetEdit.selection.id : null} /> : undefined}
        />
      </ToolHelpHost>
      {/* The manual panel is a column beside the dock: the view gets narrower, nothing lies over the model. */}
      <div className="flex min-h-0 flex-1">
        <PanelDock store={panelLayoutStore} panels={panels} overlay={overlay}>
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div
              className={cx("relative min-h-0 flex-1", navMode && "cursor-grab")}
              // --view-top: the 30 px header of the views; --badge-clear: where what opens at the top (prompts, panels, hints) starts, under the context badge: at least 40 px (56 px under a view header, where
              // the badge may wrap to two rows) and always 8 px under the badge's real lower edge (it wraps to more rows in a narrow view or with a long name). --badge-reserve: what the badge leaves free on its
              // right for the Home button and the axis navigator of its view (a single view has the larger navigator); --badge-reserve-wrapped: the same when the badge wraps, so that no row lies over the Home
              // button and the button "Gegenseite" beside the navigator (which start 26 px lower than its top, under a one-row badge). --badge-compact: what the compact badge of a very narrow view leaves free on its
              // right (the navigator's box only; the Home button starts below its one row); --badge-under: how far below the top of the view body the compact badge sits when even that has no room, under the navigator's box.
              // The changed error line style applies to the view and what lies on it only (the error colour of panels and dialogs stays the theme's).
              style={{ "--view-top": headerRows ? "30px" : "0px", "--badge-clear": `max(${headerRows ? "3.5rem" : "2.5rem"}, ${badgeClearance}px)`, "--badge-reserve": headerRows ? "164px" : "252px", "--badge-reserve-wrapped": headerRows ? "208px" : "252px", "--badge-compact": headerRows ? "168px" : "212px", "--badge-under": headerRows ? "156px" : "200px", ...viewAreaLineVars } as CSSProperties}
              data-nav-mode={navMode ?? undefined}
              data-view-area=""
              ref={setViewArea}
              onDoubleClick={drafting ? undefined : activateAt}
              onPointerDownCapture={(event) => {
                if (!navMode || !viewport || drafting || event.button !== 0) return;
                if ((event.target as Element).closest("[data-testid='axis-navigator'],[data-overlay]")) return;
                event.preventDefault();
                event.stopPropagation();
                // The press stops here, before the view under it sees it: that view becomes the active one the drag acts on.
                viewport.activateAt(event.clientX, event.clientY);
                event.currentTarget.setPointerCapture(event.pointerId);
                // The orbit turns around the point under the pointer (or the view centre), chosen once at the press like the view's own drags.
                const orbit = navMode === "orbit";
                if (orbit) viewport.beginOrbit(event.clientX, event.clientY);
                drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, orbit };
              }}
              onPointerMove={(event) => {
                const d = drag.current;
                if (!d || d.id !== event.pointerId || !viewport) return;
                const dx = event.clientX - d.x;
                const dy = event.clientY - d.y;
                d.x = event.clientX;
                d.y = event.clientY;
                if (navMode === "orbit") viewport.orbitBy(dx, dy);
                else if (navMode === "pan") viewport.panBy(dx, dy);
                else if (navMode === "zoom") viewport.zoomBy(Math.exp(dy * DRAG_SENSITIVITY_ZOOM));
              }}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <ViewportView
                // The drawing workspace lays its sheet over the view; the view stays mounted, so the camera is where it was on the way back.
                className={cx("h-full w-full", drafting && "invisible")}
                axisLabels={settings.axisLabels}
                wheelZoom={settings.wheelZoom}
                navigationPreset={settings.inputDevice}
                displayStyle={display}
                projection={projection}
                orbitMode={orbitMode}
                orbitPivotMode={orbitPivot}
                graphics={graphics}
                renderer={renderer}
                onViewport={setScene}
                initialLayout={initialLayout}
                onLayout={onLayout}
                paneOverlay={paneOverlay}
                homeMenu={homeMenu}
                plain={rendering}
                covered={render.covered}
              />
              {rendering ? <RenderStage model={model} desk={render.desk} scene={scene} actions={render.actions} films={render.films} onCancel={render.cancel} onSize={render.startIn} /> : null}
              {rendering ? <FilmPreview model={model} desk={render.desk} scene={scene} viewport={viewport} explosion={explosion} motion={() => animation.source()} /> : null}
              {rendering && viewport && !render.covered ? <RenderHandle model={model} desk={render.desk} viewport={viewport} scene={scene} selection={selected} tree={treeRow ?? null} /> : null}
              {scene ? <OriginHoverTip viewport={scene} /> : null}
              {viewport && selectEnabled && outsideDesign === null && components.assembly !== null ? (
                <PartHandles viewport={viewport} model={model} doc={doc} bodies={modelBodies} places={places} parts={chosenParts} paused={exploded} typing={partChoice.typing} choose={chooseParts} prepareMove={prepareMove} run={components.runForPart} />
              ) : null}
              {viewport && selectEnabled && animating && components.assembly !== null ? (
                <AnimationPartHandles t={t} controller={animation} viewport={viewport} model={model} doc={joints.viewDoc} bodies={modelBodies} places={places} parts={chosenParts} paused={exploded} typing={partChoice.typing} choose={chooseParts} prepareMove={prepareMove} run={components.runForPart} format={{ unit: lengthUnit, unitLabel: unitShort(t, lengthUnit), decimalComma: usesDecimalComma(language) }} show={showStatus} />
              ) : null}
              {animating ? (
                <AnimationTools t={t} actions={animationActions} controller={animation} doc={joints.viewDoc} boxOf={animationBoxOf} parts={chosenParts} selection={selected} treeJoint={treeJointId} menu={viewMenu} onMenu={setViewMenu} show={showStatus} />
              ) : null}
              {viewport && animating && trail && trailSubject !== null && !exploded ? <AnimationTrail viewport={inDocument(viewport)} controller={animation} part={trailSubject} boxOf={animationBoxOf} /> : null}
              {animating ? <AnimationText controller={animation} /> : null}
              {viewport && exploded && !rendering ? (
                <ExplodeHandles viewport={viewport} view={explosion} doc={doc} places={places} parts={chosenParts} selection={selection.selection} save={explode.save} onFixed={explode.sayFixed} />
              ) : null}
              {viewport ? <SelectionOverlay dragStore={selection.dragStore} hitStore={selection.hitStore} names={selectNames} onCycleHit={selection.cycleHit} /> : null}
              {planeChoice.hint !== null ? (
                <div
                  role="status"
                  data-overlay=""
                  data-testid="pick-plane-hint"
                  className="absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-ctl border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium shadow-card"
                >
                  <span className="text-[16px] text-primary">
                    <Glyph name="plane" />
                  </span>
                  {planeChoice.hint}
                  <span aria-hidden="true" className="h-4 w-px bg-line" />
                  <kbd className="mono rounded-sm border border-line-strong px-1.5 text-[11px] text-muted">{t("main.context.pickPlaneKey")}</kbd>
                </div>
              ) : null}
              {paleBody ? <PaleHint body={paleBody.bodies.find((b) => b.id === paleRef[0])?.name ?? ""} component={paleBody.name} /> : null}
              {/* Windows that change the model stay away in the animation workspace and come back with the design workspace. */}
              {outsideDesign !== null ? null : (
                <>
                  {components.window}
                  {linked.window}
                  <ParametersHost model={model} back={parametersBack} onShowPlace={showPlace} viewport={viewport} aside={components.window !== null || linked.window !== null} />
                  <ParametersBack store={parametersBack} onRefused={(reason) => showStatus({ text: reason, tone: "warning" })} />
                  <BrokenReferencesBack store={broken.back} onRefused={(reason) => showStatus({ text: reason, tone: "warning" })} />
                </>
              )}
              {viewport && !exploded && outsideDesign === null && editor === null && stepCommands.active?.type !== JOINT && jointSignList.length > 0 ? (
                <JointSigns t={t} viewport={inDocument(viewport)} signs={jointSignList} selectedId={selectedJointId} onSelect={selectJointSign} />
              ) : null}
              {viewport && !exploded && outsideDesign === null && editor === null && !commandRunning && motion.joint && limitMarks.length > 0 ? (
                <JointLimitMarks
                  key={`limits-${motion.joint.id}`}
                  t={t}
                  viewport={inDocument(viewport)}
                  joint={motion.joint}
                  marks={limitMarks}
                  values={motion.values}
                  unit={lengthUnit}
                  unitLabel={unitShort(t, lengthUnit)}
                  decimalComma={usesDecimalComma(language)}
                  disabled={motion.run !== null}
                  onSetLimit={motion.setLimit}
                  onProblem={(text) => motion.say(text === null ? null : { text: t("steps.joint.motion.notNumber", { text }), tone: "error" })}
                />
              ) : null}
              {!exploded && outsideDesign === null && editor === null && !commandRunning && motion.joint ? <JointBar key={`bar-${motion.joint.id}`} t={t} doc={doc} motion={motion} unit={lengthUnit} unitLabel={unitShort(t, lengthUnit)} decimalComma={usesDecimalComma(language)} /> : null}
              {!exploded && animating && editor === null && !commandRunning && motion.joint ? (
                <AnimationJointBar key={`animation-bar-${motion.joint.id}`} t={t} controller={animation} doc={joints.viewDoc} motion={motion} unit={lengthUnit} unitLabel={unitShort(t, lengthUnit)} decimalComma={usesDecimalComma(language)} show={showStatus} />
              ) : null}
              {stepCommands.overlay}
              {outsideDesign !== null ? null : analyses.overlay}
              {/* The material and appearance dialogs use the function-dialog frame, which sits absolutely over the view. */}
              <MaterialHost model={model} selection={selected} tree={treeRow ?? null} onClearSelection={clearTarget} />
              <AppearanceHost model={model} viewport={viewport} selection={selected} tree={treeRow ?? null} onClearSelection={clearTarget} onShowBeside={showSurfaces} />
              {analyses.legend && !drafting ? <AnalysisLegend legend={analyses.legend} decimalComma={usesDecimalComma(language)} /> : null}
              {session ? <EngineBusyNotice client={session.client} documentName={documentName} dirty={dirty} savingSince={savingSince} onRestarted={onEngineRestarted} /> : null}
              <ClipboardNotice notice={clipboard.notice} />
              {drafting ? <DrawingStage t={t} drawing={drafts} edit={sheetEdit} parts={sheetParts} small={sheetSmall} byHand={sheetHand} symbols={sheetSymbols} sketch={sheetDesk} bodies={modelBodies} doc={doc} picture={sheetPicture} shade={model.drawings?.shade} inputDevice={settings.inputDevice} wheelZoom={settings.wheelZoom} onBack={() => changeWorkspace("design")} /> : null}
              {render.covered || drafting ? null : <NavBar
                plain={rendering}
                mode={navMode}
                onMode={setNavMode}
                orbitMode={orbitMode}
                onOrbitMode={setOrbitMode}
                onFit={() => viewport?.fitAll()}
                hasSelection={fitSelectionReason === null}
                fitSelectionReason={fitSelectionReason}
                onFitSelection={() => {
                  if (!viewport) return;
                  const framed = selected.length > 0 ? viewport.zoomToSelection() : treeFitTarget ? viewport.zoomToTarget(treeFitTarget) : false;
                  if (!framed) showStatus({ text: t("main.nav.fitSelectionEmpty"), tone: "warning" });
                }}
                display={display}
                onDisplay={setDisplay}
                projection={projection}
                onProjection={(p) => {
                  // A coupled view stays orthographic (its direction is held); the bar keeps showing that.
                  if (!viewport?.activeLocked()) setProjection(p);
                }}
                grid={grid}
                onGrid={setGrid}
                explode={rendering ? undefined : animating ? { ...explode.bar, concealed: true } : explode.bar}
                opaque={{ available: bodyTransparency.anyTransparent && !animating, locked: outsideDesign, onAll: () => void bodyTransparency.makeAllOpaque() }}
                select={{
                  tool: selection.tool,
                  onTool: selection.setTool,
                  onNextTool: selection.nextTool,
                  filter: selection.filter,
                  onToggleFilter: selection.toggleFilter,
                  onResetFilters: selection.resetFilters,
                  through: selection.through,
                  onThrough: selection.setThrough,
                  filterMenuToken: selection.filterMenuToken,
                  unavailable: !selectEnabled,
                }}
                views={{
                  layout: viewLayout,
                  solo: viewSnap.solo,
                  active: activeSlot,
                  activeLocked,
                  onKind: (kind) => scene?.setLayoutKind(kind),
                  onCoupled: (on) => scene?.setCoupled(on),
                  disabledReason: editor ? t("viewport.multi.sketchOpen") : undefined,
                }}
              />}
            </div>
          </div>
        </PanelDock>
        {rendering ? <RenderPanel model={model} desk={render.desk} {...render.light} films={render.films} viewApart={exploded || isolation.isolation !== null} selection={selected} tree={treeRow ?? null} /> : null}
        <HelpDock store={helpStore} onPress={pressHelp} />
      </div>
      {/* The animation has its own timeline at this place; the history stays as it was left, only out of sight. */}
      <div className={outsideDesign !== null ? "hidden" : "contents"}>
        <Timeline
          steps={shownSteps}
          assembly={timelineParts}
          labels={settings.timelineLabels}
          componentName={componentName}
          expanded={timelineExpanded}
          selectedStepId={selectedStepId}
          selectedSubId={selectedSubId}
          editingId={editor?.sketchId ?? stepCommands.editingId}
          onToggle={(id) => setTimelineExpanded((s) => toggle(s, id))}
          onSelectStep={(id) => {
            setSelectedStepId(id);
            setSelectedSubId(null);
            setSelectedTreeId(rows.find((r) => r.featureId === id && r.kind === "sketch")?.id ?? null);
          }}
          onSelectSub={(id, sub) => {
            setSelectedStepId(id);
            setSelectedSubId(`${id}/${sub}`);
          }}
          onOpenSketch={(id) => void openSketch(id)}
          onOpenExtrude={openStep}
          edit={timelineEdit.timeline}
          parts={linkedSteps}
          onOpenPart={(component) => void openLinkedHint(component)}
        />
      </div>
      {animating ? <AnimationTimeline controller={animation} doc={joints.viewDoc} format={{ unit: lengthUnit, unitLabel: unitShort(t, lengthUnit), decimalComma: usesDecimalComma(language) }} show={showStatus} onPick={pickMove} trail={trail} onTrail={switchTrail} /> : null}
      {rendering ? <RenderStrip model={model} desk={render.desk} actions={render.actions} films={render.films} /> : null}
      {drafting ? <SheetTabs t={t} model={model} doc={doc} drawing={drafts} confirm={confirmAsk} show={showStatus} /> : null}
      <StatusBar
        running={
          rendering ? null : (
            <>
              <RenderChip
                model={model}
                onOpen={() => {
                  workspaceSwitch.change("render");
                  render.desk.show({ kind: "job" });
                }}
              />
              <FilmChip
                model={model}
                onOpen={(id) => {
                  workspaceSwitch.change("render");
                  render.desk.show({ kind: "film", id });
                }}
              />
            </>
          )
        }
        view={drafting ? sheetLine : viewLine}
        // On the sheet it is what is chosen there; what is chosen in the model cannot be seen.
        selection={drafting ? sheetEdit.selectionName : (stepCommands.active?.picked ?? isolation.statusText ?? selectionText ?? selectedLabel)}
        selectNote={drafting ? null : selectNote}
        viewNote={
          <>
            {exploded && !rendering && !drafting ? <ExplodeStatus view={explosion} /> : null}
            <LinkedFilesNote {...linkedFileCounts(doc, linkWatch.parts)} blocked={linked.takeOverBlocked} locked={outsideDesign} onLocked={(text) => showStatus({ text, tone: "warning" })} onFetch={linked.fetch} onFetchAll={linked.fetchAll} onMissing={components.showProperties} />
          </>
        }
        editing={
          sheetSketchAt
            ? t("main.status.sketchOpen", { name: sheetSketchName })
            : editingFeature
            ? t("main.status.sketchOpen", { name: editingFeature.name })
            : stepCommands.editingName
              ? t("main.status.stepOpen", { name: stepCommands.editingName })
              : null
        }
        message={statusMessage}
        onHoldMessage={holdStatus}
        problemCount={failed.length}
        onProblems={() => (outsideDesign === null ? showProblems() : showStatus({ text: outsideDesign, tone: "warning" }))}
        brokenCount={broken.count}
        onBroken={() => {
          if (outsideDesign !== null) return showStatus({ text: outsideDesign, tone: "warning" });
          const answer = requestBrokenReferencesDialog();
          if (!answer.ok) showStatus({ text: answer.reason, tone: "warning" });
        }}
        unit={unitShort(t, doc.settings.lengthUnit)}
      />
      <SettingsDialog tab={settingsTab} onTab={setSettingsTab} onClose={() => setSettingsTab(null)} focusRow={settingsFocus} />
      <BrokenReferencesHost model={model} back={broken.back} parametersBack={parametersBack} canRepick={stepCommands.canRepick} onShowPlace={showPlace} onRepick={broken.repickStep} />
      <MaterialsHost model={model} />
      <BomHost
        model={model}
        onPickBody={(bodyId) => {
          select([{ kind: "body", bodyId }]);
          setSelectedTreeId(`body:${bodyId}`);
        }}
      />
      <ExportHost model={model} />
      <VideoHost
        open={videoOpen}
        onClose={() => setVideoOpen(false)}
        controller={animation}
        viewport={viewport}
        doc={joints.viewDoc}
        animation={animationId}
        documentName={documentName}
        show={showStatus}
        onView={notePictureView}
      />
      <PrintHost model={model} documentName={documentName} onSettings={() => setSettingsTab("print")} />
      <ImportHost model={model} flow={files?.flow ?? null} pickAnother={pickAnotherImport} show={showStatus} />
      <ImportDrop flow={files?.flow ?? null} blocked={outsideDesign} />
      {bodyTransparency.menu}
      {components.overlays}
      {ringMenu}
      {rendering ? <RenderMenus model={model} desk={render.desk} {...render.menus} /> : null}
      {drafting ? <DrawingMenus t={t} model={model} drawing={drafts} edit={sheetEdit} /> : null}
      {drafting ? <ByHandMenu byHand={sheetHand} symbols={sheetSymbols} model={model} /> : null}
      <CommandSearch store={searchStore} build={buildSearch} recents={commandRecents} />
      {timelineEdit.menu}
      <LiveHelperHost view={helperView} gate={helperGate} idle={editor === null || sketchState.tool === "select"} onOpenManual={() => openManualAt(helpAnchorFor(helpContextRef.current))} />
      {analyses.menuAnchor ? <AnalysisMenu anchor={analyses.menuAnchor} onClose={analyses.closeMenu} onPick={(kind) => void analyses.create(kind)} unavailable={analyses.unavailable} /> : null}
    </div>
    </NewStepComponent>
  );
}

