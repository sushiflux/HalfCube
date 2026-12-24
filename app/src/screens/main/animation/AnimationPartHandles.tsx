// The arrows and rings on a part that no joint moves, in the animation workspace: they stand where the part is at the play head, and letting go writes a movement
// (how far the part is from its place in the model at its end) instead of moving the model. A part that is fixed, that a joint moves, that the exploded view has
// pulled apart at this moment, or of which several are chosen, has none. While the animation plays they are away.
import { useMemo } from "react";
import { xyzOf, xyzwOf } from "../../../assembly/doc-vectors.ts";
import { composePlacements, conjugate, type Placement } from "../../../assembly/placement.ts";
import { frameAt } from "../../../animation/index.ts";
import { occurrencesOf, placementOf } from "../../../document/occurrences.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { BodyView } from "../../../model/index.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { DocumentView } from "../../../viewport/document-view.ts";
import { sub } from "../../../viewport/math.ts";
import type { ScenePlaces } from "../../../viewport/placed-content.ts";
import { quatMultiply } from "../../../viewport/rotation.ts";
import { PartHandles, type PartRecorder } from "../PartHandles.tsx";
import { isStill, movedParts, type PartGrips, type PartMotion } from "../part-move-model.ts";
import { occurrenceOfPart, type PartPlaceRef } from "../part-pick.ts";
import type { PrepareMove } from "../use-part-move.tsx";
import type { StatusMessage } from "../use-status-line.ts";
import { sayOutcome } from "./AnimationJointBar.tsx";
import type { AnimationController } from "./controller.ts";
import type { AnimationEdit } from "./edit-model.ts";
import type { ValueFormat } from "./move-words.ts";
import { useAnimationState, usePlayerState } from "./use-animation.ts";

/** A move of the handles as the movement stores it: from the place of the part in the model. */
function placeEdit(doc: HalfCubeDocument, grips: PartGrips, motion: PartMotion): Extract<AnimationEdit, { kind: "place" }> | null {
  const [moved] = movedParts(grips, motion);
  const occurrence = moved && occurrencesOf(doc).find((o) => o.id === moved.occurrence);
  if (!moved || !occurrence) return null;
  const model: Placement = placementOf(occurrence);
  return {
    kind: "place",
    part: occurrence.id,
    offset: xyzOf(sub(moved.placement.move, model.move)),
    turn: xyzwOf(quatMultiply(moved.placement.turn, conjugate(model.turn))),
  };
}

export interface AnimationPartHandlesProps {
  t: Translate;
  controller: AnimationController;
  viewport: DocumentView;
  model: HalfCubeModelImpl;
  /** The document the view draws. */
  doc: HalfCubeDocument;
  bodies: readonly BodyView[];
  places: ScenePlaces;
  parts: readonly PartPlaceRef[];
  paused: boolean;
  typing: number;
  choose: (parts: readonly PartPlaceRef[]) => void;
  prepareMove: PrepareMove;
  run: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  format: ValueFormat;
  show: (message: StatusMessage) => void;
}

const NONE: readonly PartPlaceRef[] = [];

export function AnimationPartHandles({ t, controller, doc, places, parts, format, show, ...rest }: AnimationPartHandlesProps) {
  const state = useAnimationState(controller);
  const player = usePlayerState(controller);
  const stage = controller.stage();
  const part = parts.length === 1 ? parts[0]! : null;
  const occurrence = part ? occurrenceOfPart(doc, part) : null;
  const free = occurrence !== null && occurrence !== undefined && !stage?.holdOf(occurrence.id);
  const motion = controller.player.current();
  const exploded = motion !== null && frameAt(motion, state.head).explode > 0;

  const record = useMemo<PartRecorder>(
    () => ({
      show: (grips, moved, again) => {
        const edit = moved && !isStill(moved) ? placeEdit(doc, grips, moved) : null;
        if (!edit) return controller.cancel();
        const outcome = controller.preview(edit, again);
        if ("kind" in outcome && outcome.kind === "full") show({ text: t("main.animationTimeline.noRoom"), tone: "warning" });
      },
      save: async (grips, moved, again) => {
        const edit = placeEdit(doc, grips, moved);
        if (!edit) return null;
        const outcome = await controller.commit(edit, again);
        sayOutcome(t, doc, controller, format, outcome, show);
        return outcome.kind === "added" || outcome.kind === "changed" ? outcome.move.start + outcome.move.duration : null;
      },
    }),
    [controller, doc, format, show, t],
  );

  // The handles stand where the part is at the play head (the component renders again with every picture drawn while nothing plays: state.revision).
  const picture = controller.picture();
  const { inverse } = places.view;
  const shownPlaces: ScenePlaces =
    !picture || picture.partPlaces.size === 0
      ? places
      : {
          ...places,
          all: places.all.map((p) => {
            const at = picture.partPlaces.get(p.path);
            return at ? { ...p, at: inverse ? composePlacements(inverse, at) : at } : p;
          }),
        };

  if (player.playing || player.waiting) return null;
  return <PartHandles {...rest} doc={doc} places={shownPlaces} parts={free && !exploded ? parts : NONE} record={record} moment={state.head} />;
}
