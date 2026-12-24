// Choosing the plane of a sketch in the main window, in one place: "Neue Skizze" asks for an origin plane or a flat body face, "Skizzenebene neu
// wählen" asks for another one for an existing sketch. The hook gives the 3D view its pick mode while a choice is open, decides what a click
// does (sketch-plane-pick.ts), runs the sketch command, says in the status line why a face cannot carry a sketch, and hosts the context menu
// of a sketch (tree and timeline). The state of the choice itself (`pick`) lives in the window, because the window ends it from many places
// (a document replaced, a sketch opened).
//
// A click on a face starts a sketch only inside a choice. At rest only an origin plane starts one (the planes are always drawn).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { HalfCubeDocument, OriginPlane } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { SketchPlaneChoice } from "../../model/editors.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { EntityRef, Viewport } from "../../viewport/index.ts";
import type { FaceLookup } from "../../steps/ui-types.ts";
import type { Failure } from "./report.tsx";
import type { SketchPlaneMenuProps } from "./SketchPlaneMenu.tsx";
import { choiceFromSelection, decidePlanePick, menuBlock, needsNewFace, refusalKey, refusalOfAnswer, type PlanePick, type PlaneRefusal } from "./sketch-plane-pick.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface SketchPlanePickOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  viewport: Viewport | null;
  /** The open choice, or null. */
  pick: PlanePick | null;
  setPick: (pick: PlanePick | null) => void;
  /** A sketch is open (the plane of a sketch cannot be chosen again then, and a new sketch cannot be started). */
  sketchOpen: boolean;
  /** An extrusion is under way (it picks faces itself). */
  extruding: boolean;
  /** No sketch can be started (the animation workspace): a click on an origin plane only selects. */
  closed?: boolean | undefined;
  /** The faces of the shown model: a face of the view becomes its persistent name here. */
  faceLookup: FaceLookup;
  /** What is selected in the view; read when "Neue Skizze" starts, never while rendering. */
  selectionRef: RefObject<readonly EntityRef[]>;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
  /** A choice begins: whatever else uses the mouse (a navigation mode) ends. */
  onBegin: () => void;
}

export interface SketchPlanePick {
  /** A choice is open: the planes and faces can be picked, the tree's plane rows can be clicked. */
  picking: boolean;
  /** The sentence over the view while a choice is open (null otherwise). */
  hint: string | null;
  /** The toolbar button "Skizze": ends an open choice, else starts a sketch on the one flat face that is selected, else opens a choice. */
  toggleNew: () => void;
  /** A row of the tree was clicked while a choice is open. */
  choosePlane: (plane: OriginPlane) => void;
  /** Ends the choice without changing anything. */
  cancel: () => void;
  /** Opens the choice for an existing sketch. */
  beginRepick: (sketchId: string) => void;
  /** The sketch lies on a face the shown model has lost: opens the choice for it and returns true; false for any other sketch. */
  repickIfLost: (sketchId: string) => boolean;
  /** The context menu of a sketch at a window position (right-click, or the menu key at the row). */
  openMenu: (sketchId: string, at: { x: number; y: number }) => void;
  /** What the open menu of a sketch is shown with (the window draws <SketchPlaneMenu {...menu} />, which draws into the page's body), else null. */
  menu: SketchPlaneMenuProps | null;
}

const paramsOf = (choice: SketchPlaneChoice) =>
  choice.kind === "originPlane"
    ? { plane: choice.plane }
    : choice.kind === "bodyFace"
      ? { face: choice.face }
      : choice.kind === "construction"
        ? { constructionPlane: choice.step }
        : choice.kind === "coordinateSystem"
          ? { coordinateSystemPlane: { step: choice.step, part: choice.part } }
          : { sketchPlane: choice.sketch };

