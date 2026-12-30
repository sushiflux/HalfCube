// Arranging the timeline in the main window: moving steps to other places (drag and Alt + arrow), grouping steps and what belongs to a group (its name,
// folding it, its menu, taking it apart). Every action is the command of the same name (timeline.move, timeline.group, timeline.renameGroup,
// timeline.ungroup), so one action is one undo step; a busy model shows a line in the status bar, any other failure opens the failure dialog. Which move or
// group is allowed is decided in model/timeline-edit.ts and model/timeline-groups.ts; the sentences are in timeline-arrange-model.ts.
//
// Whether a group is unfolded is NOT in the document: unfolding is looking, and a look that is an undo step and makes the document "changed" would be wrong.
// A new group starts unfolded; a document that is opened again shows its groups folded.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { groupsOf } from "../../document/step-groups.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { MAX_NAME_LENGTH, markerOf, type NameError } from "../../model/timeline-edit.ts";
import { freeGroupName, groupNameError } from "../../model/timeline-groups.ts";
import { GroupMenu } from "./TimelineGroups.tsx";
import { reasonText } from "./StepEdit.tsx";
import type { GroupProps, MoveProps } from "./step-edit-props.ts";
import { checkMove, dropText, groupWhy, moveOf } from "./timeline-arrange-model.ts";
import { editBlockReason } from "./timeline-edit-model.ts";
import { stepNameIn, type StepFilter } from "./timeline-filter.ts";
import type { Failure } from "./report.tsx";
import type { StatusMessage } from "./use-status-line.ts";
import { linkedOfError } from "./linked-part-model.ts";
import { linkedText } from "../../model/linked-text.ts";
import { linkedPartOf } from "../../document/links.ts";
import { focusLater } from "../../ui/focus-later.ts";

export interface TimelineArrangeOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The steps the timeline shows (those of the active component). */
  filter: StepFilter;
  sketchOpen: boolean;
  commandRunning: boolean;
  /** The setting "Show groups in the timeline": false draws no group strips (the groups stay in the document). */
  groupsShown: boolean;
  /** Switches the setting on: a group made while the groups are hidden would be invisible, so making one shows them. */
  showGroups: () => void;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
  /** Makes a component of a group (the entry "In Komponente umwandeln" of its menu). */
  fromGroup?: ((groupId: string) => void) | undefined;
}

export interface TimelineArrange {
  move: MoveProps;
  grouping: GroupProps;
  /** The menu of a group when one is open (it draws into the page's body), or null. */
  menu: ReactNode;
}

const NO_GROUPS: readonly never[] = [];

/** Two frames: the timeline is drawn again before the step stands at its place. */
const focusStep = (selector: string): void => focusLater(() => document.querySelector<HTMLElement>(selector), 2);

