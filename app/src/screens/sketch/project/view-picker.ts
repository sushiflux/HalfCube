// The BodyPicker of the window (body-pick.ts) on the 3D view: while a projection tool asks, only body edges and faces can be picked; the
// view's own restriction is put back at once. Pointer coordinates are those of the sketch layer, which covers the canvas exactly.
import type { BodyView } from "../../../model/editors.ts";
import type { Viewport } from "../../../viewport/types.ts";
import { bodyPickOf, type BodyPicker } from "./body-pick.ts";

export function viewportBodyPicker(viewport: () => Viewport | null, bodies: () => readonly BodyView[]): BodyPicker {
  return {
    pick(x, y, what) {
      const view = viewport();
      if (!view) return null;
      view.setPickKinds(what === "body" ? ["face"] : ["edge", "face"]);
      try {
        const rect = view.canvas.getBoundingClientRect();
        const hit = view.pick(rect.left + x, rect.top + y);
        return hit ? bodyPickOf(hit.ref, bodies(), what) : null;
      } finally {
        view.setPickKinds(null);
      }
    },
    hover(pick) {
      viewport()?.setHover(pick?.ref ?? null);
    },
  };
}
