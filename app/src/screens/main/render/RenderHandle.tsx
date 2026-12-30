// What can be pulled on the model while it is on the screen: the pattern of the selected part in the tab of the surfaces, the lamps in the tab of the light.
import { useCallback } from "react";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { inDocument } from "../../../viewport/document-view.ts";
import type { EntityRef, Viewport } from "../../../viewport/types.ts";
import type { TreeTarget } from "../material-model.ts";
import { useModelView } from "../hooks.ts";
import { SurfaceHandle } from "../surfaces/SurfaceHandle.tsx";
import { commandTarget } from "../surfaces/surface-target.ts";
import { useSurfaces } from "../surfaces/use-surfaces.ts";
import type { ViewGroup } from "../../../viewport/view-group.ts";
import { useDesk } from "./hooks.ts";
import { LampSigns } from "./lights/LampSigns.tsx";
import type { RenderDesk } from "./render-desk.ts";

export interface RenderHandleProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  viewport: Viewport;
  /** The view with the names of the places in it. */
  scene: ViewGroup | null;
  selection: readonly EntityRef[];
  tree: TreeTarget | null;
}

export function RenderHandle(props: RenderHandleProps) {
  const { panel, preview } = useDesk(props.desk), { model, desk, scene } = props;
  if (panel === "surfaces") return <Handle {...props} />;
  // While the turn of a film is shown the lamps go along with it, and nothing is pulled.
  return panel === "light" && !preview && scene ? <LampSigns model={model} desk={desk} scene={scene} /> : null;
}

function Handle({ model, desk, viewport, selection, tree }: Omit<RenderHandleProps, "scene">) {
  const surfaces = useSurfaces(model, selection, tree, desk);
  const { bodies } = useModelView(model);
  const { workspace } = model.commands;
  const placeOf = useCallback((body: string) => workspace.renderPlaces?.()?.find((p) => p.body === body)?.at, [workspace]);
  // A handle of its own for every part of every project: one that is held when the selection changes must not store its value on the next part.
  const key = JSON.stringify([surfaces.doc.documentId, commandTarget(surfaces.target)]);
  return surfaces.values && surfaces.blocked === null ? <SurfaceHandle key={key} viewport={inDocument(viewport)} surfaces={surfaces} bodies={bodies} placeOf={placeOf} /> : null;
}
