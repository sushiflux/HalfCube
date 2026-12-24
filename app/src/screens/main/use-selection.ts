// Selecting in the 3D view of the main window: the three buttons of the navigation bar (mode, filters, "Durch auswählen"), a click, a frame,
// a freehand loop or a brush stroke, Shift (add) and Ctrl (take away), the hits under the pointer and the keys. The view does the geometry
// (Viewport.selectRegion, hitStack); this hook keeps the choices, listens to the view, and tells the overlay what to draw.
//
// Nothing here runs while something else owns the view's mouse: an open sketch, a command that picks (extrude, the planes, the targets
// of an analysis), a navigation mode of the bar. Then the view is set back to what it was before this hook: every filter on, no
// "Durch auswählen", no region drag, and the selection is cleared.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import type { Region } from "../../viewport/region-select.ts";
import { ALL_SELECT_FILTERS, combineMode, combineSelection, countSelection, filtersRestrict, toggleFilter, type CombineMode, type SelectFilter, type SelectFilterKey, type SelectionCounts } from "../../viewport/select-model.ts";
import type { SceneId, SceneRef } from "../../viewport/scene-id.ts";
import { refKey, type HitStackInfo, type Viewport } from "../../viewport/types.ts";
import { BRUSH_DEFAULT, nextSelectTool, selectKeyAction, stepBrush, type SelectTool } from "./select-bar-model.ts";
import { brushRadiusFor, extendPath, frameLook, regionOf, startPath, type DragPath, type FrameLook } from "./select-region-model.ts";

/** A value that changes often and is read by one small component (the overlay): not React state of the whole window, so a drag does not redraw it. */
export interface ValueStore<T> {
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
}

function createStore<T>(initial: T): ValueStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const l of listeners) l();
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

/** A drag that is selecting a region right now, as the overlay draws it. */
export interface RegionDragView {
  path: DragPath;
  region: Region | null;
  look: FrameLook;
  /** The brush radius of this stroke in CSS px. */
  radius: number;
  /** What the region selects at this moment (counts), or null before the first evaluation. */
  counts: SelectionCounts | null;
  refs: readonly SceneRef[];
}

export interface SelectionApi {
  tool: SelectTool;
  setTool: (tool: SelectTool) => void;
  nextTool: () => void;
  filter: SelectFilter;
  toggleFilter: (key: SelectFilterKey) => void;
  resetFilters: () => void;
  through: boolean;
  setThrough: (on: boolean) => void;
  brush: number;
  /** The drag that is selecting a region right now (null = none); changes with every pointer move. */
  dragStore: ValueStore<RegionDragView | null>;
  /** The hit shown under the pointer while "Durch auswählen" is on (null = none). */
  hitStore: ValueStore<HitStackInfo<SceneId> | null>;
  cycleHit: (delta: number) => void;
  /** What is selected in the view, each thing at its place (document-view.ts translates it). */
  selection: readonly SceneRef[];
  /** Makes this the selection of the view, as a click on it does (for a right-click that picks something). */
  select: (refs: readonly SceneRef[]) => void;
  /** Counts up whenever the filter keys ask for the filter menu to open (Shift + F). */
  filterMenuToken: number;
  /** Active filters restricted (fewer than five) or through on: the status bar names it. */
  restricted: boolean;
}

export interface UseSelectionOptions {
  /** The view itself: what is selected is a thing at one of its places. */
  viewport: Viewport<SceneId> | null;
  /** True while nothing else owns the mouse of the view. */
  enabled: boolean;
  /** Changes whenever the bodies or sketches of the view are replaced, so the selection can follow what vanished. */
  content: unknown;
  /**
   * What Esc does before it clears the selection: asked when nothing else owns the key (no drag, no field, no dialog or menu). It answers true when it used the key
   * (the isolation was ended), then the selection stays.
   */
  onEscape?: () => boolean;
  /** What a click on a thing is about, when that is more than the thing: the whole part it lies in. `before`: what is selected. Absent: the thing itself. */
  widen?: (hit: SceneRef, before: readonly SceneRef[], mode: CombineMode) => readonly SceneRef[];
}

/** A pending live evaluation is skipped when the last one was slow: it waits twice as long as it took. */
const SLOW_FACTOR = 2;

