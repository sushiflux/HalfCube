// The 3D view as the player uses it: the picture is in the coordinates of the document, the view may work in those of a part (ScenePlaces.view).
import { composePlacements, type Placement } from "../assembly/placement.ts";
import type { DocumentView } from "../viewport/document-view.ts";
import type { SceneId } from "../viewport/scene-id.ts";
import type { AnimationTarget } from "./player.ts";

/** What it needs of the view. */
export interface AnimatedView {
  readonly scene: Pick<DocumentView["scene"], "setLivePlacements" | "setLiveFades" | "on">;
  readonly inDocument: Pick<DocumentView["inDocument"], "setCameraPose">;
  getPlaces(): Pick<ReturnType<DocumentView["getPlaces"]>, "view">;
}

export function animationTargetOf(view: AnimatedView): AnimationTarget {
  let own = false;
  return {
    show(picture) {
      if (!picture) {
        view.scene.setLivePlacements(null);
        view.scene.setLiveFades(null);
        return;
      }
      const { inverse } = view.getPlaces().view;
      const places: ReadonlyMap<SceneId, Placement> = inverse ? new Map([...picture.places].map(([id, at]) => [id, composePlacements(inverse, at)])) : picture.places;
      view.scene.setLivePlacements(places);
      view.scene.setLiveFades(picture.fades);
    },
    look(pose) {
      // The view tells of its camera while it is being set, so what comes in between is this and not the user.
      own = true;
      try {
        view.inDocument.setCameraPose(pose, false);
      } finally {
        own = false;
      }
    },
    onTurned: (listener) => view.scene.on("view", () => {
      if (!own) listener();
    }),
  };
}
