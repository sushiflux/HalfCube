// The drawing workspace as the window runs it: which drawing is open (kept in the address, so a reload keeps it), the one click that opens or makes the
// sheet of a part, the choices of the toolbar with their commands, and the node "Zeichnungen" of the browser tree. The sheet itself comes from the
// drawing service of the model (drawing/service.ts); nothing here calculates it.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { commandErrorWords } from "../../../commands/common.ts";
import type { CommandError, CommandResult } from "../../../commands/registry.ts";
import { componentOf, ROOT_COMPONENT } from "../../../document/components.ts";
import { drawingById, drawingsOf } from "../../../document/drawings.ts";
import type { Drawing, DrawingSheet, HalfCubeDocument } from "../../../document/types.ts";
import type { DrawingProblemCode, DrawingService, DrawingState } from "../../../drawing/service.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { ConfirmOptions } from "../../../ui/Confirm.tsx";
import { drawingRowId } from "../tree-model.ts";
import { patchUrl, readUrlState } from "../url-state.ts";
import type { StatusMessage } from "../use-status-line.ts";
import type { DrawingsNodeProps } from "./drawings-node-props.ts";
import { afterSheetSketch, finishSheetSketch } from "./sketch/finish-first.ts";
import { drawingFailure, type DrawingFailure } from "./drawing-words.ts";
import { focusLater } from "../../../ui/focus-later.ts";

/** The menus under the tools of the tab. */
export type DrawingMenu = "paper" | "scale" | "way" | "views";

export interface DrawingWorkspaceOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The drawing workspace is shown. */
  on: boolean;
  /** The workspace is one that changes no drawing (animation, render): renaming and deleting say so. */
  locked: string | null;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  show: (message: StatusMessage) => void;
  /** Opens the drawing workspace; false when it cannot be opened now (the window has said why). */
  enter: () => boolean;
}

export interface DrawingController {
  state: DrawingState;
  /** The drawing that is meant to be open; null when the document has none. It may be gone (undone). */
  shownId: string | null;
  drawing: Drawing | undefined;
  sheet: DrawingSheet | undefined;
  creating: boolean;
  /** Why the last click made no sheet. */
  failure: DrawingFailure | null;
  /** What has to be said about the set of sheets just made, until it is closed. */
  remarks: readonly string[];
  closeRemarks: () => void;
  showSheet: (sheet: string) => void;
  /** The drawing has a parts list on a sheet of its own. */
  hasList: boolean;
  /** Shows the parts list, and makes it first when there is none. */
  partsList: () => void;
  menu: DrawingMenu | null;
  /** The component the one click draws: the one that was active in the design workspace. */
  part: string;
  /** Opens the drawing of the part, or makes it. */
  openFor: (component: string) => void;
  create: (component: string) => void;
  open: (id: string) => void;
  toggleMenu: (menu: DrawingMenu) => void;
  closeMenu: () => void;
  /** `landscape` absent: the sheet lies as before. */
  setWay: (way: Drawing["way"]) => void;
  renew: () => void;
  confirmValues: () => void;
  cancel: () => void;
  retry: () => void;
  node: DrawingsNodeProps;
}

const CLOSED: DrawingState = { drawing: null, phase: "closed", scene: null, input: null, stale: new Set(), progress: null, problem: null };
const noSubscribe = () => () => {};
const closed = () => CLOSED;

/** Whether the drawing shows this part: the component itself, or the only body it has. */
export function drawsPart(doc: HalfCubeDocument, drawing: Drawing, component: string): boolean {
  const target = drawing.target;
  if (target.kind === "component") return target.component === component;
  const bodies = component === ROOT_COMPONENT ? doc.components.flatMap((c) => c.bodies) : (componentOf(doc, component)?.bodies ?? []);
  return bodies.length === 1 && bodies[0]!.id === target.body;
}

const focusRow = (id: string): void => {
  focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(drawingRowId(id))}"]`));
};

