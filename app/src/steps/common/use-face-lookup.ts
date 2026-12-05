// The face lookup of the window as a step kind's pick uses it: the same answer, with the name shortened to the set name where the face is a piece
// of a modelled thread's groove (common/part-name.ts). The timeline is read when a face is looked up, not when the hook renders.
import { useCallback } from "react";
import type { HalfCubeModel } from "../../model/index.ts";
import type { FaceLookup } from "../ui-types.ts";
import { storedFaceName } from "./part-name.ts";

export function useStoredFaceLookup(lookup: FaceLookup, model: HalfCubeModel): FaceLookup {
  return useCallback<FaceLookup>(
    (bodyId, faceId) => {
      const found = lookup(bodyId, faceId);
      return found ? { ...found, name: storedFaceName(found.name, model.document.getSnapshot().timeline) } : undefined;
    },
    [lookup, model],
  );
}
