// The exploded view in the window: gives it what the window shows, opens and closes it, saves what was dragged by hand, and lets it go together as soon as something
// else needs the real places: a sketch, a function, a choice of a plane or a target, a moving connection, another active component, or a change of what is built.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ExplodeNode } from "../../assembly/explode-scene.ts";
import type { JointFrames } from "../../assembly/joint-frames.ts";
import { componentOf } from "../../document/components.ts";
import { explodeHandOffsets, type ExplodeChange } from "../../document/explode-offsets.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { BodyView } from "../../model/index.ts";
import { placeNames } from "../../model/occurrence-edit.ts";
import type { ScenePlaces } from "../../viewport/placed-content.ts";
import type { ViewGroup } from "../../viewport/view-group.ts";
import type { ExplodeBarProps } from "./ExplodePanel.tsx";
import { buildKeyOf, ExplodeView } from "./explode-view.ts";
import type { StatusMessage } from "./use-status-line.ts";

/** The view itself, whether it is on and whether something is out of its place. For the top of the window: what is drawn on the bodies pauses while they are apart. */
export function useExplodeView(): { view: ExplodeView; on: boolean; apart: boolean } {
  const [view] = useState(() => new ExplodeView());
  const on = useSyncExternalStore(view.subscribe, view.isOn);
  const apart = useSyncExternalStore(view.subscribe, view.isApart);
  useEffect(() => () => view.dispose(), [view]);
  return useMemo(() => ({ view, on, apart }), [view, on, apart]);
}

export interface ExplodeOptions {
  view: ExplodeView;
  on: boolean;
  model: HalfCubeModelImpl;
  viewport: ViewGroup | null;
  doc: HalfCubeDocument;
  places: ScenePlaces;
  active: string;
  activePath: string;
  bodies: readonly BodyView[];
  frames: ReadonlyMap<string, JointFrames>;
  /** Something is under way that works with the real places. */
  busy: boolean;
  show: (message: StatusMessage) => void;
  onEscape: () => void;
}

export interface ExplodeApi {
  bar: ExplodeBarProps;
  save: (change: ExplodeChange, node: ExplodeNode, along: boolean) => Promise<void>;
  sayFixed: (node: ExplodeNode) => void;
}

export function useExplode({ view, on, model, viewport, doc, places, active, activePath, bodies, frames, busy, show, onEscape }: ExplodeOptions): ExplodeApi {
  const { t } = useI18n();
  const boxes = useMemo(() => new Map(bodies.map((b) => [b.id, b.bbox])), [bodies]);
  const boxOf = useCallback((body: string) => boxes.get(body), [boxes]);
  const input = useMemo(() => ({ viewport, doc, places, active: { component: active, path: activePath }, boxOf, frames }), [viewport, doc, places, active, activePath, boxOf, frames]);

  // Before the next picture: a change of what is built, or something that starts, never meets bodies that are out of their places.
  const built = useMemo(() => [active, activePath, ...buildKeyOf(doc)], [doc, active, activePath]);
  const seen = useRef(built);
  useLayoutEffect(() => {
    const changed = built.some((v, i) => v !== seen.current[i]);
    seen.current = built;
    if (busy || changed) view.collapse();
  }, [view, built, busy]);
  // The view gets its places in a layout effect and its bodies in an effect; both put everything where it belongs, so both are followed.
  useLayoutEffect(() => view.update(input));
  useEffect(() => view.update(input));

  const nameOf = useCallback(
    (node: ExplodeNode): string => {
      const now = model.document.getSnapshot();
      const part = componentOf(now, node.component);
      if (node.kind === "body") return part?.bodies.find((b) => b.id === node.body)?.name ?? node.id;
      return placeNames(now).get(node.path.split("/").at(-1) ?? "") ?? part?.name ?? node.component;
    },
    [model],
  );
  const save = useCallback(
    async (change: ExplodeChange, node: ExplodeNode, along: boolean): Promise<void> => {
      const answer = await model.commands.run(
        "explode.setOffsets",
        {
          occurrences: [...(change.occurrences ?? [])].map(([occurrence, offset]) => ({ occurrence, offset })),
          bodies: [...(change.bodies ?? [])].map(([body, offset]) => ({ body, offset })),
        },
        { source: "ui" },
      );
      view.setDrag(null, model.document.getSnapshot());
      if (!answer.ok) return show({ text: t("steps.explode.tooFar"), tone: "warning" });
      const name = nameOf(node);
      show({ text: t(along ? "steps.explode.draggedWith" : "steps.explode.dragged", { name }), tone: "info" });
    },
    [model, view, show, nameOf, t],
  );
  const sayFixed = useCallback((node: ExplodeNode) => show({ text: t("steps.explode.fixed", { name: nameOf(node) }), tone: "info" }), [show, nameOf, t]);

  const onToggle = useCallback(() => {
    if (view.isOn() && !view.get().closing) return view.close();
    if (!view.open()) show({ text: t("steps.explode.nothing"), tone: "warning" });
  }, [view, show, t]);
  const onReset = useCallback(() => {
    void model.commands.run("explode.reset", {}, { source: "ui" }).then((answer) => {
      if (answer.ok) show({ text: t("steps.explode.resetDone"), tone: "info" });
    });
  }, [model, show, t]);
  const canReset = useMemo(() => explodeHandOffsets(doc) > 0, [doc]);
  return { bar: { view, on, busy, onToggle, canReset, onReset, onEscape }, save, sayFixed };
}
