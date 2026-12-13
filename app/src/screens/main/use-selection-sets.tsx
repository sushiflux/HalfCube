// The selection sets in the main window (roadmap 3.7, Konzept 4.5 and E152): the folder "Auswahlsätze" of the browser tree as the window runs it (what is open on a
// set, the context menu), the actions it calls (they run the commands selectionSet.create, .rename, .replace, .delete, .select and body.setVisible, tell the status
// bar what happened, ask before replacing and deleting in our own dialog and report a failure in our own dialog), and the view state the commands
// view.isolate, view.endIsolation and selectionSet.select reach through the workspace. The decisions about the things themselves are in selection-set-model.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandError } from "../../commands/index.ts";
import { nextSelectionSetName, selectionSetsOf } from "../../document/selection-sets.ts";
import type { HalfCubeDocument, SelectionSet } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import type { EntityRef } from "../../viewport/types.ts";
import type { IsolationApi } from "./use-isolation.ts";
import type { Failure } from "./report.tsx";
import { membersOfSelection, resolveSet, setOfSelection, wholeBodiesOf, type RowTarget, type ViewNamedBody } from "./selection-set-model.ts";
import type { SelectionSetsNodeProps, SetInfo, SetMenuState, SetOpen } from "./selection-sets-node-props.ts";
import { selectionSetRowId } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";
import type { ActionOutcome } from "./use-view-actions.ts";

export interface SelectionSetsOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The bodies of the shown model with their persistent names (faces, edges, corners). */
  bodies: readonly ViewNamedBody[];
  /** What is selected in the 3D view, and the way to select something there. */
  selection: readonly EntityRef[];
  select: (refs: readonly EntityRef[]) => void;
  /** True while nothing else owns the view's mouse (no open sketch, no command that picks): selecting a set is refused otherwise. */
  selectEnabled: boolean;
  /** The row selected in the browser tree: a body, component or sketch row stands in for an empty selection of the view. */
  selectedRow: RowTarget | undefined;
  isolation: IsolationApi;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface SelectionSetsApi {
  node: SelectionSetsNodeProps;
  /** The name that the row of the next new set shows while its field is open (for the tree rows). */
  creating: boolean;
}

/** Gives the focus back to the row of a set in the browser tree once the control that had it (a name field, a menu, a question) is gone. */
function focusSetRow(id: string): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(selectionSetRowId(id))}"]`)?.focus());
}

