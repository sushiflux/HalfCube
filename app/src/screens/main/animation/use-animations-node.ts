// The node "Animationen" of the browser tree as the window runs it: which animation is shown, the name being typed, the context menu, and the actions with their
// commands, one undo step each.
import { useMemo, useState } from "react";
import { commandErrorWords } from "../../../commands/common.ts";
import type { CommandResult } from "../../../commands/registry.ts";
import { animationById, animationsOf, lostMoves, moveTargets } from "../../../document/animations.ts";
import type { Animation, HalfCubeDocument } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import { nextAnimationName } from "../../../model/animation-edit.ts";
import type { ConfirmOptions } from "../../../ui/Confirm.tsx";
import type { AnimationsNodeProps } from "../animations-node-props.ts";
import { animationRowId } from "../tree-model.ts";
import type { StatusMessage } from "../use-status-line.ts";
import { focusLater } from "../../../ui/focus-later.ts";

export interface AnimationsNodeOptions {
  t: Translate;
  doc: HalfCubeDocument;
  commands: { run: (id: string, params: Record<string, unknown>, options?: { source: "ui" }) => Promise<CommandResult> };
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  /** The animation workspace is open, with this animation shown. */
  animating: boolean;
  shown: string | null;
  /** Shows the animation (also before the workspace is open). */
  choose: (id: string) => void;
  /** Opens the animation workspace. */
  enter: () => void;
  show: (message: StatusMessage) => void;
}

const focusRow = (id: string): void => {
  focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(animationRowId(id))}"]`));
};

export function useAnimationsNode({ t, doc, commands, confirm, animating, shown, choose, enter, show }: AnimationsNodeOptions): AnimationsNodeProps {
  const [expanded, setExpanded] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<AnimationsNodeProps["menu"]>(null);
  const animations = animationsOf(doc);
  const lost = useMemo(() => {
    const targets = moveTargets(doc);
    return new Set(animationsOf(doc).filter((a) => lostMoves(doc, a, targets).size > 0).map((a) => a.id));
  }, [doc]);

  const run = async (id: string, params: Record<string, unknown>): Promise<unknown> => {
    const answer = await commands.run(id, params, { source: "ui" });
    if (!answer.ok) {
      const text = commandErrorWords(t, answer.error);
      if (text === null) console.warn(answer.error.message);
      show({ text: text ?? t("main.animationTimeline.notSaved"), tone: "warning" });
      return null;
    }
    return answer.result;
  };
  const made = (result: unknown): Animation | null => (result as { animation: Animation } | null)?.animation ?? null;

  return {
    animations,
    lost,
    expanded,
    onToggle: () => setExpanded((open) => !open),
    current: animating ? shown : null,
    renaming: renaming !== null && animationById(doc, renaming) ? renaming : null,
    menu: menu !== null && animationById(doc, menu.id) ? menu : null,
    onAdd: () => {
      setExpanded(true);
      void run("animation.create", { name: nextAnimationName(doc, t("main.workspace.animation")) }).then((result) => {
        const animation = made(result);
        if (!animation) return;
        choose(animation.id);
        setRenaming(animation.id);
      });
    },
    onChoose: (id) => {
      if (animating) choose(id);
    },
    onOpen: (id) => {
      choose(id);
      if (!animating) enter();
    },
    onStartRename: (id) => {
      setMenu(null);
      setRenaming(id);
    },
    onRename: (id, name, focus) => {
      setRenaming(null);
      void run("animation.rename", { id, name }).then(() => {
        if (focus) focusRow(id);
      });
    },
    onCancelRename: (id, focus) => {
      setRenaming(null);
      if (focus) focusRow(id);
    },
    onDuplicate: (id) => {
      void run("animation.duplicate", { id }).then((result) => {
        const animation = made(result);
        if (!animation) return;
        choose(animation.id);
        show({ text: t("main.animationTools.tree.duplicated", { name: animation.name }), tone: "info" });
      });
    },
    onAskDelete: (id) => {
      const animation = animationById(doc, id);
      if (!animation) return;
      setMenu(null);
      void confirm({
        title: t("main.animationTools.tree.deleteTitle", { name: animation.name }),
        message: t("main.animationTools.tree.deleteText"),
        confirmLabel: t("main.animationTools.tree.deleteConfirm"),
        tone: "destructive",
      }).then((yes) => {
        if (!yes) return focusRow(id);
        void run("animation.delete", { id }).then((result) => {
          if (result) show({ text: t("main.animationTools.tree.deleted", { name: animation.name }), tone: "info" });
        });
      });
    },
    onOpenMenu: (id, x, y) => setMenu({ id, x, y }),
    onCloseMenu: () => setMenu(null),
  };
}
