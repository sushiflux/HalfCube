// The connections of the browser tree as the main window runs them: renaming one in its row, deleting one after our own question, the rest position, the eye,
// switching one off, linking one to another, and the context menu of a connection row. Every change is a command (joint.rename, joint.delete, joint.toRest,
// joint.setVisible, joint.setSuppressed, joint.link), one undo step each.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { linkable } from "../../assembly/joint-drive.ts";
import { jointsOf } from "../../document/joints.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { nameProblem } from "../../model/timeline-edit.ts";
import { nameErrorText } from "./component-model.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import type { JointsNodeProps } from "./JointsNode.tsx";
import { JointLinkDialog } from "./JointLinkDialog.tsx";
import type { Failure } from "./report.tsx";
import type { MenuAt } from "./TreeDocumentRow.tsx";
import { focusTreeRow, type TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

interface JointRowsInput {
  t: Translate;
  doc: HalfCubeDocument;
  runCommand: (id: string, params: Record<string, unknown>, failure: (error: Error, details?: Record<string, unknown>) => Failure) => Promise<boolean>;
  show: (message: StatusMessage) => void;
  /** Why nothing can be changed right now (a running command), or null. */
  blocked: () => string | null;
  decimalComma: boolean;
}

export function useJointRows({ t, doc, runCommand, show, blocked, decimalComma }: JointRowsInput): JointsNodeProps & { linkDialog: ReactNode; toggleEye: (row: TreeRow) => void } {
  const confirm = useConfirm();
  const [renamingRowId, setRenamingRowId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ row: TreeRow; at: MenuAt } | null>(null);
  const jointOf = useCallback((row: TreeRow) => jointsOf(doc).find((j) => j.id === row.jointId), [doc]);
  const failure = useCallback((error: Error): Failure => ({ title: t("steps.joint.failedTitle"), code: "HC-MAIN-053", text: t("steps.component.failedText"), error }), [t]);

  const onStartRename = useCallback(
    (row: TreeRow) => {
      const why = blocked();
      if (why) {
        show({ text: why, tone: "warning" });
        return;
      }
      setRenamingRowId(row.id);
    },
    [blocked, show],
  );

  const nameIssue = useCallback(
    (row: TreeRow, draft: string): string | null => {
      const joint = jointOf(row);
      if (!joint) return null;
      const taken = jointsOf(doc).filter((j) => j.in === joint.in);
      return nameErrorText(t, nameProblem(taken, draft, joint.id), draft);
    },
    [doc, jointOf, t],
  );

  const onRename = useCallback(
    async (row: TreeRow, draft: string, focusBack: boolean): Promise<boolean> => {
      const joint = jointOf(row);
      if (!joint) {
        setRenamingRowId(null);
        return true;
      }
      if (draft.trim() === joint.name) {
        setRenamingRowId(null);
        if (focusBack) focusTreeRow(row.id);
        return true;
      }
      if (!(await runCommand("joint.rename", { joint: joint.id, name: draft }, failure))) return false;
      show({ text: t("steps.joint.renamed", { name: draft.trim() }), tone: "info" });
      setRenamingRowId(null);
      if (focusBack) focusTreeRow(row.id);
      return true;
    },
    [jointOf, runCommand, failure, show, t],
  );

  const onCancelRename = useCallback(
    (focusBack: boolean) => {
      const id = renamingRowId;
      setRenamingRowId(null);
      if (focusBack && id) focusTreeRow(id);
    },
    [renamingRowId],
  );

  const onAskDelete = useCallback(
    async (row: TreeRow) => {
      const joint = jointOf(row);
      if (!joint) return;
      const why = blocked();
      if (why) {
        show({ text: why, tone: "warning" });
        return;
      }
      const confirmed = await confirm({
        title: t("steps.joint.deleteTitle"),
        message: <p data-testid="delete-joint-dialog">{t("steps.joint.deleteText", { name: joint.name })}</p>,
        confirmLabel: t("steps.joint.deleteConfirm"),
        tone: "destructive",
      });
      if (!confirmed) return;
      if (!(await runCommand("joint.delete", { joints: [joint.id] }, failure))) return;
      show({ text: t("steps.joint.deleted", { name: joint.name }), tone: "info" });
    },
    [jointOf, blocked, show, confirm, t, runCommand, failure],
  );

  const motionFailure = useCallback((error: Error): Failure => ({ title: t("steps.joint.motion.moveFailedTitle"), code: "HC-MAIN-053", text: t("steps.component.failedText"), error }), [t]);
  /** Runs a change of a connection unless a command is running. */
  const change = useCallback(
    async (row: TreeRow, id: string, params: Record<string, unknown>, done: (name: string) => string | null): Promise<boolean> => {
      const joint = jointOf(row);
      if (!joint) return false;
      const why = blocked();
      if (why) {
        show({ text: why, tone: "warning" });
        return false;
      }
      if (!(await runCommand(id, params, motionFailure))) return false;
      const text = done(joint.name);
      if (text) show({ text, tone: "info" });
      return true;
    },
    [jointOf, blocked, show, runCommand, motionFailure],
  );
  const onRest = useCallback((row: TreeRow) => void change(row, "joint.toRest", { joints: [row.jointId] }, (name) => t("steps.joint.motion.restDone", { name })), [change, t]);
  const onSuppress = useCallback(
    (row: TreeRow, suppressed: boolean) =>
      void change(row, "joint.setSuppressed", { joints: [row.jointId], suppressed }, (name) => t(suppressed ? "steps.joint.motion.suppressDone" : "steps.joint.motion.unsuppressDone", { name })),
    [change, t],
  );
  const toggleEye = useCallback((row: TreeRow) => void change(row, "joint.setVisible", { joints: [row.jointId], visible: !(row.eye?.shown ?? true) }, () => null), [change]);
  const onUnlink = useCallback((row: TreeRow) => void change(row, "joint.link", { joint: row.jointId, follows: null }, (name) => t("steps.joint.motion.unlinkDone", { name })), [change, t]);
  /** The connections a connection can follow: one value, not itself, following no other one, and none that follows it. */
  const candidatesOf = useCallback(
    (row: TreeRow) => {
      const joint = jointOf(row);
      if (!joint || !linkable(joint) || jointsOf(doc).some((j) => j.link?.joint === joint.id)) return [];
      return jointsOf(doc).filter((j) => j.id !== joint.id && linkable(j) && !j.link);
    },
    [doc, jointOf],
  );
  const canLink = useCallback((row: TreeRow) => {
    const joint = jointOf(row);
    return joint !== undefined && linkable(joint);
  }, [jointOf]);
  const [linking, setLinking] = useState<TreeRow | null>(null);
  const onLink = useCallback(
    (row: TreeRow) => {
      const why = blocked();
      if (why) {
        show({ text: why, tone: "warning" });
        return;
      }
      setLinking(row);
    },
    [blocked, show],
  );
  const linkingJoint = linking ? jointOf(linking) : undefined;
  const linkDialog = useMemo(
    () =>
    linking && linkingJoint ? (
      <JointLinkDialog
        joint={linkingJoint}
        candidates={candidatesOf(linking)}
        decimalComma={decimalComma}
        onClose={() => setLinking(null)}
        onConfirm={(leader, ratio) =>
          change(linking, "joint.link", { joint: linkingJoint.id, follows: leader, ratio }, (name) => t("steps.joint.motion.linkDone", { name, leader: jointsOf(doc).find((j) => j.id === leader)?.name ?? leader }))
        }
      />
    ) : null,
    [linking, linkingJoint, candidatesOf, decimalComma, change, t, doc],
  );

  const onMenu = useCallback((row: TreeRow, at: MenuAt) => setMenu({ row, at }), []);
  const onCloseMenu = useCallback(() => setMenu(null), []);

  return useMemo(
    () => ({
      renamingRowId,
      onStartRename,
      onAskDelete: (row: TreeRow) => void onAskDelete(row),
      menu,
      onMenu,
      onCloseMenu,
      nameIssue,
      onRename,
      onCancelRename,
      onRest,
      onSuppress,
      onLink,
      canLink,
      onUnlink,
      toggleEye,
      linkDialog,
    }),
    [renamingRowId, onStartRename, onAskDelete, menu, onMenu, onCloseMenu, nameIssue, onRename, onCancelRename, onRest, onSuppress, onLink, canLink, onUnlink, toggleEye, linkDialog],
  );
}
