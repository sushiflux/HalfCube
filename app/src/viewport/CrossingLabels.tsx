// The crossings of the construction dialog "Schnittpunkt k von n" over the 3D view: the chosen crossing has a halo and a ring in
// the selection colour and its number beside it, the others a small rhombus in the colour of construction geometry with their number, quiet. The view says
// where they are on the screen (PaneViewport.overlayMarks, from crossing-marks.ts); the layer takes no pointer events.
import { useViewTokens } from "../theme/line-styles-runtime.ts";
import { useOverlayMarks } from "./CoordinateSystemLabels.tsx";
import type { SceneId } from "./scene-id.ts";
import type { PaneViewport } from "./types.ts";

export interface CrossingLabelsProps {
  viewport: PaneViewport<SceneId>;
}

export function CrossingLabels({ viewport }: CrossingLabelsProps) {
  // The line colours with the user's own ones (selection, construction geometry).
  const tokens = useViewTokens();
  const { crossings } = useOverlayMarks(viewport);
  if (crossings.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="crossing-labels" aria-hidden="true">
      {crossings.map((c) => (
        <span key={`${c.number}${c.chosen ? "c" : ""}`} data-testid={`crossing-${c.number}`} data-chosen={c.chosen || undefined} className="absolute" style={{ left: c.x, top: c.y }}>
          {c.chosen ? (
            <>
              <span className="absolute rounded-full" style={{ left: -13, top: -13, width: 26, height: 26, background: tokens.selection, opacity: 0.22 }} />
              <span className="absolute rounded-full" style={{ left: -9, top: -9, width: 18, height: 18, boxSizing: "border-box", border: `3px solid ${tokens.selection}` }} />
            </>
          ) : (
            <span className="absolute" style={{ left: -6, top: -6, width: 12, height: 12, background: tokens.datum, transform: "rotate(45deg) scale(0.72)" }} />
          )}
          <span
            className="absolute -translate-x-1/2 leading-none font-semibold select-none"
            style={{ top: c.chosen ? -32 : -26, fontSize: c.chosen ? 14 : 11, color: c.chosen ? tokens.selection : tokens.text }}
          >
            {c.number}
          </span>
        </span>
      ))}
    </div>
  );
}