export function useTimelineArrange({ model, doc, filter, sketchOpen, commandRunning, groupsShown, showGroups, show, report, fromGroup }: TimelineArrangeOptions): TimelineArrange {
  const { t } = useI18n();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [menuState, setMenuState] = useState<{ groupId: string; at: { x: number; y: number }; from: HTMLElement | null } | null>(null);
  const latest = useRef({ doc, filter, sketchOpen, commandRunning });
  useEffect(() => {
    latest.current = { doc, filter, sketchOpen, commandRunning };
  });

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

  const stepName = (id: string): string => latest.current.doc.timeline.find((f) => f.id === id)?.name ?? id;
  const groupName = (id: string): string => groupsOf(latest.current.doc).find((g) => g.id === id)?.name ?? id;

  /** The name that stands for a block of steps in a sentence: the group when the block is exactly one, else the first step. */
  const groupLabelOf = (ids: readonly string[]): string => {
    // Of a group only the shown steps are in the block.
    const shownOf = (steps: readonly string[]) => steps.filter((s) => latest.current.filter.visible.has(s));
    const g = groupsOf(latest.current.doc).find((x) => shownOf(x.steps).length === ids.length && shownOf(x.steps).every((s, i) => s === ids[i]));
    return g ? g.name : stepName(ids[0]!);
  };

  // ---- moving ---------------------------------------------------------------------------------------------------------------------

  /** Why no move can start now, in words: an open sketch or a running step, or the marker not being at the end (a move needs the whole timeline built). */
  const moveBlockOf = (state: { doc: HalfCubeDocument; sketchOpen: boolean; commandRunning: boolean }): string | null => {
    const reason = editBlockReason({ sketchOpen: state.sketchOpen, commandRunning: state.commandRunning });
    if (reason !== null) return reasonText(t, reason);
    return markerOf(state.doc) !== null ? t("steps.timeline.moveMarker") : null;
  };
  const moveBlock = moveBlockOf({ doc, sketchOpen, commandRunning });

  const doMove = useCallback(
    async (ids: readonly string[], before: string | null) => {
      const { doc: now, filter: shown } = latest.current;
      const check = checkMove(t, now, ids, before, shown);
      if (!check.ok) {
        show({ text: check.text, tone: "warning" });
        return;
      }
      if (check.same) return;
      const label = ids.length === 1 ? stepName(ids[0]!) : groupLabelOf(ids);
      const move = moveOf(now, ids, before, shown);
      const result = await run("timeline.move", { steps: move.steps, ...(move.before === null ? {} : { before: move.before }), ...(move.gather ? { gather: true } : {}) }, {
        title: t("steps.timeline.moveFailedTitle", { name: label }),
        code: "HC-MAIN-035",
        text: t("steps.timeline.moveFailedText"),
      });
      if (!result || result["changed"] !== true) return;
      const first = typeof result["firstChanged"] === "string" ? stepNameIn(now, shown.visible, result["firstChanged"]) : label;
      show({ text: t("steps.timeline.moveDone", { name: label, first }), tone: "info" });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stepName and groupLabelOf only read `latest`.
    [run, show, t],
  );

  const move: MoveProps = {
    blocked: moveBlock,
    onBlocked: () => {
      if (moveBlock) show({ text: moveBlock, tone: "warning" });
    },
    check: (ids, before) => checkMove(t, doc, ids, before, filter),
    hover: (ids, before) => {
      const label = groupLabelOf(ids);
      const check = checkMove(t, doc, ids, before, filter);
      show({ text: dropText(t, doc, ids, before, label, filter), tone: check.ok ? "info" : "warning" });
    },
    onMove: (ids, before) => void doMove(ids, before),
    onKeyMove: (ids, before) => {
      if (moveBlock !== null) {
        show({ text: moveBlock, tone: "warning" });
        return;
      }
      void doMove(ids, before).then(() => focusStep(`[data-testid="timeline-step-${CSS.escape(ids[0]!)}"]`));
    },
  };

  // ---- groups ---------------------------------------------------------------------------------------------------------------------

  const setGroupOpen = useCallback((groupId: string, on: boolean) => {
    setOpen((now) => {
      if (now.has(groupId) === on) return now;
      const next = new Set(now);
      if (on) next.add(groupId);
      else next.delete(groupId);
      return next;
    });
  }, []);

  const issueText = (error: NameError | null, draft: string): string | null => {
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
  };

  const group = useCallback(
    async (ids: readonly string[]) => {
      const now = latest.current;
      if (now.commandRunning) {
        show({ text: reasonText(t, "StepRunning"), tone: "warning" });
        return;
      }
      const why = groupWhy(t, now.doc, ids, now.filter);
      if (why) {
        show({ text: why, tone: "warning" });
        return;
      }
      const name = freeGroupName(now.doc, t("steps.timeline.groupBase"));
      const result = await run("timeline.group", { steps: [...ids], name }, { title: t("steps.timeline.groupFailedTitle"), code: "HC-MAIN-032", text: t("steps.timeline.groupFailedText") });
      if (!result) return;
      const id = String(result["group"]);
      // A new group starts unfolded with its name field open, the name ready to be typed over. With the groups hidden it would be made into nothing
      // visible, so the setting is switched on with it and the status line says so.
      setGroupOpen(id, true);
      setRenamingId(id);
      setPicked([]);
      if (!groupsShown) showGroups();
      show({ text: t(groupsShown ? "steps.timeline.groupCreated" : "steps.timeline.groupCreatedShown", { name: String(result["name"]), count: ids.length }), tone: "info" });
    },
    [run, show, t, setGroupOpen, groupsShown, showGroups],
  );

  const endRename = useCallback(
    (focusBack: boolean) => {
      const was = renamingId;
      setRenamingId(null);
      if (focusBack && was) focusStep(`[data-testid="timeline-group-${CSS.escape(was)}"]`);
    },
    [renamingId],
  );

  const rename = useCallback(
    async (groupId: string, draft: string, focusBack: boolean): Promise<boolean> => {
      const before = groupName(groupId);
      const result = await run("timeline.renameGroup", { group: groupId, name: draft }, { title: t("steps.timeline.renameFailedTitle", { name: before }), code: "HC-MAIN-033", text: t("steps.timeline.renameFailedText") });
      if (!result) return false;
      if (result["changed"] === true) show({ text: t("steps.timeline.groupRenameDone", { name: String(result["name"]) }), tone: "info" });
      endRename(focusBack);
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- groupName only reads `latest`.
    [run, show, t, endRename],
  );

  const ungroup = useCallback(
    async (groupId: string) => {
      if (latest.current.commandRunning) {
        show({ text: reasonText(t, "StepRunning"), tone: "warning" });
        return;
      }
      const name = groupName(groupId);
      const count = groupsOf(latest.current.doc).find((g) => g.id === groupId)?.steps.length ?? 0;
      const result = await run("timeline.ungroup", { group: groupId }, { title: t("steps.timeline.ungroupFailedTitle"), code: "HC-MAIN-034", text: t("steps.timeline.groupFailedText") });
      if (!result) return;
      setGroupOpen(groupId, false);
      show({ text: t("steps.timeline.groupUngrouped", { name, count }), tone: "info" });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- groupName only reads `latest`.
    [run, show, t, setGroupOpen],
  );

  const grouping: GroupProps = {
    // The groups a part from a file brought along stay folded into its sign.
    groups: groupsShown ? (doc.links === undefined ? groupsOf(doc) : groupsOf(doc).filter((g) => linkedPartOf(doc, g.id) === null)) : NO_GROUPS,
    picked: picked.filter((id) => filter.visible.has(id)),
    onPick: setPicked,
    open,
    onToggle: (groupId) => setGroupOpen(groupId, !open.has(groupId)),
    why: (ids) => groupWhy(t, doc, ids, filter),
    onGroup: (ids) => void group(ids),
    onUngroup: (groupId) => void ungroup(groupId),
    onMenu: (groupId, at) => {
      const active = document.activeElement;
      setMenuState({ groupId, at, from: active instanceof HTMLElement ? active : null });
    },
    renamingId: groupsShown && renamingId !== null && groupsOf(doc).some((g) => g.id === renamingId) ? renamingId : null,
    nameIssue: (groupId, draft) => issueText(groupNameError(doc, draft, groupId), draft),
    onRename: rename,
    onStartRename: (groupId) => {
      if (latest.current.commandRunning) show({ text: reasonText(t, "StepRunning"), tone: "warning" });
      else setRenamingId(groupId);
    },
    onCancelRename: endRename,
  };

  const shown = menuState && groupsShown ? groupsOf(doc).find((g) => g.id === menuState.groupId) : undefined;
  const menu =
    menuState && shown ? (
      <GroupMenu
        at={menuState.at}
        name={shown.name}
        open={open.has(shown.id)}
        onClose={(focusBack) => {
          setMenuState(null);
          if (focusBack && menuState.from?.isConnected) menuState.from.focus();
        }}
        onRename={() => grouping.onStartRename(shown.id)}
        onToggle={() => setGroupOpen(shown.id, !open.has(shown.id))}
        onUngroup={() => void ungroup(shown.id)}
        onComponent={fromGroup ? () => fromGroup(shown.id) : undefined}
      />
    ) : null;

  return { move, grouping, menu };
}
