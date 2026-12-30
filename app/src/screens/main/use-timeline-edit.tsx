// Editing the timeline in the main window, in one place: the menu of a step (timeline and browser tree), the extra entries of the menu of a
// body row, the name typed in a row, the question before a delete, switching steps off and the rollback marker. Every action is the command
// of the same name (timeline.delete, timeline.setSuppressed, timeline.rollTo, timeline.rename, body.rename), so one action is one undo step;
// a busy model shows a line in the status bar, any other failure opens the failure dialog with its own code. The entry "Neu wählen" of a step
// whose face or area is lost opens the step in its dialog with the choice already started (the step kind's own command does that).
// Playing the marker (use-timeline-play.ts) and arranging steps, moving and grouping (use-timeline-arrange.tsx), are hooks of their own; this one joins
// their props to the timeline's and puts the entry "Gruppieren" into the menu of a step.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { bindingRefusalText } from "../../model/expression-texts.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { askRemoveSeveral } from "../../steps/remove/ask-several.tsx";
import { planBodyDelete } from "../../steps/remove/delete.ts";
import { bodyNameError, markerOf, MAX_NAME_LENGTH, planDelete, stepNameError, type NameError } from "../../model/timeline-edit.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import type { Failure } from "./report.tsx";
import { menuBlock } from "./sketch-plane-pick.ts";
import { SketchPlaneMenu } from "./SketchPlaneMenu.tsx";
import { EditEntries, reasonText, StepMenu } from "./StepEdit.tsx";
import { GroupEntry } from "./TimelineGroups.tsx";
import { useTimelineArrange } from "./use-timeline-arrange.tsx";
import { useTimelinePlay } from "./use-timeline-play.ts";
import type { TimelineEditProps, TreeEditProps } from "./step-edit-props.ts";
import { deleteSummary, dependentsText, editBlockReason, editEntries, linkedBlockOf, markerPosition, renameBlockReason, stepLook, type EditAction, type EditReason, type EditTarget, type RepairInfo, type StepLook } from "./timeline-edit-model.ts";
import { lockedPart } from "../../document/link-lock.ts";
import { linkedText } from "../../model/linked-text.ts";
import { hiddenBehindMarker, shownMarker, type StepFilter } from "./timeline-filter.ts";
import { baseOfRowId, bodyState, focusTreeRow, isStepRow, type TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";
import { HostWindowProvider, isHtmlElement } from "../../ui/host-window.tsx";
import { linkedOfError } from "./linked-part-model.ts";
import { markerSteps } from "./timeline-parts.ts";
import { focusLater } from "../../ui/focus-later.ts";

export interface TimelineEditOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The steps the timeline shows (those of the active component, timeline-filter.ts). */
  filter: StepFilter;
  /** The step states of the last rebuild (which steps are switched off or behind the marker). */
  steps: readonly StepStatus[];
  sketchOpen: boolean;
  /** A command with its own dialog is running (the extrusion). */
  commandRunning: boolean;
  /** The setting "Show groups in the timeline" (use-timeline-arrange.tsx). */
  groupsShown: boolean;
  /** Switches that setting on (making a group while the groups are hidden). */
  showGroups: () => void;
  /** Starts choosing another plane for a sketch (the entry "Skizzenebene neu wählen" of the sketch menu). */
  beginRepick: (sketchId: string) => void;
  /** Whether the kind of step can start choosing its lost input again; the entry "Neu wählen" is offered for no other kind. */
  canRepick: (type: string) => boolean;
  /** Opens the step in the dialog of its kind with the choice of its lost input started. */
  repick: (featureId: string, type: string) => void;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
  /** Opens the full, copyable message of the failed step (the entry "Fehler anzeigen"). */
  showStepError: (featureId: string) => void;
  /** Makes a component of a group of steps (the menu of a group). */
  fromGroup?: ((groupId: string) => void) | undefined;
}