export function useSelectionSets({ model, doc, bodies, selection, select, selectEnabled, selectedRow, isolation, show, report }: SelectionSetsOptions): SelectionSetsApi {
  const { t } = useI18n();
  const confirm = useConfirm();
  const commands = model.commands;
  const sets = selectionSetsOf(doc);
  const [expanded, setExpanded] = useState(true);
  const [open, setOpen] = useState<SetOpen | null>(null);
  const [menu, setMenu] = useState<SetMenuState | null>(null);
  // The things the new set will hold, taken when the plus was pressed (the selection may change while the name is typed).
  const pending = useRef<ReturnType<typeof membersOfSelection> | null>(null);

  // The newest values for the callbacks that other parts hold on to (the workspace service, the commands).
  const latest = useRef({ doc, bodies, selection, select, selectEnabled, isolation });
  useEffect(() => {
    latest.current = { doc, bodies, selection, select, selectEnabled, isolation };
  });

  const objects = useCallback((count: number): string => t(count === 1 ? "main.sets.objectOne" : "main.sets.objectMany", { count }), [t]);
  const info = useCallback((text: string) => show({ text, tone: "info" }), [show]);
  const warn = useCallback((text: string) => show({ text, tone: "warning" }), [show]);
  const nameOf = useCallback((id: string): string => selectionSetsOf(model.document.getSnapshot()).find((s) => s.id === id)?.name ?? id, [model]);

  // ---- what each set says about itself ------------------------------------------------------------------------------------

  const infoMap = useMemo(() => {
    const out = new Map<string, SetInfo>();
    const marked = setOfSelection(doc, bodies, selection);
    for (const s of sets) out.set(s.id, { missing: resolveSet(s, doc, bodies).missing.length, selected: s.id === marked });
    return out;
  }, [sets, doc, bodies, selection]);

  const current = membersOfSelection(selection, bodies, selectedRow);
  const addReason = current.members.length > 0 ? null : t("main.sets.addNone");
  const replaceReason = current.members.length > 0 ? null : t("main.sets.replaceNone");

  // ---- the failure common to every action -----------------------------------------------------------------------------------

  /** busy and a set that is gone say so in the status bar; a full list, a set that cannot be made and anything unexpected open the failure dialog. */
  const failed = useCallback(
    (error: CommandError, failure: { title: string; code: string; text: string }): ActionOutcome => {
      if (error.code === "busy") {
        warn(t("main.sets.busy"));
        return "busy";
      }
      if (error.code === "not_found") {
        warn(t("main.sets.gone"));
        return "failed";
      }
      if (error.code === "refused" && error.details?.reason === "empty_set") {
        warn(t("main.sets.addNone"));
        return "failed";
      }
      if (error.code === "refused" && error.details?.reason === "too_many") {
        void report({ title: t("main.errors.setFullTitle", { limit: Number(error.details.limit) }), code: "HC-MAIN-041", text: t("main.errors.setFullText", { limit: Number(error.details.limit) }), error: new Error(error.message) });
        return "failed";
      }
      void report({ title: failure.title, code: failure.code, text: failure.text, error: new Error(error.message) });
      return "failed";
    },
    [report, t, warn],
  );

  // ---- selecting a set ----------------------------------------------------------------------------------------------------

  /** Selects what the set names; says in the status bar when some of its things are gone. Used by a click and by the command. */
  const selectNow = useCallback(
    (set: SelectionSet): { selected: number; missing: number } => {
      const { doc: d, bodies: b } = latest.current;
      const { refs, missing } = resolveSet(set, d, b);
      latest.current.select(refs);
      if (missing.length > 0) warn(t("main.sets.selectedMissing", { name: set.name, have: set.members.length - missing.length, total: set.members.length, missing: missing.length }));
      else info(t("main.sets.selected", { name: set.name, objects: objects(set.members.length) }));
      return { selected: refs.length, missing: missing.length };
    },
    [info, warn, t, objects],
  );

  // What the commands selectionSet.select, view.isolate and view.endIsolation reach (the window's view state), provided while the window lives.
  const workspace = commands.workspace;
  const isolateRef = useRef(isolation);
  useEffect(() => {
    isolateRef.current = isolation;
  });
  useEffect(() => {
    workspace.provideViewState({
      isolation: () => {
        const now = isolateRef.current.isolation;
        return now ? { target: now.target, label: now.label } : null;
      },
      isolate: (target) => {
        const result = isolateRef.current.isolate(target);
        return result.ok ? result : { ok: false, reason: "not_found" };
      },
      endIsolation: () => isolateRef.current.end(),
      selectSet: (id) => {
        const set = selectionSetsOf(model.document.getSnapshot()).find((s) => s.id === id);
        if (!set) return { ok: false, reason: "not_found" };
        return { ok: true, ...selectNow(set) };
      },
    });
    return () => workspace.provideViewState(null);
  }, [workspace, model, selectNow]);

  // ---- the actions of the tree --------------------------------------------------------------------------------------------

  const closeOpen = useCallback((focusRow: boolean) => {
    const was = open;
    setOpen(null);
    pending.current = null;
    if (focusRow && was?.kind === "rename") focusSetRow(was.id);
  }, [open]);

  const node = useMemo<SelectionSetsNodeProps>(
    () => ({
      sets,
      info: infoMap,
      expanded,
      onToggle: () => {
        setMenu(null);
        setOpen(null);
        pending.current = null;
        setExpanded((on) => !on);
      },
      addReason,
      replaceReason,
      open,
      menu,
      onAdd: () => {
        const taken = membersOfSelection(latest.current.selection, latest.current.bodies, selectedRow);
        if (taken.members.length === 0) {
          warn(t("main.sets.addNone"));
          return;
        }
        pending.current = taken;
        setExpanded(true);
        setMenu(null);
        setOpen({ kind: "new", name: nextSelectionSetName(selectionSetsOf(model.document.getSnapshot()), t("main.sets.baseName")) });
      },
      onSelect: (id) => {
        const set = selectionSetsOf(model.document.getSnapshot()).find((s) => s.id === id);
        if (!set) {
          warn(t("main.sets.gone"));
          return;
        }
        if (!latest.current.selectEnabled) {
          warn(t("main.sets.selectBusy"));
          return;
        }
        setMenu(null);
        const answer = commands.run("selectionSet.select", { id });
        void answer.then((a) => {
          if (!a.ok && a.error.code !== "busy") failed(a.error, { title: t("main.errors.setSelectTitle", { name: set.name }), code: "HC-MAIN-046", text: t("main.errors.setEditText") });
          else if (!a.ok) warn(t("main.sets.busy"));
        });
      },
      onStartRename: (id) => {
        setMenu(null);
        setOpen({ kind: "rename", id });
      },
      onCommitNew: async (name, focusRow) => {
        const taken = pending.current ?? membersOfSelection(latest.current.selection, latest.current.bodies, selectedRow);
        const answer = await commands.run("selectionSet.create", { name, members: taken.members.map(toParam) });
        if (answer.ok) {
          const set = (answer.result as { set: SelectionSet }).set;
          pending.current = null;
          setOpen(null);
          info(taken.skipped > 0 ? t("main.sets.createdSkipped", { name: set.name, objects: objects(set.members.length), skipped: taken.skipped }) : t("main.sets.created", { name: set.name, objects: objects(set.members.length) }));
          if (focusRow) focusSetRow(set.id);
          return "done";
        }
        const outcome = failed(answer.error, { title: t("main.errors.setCreateTitle"), code: "HC-MAIN-042", text: t("main.errors.setCreateText") });
        if (outcome !== "busy") {
          pending.current = null;
          setOpen(null);
        }
        return outcome;
      },
      onRename: async (id, name, focusRow) => {
        const before = nameOf(id);
        const answer = await commands.run("selectionSet.rename", { id, name });
        if (answer.ok) {
          const { set, changed } = answer.result as { set: SelectionSet; changed: boolean };
          if (changed) info(t("main.sets.renamed", { name: set.name }));
          setOpen(null);
          if (focusRow) focusSetRow(id);
          return "done";
        }
        const outcome = failed(answer.error, { title: t("main.errors.setRenameTitle", { name: before }), code: "HC-MAIN-043", text: t("main.errors.setEditText") });
        if (outcome !== "busy") setOpen(null);
        return outcome;
      },
      onCloseOpen: closeOpen,
      onAskReplace: (id) => {
        const set = selectionSetsOf(model.document.getSnapshot()).find((s) => s.id === id);
        if (!set) return;
        setMenu(null);
        const taken = membersOfSelection(latest.current.selection, latest.current.bodies, selectedRow);
        if (taken.members.length === 0) {
          warn(t("main.sets.replaceNone"));
          return;
        }
        void (async () => {
          const confirmed = await confirm({
            title: t("main.sets.replaceTitle", { name: set.name }),
            message: (
              <div className="flex flex-col gap-2">
                <p>{t("main.sets.replaceText", { old: objects(set.members.length), now: objects(taken.members.length) })}</p>
                <p className="text-muted">{t("main.sets.replaceUndo")}</p>
              </div>
            ),
            confirmLabel: t("main.sets.replaceConfirm"),
            tone: "primary",
          });
          if (!confirmed) {
            focusSetRow(id);
            return;
          }
          const answer = await commands.run("selectionSet.replace", { id, members: taken.members.map(toParam) });
          if (answer.ok) info(t("main.sets.replaced", { name: set.name, objects: objects(taken.members.length) }));
          else failed(answer.error, { title: t("main.errors.setReplaceTitle", { name: set.name }), code: "HC-MAIN-044", text: t("main.errors.setEditText") });
          focusSetRow(id);
        })();
      },
      onAskDelete: (id) => {
        const set = selectionSetsOf(model.document.getSnapshot()).find((s) => s.id === id);
        if (!set) return;
        setMenu(null);
        void (async () => {
          const confirmed = await confirm({
            title: t("main.sets.deleteTitle", { name: set.name }),
            message: (
              <div className="flex flex-col gap-2">
                <p>{t("main.sets.deleteText", { objects: objects(set.members.length) })}</p>
                <p className="text-muted">{t("main.sets.deleteUndo")}</p>
              </div>
            ),
            confirmLabel: t("main.sets.deleteConfirm"),
            tone: "destructive",
          });
          if (!confirmed) {
            focusSetRow(id);
            return;
          }
          const answer = await commands.run("selectionSet.delete", { id });
          if (answer.ok) info(t("main.sets.deleted", { name: set.name }));
          else failed(answer.error, { title: t("main.errors.setDeleteTitle", { name: set.name }), code: "HC-MAIN-047", text: t("main.errors.setEditText") });
        })();
      },
      onIsolate: (id) => {
        setMenu(null);
        const name = nameOf(id);
        void commands.run("view.isolate", { kind: "set", id }).then((a) => {
          if (a.ok) return;
          if (a.error.code === "not_found") warn(t("main.isolate.notFoundSet", { name }));
          else failed(a.error, { title: t("main.errors.isolateTitle", { name }), code: "HC-MAIN-045", text: t("main.errors.isolateText") });
        });
      },
      canHide: (id) => {
        const set = selectionSetsOf(doc).find((s) => s.id === id);
        if (!set) return false;
        const whole = wholeBodiesOf(set, doc);
        return whole.bodies.length + whole.components.length > 0;
      },
      onHide: (id) => {
        setMenu(null);
        const set = selectionSetsOf(model.document.getSnapshot()).find((s) => s.id === id);
        if (!set) return;
        const whole = wholeBodiesOf(set, model.document.getSnapshot());
        void commands.run("body.setVisible", { visible: false, bodies: whole.bodies, components: whole.components }).then((a) => {
          if (a.ok) info(t("main.sets.hidden", { name: set.name }));
          else failed(a.error, { title: t("main.errors.setHideTitle", { name: set.name }), code: "HC-MAIN-048", text: t("main.errors.setEditText") });
        });
        focusSetRow(id);
      },
      onOpenMenu: (id, x, y) => {
        setOpen(null);
        setMenu({ id, x, y });
      },
      onCloseMenu: () => setMenu(null),
    }),
    [sets, infoMap, expanded, addReason, replaceReason, open, menu, doc, model, commands, selectedRow, closeOpen, confirm, failed, info, warn, nameOf, objects, t],
  );

  return { node, creating: open?.kind === "new" };
}

/** A stored member as the parameter of the commands (the flat shape of builtin-selection-set.ts). */
function toParam(member: SelectionSet["members"][number]): { kind: string; body?: string; component?: string; sketch?: string; name?: string } {
  switch (member.kind) {
    case "body":
      return { kind: "body", body: member.body };
    case "component":
      return { kind: "component", component: member.component };
    case "sketch":
      return { kind: "sketch", sketch: member.sketch };
    case "face":
      return { kind: "face", body: member.body, name: member.face };
    case "edge":
      return { kind: "edge", body: member.body, name: member.edge };
    case "vertex":
      return { kind: "vertex", body: member.body, name: member.vertex };
  }
}
