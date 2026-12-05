// The analysis displays in the main window, in one place: asks the engine for what the entries with an eye on need, keeps the answers,
// gives the 3D view what to draw, runs the commands of the menu, the node "Analysen" and the properties, and turns a failure into the
// status line or our own dialog. The rules for what is asked and drawn are in analysis-content.ts (pure); this file wires them to React,
// the engine link and the 3D view.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { CommandError } from "../../commands/index.ts";
import { analysesOf, nextAnalysisName, MAX_ANALYSES } from "../../document/index.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { Analysis, CombTarget, HalfCubeDocument, SketchFeature, SurfaceTarget } from "../../document/types.ts";
import type { AnalysisSettingsPatch } from "../../document/index.ts";
import { EngineCommandError } from "../../engine/errors.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { isNamedBy, type ModelView } from "../../model/index.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { displayLook } from "../../viewport/display-style.ts";
import type { DisplayStyle, EntityRef, Viewport } from "../../viewport/index.ts";
import type { ValueRange } from "../../viewport/analysis-math.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests, sameContent, type BuiltAnalysis } from "./analysis-content.ts";
import type { AnalysisContent } from "../../viewport/index.ts";
import { combSketches, defaultTargetFor, firstCurveTarget, firstEdgeTarget, summarizeTarget, toggleInTarget, type PickMode } from "./analysis-model.ts";
import type { AnalysesNodeProps, AnalysisMenuState, AnalysisOutcome, AnalysisPropertiesProps } from "./analyses-node-props.ts";
import type { Failure } from "./report.tsx";
import type { StatusMessage } from "./use-status-line.ts";
import { entityNumber } from "./view-bridge.ts";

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
}

/** What the legend shows: the colour bar of the curvature map that is selected, or else the first one that is shown. */
export interface LegendModel {
  entry: Extract<Analysis, { kind: "curvatureMap" }>;
  range: ValueRange;
}

export interface AnalysesState {
  node: AnalysesNodeProps;
  /** The properties of the selected entry, or null while none is selected. */
  properties: AnalysisPropertiesProps | null;
  legend: LegendModel | null;
  /** The "Analyse" menu: where it is open (null: closed), what each entry of it can do now. */
  menuAnchor: DOMRect | null;
  openMenu: (anchor: DOMRect) => void;
  closeMenu: () => void;
  create: (kind: Analysis["kind"]) => Promise<void>;
  /** Why a kind cannot be created now, or null. */
  unavailable: (kind: Analysis["kind"]) => string | null;
  /** The eye of an entry (also the V key in the tree). */
  setVisible: (id: string, visible: boolean) => void;
  /** For the tests: what the window drew last. */
  built: BuiltAnalysis;
}

const EMPTY: BuiltAnalysis = { content: { surfaces: [], combs: [] }, statuses: new Map(), ranges: new Map() };

/** The engine's error as the window words it: unknown_body gets its own text, everything else the generic one with the engine's message. */
function engineFailure(error: unknown): { code: string; message: string } {
  if (error instanceof EngineCommandError) return { code: error.code, message: error.message };
  return { code: "internal", message: error instanceof Error ? error.message : String(error) };
}

