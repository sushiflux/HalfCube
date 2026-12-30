// The analysis displays in the main window, in one place: asks the engine for what the entries with an eye on need, keeps the answers,
// gives the 3D view what to draw, runs the commands of the menu, the node "Analysen" and the properties, and turns a failure into the
// status line or our own dialog. The rules for what is asked and drawn are in analysis-content.ts (pure); this file wires them to React,
// the engine link and the 3D view.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode, type RefObject } from "react";
import { analysisOf } from "../../analyses/registry.ts";
import { AnalysisRequests } from "../../analyses/requests.ts";
import { rulesOf } from "../../analyses/rules.ts";
import type { AnalysisRowsProps } from "../../analyses/ui-types.ts";
import { analysisUiOf } from "../../analyses/ui-registry.ts";
import type { CommandError } from "../../commands/index.ts";
import { analysesOf, nextAnalysisName, MAX_ANALYSES } from "../../document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { ModelView } from "../../model/index.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { displayLook } from "../../viewport/display-style.ts";
import type { DisplayStyle, EntityRef, Viewport } from "../../viewport/index.ts";
import { inDocument } from "../../viewport/document-view.ts";
import type { ValueRange } from "../../viewport/analysis-math.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests, sameContent, type BuiltAnalysis, type EntryStatus } from "./analysis-content.ts";
import type { AnalysisContent } from "../../viewport/index.ts";
import { combSketches, defaultTargetFor, summarizeTarget, type PickMode } from "./analysis-model.ts";
import type { AnalysesNodeProps, AnalysisMenuState, AnalysisOutcome, AnalysisPropertiesProps } from "./analyses-node-props.ts";
import type { Failure } from "./report.tsx";
import type { StatusMessage } from "./use-status-line.ts";
import { docShownUnder, type Isolation } from "./isolation-model.ts";
import { focusLater } from "../../ui/focus-later.ts";

export interface AnalysesOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  modelView: ModelView;
  viewport: Viewport | null;
  display: DisplayStyle;
  onDisplay: (style: DisplayStyle) => void;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
  /** The timeline step of the sketch that is selected, or null: a new comb starts on it. */
  selectedSketchId: string | null;
  /** What is selected in the 3D view: a kind may start on it. */
  selectionRef?: RefObject<readonly EntityRef[]>;
  /** Asked before something is chosen in the view for an entry: ends what takes the clicks now; false (said in the status line) when that cannot be ended. */
  beginPick?: () => boolean;
  /** What the window isolates, or null: an analysis draws on the bodies the 3D view shows (the eyes and the isolation), never on the others. */
  isolation?: Isolation | null;
  /** The bodies are not where they belong (the exploded view): nothing is drawn on them until they are back. */
  paused?: boolean;
  /** The id of the active component: a new entry starts on it. */
  activeComponent?: string;
  /** The place of it that is worked at (document/active-place.ts). */
  activePlace?: string;
}

/** What the legend shows: the colour bar of the entry that is selected, or else of the first one that is shown and has one. */
export interface LegendModel {
  entry: Analysis;
  range: ValueRange;
  status: EntryStatus;
  doc: HalfCubeDocument;
}

export interface AnalysesState {
  node: AnalysesNodeProps;
  /** The properties of the selected entry, or null while none is selected. */
  properties: AnalysisPropertiesProps | null;
  legend: LegendModel | null;
  /** What the kind of the selected entry draws over the 3D view (an arrow to drag), or null. */
  overlay: ReactNode;
  /** The "Analyse" menu: where it is open (null: closed), what each entry of it can do now. */
  menuAnchor: DOMRect | null;
  openMenu: (anchor: DOMRect) => void;
  closeMenu: () => void;
  /** Ends choosing in the view for the selected entry: something else takes the clicks. */
  endPick: () => void;
  create: (kind: Analysis["kind"]) => Promise<void>;
  /** Why a kind cannot be created now, or null. */
  unavailable: (kind: Analysis["kind"]) => string | null;
  /** The eye of an entry (also the V key in the tree). */
  setVisible: (id: string, visible: boolean) => void;
  /** For the tests: what the window drew last. */
  built: BuiltAnalysis;
}

const EMPTY: BuiltAnalysis = { content: { surfaces: [], combs: [] }, statuses: new Map(), ranges: new Map() };

