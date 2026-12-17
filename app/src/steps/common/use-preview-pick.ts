// The preview of a running dialog stays pickable: after the first face or edge the changed body is a preview, and the next ones are chosen on it
// (preview-pick.ts says what a click on it can name). Used by the dialogs that take several faces or edges of a body.
import { useEffect, useMemo, useRef } from "react";
import type { BodyFaceRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { faceReferenceOf } from "../../screens/main/profile-bridge.ts";
import type { EntityRef } from "../../viewport/index.ts";
import type { FaceLookup, StepUiContext } from "../ui-types.ts";
import { storedFaceName } from "./part-name.ts";
import { nameableBodies, previewRefusal } from "./preview-pick.ts";

export interface PreviewPicks {
  /** The shown bodies, preview bodies counted as finished ones: for the lookups and the marks of the dialog. */
  bodies: readonly BodyView[];
  /** The same, read at the moment of a click. */
  shown: () => readonly BodyView[];
  /** The face as the step stores it, on a preview body too; a chosen face is found under the name it was chosen with. */
  face: FaceLookup;
  /** The thing is made by the step itself or by a later one: says so in the status line and answers true. */
  refuses: (ref: EntityRef) => boolean;
}

/** Switches picking on the preview bodies on while the dialog runs, for a dialog that translates what is clicked on them itself. */
export function usePreviewPickable(viewport: StepUiContext["viewport"], on: boolean): void {
  useEffect(() => {
    if (!viewport || !on) return;
    viewport.setPreviewPickable(true);
    return () => viewport.setPreviewPickable(false);
  }, [viewport, on]);
}

/** `on`: the preview stands in the place of the body that is being picked on (false for a preview that only adds a body beside it). */
export function usePreviewPicks(ctx: StepUiContext, on: boolean, featureId: string | null, chosen: readonly BodyFaceRef[]): PreviewPicks {
  const { viewport, modelView, doc, showStatus, t } = ctx;
  const bodies = useMemo(() => nameableBodies(modelView.bodies), [modelView.bodies]);
  const latest = useRef({ bodies, doc, featureId, chosen, showStatus, t });
  useEffect(() => {
    latest.current = { bodies, doc, featureId, chosen, showStatus, t };
  });
  usePreviewPickable(viewport, on);
  const calls = useMemo<Omit<PreviewPicks, "bodies">>(
    () => ({
      shown: () => latest.current.bodies,
      face: (bodyId, faceId) => {
        const now = latest.current;
        const found = faceReferenceOf(now.bodies, bodyId, faceId);
        const part = now.bodies.find((b) => b.id === bodyId)?.faces[faceId];
        if (!found || !part) return undefined;
        const same = now.chosen.find((c) => c.body === bodyId && isNamedBy(part, c.face));
        return { ...found, name: same?.face ?? storedFaceName(found.name, now.doc.timeline) };
      },
      refuses: (ref) => {
        const now = latest.current;
        const refusal = previewRefusal(ref, now.bodies, { featureId: now.featureId, timeline: now.doc.timeline });
        if (refusal === null) return false;
        now.showStatus({ text: now.t(refusal === "madeByStep" ? "steps.timeline.pickMadeByStep" : "steps.timeline.pickMadeLater"), tone: "warning" });
        return true;
      },
    }),
    [],
  );
  return useMemo(() => ({ bodies, ...calls }), [bodies, calls]);
}