export function useSketchPlanePick({ model, doc, viewport, pick, setPick, sketchOpen, extruding, closed = false, faceLookup, selectionRef, show, report, onBegin }: SketchPlanePickOptions): SketchPlanePick {
  const { t } = useI18n();
  const [menuAt, setMenuAt] = useState<{ sketchId: string; at: { x: number; y: number }; from: HTMLElement | null } | null>(null);
  // The latest values for the handlers that live longer than one render (view events, async answers).
  const latest = useRef({ doc, pick, faceLookup, sketchOpen, extruding });
  useEffect(() => {
    latest.current = { doc, pick, faceLookup, sketchOpen, extruding };
  });
  // One command at a time: a second click while the first is answered must not start a second sketch.
  const working = useRef(false);

  const refuse = useCallback((refusal: PlaneRefusal) => show({ text: t(refusalKey[refusal]), tone: "warning" }), [show, t]);

  /**
   * Runs a sketch command for a choice. A face that cannot carry the sketch says so and the choice stays open (answers "refused"); any other
   * failure ends it with the window's own error.
   */
  const run = useCallback(
    async (id: "sketch.create" | "sketch.setPlane", params: Record<string, unknown>, failure: (error: Error) => Failure): Promise<"done" | "refused" | "other"> => {
      if (working.current) return "other";
      working.current = true;
      try {
        const answer = await model.commands.run(id, params);
        if (answer.ok) {
          setPick(null);
          return "done";
        }
        if (answer.error.code === "busy") {
          // A gesture or a dialog is under way: the click is ignored like any input while the program is busy.
          console.warn(answer.error.message);
          return "other";
        }
        const refusal = refusalOfAnswer(answer.error);
        if (refusal) {
          refuse(refusal);
          return "refused";
        }
        setPick(null);
        void report(failure(new Error(answer.error.message)));
        return "other";
      } finally {
        working.current = false;
      }
    },
    [model, report, refuse, setPick],
  );

  const startNew = useCallback(
    (choice: SketchPlaneChoice) =>
      run("sketch.create", paramsOf(choice), (error) => ({ title: t("main.errors.sketchStartTitle"), code: "HC-MAIN-001", text: t("main.errors.sketchStartText"), error })),
    [run, t],
  );

  const commit = useCallback(
    (choice: SketchPlaneChoice) => {
      const open = latest.current.pick;
      if (!open) return;
      if (open.kind === "new") void startNew(choice);
      else
        void run("sketch.setPlane", { sketch: open.sketchId, ...paramsOf(choice) }, (error) => ({
          title: t("main.errors.sketchPlaneTitle", { name: open.name }),
          code: "HC-MAIN-020",
          text: t("main.errors.sketchPlaneText"),
          error,
        }));
    },
    [startNew, run, t],
  );

  const picking = pick !== null;
  const sketchId = pick?.kind === "repick" ? pick.sketchId : null;

  // While a choice is open the planes are drawn stronger and planes, construction planes and flat faces can be picked; Esc and a right-click
  // end it. A click on a face that cannot carry a sketch says why in the status line and the choice goes on.
  useEffect(() => {
    if (!viewport || !picking) return;
    viewport.setPlaneChoice(true);
    viewport.setPickKinds(["plane", "face", "construction"]);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setPick(null);
    };
    window.addEventListener("keydown", onKey);
    const offPick = viewport.on("pick", (hit) => {
      if (!hit) return;
      const now = latest.current;
      const outcome = decidePlanePick(hit.ref, { lookup: now.faceLookup, doc: now.doc, sketchId, newIn: model.document.activeComponent });
      if (outcome.kind === "choose") commit(outcome.choice);
      else if (outcome.kind === "refuse") refuse(outcome.refusal);
    });
    const offMenu = viewport.on("contextMenu", () => setPick(null));
    return () => {
      window.removeEventListener("keydown", onKey);
      offPick();
      offMenu();
      viewport.setPlaneChoice(false);
      viewport.setPickKinds(null);
      viewport.setHover(null);
    };
  }, [viewport, picking, sketchId, commit, refuse, setPick, model]);

  // At rest a click on an origin plane starts a sketch there (the planes are always drawn while the origin is shown). A body, a profile or a
  // sketch line under the pointer wins over the plane (the view's own pick order). A face never starts anything here.
  useEffect(() => {
    if (!viewport || picking || sketchOpen || extruding || closed) return;
    return viewport.on("pick", (hit) => {
      if (hit?.ref.kind === "plane") void startNew({ kind: "originPlane", plane: hit.ref.plane });
    });
  }, [viewport, picking, sketchOpen, extruding, closed, startNew]);

  const toggleNew = useCallback(() => {
    if (latest.current.pick) {
      setPick(null);
      return;
    }
    onBegin();
    const now = latest.current;
    const choice = choiceFromSelection(selectionRef.current, { lookup: now.faceLookup, doc: now.doc, newIn: model.document.activeComponent });
    if (!choice) {
      setPick({ kind: "new" });
      return;
    }
    // The plane of a selected area whose face the model at the end no longer has (a later step used it up): the status line says why, and
    // the user chooses a plane like without a selection.
    void startNew(choice).then((outcome) => {
      if (outcome === "refused" && choice.kind === "sketchPlane") setPick({ kind: "new" });
    });
  }, [onBegin, selectionRef, startNew, setPick, model]);

  const beginRepick = useCallback(
    (id: string) => {
      const feature = latest.current.doc.timeline.find((f) => f.id === id && f.type === "sketch");
      if (!feature) return;
      onBegin();
      setPick({ kind: "repick", sketchId: id, name: feature.name });
    },
    [onBegin, setPick],
  );

  const repickIfLost = useCallback(
    (id: string) => {
      if (!needsNewFace(model.sketchPlane(id))) return false;
      beginRepick(id);
      return true;
    },
    [model, beginRepick],
  );

  const choosePlane = useCallback((plane: OriginPlane) => commit({ kind: "originPlane", plane }), [commit]);
  const cancel = useCallback(() => setPick(null), [setPick]);

  const openMenu = useCallback((id: string, at: { x: number; y: number }) => {
    const active = document.activeElement;
    setMenuAt({ sketchId: id, at, from: active instanceof HTMLElement ? active : null });
  }, []);

  const menuSketch = menuAt ? doc.timeline.find((f) => f.id === menuAt.sketchId && f.type === "sketch") : undefined;
  const block = menuBlock({ sketchOpen, extruding });
  const menu: SketchPlaneMenuProps | null =
    menuAt && menuSketch
      ? {
          at: menuAt.at,
          sketchName: menuSketch.name,
          blockedReason: block ? t(block) : null,
          onChoose: () => beginRepick(menuAt.sketchId),
          onClose: (focusBack: boolean) => {
            setMenuAt(null);
            if (focusBack && menuAt.from?.isConnected) menuAt.from.focus();
          },
        }
      : null;

  const hint = pick === null ? null : pick.kind === "new" ? t("main.sketchPlane.pickHint") : t("main.sketchPlane.repickHint", { name: pick.name });
  return { picking, hint, toggleNew, choosePlane, cancel, beginRepick, repickIfLost, openMenu, menu };
}