export function useAnalyses({ model, doc, modelView, viewport, display, onDisplay, show, report, selectedSketchId }: AnalysesOptions): AnalysesState {
  const { t, language } = useI18n();
  const confirm = useConfirm();
  const commands = model.commands;
  const entries = analysesOf(doc);
  const decimalComma = language === "de";

  const [expanded, setExpanded] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<AnalysisMenuState | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const [pickMode, setPickMode] = useState<PickMode | null>(null);

  // ---- the engine's answers ---------------------------------------------------------------------------------------------------
  // One store of the answers for the life of the window; `version` counts the answers that came in, so a render reads them again.
  const [store] = useState(() => new AnalysisStore());
  const [memo] = useState(() => new BuildMemo());
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  const lastRevision = useRef(-1);

  useEffect(() => {
    // Nothing is asked while the engine is still building (its answer would be for the state before) or a dialog previews a step.
    if (modelView.purpose !== "commit" || modelView.pending) return;
    // A new model gives a failed request another chance (an engine that restarted knows its bodies again).
    if (modelView.revision !== lastRevision.current) {
      lastRevision.current = modelView.revision;
      store.forgetFailures();
    }
    const plan = planRequests(doc, modelView);
    for (const want of plan.surfaces) {
      if (store.surface(want.key)) continue;
      store.setSurface(want.key, { state: "loading" });
      model.analysis.surface(want.request).then(
        (value) => {
          store.setSurface(want.key, { state: "ready", value });
          bump();
        },
        (error: unknown) => {
          store.setSurface(want.key, { state: "failed", ...engineFailure(error) });
          bump();
        },
      );
    }
    for (const want of plan.combs) {
      if (store.comb(want.key)) continue;
      store.setComb(want.key, { state: "loading" });
      model.analysis.comb({ edges: want.edges, teeth: want.teeth }).then(
        (value) => {
          store.setComb(want.key, { state: "ready", value });
          bump();
        },
        (error: unknown) => {
          store.setComb(want.key, { state: "failed", ...engineFailure(error) });
          bump();
        },
      );
    }
    store.keepOnly(new Set(plan.surfaces.map((w) => w.key)), new Set(plan.combs.map((w) => w.key)));
  }, [doc, modelView, model, store]);

  // ---- what the 3D view draws -------------------------------------------------------------------------------------------------
  const shaded = displayLook(display).faces === "shaded";
  // `version` is not read inside: it makes the memo run again when an answer has come in (the store is one object that changes inside).
  const built = useMemo<BuiltAnalysis>(() => (version >= 0 ? buildAnalysisContent(doc, modelView, store, { shaded }, memo) : EMPTY), [doc, modelView, shaded, version, store, memo]);
  // While a dialog previews a step the bodies are the preview's: what is drawn of the analysis stays as it was.
  const previewing = modelView.purpose === "preview";
  // The view is told only when something it draws changed: a commit that touches something else leaves the same surfaces and lines.
  const sent = useRef<{ viewport: Viewport | null; content: AnalysisContent | null }>({ viewport: null, content: null });
  useEffect(() => {
    if (previewing || !viewport) return;
    if (sent.current.viewport === viewport && sameContent(sent.current.content, built.content)) return;
    sent.current = { viewport, content: built.content };
    viewport.setAnalysis(built.content);
  }, [viewport, built, previewing]);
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
      if (kind === "curvatureComb" && defaultTargetFor(kind, doc, modelView, selectedSketchId) === null) return t("main.analysis.noCombTarget");
      return null;
    },
    [doc, modelView, selectedSketchId, t],
  );

  const create = useCallback(
    async (kind: Analysis["kind"]) => {
      const target = defaultTargetFor(kind, model.document.getSnapshot(), modelView, selectedSketchId);
      if (!target) return;
      const name = nextAnalysisName(analysesOf(model.document.getSnapshot()), kind, t(`main.analysis.kind.${kind}`));
      const answer = await commands.run("analysis.add", { kind, name, target }, { source: "ui" });
      if (!answer.ok) {
        failed(answer.error, t("main.errors.analysisAddTitle"), "HC-MAIN-019");
        return;
      }
      const { analysis, hidden } = answer.result as { analysis: Analysis; hidden: string[] };
      setExpanded(true);
      setSelectedId(analysis.id);
      show({ text: hidden.length > 0 ? t("main.analysis.addedHiding", { name: analysis.name, hidden: hidden.map(nameOf).join(", ") }) : t("main.analysis.added", { name: analysis.name }), tone: "info" });
    },
    [commands, model, modelView, selectedSketchId, failed, show, t, nameOf, setExpanded, setSelectedId],
  );

  const setVisible = useCallback(
    (id: string, visible: boolean) => {
      void commands.run("analysis.setVisible", { id, visible }, { source: "ui" }).then((answer) => {
        if (!answer.ok) {
          failed(answer.error, t("main.errors.analysisEyeTitle", { name: nameOf(id) }), "HC-MAIN-019");
          return;
        }
        const { hidden } = answer.result as { hidden: string[] };
        if (hidden.length > 0) show({ text: t("main.analysis.shownHiding", { name: nameOf(id), hidden: hidden.map(nameOf).join(", ") }), tone: "info" });
      });
    },
    [commands, failed, nameOf, show, t],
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
  const pick = selected ? pickMode : null;

  // ---- picking faces, edges and curves for the target of the selected entry --------------------------------------------------
  const selectedRef = useRef(selected);
  const viewRef = useRef(modelView);
  useEffect(() => {
    selectedRef.current = selected;
    viewRef.current = modelView;
  }, [selected, modelView]);
  const docRef = useRef(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  useEffect(() => {
    if (!viewport || !pick) return;
    viewport.setPickKinds(pick === "faces" ? ["face"] : pick === "edges" ? ["edge"] : ["sketch"]);
    const off = viewport.on("pick", (hit) => {
      const entry = selectedRef.current;
      if (!entry || !hit) return;
      const view = viewRef.current;
      const ref = hit.ref;
      let target: SurfaceTarget | CombTarget | null = null;
      if (ref.kind === "face" && pick === "faces") {
        const body = view.bodies.find((b) => b.id === ref.bodyId && !b.preview);
        const face = body?.faces[ref.faceId];
        if (face) target = toggleInTarget(entry, { faces: { body: ref.bodyId, face: face.name } });
      } else if (ref.kind === "edge" && pick === "edges") {
        const body = view.bodies.find((b) => b.id === ref.bodyId && !b.preview);
        const edge = body?.edges[ref.edgeId];
        if (edge) target = toggleInTarget(entry, { edges: { body: ref.bodyId, edge: edge.name } });
      } else if (ref.kind === "sketch" && pick === "curves") {
        const step = docRef.current.timeline.find((f): f is SketchFeature => f.type === "sketch" && f.id === ref.sketchId);
        const curve = step && curveElements(step.sketch).find((c) => c.kind !== "text" && entityNumber(c.id) === ref.entityId);
        if (curve) target = toggleInTarget(entry, { curve: { sketch: ref.sketchId, id: curve.id } });
      }
      if (target) void commands.run("analysis.setTarget", { id: entry.id, target }, { source: "ui" });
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
  }, [viewport, pick, commands]);

  // The chosen elements are marked in the view while the pick mode is on.
  useEffect(() => {
    if (!viewport || !pick || !selected) return;
    const refs: EntityRef[] = [];
    const t0 = selected.target;
    if (t0.kind === "faces") {
      for (const f of t0.faces) {
        const body = modelView.bodies.find((b) => b.id === f.body && !b.preview);
        const at = body ? body.faces.findIndex((x) => isNamedBy(x, f.face)) : -1;
        if (at >= 0) refs.push({ kind: "face", bodyId: f.body, faceId: at });
      }
    } else if (t0.kind === "edges") {
      for (const e of t0.edges) {
        const body = modelView.bodies.find((b) => b.id === e.body && !b.preview);
        const at = body ? body.edges.findIndex((x) => isNamedBy(x, e.edge)) : -1;
        if (at >= 0) refs.push({ kind: "edge", bodyId: e.body, edgeId: at });
      }
    } else if (t0.kind === "sketchCurves") {
      for (const id of t0.curves) refs.push({ kind: "sketch", sketchId: t0.sketch, entityId: entityNumber(id) });
    }
    viewport.setSelection(refs);
  }, [viewport, pick, selected, modelView]);

  // ---- what the tree and the properties get -------------------------------------------------------------------------------------
  const detailOf = useCallback(
    (entry: Analysis): string => {
      const s = summarizeTarget(doc, entry);
      switch (s.kind) {
        case "component":
          return s.name;
        case "allBodies":
          return t("main.analysis.detail.all");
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
      sketches: combSketches(doc),
      shaded,
      onShowShaded: () => onDisplay("shadedEdges"),
      decimalComma,
      onSettings: async (patch: AnalysisSettingsPatch) => {
        const answer = await commands.run("analysis.setSettings", { id: selected.id, settings: patch }, { source: "ui" });
        return answer.ok ? "done" : failed(answer.error, t("main.errors.analysisSettingsTitle", { name: selected.name }), "HC-MAIN-019");
      },
      onTarget: async (target) => {
        const answer = await commands.run("analysis.setTarget", { id: selected.id, target }, { source: "ui" });
        if (!answer.ok) return failed(answer.error, t("main.errors.analysisTargetTitle", { name: selected.name }), "HC-MAIN-019");
        const { hidden } = answer.result as { hidden: string[] };
        if (hidden.length > 0) show({ text: t("main.analysis.shownHiding", { name: selected.name, hidden: hidden.map(nameOf).join(", ") }), tone: "info" });
        return "done";
      },
      pickMode: pick,
      onPickMode: setPickMode,
      startTargets: { edges: firstEdgeTarget(modelView), curves: firstCurveTarget(doc) },
    };
  }, [selected, built.statuses, doc, modelView, shaded, decimalComma, commands, failed, t, show, nameOf, onDisplay, pick, setPickMode]);

  // The legend belongs to a visible curvature map: the selected one, otherwise the first that is shown.
  const legend = useMemo<LegendModel | null>(() => {
    const visibleMaps = entries.filter((a): a is Extract<Analysis, { kind: "curvatureMap" }> => a.kind === "curvatureMap" && a.visible && built.ranges.has(a.id));
    const entry = visibleMaps.find((a) => a.id === selected?.id) ?? visibleMaps[0];
    return entry && shaded ? { entry, range: built.ranges.get(entry.id)! } : null;
  }, [entries, built.ranges, selected, shaded]);

  return {
    node,
    properties,
    legend,
    menuAnchor,
    openMenu: setMenuAnchor,
    closeMenu: () => setMenuAnchor(null),
    create,
    unavailable,
    setVisible,
    built,
  };
}

/** Gives the focus back to the row of an entry once the field in it is gone. */
function focusRowOf(id: string): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row-id="analysis:${CSS.escape(id)}"]`)?.focus());
}
