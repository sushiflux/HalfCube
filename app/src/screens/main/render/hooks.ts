// The stores of the render workspace as React state.
import { useSyncExternalStore } from "react";
import { renderSetupOf } from "../../../document/render-setup.ts";
import type { RenderSetup } from "../../../document/types.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { ProjectPicture } from "../../../render/pictures.ts";
import type { RenderState } from "../../../render/session.ts";
import type { OwnLightState } from "../../../surroundings/own-light.ts";
import type { SurroundingsPixels } from "../../../surroundings/prepare.ts";
import { useDocument } from "../hooks.ts";
import type { RenderDesk, RenderDeskState } from "./render-desk.ts";

export const useDesk = (desk: RenderDesk): RenderDeskState => useSyncExternalStore(desk.subscribe, desk.getState);
export const useRenderSession = (model: HalfCubeModelImpl): RenderState => useSyncExternalStore(model.render.subscribe, model.render.getState);
export const usePictures = (model: HalfCubeModelImpl): readonly ProjectPicture[] => useSyncExternalStore(model.pictures.subscribe, model.pictures.list);

/** The setup as it is shown: a value that is being dragged goes before the stored one. */
export function useRenderSetup(model: HalfCubeModelImpl, desk: RenderDesk): Readonly<RenderSetup> {
  const doc = useDocument(model);
  const { draft } = useDesk(desk);
  return draft ?? renderSetupOf(doc);
}

/** The picture of the user that gives the light, for a panel: its name, a small picture of it, whether a file is being read, and why the last one was not taken. */
export const useOwnLight = (model: HalfCubeModelImpl): OwnLightState => useSyncExternalStore(model.ownLight.subscribe, model.ownLight.getState);

/** The pixels of that picture for the 3D view; null: there is none, or it is still being read. */
export const useLightPicture = (model: HalfCubeModelImpl, checksum: string | undefined): SurroundingsPixels["view"] | null =>
  useSyncExternalStore(
    (listener) => model.surroundings.onReady(listener),
    () => {
      const look = checksum === undefined ? null : model.surroundings.get(checksum);
      return look?.state === "ready" ? look.pixels.view : null;
    },
  );