export interface TimelineEdit {
  timeline: TimelineEditProps;
  tree: TreeEditProps;
  /** The menu of a sketch row in the browser tree; the menu of the timeline's steps is timeline.onMenu. */
  openTreeMenu: (featureId: string, at: { x: number; y: number; host?: Window | undefined }) => void;
  /** The sketches and construction steps the view draws for the place of the marker while it is played or stepped, besides those with an open eye (display only). */
  playShown: ReadonlySet<string>;
  /** The menu that is open (it draws into the page's body), or null. */
  menu: ReactNode;
  /** The editing entries of the menu of a body row; done ends the transparency menu first. What repairs a failed step stands at the top, then `between`. */
  bodyEntries: (rowId: string, done: () => void, between?: ReactNode) => ReactNode;
  /** Why a step cannot be opened for editing (part of a file, switched off, behind the marker): the words, or null when it can. */
  openBlock: (featureId: string) => string | null;
}

type Where = "tree" | "timeline";
interface Renaming {
  kind: "step" | "body";
  id: string;
  where: Where;
}
interface MenuState {
  stepId: string;
  /** Coordinates of `host` (the browser's own window) or of the main window. */
  at: { x: number; y: number; host?: Window | undefined };
  where: Where;
  from: HTMLElement | null;
}

/** Two frames: the timeline is drawn again before the step stands at its place. */
const focusStep = (selector: string): void => focusLater(() => document.querySelector<HTMLElement>(selector), 2);

/** The row of a step in the browser tree: a sketch, or a construction step or 3D curve. */
const stepRowId = (doc: HalfCubeDocument, id: string): string => `${doc.timeline.find((f) => f.id === id)?.type === "sketch" ? "sketch" : "datum"}:${id}`;

