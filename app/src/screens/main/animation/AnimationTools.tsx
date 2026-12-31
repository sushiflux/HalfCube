// What the tools of the animation tab do: they work out which ready-made movement fits what is chosen, put it into the shown animation and show it, or say in the
// status line what is missing. Also the menu of the saved views under the tool "Ansicht". Draws nothing else.
import { useImperativeHandle, type Ref } from "react";
import * as templates from "../../../animation/templates.ts";
import type { Insertion, OpenJoint, TemplateInput } from "../../../animation/templates.ts";
import { turnedDisplacements } from "../../../assembly/explode-scene.ts";
import { movable, reachableRange, valueKindsOf } from "../../../assembly/joint-drive.ts";
import { commandErrorWords } from "../../../commands/common.ts";
import type { HalfCubeDocument, Joint } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { BoundingBox } from "../../../engine/generated/protocol.ts";
import { placeNames } from "../../../model/occurrence-edit.ts";
import { FloatingMenu, MenuItem } from "../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import type { EntityRef } from "../../../viewport/types.ts";
import { jointOfPart, movingPartSize } from "../joint-motion-marks.ts";
import type { PartPlaceRef } from "../part-pick.ts";
import { bodiesOfSelection } from "../transparency-model.ts";
import type { StatusMessage } from "../use-status-line.ts";
import type { AnimationController } from "./controller.ts";
import type { AnimationToolWiring } from "./tool-wiring.ts";

export interface AnimationToolsProps {
  t: Translate;
  /** Filled with what the toolbar calls. */
  actions: Ref<AnimationToolWiring>;
  controller: AnimationController;
  /** The document the view draws. */
  doc: HalfCubeDocument;
  boxOf: (body: string) => BoundingBox | undefined;
  parts: readonly PartPlaceRef[];
  selection: readonly EntityRef[];
  /** The connection chosen in the tree. */
  treeJoint: string | null;
  /** Where the menu of the views hangs while it is open. */
  menu: DOMRect | null;
  onMenu: (anchor: DOMRect | null) => void;
  show: (message: StatusMessage) => void;
}

