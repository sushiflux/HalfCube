// The BodyPicker of the window (body-pick.ts) on the 3D view: while a projection tool asks, only body edges and faces can be picked; the
// view's own restriction is put back at once. Pointer coordinates are those of the sketch layer, which covers the canvas exactly.
import type { BodyView } from "../../../model/editors.ts";
import type { Viewport } from "../../../viewport/types.ts";
import type { DocumentView } from "../../../viewport/document-view.ts";
import { bodyPickOf, foreignPickOf, type BodyPicker } from "./body-pick.ts";

export function viewportBodyPicker(viewport: () => (Viewport & Partial<DocumentView>) | null, bodies: () => readonly BodyView[]): BodyPicker {
  return {
    pick(x, y, what, others = false) {
      const view = viewport();
      if (!view) return null;
      view.setPickKinds(what === "body" ? ["face"] : ["edge", "face"]);
      try {
        const rect = view.canvas.getBoundingClientRect();
        if (others && view.pickAnywhere && view.getPlaces) {
          const any = view.pickAnywhere(rect.left + x, rect.top + y);
          if (any?.foreign) {
            const id = "bodyId" in any.ref ? any.ref.bodyId : null;
            const place = id === null ? undefined : view.getPlaces().placesOf("body", id).find((p) => p.path === any.path);
            return place ? foreignPickOf(any.ref, bodies(), what, place.at, any.shown) : null;
          }
        }
        const hit = view.pick(rect.left + x, rect.top + y);
        return hit ? bodyPickOf(hit.ref, bodies(), what) : null;
      } finally {
        view.setPickKinds(null);
      }
    },
    hover(pick) {
      const view = viewport();
      // Only the place under the pointer lights up, not the part at all its places.
      if (pick?.shown && view?.scene) view.scene.setHover(pick.shown);
      else view?.setHover(pick?.ref ?? null);
    },
  };
}