export function useDrawingWorkspace({ t, model, doc, on, locked, confirm, show, enter }: DrawingWorkspaceOptions): DrawingController {
  const service: DrawingService | undefined = model.drawings;
  const state = useSyncExternalStore(service?.subscribe ?? noSubscribe, service?.getState ?? closed);
  // The drawing that was asked for, and the document it was found in: in another document its id means something else.
  const [asked, setAsked] = useState<{ id: string | null; document: string | null }>(() => ({ id: readUrlState().drawing ?? null, document: null }));
  const found = asked.id === null ? undefined : drawingById(doc, asked.id);
  const elsewhere = asked.document !== null && asked.document !== doc.documentId;
  if (found && !elsewhere && asked.document === null) setAsked({ id: asked.id, document: doc.documentId });
  if (elsewhere) setAsked({ id: null, document: null });
  const wanted = elsewhere ? null : asked.id;
  const shownId = wanted ?? drawingsOf(doc)[0]?.id ?? null;
  const drawing = shownId === null ? undefined : drawingById(doc, shownId);
  const sheet = drawing?.sheets.find((s) => s.id === state.sheet) ?? drawing?.sheets[0];

  /** The commands about paper, scale and all dimensions are about the sheet that is shown. */
  const onSheet = sheet ? { sheet: sheet.id } : {};

  // A reload shows the same sheet again.
  const [restored] = useState(() => readUrlState().sheet);
  const [remarks, setRemarks] = useState<readonly string[]>([]);
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<DrawingFailure | null>(null);
  const [menu, setMenu] = useState<DrawingMenu | null>(null);
  const [part, setPart] = useState<string>(ROOT_COMPONENT);
  if (!on && (menu !== null || failure !== null)) {
    setMenu(null);
    setFailure(null);
  }

  // The service follows what is shown; it also lets go of its drawing when a document is loaded, so what is wanted is told again.
  useEffect(() => {
    if (!service) return;
    const next = on ? shownId : null;
    if (service.getState().drawing !== next) service.open(next, restored);
  }, [service, on, shownId, state.drawing, restored]);
  useEffect(() => patchUrl({ drawing: on ? shownId : null }), [on, shownId]);
  const sheetId = state.drawing === shownId ? sheet?.id : undefined;
  useEffect(() => {
    if (sheetId !== undefined || !on) patchUrl({ sheet: on ? sheetId! : null });
  }, [on, sheetId]);

  const { workspace } = model.commands;
  const choose = useCallback(
    (id: string | null) =>
      // The drawing that is shown already stays with its open sketch.
      (id !== null && workspace.sheetSketch?.place.drawing === id ? (then: () => void) => then() : (then: () => void) => afterSheetSketch(workspace, then))(() => {
        setFailure(null);
        setRemarks([]);
        setAsked({ id, document: id === null ? null : model.document.getSnapshot().documentId });
      }),
    [model, workspace, setRemarks],
  );

  const words = useCallback(
    (error: CommandError): string => {
      const text = commandErrorWords(t, error);
      if (text !== null) return text;
      console.warn(error.message);
      return t("main.drawingWorkspace.tree.failed");
    },
    [t],
  );
  const run = useCallback(
    async (id: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
      await finishSheetSketch(workspace);
      const answer: CommandResult = await model.commands.run(id, params, { source: "ui" });
      if (answer.ok) return (answer.result ?? {}) as Record<string, unknown>;
      show({ text: words(answer.error), tone: "warning" });
      return null;
    },
    [model, workspace, show, words],
  );

  const creatingRef = useRef(false);
  const create = useCallback(
    (component: string) => {
      if (creatingRef.current) return;
      creatingRef.current = true;
      setCreating(true);
      setFailure(null);
      setRemarks([]);
      setPart(component);
      void finishSheetSketch(workspace)
        // With more than one part it makes the whole set: the first sheet with numbers, the parts list and a sheet for every part.
        .then(() => model.commands.run("drawing.create", component === ROOT_COMPONENT ? { parts: true } : { component, parts: true }, { source: "ui" }))
        .then((answer: CommandResult) => {
          if (answer.ok) {
            const made = answer.result as { drawing: Drawing; tooManyParts?: boolean; numbersProblem?: string };
            choose(made.drawing.id);
            return setRemarks([
              ...(made.tooManyParts ? [t("main.drawingWorkspace.parts.tooMany")] : []),
              ...(made.numbersProblem === undefined ? [] : [t("main.drawingWorkspace.parts.noNumbers")]),
            ]);
          }
          // What the drawing service could not do has the words of its problem; a refusal has its own sentence.
          const problem = answer.error.details?.["problem"] as DrawingProblemCode | undefined;
          // Cancelled by the user: nothing was made and nothing is wrong.
          if (problem === "cancelled") return;
          const known = commandErrorWords(t, answer.error);
          const failed = known === null && problem !== undefined ? drawingFailure(t, { code: problem, cause: answer.error.message }) : null;
          // A refusal says why in its own words; anything else is a fault of the program.
          setFailure(failed ?? { ...drawingFailure(t, { code: "internal", cause: answer.error.message })!, headline: known ?? t("main.drawingWorkspace.empty.failedTitle") });
        })
        .finally(() => {
          creatingRef.current = false;
          setCreating(false);
        });
    },
    [model, workspace, t, choose, setPart, setRemarks],
  );

  /** Another sheet waits until the open sketch of this one is finished. */
  const showSheet = (id: string) => {
    if (workspace.sheetSketch?.place.sheet !== id) afterSheetSketch(workspace, () => service?.showSheet(id));
  };
  const listSheet = drawing?.sheets.find((s) => s.list === true);
  const partsList = () => {
    if (!service || !drawing) return;
    if (listSheet) return showSheet(listSheet.id);
    const id = drawing.id;
    void run("drawing.parts.make", { id }).then((result) => {
      if (!result) return;
      const made = drawingById(model.document.getSnapshot(), id)?.sheets.find((s) => s.list === true);
      if (made) service.showSheet(made.id);
      if (result["numbersProblem"] !== undefined) setRemarks([t("main.drawingWorkspace.parts.noNumbers")]);
    });
  };

  const openFor = useCallback(
    (component: string) => {
      const now = model.document.getSnapshot();
      setPart(component);
      const matches = drawingsOf(now).filter((d) => drawsPart(now, d, component));
      const match = matches.find((d) => d.id === wanted) ?? matches[0];
      if (match) return choose(match.id);
      create(component);
    },
    [model, wanted, choose, create, setPart],
  );

  const change = (id: string, params: Record<string, unknown>, after?: (result: Record<string, unknown>) => void) => {
    if (!drawing) return;
    void run(id, { id: drawing.id, ...params }).then((result) => {
      if (!result) return;
      if (result["renewed"] === false && result["changed"] === true) show({ text: t("main.drawingWorkspace.auto.kept"), tone: "warning" });
      after?.(result);
    });
  };

  // ---------------------------------------------------------------------------------------------- the node of the tree
  const [expanded, setExpanded] = useState(true);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<DrawingsNodeProps["menu"]>(null);
  const drawings = drawingsOf(doc);
  const openDrawing = (id: string) => {
    choose(id);
    if (!on) enter();
  };
  const node: DrawingsNodeProps = useMemo(
    () => ({
      drawings,
      expanded,
      folded,
      current: on ? shownId : null,
      sheet: sheet?.id,
      renaming: renaming !== null && drawingById(doc, renaming) ? renaming : null,
      menu: rowMenu !== null && drawingById(doc, rowMenu.id) ? rowMenu : null,
      locked,
      onToggle: () => setExpanded((open) => !open),
      onToggleDrawing: (id) =>
        setFolded((now) => {
          const next = new Set(now);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      onAdd: () => {
        setExpanded(true);
        const component = on ? part : model.document.activeComponent;
        if (on || enter()) create(component);
      },
      onOpen: openDrawing,
      onStartRename: (id) => {
        setRowMenu(null);
        if (locked !== null) return show({ text: locked, tone: "warning" });
        setRenaming(id);
      },
      onRename: (id, name, focus) => {
        setRenaming(null);
        void run("drawing.rename", { id, name }).then(() => {
          if (focus) focusRow(id);
        });
      },
      onCancelRename: (id, focus) => {
        setRenaming(null);
        if (focus) focusRow(id);
      },
      onAskDelete: (id) => {
        setRowMenu(null);
        if (locked !== null) return show({ text: locked, tone: "warning" });
        const gone = drawingById(doc, id);
        if (!gone) return;
        void confirm({
          title: t("main.drawingWorkspace.tree.deleteTitle", { name: gone.name }),
          message: t("main.drawingWorkspace.tree.deleteText"),
          confirmLabel: t("main.drawingWorkspace.tree.deleteConfirm"),
          tone: "destructive",
        }).then((yes) => {
          if (!yes) return focusRow(id);
          void run("drawing.delete", { id }).then((result) => {
            if (!result) return;
            if (id === shownId) choose(drawingsOf(model.document.getSnapshot())[0]?.id ?? null);
            show({ text: t("main.drawingWorkspace.tree.deleted", { name: gone.name }), tone: "info" });
          });
        });
      },
      onToggleView: (drawingId, viewId) => {
        if (locked !== null) return show({ text: locked, tone: "warning" });
        const view = drawingById(doc, drawingId)?.sheets.flatMap((s) => s.views).find((v) => v.id === viewId);
        if (view) void run("drawing.view.set", { id: drawingId, view: viewId, off: !view.off });
      },
      onRemoveView: (drawingId, viewId) => {
        if (locked !== null) return show({ text: locked, tone: "warning" });
        setRowMenu(null);
        const view = drawingById(doc, drawingId)?.sheets.flatMap((s) => s.views).find((v) => v.id === viewId);
        if (!view) return;
        void run("drawing.view.remove", { id: drawingId, view: viewId }).then((result) => {
          if (result) show({ text: t("main.drawingWorkspace.tree.deleted", { name: t(`main.drawing.sheet.views.${view.kind}`) }), tone: "info" });
        });
      },
      onOpenMenu: (id, x, y, view) => setRowMenu({ id, view, x, y }),
      onCloseMenu: () => setRowMenu(null),
    }),
    // openDrawing and enter are made anew with the window; the node is read while it is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drawings, doc, expanded, folded, on, shownId, sheet?.id, renaming, rowMenu, locked, part, enter, create, run, confirm, show, t, choose, model],
  );

  return {
    state,
    shownId,
    drawing,
    sheet,
    creating,
    failure,
    remarks,
    closeRemarks: () => setRemarks([]),
    showSheet,
    hasList: listSheet !== undefined,
    partsList,
    menu,
    part,
    openFor,
    create,
    open: openDrawing,
    toggleMenu: (next) => setMenu((now) => (now === next ? null : next)),
    closeMenu: () => setMenu(null),
    setWay: (way) => change("drawing.setWay", { way }),
    renew: () => change("drawing.dimension.renew", { ...onSheet }, (result) => show({ text: t(result["changed"] === true ? "main.drawingWorkspace.auto.renewed" : "main.drawingWorkspace.auto.same"), tone: "info" })),
    confirmValues: () => change("drawing.dimension.confirm", { ...onSheet }),
    cancel: () => service?.cancel(),
    retry: () => service?.retry(),
    node,
  };
}
