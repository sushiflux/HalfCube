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
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { EngineSession } from "../../engine/index.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { branding } from "../../branding.ts";
import { FILE_COMMAND, fileShortcut, worksInTextFields } from "../../files/menu-model.ts";
import { getFileServices, useFileState, useSavingSince } from "../../files/host.ts";
import { formatBytes } from "../../files/when.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { chordOf } from "../../keys/chord.ts";
import { FIXED_CHORD } from "../../keys/keymap-schema.ts";
import { useKeymap } from "../../keys/keymap-runtime.ts";
import { massUnitOf, type MassUnit } from "../../document/settings.ts";
import type { LengthUnit, OriginPlane, SketchFeature } from "../../document/types.ts";
import { problemText, recalculatedText } from "../../model/index.ts";
import { stepFailures } from "../../model/step-failures.ts";
import { effectiveGraphics } from "../../prefs/graphics-settings.ts";
import { settingsStore, useSettings } from "../../prefs/settings-runtime.ts";
import { resolveSketchColour } from "../../prefs/settings.ts";
import { useTheme } from "../../theme/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import { constraintLabel, describeDocumentId, dimensionLabel, describeSketchData } from "../sketch/describe.ts";
import { shapeName } from "../sketch/shape-name.ts";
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
import { refusesMeshBodies, useMeshPickGuard, useSelectionWithoutMeshes } from "../../steps/meshImport/pick-guard.ts";
import { useStepCommands } from "../../steps/use-step-commands.ts";
import type { SketchLayer, SketchLayerOptions } from "../../viewport/sketch/types.ts";
import type { ViewState } from "../../viewport/camera.ts";
import { useGroupSnapshot, ViewportView, type PaneOverlayInfo } from "../../viewport/ViewportView.tsx";
import type { EntityRef } from "../../viewport/index.ts";
import { refKey } from "../../viewport/types.ts";
import type { ViewGroup } from "../../viewport/view-group.ts";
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
import { useClipboard } from "../../clipboard/use-clipboard.ts";
import { EngineBusyNotice } from "./EngineBusyNotice.tsx";
import { ExportHost } from "./ExportDialog.tsx";
import { existingBodyIds } from "../../export/export-file.ts";
import { getDesktopBridge } from "../../platform.ts";
import { lockedReason } from "../../platform-limits.ts";
import { PrintButton } from "../../print/PrintButton.tsx";
import { PrintHost } from "../../print/PrintHost.tsx";
import { ImportDrop } from "./ImportDrop.tsx";
import { ImportHost } from "./ImportDialog.tsx";
import { useDocument, useModelView, useOpenSketch, useProfileCatalogue, useSketchView, useWorkspaceState } from "./hooks.ts";
import { getMainModel, type DevHooks } from "./main-model.ts";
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
import { buildTimeline, problemSteps, type TimelineText } from "./timeline-model.ts";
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
import { buildTree, componentRowId, expandedFor, eyeStepsOfRow, fitTargetOfRow, inComponent, initiallyExpanded, pickRefOfRow, selectedRowGone, SETTINGS_ROW_ID, viewRefOfRow, type TreeRow, type TreeText } from "./tree-model.ts";
import { unitShort } from "./unit-labels.ts";
import { bodiesOfRef, bodiesOfSelection } from "./transparency-model.ts";
import { useComponents } from "./use-components.tsx";
import { useOriginEyes } from "./use-origin-eyes.ts";
import { useIsolation } from "./use-isolation.ts";
import { useSelectionSets } from "./use-selection-sets.tsx";
import { hiddenBodiesUnder, sketchShownUnder } from "./isolation-model.ts";
import { withPlaybackEyes } from "./timeline-play-model.ts";
import { useBodyTransparency } from "./use-body-transparency.tsx";
import { useBrokenReferences } from "./use-broken-references.ts";
import { useTimelineEdit } from "./use-timeline-edit.tsx";
import { componentOf, componentOfBody, componentPath, ROOT_COMPONENT, stepsInHiddenComponents } from "../../document/components.ts";
import { opacityOfTransparency, transparencyOf } from "../../document/body-transparency.ts";
import { hiddenBodyIds } from "../../document/body-visible.ts";
import { withConstructionVisible } from "../../document/construction-visible.ts";
import { sketchScopeProvider } from "../../document/expression-bindings.ts";
import { isOriginPlane, planeBody, planeConstructionStep } from "../../document/sketch-plane.ts";
import { useAnalyses } from "./use-analyses.tsx";
import { useViews } from "./use-views.ts";
import { useStartView } from "./use-start-view.ts";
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
  const modelSteps = modelView.steps;
  const modelBodies = modelView.bodies;
  const workspace = model.commands.workspace;
  const workspaceState = useWorkspaceState(workspace);

  // The 3D view: one or (multi-view) up to four views behind one Viewport; camera commands act on the active one.
  const [viewport, setViewport] = useState<ViewGroup | null>(null);
  const viewportRef = useRef(viewport);
  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);
  // The camera as it was before the open sketch turned it to the plane (null: no sketch open): a body command started from the sketch turns back to it.
  const viewBeforeSketch = useRef<{ editor: unknown; view: ViewState } | null>(null);
  // The layout of the views survives a reload through the address bar (never the document): read once, written on every change.
  const [initialLayout] = useState<ViewLayout>(() => parseLayout(readUrlState().views) ?? SINGLE_LAYOUT);
  const onLayout = useCallback((layout: ViewLayout) => patchUrl({ views: layoutsEqual(layout, SINGLE_LAYOUT) ? null : formatLayout(layout) }), []);
  const viewSnap = useGroupSnapshot(viewport, initialLayout);
  // Tests and diagnosis can force the WebGL2 fallback of the 3D view with ?renderer=webgl2 (read once, when the window opens).
  const [renderer] = useState<"auto" | "webgl2">(() => (new URLSearchParams(window.location.search).get("renderer") === "webgl2" ? "webgl2" : "auto"));
  /** The sketch the command workspace has open, whoever opened it. */
  const editor = useOpenSketch(workspace);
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

  const [treeExpanded, setTreeExpanded] = useState<ReadonlySet<string>>(() => new Set([...initiallyExpanded, SETTINGS_ROW_ID]));
  const [timelineExpanded, setTimelineExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(null);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);

  // ---- the file functions: the Datei menu, the shortcuts, the document's name and unsaved dot -----------------------------------

  const files = useMemo(() => getFileServices(model, session), [model, session]);
  const fileState = useFileState(files?.flow ?? null);
  const savingSince = useSavingSince(files?.flow ?? null);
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
  const { statusMessage, show: showStatus, holdStatus, tree: viewsNode } = useViews({ model, doc, viewport, sketchToolRunning, report });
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
  const analyses = useAnalyses({ model, doc, modelView, viewport, display, onDisplay: setDisplay, show: showStatus, report, selectedSketchId, selectionRef: viewSelectionRef, beginPick, isolation: isolation.isolation, activeComponent });
  // The eyes of the node "Ursprung": what the document hides is given to the 3D view, a click on an eye is a command.
  const originEyes = useOriginEyes({ model, doc, viewport, show: showStatus, report });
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
    }),
    [t, planeLabels],
  );
  const timelineText = useMemo<TimelineText>(
    () => ({
      line: t("main.timeline.subLine"),
      rectangle: t("main.timeline.subRectangle"),
      construction: t("main.timeline.subConstruction"),
      circle: t("main.timeline.subCircle"),
      // The names the sketch itself shows (Rechteck 1, Linie 3, d3 · 40 mm), never an internal id.
      shape: (kind, number) => shapeName(t, { kind, number }),
      constructionNamed: (name) => t("main.timeline.subConstructionNamed", { name }),
      dimension: (d) => dimensionLabel(t, d, usesDecimalComma(language), doc.settings),
      constraint: (sketch, kind, refs) => constraintLabel(t, describeSketchData(sketch), kind, refs),
    }),
    [t, language, doc.settings],
  );

  const pickingOrigin = pickingPlane;
  const expandedForTree = useMemo(() => {
    // While the user is choosing a plane the origin is open, so the three planes can be clicked in the tree as well.
    if (!pickingOrigin) return treeExpanded;
    return new Set([...treeExpanded, "origin", inComponent("origin", activeComponent)]);
  }, [treeExpanded, pickingOrigin, activeComponent]);
  // A component that becomes the active one is opened in the tree, with the way down to it.
  useEffect(
    () =>
      model.document.subscribeActive(() => {
        const open = expandedFor(model.document.getSnapshot(), model.document.activeComponent);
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
    () => buildTree({ doc, steps: modelView.steps, endedBodies: modelView.endedBodies, expanded: expandedForTree, text: treeText }),
    [doc, modelView.steps, modelView.endedBodies, expandedForTree, treeText],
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
      if (!opened) return;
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
  const functionSelectionRef = useSelectionWithoutMeshes(viewSelectionRef, model.document);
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
    endModes,
    selectStep,
  };
  const stepCommands = useStepCommands(stepContext);
  const commandRunning = stepCommands.active !== null;
  // While a rib or a web is chosen, finished sketches also show the curves their projections bring in: the wall may run along one.
  const wallRunning = stepCommands.active?.type === "rib" || stepCommands.active?.type === "web";
  const { giveWay } = stepCommands;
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
  const timelineSteps = useMemo(
    () => buildTimeline(doc, modelView.steps, timelineText, draftId && draftName && draftType ? { featureId: draftId, label: draftName, type: draftType, ...(draftGlyph ? { glyph: draftGlyph } : {}) } : null),
    [doc, modelView.steps, timelineText, draftId, draftName, draftType, draftGlyph],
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

  // What the file flow needs from this window: the picture of the view for the file's thumbnail, and ending what is open
  // (a sketch, a running command) before another document replaces this one. Neither ever throws.
  useEffect(() => {
    if (!files) return;
    return files.flow.attachHost({
      thumbnail: async (maxSide) => {
        if (!viewport) return null;
        // A frame that never comes (a minimised window) must not keep a save waiting.
        const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), THUMBNAIL_WAIT_MS));
        return Promise.race([viewport.capture(maxSide), timeout]);
      },
      prepareReplace: async () => {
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
      },
      // Values of the opened document that differed from their formulas were calculated again: a quiet line in the status bar.
      recalculated: (count) => showStatus({ text: recalculatedText(t, count), tone: "info" }),
    });
  }, [files, viewport, cancelCommand, workspace, showStatus, t]);

  // Choosing the plane of a sketch: "Neue Skizze" (origin planes and flat body faces), "Skizzenebene neu wählen", and the menu of a sketch.
  const planeChoice = useSketchPlanePick({
    model,
    doc,
    viewport,
    pick: planePick,
    setPick: setPlanePick,
    sketchOpen: editor !== null,
    extruding: commandRunning,
    faceLookup,
    selectionRef: functionSelectionRef,
    show: showStatus,
    report,
    onBegin: endOtherPicks,
  });
  const { repickIfLost } = planeChoice;

  // The components: which one is active, how the tree draws them, their menus, the window that makes one, the questions (use-components.tsx).
  const components = useComponents({
    model,
    doc,
    band: settings.componentBand,
    sketchOpen: editor !== null,
    commandRunning,
    selectedBodies: () => bodiesOfSelection(model.document.getSnapshot(), viewSelectionRef.current),
    isolated: isolation.isolation?.target.kind === "component" ? isolation.isolation.target.id : null,
    onIsolate: (id) => isolation.tree.onToggle({ id: componentRowId(id), kind: "component", componentId: id, label: componentOf(doc, id)?.name ?? id, depth: 0, hasChildren: true, expanded: true }),
    show: showStatus,
    report,
  });
  const { assembly, activate: activateComponent } = components;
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
  const openStep = useCallback(
    (featureId: string) => {
      const blocked = openBlock(featureId);
      if (blocked) {
        showStatus({ text: blocked, tone: "warning" });
        return;
      }
      const feature = model.document.getSnapshot().timeline.find((f) => f.id === featureId);
      if (feature) editStepOfKind(featureId, feature.type);
    },
    [model, editStepOfKind, openBlock, showStatus],
  );

  const openSketch = useCallback(
    async (featureId: string) => {
      if (editor || isCommandRunning()) return;
      const feature = model.document.getSnapshot().timeline.find((f) => f.id === featureId);
      if (!feature || feature.type !== "sketch") return;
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
    [editor, isCommandRunning, model, repickIfLost, openBlock, failureWordsOf, showStatus, runCommand, t],
  );

  const finishSketch = useCallback(async () => {
    if (!editor || finishing) return;
    setFinishing(true);
    try {
      await runCommand("sketch.finish", {}, (error) => ({ title: t("main.errors.sketchFinishTitle"), code: "HC-MAIN-003", text: t("main.errors.sketchFinishText"), error }));
    } finally {
      setFinishing(false);
    }
  }, [editor, finishing, runCommand, t]);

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
  const [restored, setRestored] = useState(sketchFromUrl === undefined);
  useEffect(() => {
    const id = sketchFromUrl;
    if (restored || restoreStarted.current || !id || !engineReady || !viewport) return;
    restoreStarted.current = true;
    const feature = model.document.getSnapshot().timeline.find((f) => f.id === id);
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
  }, [restored, sketchFromUrl, engineReady, viewport, model, workspace, report, t]);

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
    const before = viewportRef.current?.getTargetView();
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
      hooks.editor = editor;
      hooks.session = sketchSession;
      hooks.layer = layer;
      hooks.viewport = viewport;
    }
  }, [editor, sketchSession, layer, viewport]);

  // ---- the address bar -----------------------------------------------------------------------------------------------

  useEffect(() => {
    if (restored) patchUrl({ sketch: editor?.sketchId ?? null });
  }, [restored, editor]);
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
  const hiddenKey = JSON.stringify(hiddenBodiesUnder(isolation.isolation, hiddenBodyIds(doc)));
  useEffect(() => {
    const componentOf = new Map<string, string>();
    for (const [id, bodies] of JSON.parse(componentKey) as [string, string[]][]) for (const b of bodies) componentOf.set(b, id);
    // The document's see-through values are read from the store at this moment (a change of one alone never uploads the bodies again).
    const stored = new Map(model.document.getSnapshot().components.flatMap((c) => c.bodies).map((b) => [b.id, opacityOfTransparency(transparencyOf(b))]));
    viewport?.setBodies(committedBodies(modelView, componentOf, (id) => stored.get(id), new Set(JSON.parse(hiddenKey) as string[])));
  }, [viewport, modelView, componentKey, hiddenKey, model]);

  // While the marker is played or stepped, the sketches and construction steps it has just passed are drawn although their eye is closed (display only: the
  // document, the eyes and the tree keep saying what is stored). It is the document the view reads for them, never given back to the store.
  const playShown = timelineEdit.playShown;
  // A hidden component covers the eyes of everything in it: its sketches and its construction geometry are not drawn either, also while the marker plays.
  const coveredSteps = useMemo(() => stepsInHiddenComponents(doc), [doc]);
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
    viewport.setSketches(finished);
    const hooks = (window as unknown as DevHooks).__halfcube;
    if (hooks) hooks.drawn = { sketches: finished.map((s) => s.id), construction: hooks.drawn?.construction ?? [] };
  }, [viewport, viewDoc, coveredSteps, editor, modelSteps, wallRunning, isolation.isolation]);

  // The construction planes, axes and points of the shown model: drawn by the view and pickable (as references of a dialog, a sketch plane). Their size
  // follows the bodies (a plane on a face sits centred on it), so a changed model gives them again.
  useEffect(() => {
    // An isolation hides the construction geometry as well (the origin and the grid stay).
    const off = [...(isolation.isolation?.hiddenConstruction ?? []), ...coveredSteps];
    const shown = off.length > 0 ? withConstructionVisible(viewDoc, off, false) : viewDoc;
    const pickables = constructionPickablesOf(shown, modelSteps, undefined, modelBodies);
    viewport?.setConstructionPickables(pickables);
    const hooks = (window as unknown as DevHooks).__halfcube;
    if (hooks) hooks.drawn = { sketches: hooks.drawn?.sketches ?? [], construction: [...new Set(pickables.map((p) => p.stepId.split(":")[0]!))] };
  }, [viewport, viewDoc, coveredSteps, modelSteps, modelBodies, isolation.isolation]);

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
  const selectEnabled = !editor && !commandRunning && !pickingPlane && !analysisPicking;
  // What the tools of the body tab need to know of the window; the toolbar draws them, and the repeat key reads the same state.
  const toolbarWiring: ToolbarWiring = {
    engineReady,
    commands: stepCommands,
    pickingPlane,
    onNewSketch: planeChoice.toggleNew,
    analysisMenuOpen: analyses.menuAnchor !== null,
    onAnalysisMenu: analyses.openMenu,
    onToolStarted: (id) => repeatMemory.note("part", id),
    dialog: workspaceState.dialog,
    onToolRefused: (text) => showStatus({ text, tone: "warning" }),
  };
  // The keys of the key map re-render the window when they change (tooltips of the toolbar, the ring menu); the body tools' keys start their tools.
  useKeymap();
  useBodyToolKeys({
    inSketch: editor !== null,
    views: () => toolViews("body", { ...toolbarWiring, t }),
    notYet: t("main.toolbar.notYet"),
    refuse: (text) => showStatus({ text, tone: "warning" }),
  });
  // The Space bar starts the last command again, never while a command is under way (a function or a dialog that holds the window, a plane or a target being chosen, a toolbar menu).
  const repeatLast = useRepeatLast({
    memory: repeatMemory,
    inSketch: editor !== null,
    session: sketchSession,
    wiring: toolbarWiring,
    t,
    partBusy: commandRunning || workspaceState.dialog !== null || pickingPlane || analysisPicking || analyses.menuAnchor !== null,
    finishing,
    creating: stepCommands.creating,
    show: showStatus,
  });
  const selectionContent = useMemo(() => ({ modelView, doc }), [modelView, doc]);
  const selection = useSelection({ viewport, enabled: selectEnabled, content: selectionContent, onEscape: isolation.escape });
  useEffect(() => {
    viewSelectionRef.current = selection.selection;
  }, [selection.selection]);
  // Ctrl+C and Ctrl+V: copies bodies or the elements of the open sketch and pastes the copy at the pointer; the keys are not used while a function
  // dialog, the choice of a plane or a target is under way, nor in text fields.
  const clipboard = useClipboard({
    model,
    doc,
    modelView,
    viewport,
    viewSelectionRef,
    select: selection.select,
    selectStep,
    sketchSession,
    sketchView,
    busy: commandRunning || pickingPlane || analysisPicking || analyses.menuAnchor !== null,
    show: showStatus,
    report,
  });
  // The closed areas of the shown finished sketches can be hovered and selected while selecting (no fill at rest): one lying on a body
  // face wins over that face like in the extrude command, so a click into a circle drawn on a face selects the circle, and E then
  // extrudes it, not the whole face. Declared after useSelection: its cleanup takes its selection out before the areas go.
  const restProfiles = useMemo(() => restingProfiles(catalogue, doc), [catalogue, doc]);
  useEffect(() => {
    if (!viewport || !selectEnabled) return;
    return () => viewport.setProfiles(null);
  }, [viewport, selectEnabled]);
  // Replaced without clearing first, so a selected area that is still there stays selected.
  useEffect(() => {
    if (viewport && selectEnabled) viewport.setProfiles(restProfiles, { quiet: true });
  }, [viewport, selectEnabled, restProfiles]);
  // The context menu of bodies and components (tree and view): the slider, the preview in every view, the one undo step.
  const bodyTransparency = useBodyTransparency({ model, doc, viewport, modelRevision: modelView, enabled: selectEnabled, selection: selection.selection, select: selection.select, extraEntries: timelineEdit.bodyEntries, componentEntries: components.menuEntries, onEmptyComponent: components.openMenu, show: showStatus, report });
  // A click on something pale only chooses it as a reference; the line at the top of the view says so, and a double-click makes its component the active one.
  const paleRef = selectEnabled && selection.selection.length === 1 ? bodiesOfRef(doc, selection.selection[0]!) : [];
  const paleBody = paleRef.length > 0 && pale.bodies.has(paleRef[0]!) ? componentOfBody(doc, paleRef[0]!) : undefined;
  const activateAt = (event: React.MouseEvent): void => {
    if (!viewport || !selectEnabled || navMode || pale.bodies.size + pale.sketches.size === 0) return;
    if (!(event.target instanceof HTMLCanvasElement)) return;
    const ref = viewport.pick(event.clientX, event.clientY)?.ref;
    if (!ref) return;
    const body = bodiesOfRef(doc, ref)[0];
    const sketch = "sketchId" in ref ? ref.sketchId : undefined;
    const target = body !== undefined ? componentOfBody(doc, body)?.id : doc.timeline.find((f) => f.id === sketch)?.component;
    if (target !== undefined && !components.assembly?.band.has(target)) activateComponent(target);
  };
  const selectNames = useMemo(() => selectNamesOf(doc, (sketchId, regionId) => profileNumber(catalogue, { sketchId, regionId })?.n ?? null), [doc, catalogue]);
  const selectionText = useMemo(() => summarizeSelection(selection.selection, selectNames, t), [selection.selection, selectNames, t]);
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
    viewport?.setGridVisible(grid);
  }, [viewport, grid]);
  useEffect(() => {
    viewport?.setDisplayStyle(display);
  }, [viewport, display]);
  useEffect(() => {
    viewport?.setProjection(projection, false);
  }, [viewport, projection]);
  // The projection belongs to each view: the bar shows the one of the active view (another view, or a layout change, may differ).
  const activeSlot = viewSnap.active;
  const viewLayout = viewSnap.layout;
  const activeLocked = viewSnap.panes[activeSlot]?.locked ?? false;
  // The status bar's line about the active view; its room is reserved for the longest text of the language.
  const activeTitle = viewSnap.panes[activeSlot]?.title ?? "perspective";
  const paneTotal = viewSnap.panes.length;
  const viewReserve = useMemo(() => viewStatusReserve(t), [t]);
  const viewLine = viewport ? { text: viewStatusText(t, viewStatus({ title: activeTitle, slot: activeSlot, count: paneTotal, locked: activeLocked })), reserve: viewReserve } : null;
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
  const markTreeRow = (row: TreeRow) => {
    if (!viewport || !selectEnabled) return;
    const mark = viewRefOfRow(row);
    if (mark) {
      treeMark.current = refKey(mark);
      selection.select([mark]);
      return;
    }
    const own = treeMark.current;
    treeMark.current = "";
    if (own !== "" && viewport.getSelection().map(refKey).join("|") === own) selection.select([]);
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

  const selectRow = (row: TreeRow) => {
    analyses.node.onSelect(null);
    markTreeRow(row);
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
  const chosenComponent = selectedTreeId !== null ? (doc.components.find((c) => componentRowId(c.id) === selectedTreeId)?.id ?? null) : null;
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
    const row = rows.find((r) => r.id === selectedTreeId);
    if (row) return row.label;
    const step = steps.find((s) => s.featureId === selectedStepId);
    return step?.label ?? null;
  }, [rows, steps, selectedTreeId, selectedStepId]);

  // "Zoom auf Auswahl": what is selected in the view wins; otherwise the item selected in the tree, when it has an extent in the view.
  const treeRow = rows.find((r) => r.id === selectedTreeId);
  const treeFitTarget = fitTargetOfRow(treeRow, doc);

  // The folder "Auswahlsätze": sets of what is selected, selected again by a click; the commands reach the view state through the workspace.
  const selectionSets = useSelectionSets({ model, doc, bodies: modelBodies, selection: selection.selection, select: selection.select, selectEnabled, selectedRow: treeRow, isolation, show: showStatus, report });

  const fitSelectionReason = selection.selection.length > 0 || treeFitTarget ? null : treeRow ? t("main.nav.fitSelectionNoExtent") : t("main.nav.fitSelectionNone");

  const showProblems = () => {
    void report(failed.map(failureOfStatus));
  };

  // Inside a sketch undo and redo reach back only as far as the steps made in it; outside it is the document's. The workspace
  // counts both (the same counting the edit.undo and edit.redo commands use).
  const canUndo = !stepCommands.holds && workspaceState.canUndo;
  const canRedo = !stepCommands.holds && workspaceState.canRedo;
  const undo = useCallback(() => {
    if (isCommandHolding()) return; // a running function command is confirmed or cancelled first
    if (workspace.undo()) sketchSession?.resetTool();
  }, [workspace, sketchSession, isCommandHolding]);
  const redo = useCallback(() => {
    if (isCommandHolding()) return;
    if (workspace.redo()) sketchSession?.resetTool();
  }, [workspace, sketchSession, isCommandHolding]);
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
  const sketchState = useSessionState(sketchSession);
  const helpContext: HelpContext = {
    settings: settingsTab !== null,
    parameters: helpDialogs.parameters,
    importing: helpDialogs.importing,
    exporting: helpDialogs.exporting,
    command: stepCommands.active?.type ?? null,
    sketch: editor !== null,
    sketchTool: editor !== null && sketchState.tool !== "select" ? sketchState.tool : null,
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
  const helperView: HintView = editor !== null ? "sketch" : "main";
  const helperGate: HelperGate = {
    ready: helperReady,
    dialogOpen: settingsTab !== null || helpDialogs.parameters || helpDialogs.importing || helpDialogs.exporting || workspaceState.dialog !== null || components.window !== null,
    busy: commandRunning || planeChoice.hint !== null,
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
      inSketch: editor !== null,
      bodyViews: toolViews("body", { ...toolbarWiring, t }),
      sketchViews: toolViews("sketch", { ...toolbarWiring, t }),
      session: sketchSession,
      anchorAt: (at) => new DOMRect(at.x, at.y, 0, 0),
      menu: {
        files: files !== null,
        canSave: dirty || fileState.token === null,
        run: (key) => void files?.run(FILE_COMMAND[key]),
        canUndo,
        canRedo,
        undoReason: editor ? t("main.title.undoAtSketchStart") : stepCommands.holds ? t("main.title.undoInCommand") : null,
        redoReason: stepCommands.holds ? t("main.title.undoInCommand") : null,
        undo,
        redo,
      },
      views: viewHistory,
      openSettings: openSettingsFor,
      help: { open: pressHelp },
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
      // Text fields and dialogs keep Ctrl+Z; a checkbox of the sketch palette does not (it stays focused after a click).
      if (keysBelongToTarget(event.target)) return;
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
  const paletteHead = (kind: "home" | "dock" | "float") =>
    sketchLabel ? <PanelHead id="palette" kind={kind} title={sketchLabel.name} sub={sketchLabel.planeLabel} icon="pencil" titleTestId="sketch-palette-name" className="pl-2.5" /> : null;
  // A sketch that opens shows the palette's tab when the palette is a tab of a group.
  useEffect(() => {
    if (editor) panelLayoutStore.update((l) => setActiveTab(l, "palette"));
  }, [editor]);

  // What each view of the 3D view draws over its canvas: the tags of the origin axes (not where a sketch is open, the origin is not drawn
  // there) and, in the view the sketch was opened in, the sketch mode with its prompt, palette and input. The sketch mode measures in
  // its parent, the cell, so its coordinates are those of that view's canvas.
  const sketchSlot = viewSnap.sketchSlot ?? viewSnap.active;
  const paneOverlay = (pane: PaneOverlayInfo): ReactNode => {
    const sketchHere = editor !== null && pane.slot === sketchSlot;
    return (
      <>
        <OriginAxisLabels viewport={pane.viewport} labels={settings.axisLabels} visible={grid && !sketchHere && originEyes.visibility.origin} axes={originEyes.visibility.axes} />
        {/* The context badge floats in the top-left view (slot 0), under its header when there is one, so it never covers another view's navigator; ContextBar.tsx says what keeps clear of it. */}
        {pane.slot === 0 ? (
          <ContextBar
            componentName={componentName}
            assembly={assembly ? { line: assembly.bandLine, path: componentPath(doc, activeComponent).map((c) => c.name), count: componentCount(doc), onToAssembly: () => activateComponent(ROOT_COMPONENT) } : undefined}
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
            onLineType={(ids, type) => void runCommand("sketch.element.linetype", { ids, type }, (error) => ({ title: t("sketch.palette.lineTypeFailed"), code: "HC-MAIN-031", text: t("main.errors.lineTypeText"), error }))}
            onFinish={() => void finishSketch()}
            finishing={finishing}
            palette={paletteHome ? { head: paletteHead("home") } : null}
            badgeHere={pane.slot === 0}
          />
        ) : null}
      </>
    );
  };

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
          selectedId={selectedTreeId}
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
          onTransparencyMenu={bodyTransparency.openForRow}
          onToggleEye={(row) => (row.kind === "analysis" && row.analysisId ? analyses.setVisible(row.analysisId, !row.eye?.shown) : row.kind === "sketch" ? void toggleSketchEye(row) : row.kind === "body" ? void toggleBodyEye(row) : row.kind === "component" ? void components.toggleEye(row) : eyeStepsOfRow(row, doc) !== null ? void toggleConstructionEye(row) : void originEyes.toggle(row))}
          hoveredId={originEyes.hoveredId}
          views={viewsNode}
          sets={selectionSets.node}
          isolation={isolation.tree}
          components={components.tree}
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
          properties={analyses.properties}
          documentSettings={{
            unit: doc.settings.lengthUnit,
            expanded: treeExpanded.has(SETTINGS_ROW_ID),
            onToggle: () => setTreeExpanded((s) => toggle(s, SETTINGS_ROW_ID)),
            onChangeUnit: changeUnit,
            massUnit: massUnitOf(doc.settings),
            onChangeMassUnit: changeMassUnit,
            // The extrude field holds a number in the unit it opened with: the unit waits until the command is confirmed or cancelled.
            unitDisabledReason: stepCommands.holds ? t("main.title.undoInCommand") : undefined,
          }}
        />
      ),
    },
    palette: {
      name: t("main.panels.palette"),
      title: sketchLabel?.name ?? t("main.panels.palette"),
      sub: sketchLabel?.planeLabel,
      icon: "pencil",
      titleTestId: "sketch-palette-name",
      present: paletteReady,
      render: (head) =>
        paletteReady && sketchSession && sketchView ? (
          <SketchColumn
            session={sketchSession}
            view={sketchView}
            colour={sketchColour}
            settings={doc.settings}
            shown={sketchShown}
            onShow={showSketchPart}
            onLineType={(ids, type) => void runCommand("sketch.element.linetype", { ids, type }, (error) => ({ title: t("sketch.palette.lineTypeFailed"), code: "HC-MAIN-031", text: t("main.errors.lineTypeText"), error }))}
            onFinish={() => void finishSketch()}
            finishing={finishing}
            head={head}
            placement={{ kind: "panel" }}
          />
        ) : null,
    },
  };

  return (
    <div className="flex h-full flex-col bg-bg text-fg" data-testid="main-window" aria-label={t("main.windowLabel")}>
      <TitleBar
        arrived={arrived}
        documentName={documentName}
        unsaved={dirty}
        fileMenu={
          files
            ? {
                availability: { available: true, canSave: dirty || fileState.token === null },
                onRun: (key) => void files.run(FILE_COMMAND[key]),
              }
            : undefined
        }
        canUndo={canUndo}
        canRedo={canRedo}
        undoLimit={editor ? t("main.title.undoAtSketchStart") : stepCommands.holds ? t("main.title.undoInCommand") : undefined}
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
          tab={editor ? "sketch" : "body"}
          wiring={toolbarWiring}
          onFinishSketch={() => void finishSketch()}
          finishing={finishing}
          sketchTools={<SketchToolbar session={sketchSession} wiring={toolbarWiring} />}
          tabRowEnd={
            <PrintButton
              unavailable={lockedReason("file", "print") ?? (!getDesktopBridge()?.print ? t("steps.print.unavailableDesktop") : existingBodyIds(doc, modelView).length === 0 ? t("steps.print.unavailableBodies") : undefined)}
              onRefused={(reason) => showStatus({ text: reason, tone: "warning" })}
            />
          }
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
              onDoubleClick={activateAt}
              onPointerDownCapture={(event) => {
                if (!navMode || !viewport || event.button !== 0) return;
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
                className="h-full w-full"
                axisLabels={settings.axisLabels}
                wheelZoom={settings.wheelZoom}
                navigationPreset={settings.inputDevice}
                displayStyle={display}
                projection={projection}
                orbitMode={orbitMode}
                orbitPivotMode={orbitPivot}
                graphics={graphics}
                renderer={renderer}
                onViewport={setViewport}
                initialLayout={initialLayout}
                onLayout={onLayout}
                paneOverlay={paneOverlay}
                homeMenu={homeMenu}
              />
              {viewport ? <OriginHoverTip viewport={viewport} /> : null}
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
              {components.window}
              <ParametersHost model={model} back={parametersBack} onShowPlace={showPlace} viewport={viewport} aside={components.window !== null} />
              <ParametersBack store={parametersBack} onRefused={(reason) => showStatus({ text: reason, tone: "warning" })} />
              <BrokenReferencesBack store={broken.back} onRefused={(reason) => showStatus({ text: reason, tone: "warning" })} />
              {stepCommands.overlay}
              {analyses.overlay}
              {/* The material and appearance dialogs use the function-dialog frame, which sits absolutely over the view. */}
              <MaterialHost model={model} selection={selection.selection} tree={treeRow ?? null} onClearSelection={() => selection.select([])} />
              <AppearanceHost model={model} viewport={viewport} selection={selection.selection} tree={treeRow ?? null} onClearSelection={() => selection.select([])} />
              {analyses.legend ? <AnalysisLegend legend={analyses.legend} decimalComma={usesDecimalComma(language)} /> : null}
              {session ? <EngineBusyNotice client={session.client} documentName={documentName} dirty={dirty} savingSince={savingSince} onRestarted={onEngineRestarted} /> : null}
              <ClipboardNotice notice={clipboard.notice} />
              <NavBar
                mode={navMode}
                onMode={setNavMode}
                orbitMode={orbitMode}
                onOrbitMode={setOrbitMode}
                onFit={() => viewport?.fitAll()}
                hasSelection={fitSelectionReason === null}
                fitSelectionReason={fitSelectionReason}
                onFitSelection={() => {
                  if (!viewport) return;
                  const framed = selection.selection.length > 0 ? viewport.zoomToSelection() : treeFitTarget ? viewport.zoomToTarget(treeFitTarget) : false;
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
                opaque={{ available: bodyTransparency.anyTransparent, onAll: () => void bodyTransparency.makeAllOpaque() }}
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
                  onKind: (kind) => viewport?.setLayoutKind(kind),
                  onCoupled: (on) => viewport?.setCoupled(on),
                  disabledReason: editor ? t("viewport.multi.sketchOpen") : undefined,
                }}
              />
            </div>
          </div>
        </PanelDock>
        <HelpDock store={helpStore} onPress={pressHelp} />
      </div>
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
      />
      <StatusBar
        view={viewLine}
        selection={stepCommands.active?.picked ?? isolation.statusText ?? selectionText ?? selectedLabel}
        selectNote={selectNote}
        editing={
          editingFeature
            ? t("main.status.sketchOpen", { name: editingFeature.name })
            : stepCommands.editingName
              ? t("main.status.stepOpen", { name: stepCommands.editingName })
              : null
        }
        message={statusMessage}
        onHoldMessage={holdStatus}
        problemCount={failed.length}
        onProblems={showProblems}
        brokenCount={broken.count}
        onBroken={() => {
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
          selection.select([{ kind: "body", bodyId }]);
          setSelectedTreeId(`body:${bodyId}`);
        }}
      />
      <ExportHost model={model} />
      <PrintHost model={model} documentName={documentName} onSettings={() => setSettingsTab("print")} />
      <ImportHost model={model} flow={files?.flow ?? null} pickAnother={pickAnotherImport} />
      <ImportDrop flow={files?.flow ?? null} />
      {bodyTransparency.menu}
      {components.overlays}
      {ringMenu}
      <CommandSearch store={searchStore} build={buildSearch} recents={commandRecents} />
      {timelineEdit.menu}
      <LiveHelperHost view={helperView} gate={helperGate} idle={editor === null || sketchState.tool === "select"} onOpenManual={() => openManualAt(helpAnchorFor(helpContextRef.current))} />
      {analyses.menuAnchor ? <AnalysisMenu anchor={analyses.menuAnchor} onClose={analyses.closeMenu} onPick={(kind) => void analyses.create(kind)} unavailable={analyses.unavailable} /> : null}
    </div>
  );
}

