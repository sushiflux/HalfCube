// The eyes of the browser node "Ursprung" in the main window, in one place: gives the viewport what the document hides, runs the
// command behind a click on an eye (one undo step, or a hint in the status line when the model is busy), and follows which plane or axis
// the pointer is on in the 3D view so the tree can mark its row.
import { useCallback, useEffect, useMemo, useState } from "react";
import { originVisibilityOf, type OriginVisibility } from "../../document/origin-hidden.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { Viewport } from "../../viewport/index.ts";
import type { Failure } from "./report.tsx";
import type { TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface OriginEyesOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  viewport: Viewport | null;
  /** The parts are apart (exploded view): the origin belongs to their real places, so nothing of it is drawn; the eyes stay as they are. */
  apart: boolean;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface OriginEyes {
  visibility: OriginVisibility;
  /** The origin is drawn: its eye is on and the parts are in their places. */
  drawn: boolean;
  /** The tree row of the plane or axis the pointer is on in the 3D view, or null. */
  hoveredId: string | null;
  /** A click on the eye of a row of the origin: hides what is shown and shows what is hidden. Never throws. */
  toggle: (row: TreeRow) => Promise<void>;
}

export function useOriginEyes({ model, doc, viewport, apart, show, report }: OriginEyesOptions): OriginEyes {
  const { t } = useI18n();
  const hidden = doc.originHidden;
  const visibility = useMemo(() => originVisibilityOf({ originHidden: hidden }), [hidden]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const drawn = visibility.origin && !apart;
  useEffect(() => viewport?.setOriginVisible(drawn), [viewport, drawn]);
  useEffect(() => viewport?.setOriginParts({ planes: visibility.planes, axes: visibility.axes }), [viewport, visibility]);

  useEffect(() => {
    if (!viewport) return;
    return viewport.on("originHover", (hover) => setHoveredId(hover ? (hover.kind === "plane" ? `plane:${hover.plane}` : `axis:${hover.axis}`) : null));
  }, [viewport]);

  const toggle = useCallback(
    async (row: TreeRow) => {
      if (!row.eye || row.eye.covered) return;
      const answer = await model.commands.run("origin.setHidden", { part: row.originPart ?? row.id, hidden: row.eye.shown });
      if (answer.ok) return;
      if (answer.error.code === "busy") {
        show({ text: t("main.tree.eyeBusy"), tone: "warning" });
        return;
      }
      void report({ title: t("main.errors.originEyeTitle", { name: row.label }), code: "HC-MAIN-018", text: t("main.errors.originEyeText"), error: new Error(answer.error.message) });
    },
    [model, show, report, t],
  );

  return { visibility, drawn, hoveredId, toggle };
}
