// The model's engine side as the primitive commands need it: the store and the preview of the model (model/preview-host.ts); a model without
// an engine side is a clear error.
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf } from "../../model/preview-host.ts";
import type { PrimitiveHost } from "./start.ts";

export function hostOf(model: HalfCubeModel, names: PrimitiveHost["names"]): PrimitiveHost {
  const host = editorHostOf(model, "a primitive step");
  return { store: host.store, sync: host.sync, names };
}
