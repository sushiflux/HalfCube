// The sheet with what the card says before it is stored.
import { useMemo, useState } from "react";
import type { DrawingDimension } from "../../../../document/types.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";

export function useToleranceScene(input: SheetInput | null): { readonly scene: SheetScene | null; readonly preview: (dimension: DrawingDimension | null) => void } {
  const [draft, preview] = useState<DrawingDimension | null>(null);
  const scene = useMemo(() => {
    if (!input || !draft || !input.sheet.dimensions.some((d) => d.id === draft.id)) return null;
    try {
      return buildScene({ ...input, sheet: { ...input.sheet, dimensions: input.sheet.dimensions.map((d) => (d.id === draft.id ? draft : d)) } });
    } catch (error) {
      // A preview that cannot be built leaves the sheet as it was.
      logSheetError(error);
      return null;
    }
  }, [input, draft]);
  return { scene, preview };
}