export function useTimelineEdit({ model, doc, filter, steps, sketchOpen, commandRunning, groupsShown, showGroups, beginRepick, canRepick, repick, show, report, showStepError, fromGroup }: TimelineEditOptions): TimelineEdit {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [menuState, setMenuState] = useState<MenuState | null>(null);
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const latest = useRef({ doc, filter, steps, canRepick, repick, sketchOpen, commandRunning });
  useEffect(() => {
    latest.current = { doc, filter, steps, canRepick, repick, sketchOpen, commandRunning };
  });

  const stepName = useCallback((id: string) => latest.current.doc.timeline.find((f) => f.id === id)?.name ?? id, []);
  const bodyName = useCallback((id: string) => latest.current.doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id, []);

  /** Runs a command for an action of the window; a busy model says so in the status line, any other failure opens the failure dialog. */
  const run = useCallback(
    async (id: string, params: Record<string, unknown>, failure: { title: string; code: string; text: string }): Promise<Record<string, unknown> | null> => {
      const answer = await model.commands.run(id, params, { source: "ui" });
      if (answer.ok) return answer.result as Record<string, unknown>;
      const linked = linkedOfError(answer.error);
      if (linked !== null) show({ text: linkedText(t, linked), tone: "warning" });
      else if (answer.error.code === "busy") show({ text: t("steps.timeline.busy"), tone: "warning" });
      else void report({ ...failure, error: new Error(answer.error.message) });
      return null;
    },
    [model, show, t, report],
  );

  /**
   * The actions that change what is built wait while a sketch is open or a step runs: the menu says so with its off entries, and a key or the
   * marker says it here, before anything is asked or tried, in the status line (the calm way a refused key reports, like the extrude key). True
   * when it refuses.
   */
  const refuse = useCallback(
    (reason: EditReason | null): boolean => {
      if (reason === null) return false;
      show({ text: reasonText(t, reason), tone: "warning" });
      return true;
    },
    [show, t],
  );
  const refuseWhileBlocked = useCallback(
    (): boolean => refuse(editBlockReason({ sketchOpen: latest.current.sketchOpen, commandRunning: latest.current.commandRunning })),
    [refuse],
  );
  /** The same for renaming (F2): only a running step waits it, an open sketch does not, exactly like the menu entry. */
  const refuseRenameWhileBlocked = useCallback(
    (): boolean => refuse(renameBlockReason({ sketchOpen: latest.current.sketchOpen, commandRunning: latest.current.commandRunning })),
    [refuse],
  );

  /** A key (F2, Delete) on a step or body of a part that comes from a file: the status line says why nothing happens. True when it refuses. */
  const refuseLinked = useCallback(
    (target: EditTarget, action: "rename" | "delete"): boolean => {
      const linked = linkedBlockOf(latest.current.doc, target, action);
      if (linked !== null) show({ text: linkedText(t, linked), tone: "warning" });
      return linked !== null;
    },
    [show, t],
  );

  // ---- names ----------------------------------------------------------------------------------------------------------------------

  const issueText = useCallback(
    (error: NameError | null, draft: string): string | null => {
      switch (error) {
        case null:
          return null;
        case "empty":
          return t("rules.required");
        case "tooLong":
          return t("rules.tooLong", { current: draft.trim().length, max: MAX_NAME_LENGTH });
        case "control":
          return t("steps.timeline.renameControl");
        case "duplicate":
          return t("steps.timeline.renameDuplicate");
      }
    },
    [t],
  );
  const nameIssue = useCallback(
    (kind: "step" | "body", id: string, draft: string): string | null =>
      issueText(kind === "step" ? stepNameError(latest.current.doc, draft, id) : bodyNameError(latest.current.doc, draft, id), draft),
    [issueText],
  );

  const endRename = useCallback(
    (focusBack: boolean) => {
      const was = renaming;
      setRenaming(null);
      if (!focusBack || !was) return;
      if (was.where === "tree") focusTreeRow(was.kind === "body" ? `body:${was.id}` : stepRowId(latest.current.doc, was.id));
      else focusStep(`[data-testid="timeline-step-${CSS.escape(was.id)}"]`);
    },
    [renaming],
  );

  const rename = useCallback(
    async (kind: "step" | "body", id: string, draft: string, focusBack: boolean): Promise<boolean> => {
      const before = kind === "step" ? stepName(id) : bodyName(id);
      const result = await run(kind === "step" ? "timeline.rename" : "body.rename", kind === "step" ? { step: id, name: draft } : { body: id, name: draft }, {
        title: t("steps.timeline.renameFailedTitle", { name: before }),
        code: "HC-MAIN-030",
        text: t("steps.timeline.renameFailedText"),
      });
      if (!result) return false;
      if (result["changed"] === true) show({ text: t("steps.timeline.renameDone", { name: String(result["name"]) }), tone: "info" });
      endRename(focusBack);
      return true;
    },
    [run, stepName, bodyName, t, show, endRename],
  );

  /** Opens the name field of a step or a body. While a step runs it refuses up front in the status line (F2 included), where the menu entry is off. */
  const startRename = useCallback(
    (next: Renaming) => {
      const target: EditTarget | null =
        next.kind === "step" ? { kind: "step", stepId: next.id } : (() => {
          const body = latest.current.doc.components.flatMap((c) => c.bodies).find((b) => b.id === next.id);
          return body ? { kind: "body", bodyId: body.id, stepId: body.createdBy } : null;
        })();
      if (target !== null && refuseLinked(target, "rename")) return;
      if (refuseRenameWhileBlocked()) return;
      setRenaming(next);
    },
    [refuseRenameWhileBlocked, refuseLinked],
  );

  // ---- switching off, the marker, deleting ----------------------------------------------------------------------------------------

  const suppress = useCallback(
    async (stepId: string, on: boolean) => {
      const name = stepName(stepId);
      const result = await run(
        "timeline.setSuppressed",
        { steps: [stepId], suppressed: on },
        { title: t(on ? "steps.timeline.suppressFailedTitle" : "steps.timeline.suppressFailedOffTitle", { name }), code: "HC-MAIN-028", text: t("steps.timeline.suppressFailedText") },
      );
      if (!result) return;
      const more = (result["alsoSuppressed"] as string[] | undefined)?.length ?? 0;
      show({ text: on ? dependentsText(t, "suppressOn", name, more) : t("steps.timeline.suppressOff", { name }), tone: "info" });
    },
    [run, stepName, t, show],
  );

  const moveMarker = useCallback(
    async (before: string | null) => {
      if (refuseWhileBlocked()) return;
      const result = await run("timeline.rollTo", before === null ? {} : { before }, { title: t("steps.timeline.rollFailedTitle"), code: "HC-MAIN-029", text: t("steps.timeline.rollFailedText") });
      if (!result || result["changed"] !== true) return;
      const now = model.document.getSnapshot();
      const { ids, visible } = latest.current.filter;
      const built = markerPosition(ids, shownMarker(now.timeline.map((f) => f.id), visible, before));
      // The marker is one for the whole document: the steps of other components behind it are not built either, and the row does not show them.
      const others = hiddenBehindMarker(now, visible);
      const also = others === 0 ? "" : ` · ${t(others === 1 ? "steps.component.rolledOthersOne" : "steps.component.rolledOthers", { count: others })}`;
      show({ text: before === null ? t("steps.timeline.markerRolledEnd") : `${t("steps.timeline.markerRolledBack", { built, total: ids.length })}${also}`, tone: "info" });
    },
    [run, model, t, show, refuseWhileBlocked],
  );

  const askDelete = useCallback(
    async (target: EditTarget) => {
      // Before the question: a delete that cannot run now is not asked about.
      if (refuseLinked(target, "delete") || refuseWhileBlocked()) return;
      const now = latest.current.doc;
      const shown = target.kind === "body" ? bodyName(target.bodyId) : stepName(target.stepId);
      // A body row deletes one body. When the step that made it made other bodies too (a split, a pattern), the delete of the step would take them
      // with it: the question offers "Entfernen" instead, which takes only this body out of the result (the rule of the tool "Löschen").
      if (target.kind === "body") {
        const bodyPlan = planBodyDelete(now, [target.bodyId]);
        if (bodyPlan.kind === "several") {
          const removed = await askRemoveSeveral({
            t,
            confirm,
            doc: now,
            plan: bodyPlan,
            remove: async () => (await run("remove.create", { bodies: bodyPlan.bodies }, { title: t("steps.remove.removeFailedTitle"), code: "HC-REMOVE-REMOVE", text: t("steps.remove.removeFailedText") })) !== null,
          });
          if (removed) show({ text: t("steps.remove.removedDone", { names: removed.join(", ") }), tone: "info" });
          return;
        }
      }
      const plan = planDelete(now, [target.stepId]);
      if (!plan.ok) {
        if (plan.refusal.reason === "formula_in_use") {
          void report({ title: t("steps.timeline.deleteRefusedTitle", { name: shown }), code: "HC-MAIN-027", text: bindingRefusalText(t, plan.refusal.refusal) });
        }
        return;
      }
      const summary = deleteSummary(now, plan.impact);
      const count = summary.dependents.length;
      const first = target.kind === "body" ? shown : (summary.requested[0] ?? shown);
      const title = dependentsText(t, target.kind === "body" ? "deleteTitleBody" : "deleteTitle", first, count);
      const names = (list: string[], testId: string, label: string): ReactNode =>
        list.length === 0 ? null : (
          <div className="flex flex-col gap-1">
            <p>{label}</p>
            <ul data-testid={testId} className="list-disc pl-5 font-medium">
              {list.map((name, i) => (
                <li key={`${name}-${i}`}>{name}</li>
              ))}
            </ul>
          </div>
        );
      const confirmed = await confirm({
        title,
        message: (
          <div className="flex flex-col gap-2.5" data-testid="delete-steps-dialog">
            <p>{target.kind === "body" ? t("steps.timeline.deleteLeadBody", { name: summary.requested[0] ?? "" }) : t("steps.timeline.deleteLeadStep", { name: first })}</p>
            {names(summary.dependents, "delete-dependents", t("steps.timeline.deleteDependents"))}
            {names(summary.removedBodies, "delete-bodies-gone", t("steps.timeline.deleteBodiesGone"))}
            {names(summary.changedBodies, "delete-bodies-changed", t("steps.timeline.deleteBodiesChanged"))}
            {summary.analyses.length > 0 ? <p>{t("steps.timeline.deleteAnalyses", { list: summary.analyses.join(", ") })}</p> : null}
            <p className="text-muted">{t("steps.timeline.deleteUndo")}</p>
          </div>
        ),
        confirmLabel: t("steps.timeline.deleteConfirm"),
        tone: "destructive",
      });
      if (!confirmed) return;
      const result = await run("timeline.delete", { steps: [target.stepId] }, { title: t("steps.timeline.deleteFailedTitle", { name: shown }), code: "HC-MAIN-027", text: t("steps.timeline.deleteFailedText") });
      if (!result) return;
      show({ text: dependentsText(t, "deleteDone", shown, count), tone: "info" });
    },
    [confirm, run, report, show, t, stepName, bodyName, refuseWhileBlocked, refuseLinked],
  );

  // ---- the menus ------------------------------------------------------------------------------------------------------------------

  const targetOfStep = (stepId: string): EditTarget => ({ kind: "step", stepId });
  /** repairId: the step that "Neu wählen" opens (the step itself; for a body row the step that failed on the body). */
  const perform = useCallback(
    (action: EditAction, target: EditTarget, where: Where, repairId: string = target.stepId) => {
      switch (action) {
        case "showError":
          showStepError(repairId);
          break;
        case "repick": {
          const type = latest.current.doc.timeline.find((f) => f.id === repairId)?.type;
          if (type) latest.current.repick(repairId, type);
          break;
        }
        case "rename":
          startRename(target.kind === "body" ? { kind: "body", id: target.bodyId, where } : { kind: "step", id: target.stepId, where });
          break;
        case "suppress":
        case "unsuppress":
          void suppress(target.stepId, action === "suppress");
          break;
        case "rollBefore":
          void moveMarker(target.stepId);
          break;
        case "rollEnd":
          void moveMarker(null);
          break;
        case "delete":
          void askDelete(target);
          break;
      }
    },
    [showStepError, startRename, suppress, moveMarker, askDelete],
  );

  const open = useCallback((stepId: string, at: { x: number; y: number; host?: Window | undefined }, where: Where) => {
    const active = (at.host ?? window).document.activeElement;
    setMenuState({ stepId, at, where, from: isHtmlElement(active) ? active : null });
  }, []);

  const block = { sketchOpen, commandRunning };
  const blockReason = editBlockReason(block);
  const blockedText = blockReason === null ? null : reasonText(t, blockReason);
  const arrange = useTimelineArrange({ model, doc, filter, sketchOpen, commandRunning, groupsShown, showGroups, show, report, fromGroup });
  // Playing and the step buttons take a part from a file as one step: the marker cannot stand inside it.
  const playFilter = useMemo(() => markerSteps(doc, filter), [doc, filter]);
  const play = useTimelinePlay({ model, doc, filter: playFilter, steps, blocked: blockedText, t, show, moveTo: (before) => void moveMarker(before) });
  /** What the menu needs to offer "Neu wählen" for a step: its answer from the engine, and whether its kind can choose its input again. */
  const repairOf = (stepId: string): RepairInfo => {
    const type = doc.timeline.find((f) => f.id === stepId)?.type;
    return { status: steps.find((s) => s.featureId === stepId), repickable: type !== undefined && canRepick(type) };
  };
  let menu: ReactNode = null;
  const feature = menuState ? doc.timeline.find((f) => f.id === menuState.stepId) : undefined;
  if (menuState && feature) {
    const target = targetOfStep(feature.id);
    const entries = editEntries(doc, target, block, repairOf(feature.id));
    const close = (focusBack: boolean) => {
      setMenuState(null);
      if (focusBack && menuState.from?.isConnected) menuState.from.focus();
    };
    const onRun = (action: EditAction) => perform(action, target, menuState.where);
    // "Gruppieren" is in the menu of the timeline's steps only; it acts on the chosen steps when this one is one of them.
    const chosen = arrange.grouping.picked.includes(feature.id) ? arrange.grouping.picked : [feature.id];
    const groupEntry =
      menuState.where === "timeline" ? (
        <GroupEntry
          reason={arrange.grouping.why(chosen)}
          onSelect={() => {
            setMenuState(null);
            arrange.grouping.onGroup(chosen);
          }}
        />
      ) : null;
    if (feature.type === "sketch") {
      const why = menuBlock({ sketchOpen, extruding: commandRunning });
      const linkedSketch = lockedPart(doc, feature.id);
      menu = (
        <SketchPlaneMenu
          at={menuState.at}
          sketchName={feature.name}
          blockedReason={linkedSketch !== null ? linkedText(t, linkedSketch) : why ? t(why) : null}
          onChoose={() => beginRepick(feature.id)}
          onClose={close}
          extra={
            <>
              <EditEntries entries={entries} target={target} separatorFirst onRun={(action) => { close(false); onRun(action); }} />
              {groupEntry}
            </>
          }
        />
      );
    } else {
      menu = <StepMenu at={menuState.at} name={feature.name} entries={entries} target={target} onRun={onRun} onClose={close} extra={groupEntry} />;
    }
  }

  // A menu opened from the browser in its own window opens in that window.
  if (menu && menuState?.at.host) menu = <HostWindowProvider host={menuState.at.host}>{menu}</HostWindowProvider>;

  const bodyEntries = useCallback(
    (rowId: string, done: () => void, between?: ReactNode): ReactNode => {
      const body = latest.current.doc.components.flatMap((c) => c.bodies).find((b) => `body:${b.id}` === baseOfRowId(rowId));
      if (!body) return between ?? null;
      const target: EditTarget = { kind: "body", bodyId: body.id, stepId: body.createdBy };
      // The step to repair is the one that failed on this body (the one a double-click on a red row opens), not always the one that made it.
      const { doc: now, steps: states, canRepick: canPick } = latest.current;
      const failedId = bodyState(now, new Map(states.map((s) => [s.featureId, s.state])), body).failedStepId;
      const failedType = failedId === undefined ? undefined : now.timeline.find((f) => f.id === failedId)?.type;
      const repair: RepairInfo | undefined = failedId === undefined ? undefined : { status: states.find((s) => s.featureId === failedId), repickable: failedType !== undefined && canPick(failedType) };
      const entries = editEntries(now, target, { sketchOpen, commandRunning }, repair);
      // The transparency menu closes first (it takes its value and gives the focus back to the row); the action starts a moment later, so that
      // the focus it moves (a name field) is not taken away again by that.
      const onRun = (action: EditAction): void => {
        done();
        requestAnimationFrame(() => requestAnimationFrame(() => perform(action, target, "tree", failedId)));
      };
      const repairs = (action: EditAction): boolean => action === "showError" || action === "repick";
      return (
        <>
          <EditEntries entries={entries.filter((e) => repairs(e.action))} target={target} separatorFirst onRun={onRun} />
          {between}
          <EditEntries entries={entries.filter((e) => !repairs(e.action))} target={target} separatorFirst onRun={onRun} />
        </>
      );
    },
    [sketchOpen, commandRunning, perform],
  );

  // ---- what the timeline and the tree get ------------------------------------------------------------------------------------------

  const originName = useCallback((look: NonNullable<StepLook>): string => (look.kind === "suppressed" && look.origin ? stepName(look.origin) : ""), [stepName]);
  const lookText = useCallback(
    (look: NonNullable<StepLook>): string =>
      look.kind === "rolledBack" ? t("steps.timeline.stateRolledBack") : look.origin ? t("steps.timeline.stateSuppressedBy", { origin: originName(look) }) : t("steps.timeline.stateSuppressed"),
    [t, originName],
  );

  const timeline: TimelineEditProps = {
    play: play.props,
    move: arrange.move,
    grouping: arrange.grouping,
    markerBefore: shownMarker(doc.timeline.map((f) => f.id), filter.visible, markerOf(doc)),
    markerBlocked: blockedText,
    onMarkerBlocked: () => void refuseWhileBlocked(),
    // A marker moved by hand ends a run of the playback first (its moves are one undo step), then moves it.
    onMarker: (before) => {
      play.stop();
      void moveMarker(before);
    },
    onMenu: (featureId, at) => open(featureId, at, "timeline"),
    renamingId: renaming?.where === "timeline" && renaming.kind === "step" && doc.timeline.some((f) => f.id === renaming.id) ? renaming.id : null,
    nameIssue: (featureId, draft) => nameIssue("step", featureId, draft),
    onRename: (featureId, draft, focusBack) => rename("step", featureId, draft, focusBack),
    onStartRename: (featureId) => startRename({ kind: "step", id: featureId, where: "timeline" }),
    onCancelRename: endRename,
    onAskDelete: (featureId) => void askDelete(targetOfStep(featureId)),
    lookText,
  };

  const rowTarget = (row: TreeRow): { kind: "step" | "body"; id: string } | null =>
    row.kind === "body" && row.bodyId ? { kind: "body", id: row.bodyId } : (row.kind === "sketch" || isStepRow(row)) && row.featureId ? { kind: "step", id: row.featureId } : null;
  const tree: TreeEditProps = {
    renamingRowId:
      renaming?.where === "tree" ? (renaming.kind === "body" ? (doc.components.some((c) => c.bodies.some((b) => b.id === renaming.id)) ? `body:${renaming.id}` : null) : doc.timeline.some((f) => f.id === renaming.id) ? stepRowId(doc, renaming.id) : null) : null,
    nameIssue: (row, draft) => {
      const target = rowTarget(row);
      return target ? nameIssue(target.kind, target.id, draft) : null;
    },
    onRename: async (row, draft, focusBack) => {
      const target = rowTarget(row);
      return target ? rename(target.kind, target.id, draft, focusBack) : false;
    },
    onStartRename: (row) => {
      const target = rowTarget(row);
      if (target) startRename({ ...target, where: "tree" });
    },
    onCancelRename: endRename,
    onAskDelete: (row) => {
      if (row.kind === "body" && row.bodyId && row.featureId) void askDelete({ kind: "body", bodyId: row.bodyId, stepId: row.featureId });
      else if ((row.kind === "sketch" || isStepRow(row)) && row.featureId) void askDelete(targetOfStep(row.featureId));
    },
    lookText,
  };

  const openBlock = useCallback(
    (featureId: string): string | null => {
      const { doc: now, steps: states } = latest.current;
      const look = stepLook(now, states.find((s) => s.featureId === featureId));
      const name = stepName(featureId);
      const linked = lockedPart(now, featureId);
      if (linked) return linkedText(t, linked);
      if (!look) return null;
      if (look.kind === "rolledBack") return t("steps.timeline.suppressOpenBlockedRolled", { name });
      return look.origin ? t("steps.timeline.suppressOpenBlockedUpstream", { name, origin: stepName(look.origin) }) : t("steps.timeline.suppressOpenBlocked", { name });
    },
    [stepName, t],
  );

  // (A menu or a name field of a step that is gone, by undo or a new document, draws nothing: both look the step up.)
  const openTreeMenu = useCallback((featureId: string, at: { x: number; y: number; host?: Window | undefined }) => open(featureId, at, "tree"), [open]);

  return { timeline, tree, openTreeMenu, playShown: play.shown, menu: arrange.menu ? <>{menu}{arrange.menu}</> : menu, bodyEntries, openBlock };
}