const still = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function AnimationTools({ t, actions, controller, doc, boxOf, parts, selection, treeJoint, menu, onMenu, show }: AnimationToolsProps) {
  const say = (text: string, tone: StatusMessage["tone"] = "info") => show({ text, tone });
  const missing = (text: string) => say(text, "warning");

  /** Puts a movement in and shows it. `rest`: where the play head stays when it is not played. */
  const put = (build: (input: TemplateInput) => Insertion | null, name: string, options: { play?: boolean; choose?: boolean; rest?: (insertion: Insertion) => number } = {}) => {
    // Someone who asked for less movement sees what the first of them ends at.
    const play = (options.play ?? true) && !still();
    const show = (insertion: Insertion) => {
      const first = insertion.moves[0]!;
      return { play, rest: options.rest?.(insertion) ?? first.start + first.duration, choose: options.choose ?? false };
    };
    void controller.insert(build, show).then((done) => {
      if (done.kind === "added") say(t("main.animationTools.added", { name }));
      else if (done.kind === "full") missing(t("main.animationTools.full"));
      else {
        const text = done.error && commandErrorWords(t, done.error);
        if (done.error && text === null) console.warn(done.error.message);
        missing(text ?? t("main.animationTimeline.notSaved"));
      }
    });
  };

  /** The connections "open and close" works on: the one chosen in the tree, else those of the chosen parts. */
  const chosenJoints = (): { joints: Joint[]; why: string | null } => {
    const all = doc.joints ?? [];
    const usable = (j: Joint | undefined): boolean => j !== undefined && movable(j) && valueKindsOf(j).length > 0;
    const none = !all.some(usable);
    if (none) return { joints: [], why: t("main.animationTools.openClose.noJoints") };
    if (treeJoint !== null) {
      const found = all.find((j) => j.id === treeJoint);
      return usable(found) ? { joints: [found!], why: null } : { joints: [], why: t("main.animationTools.openClose.notMovable", { name: found?.name ?? "" }) };
    }
    if (parts.length === 0) return { joints: [], why: t("main.animationTools.openClose.choose") };
    const joints = parts.flatMap((p) => {
      const id = jointOfPart(doc, p.path);
      const found = all.find((j) => j.id === id);
      return usable(found) ? [found!] : [];
    });
    const name = placeNames(doc).get(parts[0]!.path.split("/").at(-1)!) ?? "";
    return { joints, why: joints.length > 0 ? null : t("main.animationTools.openClose.notMovable", { name }) };
  };

  const openJoint = (joint: Joint): OpenJoint => {
    // The first value with a limit is the one that opens (the turn of a hinge, the way of a drawer), else the first one.
    const index = Math.max(0, valueKindsOf(joint).findIndex((_, i) => joint.limits?.[i]?.min !== undefined || joint.limits?.[i]?.max !== undefined));
    const kind = valueKindsOf(joint)[index] ?? "length";
    const extent = controller.slideExtent(joint.id, index) ?? movingPartSize(doc, joint, boxOf);
    return {
      joint: joint.id,
      index,
      at: (time) => controller.player.pictureAt(time)?.joints.get(joint.id)?.[index] ?? joint.values[index] ?? 0,
      range: templates.openStretch(reachableRange(doc, joint, index), joint.values[index] ?? 0, kind, extent),
    };
  };

  const canExplode = (): boolean => {
    const scene = controller.stage()?.explosion();
    return scene !== undefined && turnedDisplacements(scene, 1, () => null).size > 0;
  };

  useImperativeHandle(actions, (): AnimationToolWiring => ({
    viewsOpen: menu !== null,
    openClose: () => {
      const { joints, why } = chosenJoints();
      if (why !== null) return missing(why);
      put((input) => templates.openAndClose(input, joints.map(openJoint)), t("main.animationTools.openClose.label"));
    },
    explode: () => (canExplode() ? put(templates.explodeOpen, t("main.animationTools.explode.label")) : missing(t("main.animationTools.explode.nothing"))),
    assemble: () => (canExplode() ? put(templates.assemble, t("main.animationTools.assemble.label")) : missing(t("main.animationTools.explode.nothing"))),
    turntable: () => put(templates.turntable, t("main.animationTools.turntable.label")),
    openViews: (anchor) => {
      if ((doc.views ?? []).length === 0) return missing(t("main.animationTools.view.none"));
      onMenu(menu === null ? anchor : null);
    },
    text: () =>
      put((input) => templates.showText(input, t("main.animationTools.text.new")), t("main.animationTools.text.label"), {
        play: false,
        choose: true,
        // In the middle the text is fully there, so it is seen while it is typed.
        rest: ({ from, to }) => from + Math.round((to - from) / 200) * 100,
      }),
    fade: () => {
      const chosen = parts.map((p) => p.path.split("/").at(-1)!);
      const targets = chosen.length > 0 ? chosen : bodiesOfSelection(doc, selection);
      if (targets.length === 0) return missing(t("main.animationTools.fade.choose"));
      put((input) => templates.fade(input, targets), t("main.animationTools.fade.label"));
    },
  }));

  const button = () => document.querySelector<HTMLElement>('[data-testid="tool-animView"]');
  if (menu === null) return null;
  const el = button();
  return (
    <FloatingMenu
      anchor={el ? { el } : { x: menu.left, y: menu.bottom + 2 }}
      label={t("main.animationTools.view.menu")}
      width={260}
      testId="animation-view-menu"
      onClose={(focusBack) => {
        onMenu(null);
        if (focusBack) el?.focus();
      }}
    >
      {(doc.views ?? []).map((view) => (
        <MenuItem
          key={view.id}
          label={view.name}
          icon={<Glyph name="camera" />}
          testId={`animation-view-${view.id}`}
          onSelect={() => {
            onMenu(null);
            put((input) => templates.toView(input, view.id), t("main.animationTools.view.label"));
          }}
        />
      ))}
    </FloatingMenu>
  );
}