export function useSelection({ viewport, enabled, content, onEscape, widen }: UseSelectionOptions): SelectionApi {
  const [tool, setToolState] = useState<SelectTool>("window");
  const [filter, setFilter] = useState<SelectFilter>(ALL_SELECT_FILTERS);
  const [through, setThroughState] = useState(false);
  const [brush, setBrush] = useState(BRUSH_DEFAULT);
  const [dragStore] = useState(() => createStore<RegionDragView | null>(null));
  const [hitStore] = useState(() => createStore<HitStackInfo<SceneId> | null>(null));
  // The selection as this hook knows it (for the status bar); it changes at a click and at the end of a drag, not while a frame is drawn.
  const [selectionStore] = useState(() => createStore<readonly SceneRef[]>([]));
  const selection = useSyncExternalStore(selectionStore.subscribe, selectionStore.get);
  const [filterMenuToken, setFilterMenuToken] = useState(0);

  // The newest values for the listeners of the view, which are set up once per view and read these when an event arrives.
  const toolRef = useRef(tool);
  const brushRef = useRef(brush);
  const dragRef = useRef<{ view: RegionDragView; before: readonly SceneRef[] } | null>(null);
  const selectionRef = useRef<readonly SceneRef[]>([]);
  const escapeRef = useRef(onEscape);
  const widenRef = useRef(widen);
  useEffect(() => {
    escapeRef.current = onEscape;
    widenRef.current = widen;
  });
  useEffect(() => {
    toolRef.current = tool;
    brushRef.current = brush;
    selectionRef.current = selection;
  }, [tool, brush, selection]);

  // What this hook put into the view last (as a key): when the mode ends, only that is cleared, never what a command put there since.
  const mineRef = useRef("");
  const putInView = useCallback(
    (next: readonly SceneRef[]) => {
      mineRef.current = next.map(refKey).join("|");
      viewport?.setSelection(next);
    },
    [viewport],
  );

  /** The selection of the view, and the copy this hook shows. */
  const commit = useCallback(
    (next: readonly SceneRef[]) => {
      putInView(next);
      selectionStore.set(next);
    },
    [putInView, selectionStore],
  );

  // The view's choices follow the buttons; outside this mode the view works as it did before the selection existed.
  useEffect(() => {
    if (!viewport) return;
    viewport.setSelectFilter(enabled ? filter : ALL_SELECT_FILTERS);
    viewport.setSelectThrough(enabled && through);
    viewport.setRegionInput(enabled);
  }, [viewport, enabled, filter, through]);
  useEffect(() => {
    if (!viewport) return;
    return () => {
      viewport.setSelectFilter(ALL_SELECT_FILTERS);
      viewport.setSelectThrough(false);
      viewport.setRegionInput(false);
    };
  }, [viewport]);

  // The selection this hook made is taken out of the view the moment the mode ends, in the cleanup: cleanups run before the effects of
  // the same render, so a command that starts with that very selection (E with a selected area) and marks it again keeps its mark.
  useEffect(() => {
    if (!enabled || !viewport) return;
    return () => {
      if (viewport.getSelection().map(refKey).join("|") !== mineRef.current) return;
      mineRef.current = "";
      viewport.setSelection([]);
    };
  }, [enabled, viewport]);

  // Leaving the mode ends what was going on in it: a drag, the hit badge, the selection.
  useEffect(() => {
    if (enabled || !viewport) return;
    dragRef.current = null;
    dragStore.set(null);
    hitStore.set(null);
    // The selection is cleared only while it is still the one this hook made: an analysis or the extrusion may have set its own marks.
    if (viewport.getSelection().map(refKey).join("|") === mineRef.current) commit([]);
    else selectionStore.set([]);
  }, [enabled, viewport, commit, dragStore, hitStore, selectionStore]);

  // The view dropped what vanished from its content (a body that is gone); the copy follows.
  useEffect(() => {
    if (viewport && enabled) selectionStore.set(viewport.getSelection());
  }, [viewport, enabled, content, selectionStore]);

  // A click: replace the selection with what is under the pointer, Shift adds, Ctrl takes away; a click on nothing clears it.
  useEffect(() => {
    if (!viewport || !enabled) return;
    return viewport.on("pick", (pick, mods) => {
      const mode = combineMode(mods);
      // A closed area of a finished sketch is selected like anything else (E or "Extrudieren" then start with it); a plane is not.
      if (pick && pick.ref.kind === "plane") return;
      const current = viewport.getSelection();
      if (!pick) {
        if (mode === "replace" && current.length > 0) commit([]);
        return;
      }
      commit(combineSelection(current, widenRef.current?.(pick.ref, current, mode) ?? [pick.ref], mode));
    });
  }, [viewport, enabled, commit]);

  // A drag of the left button: the frame, the loop or the brush follows the pointer, the result is shown live, the release keeps it.
  useEffect(() => {
    if (!viewport || !enabled) return;
    let raf = 0;
    let pending: { path: DragPath; radius: number; mods: { shift: boolean; ctrl: boolean } } | null = null;
    let nextAllowed = 0;

    const evaluate = (path: DragPath, radius: number, mods: { shift: boolean; ctrl: boolean }) => {
      const state = dragRef.current;
      if (!state) return;
      const region = regionOf(path, radius);
      const refs = region ? viewport.selectRegion(region) : [];
      const next = region ? combineSelection(state.before, refs, combineMode(mods)) : state.before;
      putInView(next);
      const view: RegionDragView = { path, region, look: frameLook(region), radius, counts: countSelection(refs), refs };
      state.view = view;
      dragStore.set(view);
    };
    const tick = () => {
      raf = 0;
      if (!pending || !dragRef.current) return;
      // A slow evaluation (a big model) makes the next one wait, so the frame follows the pointer without lag.
      if (performance.now() < nextAllowed) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const job = pending;
      pending = null;
      const t0 = performance.now();
      evaluate(job.path, job.radius, job.mods);
      nextAllowed = performance.now() + (performance.now() - t0) * SLOW_FACTOR;
    };

    const off = viewport.on("regionDrag", (event) => {
      const mods = { shift: event.modifiers.shift, ctrl: event.modifiers.ctrl };
      const radius = brushRadiusFor(brushRef.current, event.pointerType);
      if (event.phase === "start") {
        const path = startPath(toolRef.current, event.start);
        const view: RegionDragView = { path, region: null, look: "enclose", radius, counts: null, refs: [] };
        dragRef.current = { view, before: viewport.getSelection() };
        dragStore.set(view);
        return;
      }
      const state = dragRef.current;
      if (!state) return;
      if (event.phase === "move") {
        const path = extendPath(state.view.path, event.point);
        if (path === state.view.path && pending === null) return;
        // The frame itself is cheap to follow; the (costly) evaluation waits for a free frame.
        const view: RegionDragView = { ...state.view, path, region: regionOf(path, radius), radius };
        view.look = frameLook(view.region);
        state.view = view;
        dragStore.set(view);
        pending = { path, radius, mods };
        if (raf === 0) raf = requestAnimationFrame(tick);
        return;
      }
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
      pending = null;
      if (event.phase === "end") {
        const path = extendPath(state.view.path, event.point);
        evaluate(path, radius, mods);
        const finished = viewport.getSelection();
        dragRef.current = null;
        dragStore.set(null);
        selectionStore.set(finished);
      } else {
        // Esc or a lost pointer: the selection is what it was before the drag.
        putInView(state.before);
        selectionStore.set(state.before);
        dragRef.current = null;
        dragStore.set(null);
      }
    });
    return () => {
      off();
      if (raf !== 0) cancelAnimationFrame(raf);
      dragRef.current = null;
      dragStore.set(null);
    };
  }, [viewport, enabled, dragStore, selectionStore, putInView]);

  // The hit under the pointer while "Durch auswählen" is on.
  useEffect(() => {
    if (!viewport) return;
    const off = viewport.on("hits", (info) => hitStore.set(info));
    return () => {
      off();
      hitStore.set(null);
    };
  }, [viewport, hitStore]);
  useEffect(() => {
    if (!through || !enabled) hitStore.set(null);
  }, [through, enabled, hitStore]);

  // The keys: W, Shift + F, Shift + X, [ and ], Esc.
  useEffect(() => {
    if (!viewport || !enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        if (document.getElementById("root")?.hasAttribute("inert")) return;
        if (dragRef.current) {
          event.preventDefault();
          viewport.cancelRegionDrag();
        } else if (!keysBelongToTarget(event.target) && escapeRef.current?.()) {
          // The isolation was ended by this Esc; the selection stays for the next one.
          event.preventDefault();
        } else if (viewport.getSelection().length > 0 && !keysBelongToTarget(event.target)) {
          event.preventDefault();
          commit([]);
        }
        return;
      }
      const action = selectKeyAction(event, { keysBelongToTarget: keysBelongToTarget(event.target), inert: document.getElementById("root")?.hasAttribute("inert") ?? false });
      if (!action) return;
      event.preventDefault();
      switch (action) {
        case "nextTool":
          setToolState((t) => nextSelectTool(t));
          break;
        case "openFilters":
          setFilterMenuToken((n) => n + 1);
          break;
        case "toggleThrough":
          setThroughState((on) => !on);
          break;
        case "brushSmaller":
          setBrush((r) => stepBrush(r, -1));
          break;
        case "brushBigger":
          setBrush((r) => stepBrush(r, 1));
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewport, enabled, commit]);

  const setTool = useCallback((t: SelectTool) => setToolState(t), []);
  const nextTool = useCallback(() => setToolState((t) => nextSelectTool(t)), []);
  const toggle = useCallback((key: SelectFilterKey) => setFilter((f) => toggleFilter(f, key)), []);
  const resetFilters = useCallback(() => setFilter(ALL_SELECT_FILTERS), []);
  const setThrough = useCallback((on: boolean) => setThroughState(on), []);
  const cycleHit = useCallback((delta: number) => viewport?.cycleHit(delta), [viewport]);

  return {
    tool,
    setTool,
    nextTool,
    filter,
    toggleFilter: toggle,
    resetFilters,
    through,
    setThrough,
    brush,
    dragStore,
    hitStore,
    cycleHit,
    selection,
    select: commit,
    filterMenuToken,
    restricted: filtersRestrict(filter) || through,
  };
}