export function useAnalyses({ model, doc, modelView, viewport, display, onDisplay, show, report, selectedSketchId, selectionRef, beginPick, isolation = null, paused = false, activeComponent, activePlace }: AnalysesOptions): AnalysesState {
  const { t, language } = useI18n();
  const confirm = useConfirm();
  const commands = model.commands;
  const entries = analysesOf(doc);
  const decimalComma = usesDecimalComma(language);

  const [expanded, setExpanded] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<AnalysisMenuState | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const [pickMode, setPickMode] = useState<PickMode | null>(null);
  // Settings the view shows but the document does not have yet (a value that is being dragged). They belong to the entry as it was: any change of it ends them.
  const [preview, setPreview] = useState<{ entry: Analysis; patch: object } | null>(null);

  // ---- the engine's answers ---------------------------------------------------------------------------------------------------
  // One store of the answers for the life of the window; `version` counts the answers that came in, so a render reads them again.
  const [store] = useState(() => new AnalysisStore());
  const [memo] = useState(() => new BuildMemo());
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const requests = useMemo(() => new AnalysisRequests(model.analysis, store, bump), [model, store]);

  useEffect(() => {
    // Nothing is asked while the engine is still building (its answer would be for the state before) or a dialog previews a step.
    if (modelView.purpose !== "commit" || modelView.pending) return;
    requests.update(planRequests(doc, modelView, activePlace), modelView.revision);
  }, [doc, modelView, activePlace, requests]);

  // ---- what the 3D view draws -------------------------------------------------------------------------------------------------
  const shaded = displayLook(display).faces === "shaded";
  // The bodies as the view has them: what the isolation hides is off here too, so the entries are resolved against the visible bodies only.
  const viewDoc = useMemo(() => docShownUnder(isolation, doc), [isolation, doc]);
  const shownDoc = useMemo<HalfCubeDocument>(
    () => (preview && analysesOf(viewDoc).includes(preview.entry) ? { ...viewDoc, analyses: analysesOf(viewDoc).map((a) => (a === preview.entry ? { ...a, ...preview.patch } : a)) } : viewDoc),
    [viewDoc, preview],
  );
  // `version` is not read inside: it makes the memo run again when an answer has come in (the store is one object that changes inside).
  // What a kind writes into what it draws (a card beside a mark) follows the language of the window.
  const locale = useMemo(() => ({ t, decimalComma }), [t, decimalComma]);
  const work = useMemo(() => ({ ...(activeComponent !== undefined ? { activeComponent } : {}), ...(activePlace !== undefined ? { activePlace } : {}) }), [activeComponent, activePlace]);
  const built = useMemo<BuiltAnalysis>(() => (version >= 0 ? buildAnalysisContent(shownDoc, modelView, store, { shaded, locale, ...work }, memo) : EMPTY), [shownDoc, modelView, shaded, locale, work, version, store, memo]);
  // While a dialog previews a step the bodies are the preview's: what is drawn of the analysis stays as it was.
  const previewing = modelView.purpose === "preview";
  // The view is told only when something it draws changed: a commit that touches something else leaves the same surfaces and lines.
  const sent = useRef<{ viewport: Viewport | null; content: AnalysisContent | null }>({ viewport: null, content: null });
  useEffect(() => {
    if (previewing || !viewport) return;
    const content = paused ? EMPTY.content : built.content;
    if (sent.current.viewport === viewport && sameContent(sent.current.content, content)) return;
    sent.current = { viewport, content };
    viewport.setAnalysis(content);
  }, [viewport, built, previewing, paused]);
  useEffect(
    () => () => {
      sent.current = { viewport: null, content: null };
      viewport?.setAnalysis(null);
    },
    [viewport],
  );

  // ---- failures -----------------------------------------------------------------------------------------------------------------
  const failed = useCallback(
    (error: CommandError, title: string, code: string): AnalysisOutcome => {
      if (error.code === "busy") {
        show({ text: t("main.analysis.busy"), tone: "warning" });
        return "busy";
      }
      if (error.code === "refused" && error.details?.reason === "too_many") {
        void report({ title: t("main.errors.analysisFullTitle", { limit: MAX_ANALYSES }), code: "HC-MAIN-021", text: t("main.errors.analysisFullText", { limit: MAX_ANALYSES }), error: new Error(error.message) });
        return "failed";
      }
      if (error.code === "not_found") {
        show({ text: t("main.analysis.gone"), tone: "warning" });
        return "failed";
      }
      void report({ title, code, text: t("main.errors.analysisEditText"), error: new Error(error.message) });
      return "failed";
    },
    [report, show, t],
  );

  const nameOf = useCallback((id: string) => analysesOf(model.document.getSnapshot()).find((a) => a.id === id)?.name ?? id, [model]);

  // ---- actions ------------------------------------------------------------------------------------------------------------------
  const unavailable = useCallback(
    (kind: Analysis["kind"]): string | null => {
      if (analysesOf(doc).length >= MAX_ANALYSES) return t("main.analysis.full", { limit: MAX_ANALYSES });
      const { noTarget } = analysisOf(kind);
      return noTarget && defaultTargetFor(kind, doc, modelView, selectedSketchId) === null ? t(noTarget) : null;
    },
    [doc, modelView, selectedSketchId, t],
  );

  const create = useCallback(
    async (kind: Analysis["kind"]) => {
      const now = model.document.getSnapshot();
      const selection = selectionRef?.current ?? [];
      const target = defaultTargetFor(kind, now, modelView, selectedSketchId, selection, activeComponent);
      if (!target) return;
      const descriptor = analysisOf(kind);
      const name = nextAnalysisName(analysesOf(now), kind, t(descriptor.entryName ?? `main.analysis.kind.${kind}`));
      const settings = descriptor.startSettings?.({ doc: now, view: modelView, selectedSketchId, selection, ...work });
      const answer = await commands.run("analysis.add", { kind, name, target, ...(settings ? { settings } : {}) }, { source: "ui" });
      if (!answer.ok) {
        failed(answer.error, t("main.errors.analysisAddTitle"), "HC-MAIN-019");
        return;
      }
      const { analysis, hidden } = answer.result as { analysis: Analysis; hidden: string[] };
      setExpanded(true);
      setSelectedId(analysis.id);
      show({ text: hidden.length > 0 ? t(isCut(kind) ? "main.analysis.cutAddedHiding" : "main.analysis.addedHiding", { name: analysis.name, hidden: hidden.map(nameOf).join(", ") }) : t("main.analysis.added", { name: analysis.name }), tone: "info" });
    },
    [commands, model, modelView, selectedSketchId, activeComponent, work, selectionRef, failed, show, t, nameOf, setExpanded, setSelectedId],
  );

  const tellHidden = useCallback(
    (id: string, hidden: readonly string[]) => {
      const entry = analysesOf(model.document.getSnapshot()).find((a) => a.id === id);
      if (entry && hidden.length > 0) show({ text: t(isCut(entry.kind) ? "main.analysis.cutShownHiding" : "main.analysis.shownHiding", { name: entry.name, hidden: hidden.map(nameOf).join(", ") }), tone: "info" });
    },
    [model, nameOf, show, t],
  );

  const setVisible = useCallback(
    (id: string, visible: boolean) => {
      void commands.run("analysis.setVisible", { id, visible }, { source: "ui" }).then((answer) => {
        if (!answer.ok) {
          failed(answer.error, t("main.errors.analysisEyeTitle", { name: nameOf(id) }), "HC-MAIN-019");
          return;
        }
        const { hidden } = answer.result as { hidden: string[] };
        tellHidden(id, hidden);
      });
    },
    [commands, failed, nameOf, tellHidden, t],
  );

  const rename = useCallback(
    async (id: string, name: string): Promise<AnalysisOutcome> => {
      const before = nameOf(id);
      const answer = await commands.run("analysis.rename", { id, name }, { source: "ui" });
      if (answer.ok) {
        if ((answer.result as { changed: boolean }).changed) show({ text: t("main.analysis.renamed", { name: name.trim() }), tone: "info" });
        return "done";
      }
      return failed(answer.error, t("main.errors.analysisRenameTitle", { name: before }), "HC-MAIN-019");
    },
    [commands, failed, nameOf, show, t],
  );

  const askDelete = useCallback(
    async (id: string) => {
      const entry = analysesOf(model.document.getSnapshot()).find((a) => a.id === id);
      if (!entry) return;
      setMenu(null);
      const confirmed = await confirm({
        title: t("main.analysis.deleteTitle", { name: entry.name }),
        message: (
          <div className="flex flex-col gap-2">
            <p>{t("main.analysis.deleteText")}</p>
            <p className="text-muted">{t("main.analysis.deleteUndo")}</p>
          </div>
        ),
        confirmLabel: t("main.analysis.deleteConfirm"),
        tone: "destructive",
      });
      if (!confirmed) return;
      const answer = await commands.run("analysis.delete", { id }, { source: "ui" });
      if (answer.ok) {
        show({ text: t("main.analysis.deleted", { name: entry.name }), tone: "info" });
        setSelectedId((cur) => (cur === id ? null : cur));
      } else failed(answer.error, t("main.errors.analysisDeleteTitle", { name: entry.name }), "HC-MAIN-019");
    },
    [commands, confirm, failed, model, show, t, setMenu, setSelectedId],
  );

  // An entry that is gone (undo, a new document) takes its properties, its rename and its pick mode with it.
  const selected = selectedId ? (entries.find((a) => a.id === selectedId) ?? null) : null;
  const renaming = renamingId !== null && entries.some((a) => a.id === renamingId) ? renamingId : null;
  const pick = selected && pickMode !== null ? pickMode : null;
  const picking = selected && pick !== null ? (analysisOf(selected.kind).picks?.[pick] ?? null) : null;

  const setSettings = useCallback(
    async (entry: Analysis, patch: object): Promise<AnalysisOutcome> => {
      const answer = await commands.run("analysis.setSettings", { id: entry.id, settings: patch }, { source: "ui" });
      return answer.ok ? "done" : failed(answer.error, t("main.errors.analysisSettingsTitle", { name: entry.name }), "HC-MAIN-019");
    },
    [commands, failed, t],
  );

  const setTarget = useCallback(
    async (entry: Analysis, target: Analysis["target"]): Promise<AnalysisOutcome> => {
      const answer = await commands.run("analysis.setTarget", { id: entry.id, target }, { source: "ui" });
      if (!answer.ok) return failed(answer.error, t("main.errors.analysisTargetTitle", { name: entry.name }), "HC-MAIN-019");
      tellHidden(entry.id, (answer.result as { hidden: string[] }).hidden);
      return "done";
    },
    [commands, failed, t, tellHidden],
  );

  // One thing takes the clicks of the view at a time: what the window runs is ended first, and the window ends this when it starts something.
  const endPick = useCallback(() => setPickMode(null), [setPickMode]);
  const changePick = useCallback(
    (mode: PickMode | null) => {
      if (mode === null || (beginPick?.() ?? true)) setPickMode(mode);
    },
    [beginPick, setPickMode],
  );

  // ---- what is chosen with clicks in the 3D view for the selected entry: the picks of its kind ---------------------------------
  const world = useRef({ selected, view: modelView, doc, ...work });
  useEffect(() => {
    world.current = { selected, view: modelView, doc, ...work };
  }, [selected, modelView, doc, work]);

  useEffect(() => {
    if (!viewport || !picking) return;
    viewport.setPickKinds([...picking.kinds]);
    const off = viewport.on("pick", (hit) => {
      const { selected: entry, ...ctx } = world.current;
      const change = entry && hit ? picking.choose(ctx, entry, hit.ref) : null;
      if (!entry || !change) return;
      if ("refused" in change) {
        show({ text: t(change.refused), tone: "warning" });
        return;
      }
      if ("target" in change) void setTarget(entry, change.target);
      else void setSettings(entry, change.settings);
      if (picking.once) setPickMode(null);
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setPickMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      off();
      window.removeEventListener("keydown", onKey);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, picking, setTarget, setSettings, show, t]);

  // The chosen elements are marked in the view while the pick mode is on.
  useEffect(() => {
    if (viewport && picking && selected) viewport.setSelection(picking.marked({ doc, view: modelView }, selected));
  }, [viewport, picking, selected, doc, modelView]);

  // ---- what the tree and the properties get -------------------------------------------------------------------------------------
  const detailOf = useCallback(
    (entry: Analysis): string => {
      const s = summarizeTarget(doc, entry);
      switch (s.kind) {
        case "component":
          return s.name;
        case "allBodies":
          return t("main.analysis.detail.all");
        case "bodies":
          return t("main.analysis.detail.bodies", { count: s.count });
        case "faces":
          return t("main.analysis.detail.faces", { count: s.count });
        case "edges":
          return t("main.analysis.detail.edges", { count: s.count });
        case "curves":
          return t("main.analysis.detail.curves", { count: s.count, sketch: s.sketch });
        case "sketch":
          return s.sketch;
        case "missing":
          return t("main.analysis.detail.missing");
      }
    },
    [doc, t],
  );

  const node = useMemo<AnalysesNodeProps>(
    () => ({
      entries,
      statuses: built.statuses,
      expanded,
      onToggle: () => {
        setMenu(null);
        setRenamingId(null);
        setExpanded((on) => !on);
      },
      selectedId: selected?.id ?? null,
      onSelect: (id) => {
        setSelectedId(id);
        setMenu(null);
        if (id !== selectedId) setPickMode(null);
      },
      renamingId: renaming,
      onStartRename: (id) => {
        setMenu(null);
        setSelectedId(id);
        setRenamingId(id);
      },
      onRename: async (id, name, focusRow) => {
        const outcome = await rename(id, name);
        if (outcome === "done") {
          setRenamingId(null);
          if (focusRow) focusRowOf(id);
        }
        return outcome;
      },
      onCloseRename: (focusRow) => {
        const id = renaming;
        setRenamingId(null);
        if (focusRow && id) focusRowOf(id);
      },
      menu,
      onOpenMenu: (id, x, y) => {
        setRenamingId(null);
        setMenu({ id, x, y });
      },
      onCloseMenu: () => setMenu(null),
      onSetVisible: setVisible,
      onAskDelete: (id) => void askDelete(id),
      onAdd: (anchor) => setMenuAnchor(anchor),
      detailOf,
    }),
    [entries, built.statuses, expanded, selected, selectedId, renaming, menu, rename, setVisible, askDelete, detailOf, setMenu, setRenamingId, setExpanded, setSelectedId, setPickMode, setMenuAnchor],
  );

  const properties = useMemo<AnalysisPropertiesProps | null>(() => {
    if (!selected) return null;
    return {
      entry: selected,
      status: built.statuses.get(selected.id) ?? { state: "empty", missing: 0 },
      doc,
      activeComponent,
      activePlace,
      view: modelView,
      sketches: combSketches(doc),
      shaded,
      onShowShaded: () => onDisplay("shadedEdges"),
      decimalComma,
      onSettings: (patch) => setSettings(selected, patch),
      onTarget: (target) => setTarget(selected, target),
      onPreview: (patch) => setPreview(patch && { entry: selected, patch }),
      onRecompute: () => requests.recompute(),
      pickMode: pick,
      onPickMode: changePick,
    };
  }, [requests, selected, built.statuses, doc, activeComponent, activePlace, modelView, shaded, decimalComma, setSettings, setTarget, onDisplay, pick, changePick, setPreview]);

  // The legend belongs to a visible entry whose kind has one: the selected one, otherwise the first that is shown. Its limits are those the colours are
  // drawn with, also while a value is being typed.
  const legend = useMemo<LegendModel | null>(() => {
    const withBar = analysesOf(shownDoc).filter((a) => a.visible && built.ranges.has(a.id) && analysisUiOf(a.kind)?.Legend);
    const entry = withBar.find((a) => a.id === selected?.id) ?? withBar[0];
    return entry && shaded ? { entry, range: built.ranges.get(entry.id)!, status: built.statuses.get(entry.id)!, doc: shownDoc } : null;
  }, [shownDoc, built.ranges, built.statuses, selected, shaded]);

  return {
    node,
    properties,
    legend: paused ? null : legend,
    overlay: viewport && !paused && properties && selected?.visible && rulesOf(selected.kind).ready ? <ActiveOverlay key={selected.id} {...properties} viewport={inDocument(viewport)} /> : null,
    menuAnchor,
    openMenu: setMenuAnchor,
    closeMenu: () => setMenuAnchor(null),
    endPick,
    create,
    unavailable,
    setVisible,
    built,
  };
}

/** Whether the kind cuts the view; the status line then says that one cut is shown at a time instead of speaking of colours. */
const isCut = (kind: Analysis["kind"]): boolean => rulesOf(kind).shows === "cut";

/** What the kind of the selected entry draws over the view while the entry is shown. */
function ActiveOverlay(props: AnalysisRowsProps & { viewport: Viewport }) {
  const Active = analysisUiOf(props.entry.kind)?.Active;
  return Active ? <Active {...props} /> : null;
}

/** Gives the focus back to the row of an entry once the field in it is gone. */
function focusRowOf(id: string): void {
  focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="analysis:${CSS.escape(id)}"]`));
}
