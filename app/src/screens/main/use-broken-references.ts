// What the main window needs of the list of broken references: the number for the status bar button, the way back after "Zeigen" and "Neu wählen",
// and the start of the repair of one step. The repair is the one the step's own menu gives (use-timeline-edit.tsx): a sketch chooses its plane again, a kind with a
// "Neu wählen" in its dialog opens it with the choice started, any other kind opens its dialog (the reference is chosen there). It waits while a sketch is open or a step runs,
// as the menu entry does, and says why. The list itself never changes the document.
import { useCallback, useMemo, useState } from "react";
import { lockedPart } from "../../document/link-lock.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { linkedText } from "../../model/linked-text.ts";
import type { BrokenBackStore, BrokenJump } from "./BrokenReferencesDialog.tsx";
import { brokenCount } from "./broken-references-model.ts";
import { reasonText } from "./StepEdit.tsx";
import { editBlockReason } from "./timeline-edit-model.ts";
import { createBackStore } from "./view-back.ts";

export interface BrokenReferencesWiring {
  doc: HalfCubeDocument;
  /** The step states of the last rebuild. */
  steps: readonly StepStatus[];
  sketchOpen: boolean;
  /** A function command is running now, read at the time of the click. */
  isCommandRunning: () => boolean;
  /** Starts choosing another plane for a sketch. */
  beginSketchRepick: (sketchId: string) => void;
  canRepick: (type: string) => boolean;
  /** Opens the step in the dialog of its kind with the choice of its lost input started. */
  repick: (featureId: string, type: string) => void;
  /** Opens the step in the dialog of its kind. */
  openStep: (featureId: string) => void;
}

export interface BrokenReferencesWindow {
  back: BrokenBackStore;
  count: number;
  /** Starts the repair of a step; returns why it cannot start now (in the UI language), or null when it started. */
  repickStep: (featureId: string) => string | null;
}

export function useBrokenReferences({ doc, steps, sketchOpen, isCommandRunning, beginSketchRepick, canRepick, repick, openStep }: BrokenReferencesWiring): BrokenReferencesWindow {
  const { t } = useI18n();
  const [back] = useState(() => createBackStore<BrokenJump>());
  const count = useMemo(() => brokenCount(steps), [steps]);
  const repickStep = useCallback(
    (featureId: string): string | null => {
      const feature = doc.timeline.find((f) => f.id === featureId);
      if (!feature) return t("main.brokenReferences.gone");
      const block = editBlockReason({ sketchOpen, commandRunning: isCommandRunning() });
      if (block !== null) return reasonText(t, block);
      const linked = lockedPart(doc, featureId);
      if (linked) return linkedText(t, linked);
      // The dialog of the list closes first; the step starts a moment later, so the focus it moves is not taken away again by the closing (as the body entries of the tree do).
      const start = () => {
        if (feature.type === "sketch") beginSketchRepick(featureId);
        else if (canRepick(feature.type)) repick(featureId, feature.type);
        else openStep(featureId);
      };
      requestAnimationFrame(() => requestAnimationFrame(start));
      return null;
    },
    [doc, t, sketchOpen, isCommandRunning, beginSketchRepick, canRepick, repick, openStep],
  );
  return { back, count, repickStep };
}
