// The letters and the name of the user coordinate systems over the 3D view: a round disc with X, Y or Z beyond the end of each axis and a
// permanent tag with the name of the system at its origin; a single hovered or selected part is named behind the name ("Koordinatensystem 1 · X-Achse").
// A DOM layer over the view like OriginAxisLabels: the view says where the parts are on the screen (PaneViewport.overlayMarks, built by
// coordinate-system-view.ts after every draw) and in which state; the layer takes no pointer events, so clicks and drags reach the view.
//
// The letters are always X, Y and Z: the setting "Beschriftung der Achsen" (view initials or X, Y, Z) is for the navigator and the origin axes, whose words
// name the directions of the model; the axes of a coordinate system that is turned point nowhere in particular, so view words would be wrong there.
// The disc colour comes from the theme like the discs of the axis navigator (discColours: the letter reaches 4.5:1, in the high-contrast theme 7:1).
import { useSyncExternalStore } from "react";
import { useT } from "../i18n/runtime.ts";
import type { MessageKey } from "../i18n/types.ts";
import { useViewTokens } from "../theme/line-styles-runtime.ts";
import { useTheme } from "../theme/runtime.ts";
import { getTheme } from "../theme/themes.ts";
import type { SystemAxisKey, SystemMark } from "./coordinate-system-view.ts";
import type { CoordinateSystemPart } from "./construction-pick.ts";
import { discColours } from "./navigator-model.ts";
import type { SceneId } from "./scene-id.ts";
import type { OverlayMarks, PaneViewport } from "./types.ts";

/** The disc is this wide (CSS px). */
const DISC_PX = 17;

const PART_WORD: Record<CoordinateSystemPart, MessageKey> = {
  xy: "steps.coordinateSystem.partPlaneXy",
  xz: "steps.coordinateSystem.partPlaneXz",
  yz: "steps.coordinateSystem.partPlaneYz",
  x: "steps.coordinateSystem.partAxisX",
  y: "steps.coordinateSystem.partAxisY",
  z: "steps.coordinateSystem.partAxisZ",
  origin: "steps.coordinateSystem.partOrigin",
};

/** The marks of a view, kept up to date while it draws. */
export function useOverlayMarks(viewport: PaneViewport<SceneId>): OverlayMarks {
  // overlayMarks() keeps its object while nothing changed, so it is a stable snapshot.
  return useSyncExternalStore(
    (listener) => viewport.onOverlayMarks(listener),
    () => viewport.overlayMarks(),
  );
}

export interface CoordinateSystemLabelsProps {
  viewport: PaneViewport<SceneId>;
}

export function CoordinateSystemLabels({ viewport }: CoordinateSystemLabelsProps) {
  const t = useT();
  const { theme } = useTheme();
  const look = getTheme(theme);
  // The line colours with the user's own ones (axes, hover, selection).
  const tokens = useViewTokens();
  const { systems } = useOverlayMarks(viewport);
  const axisToken: Record<SystemAxisKey, string> = { x: tokens.axisX, y: tokens.axisY, z: tokens.axisZ };
  const tagText = (mark: SystemMark): string => (mark.name === null ? "" : mark.part === null ? mark.name : `${mark.name} · ${t(PART_WORD[mark.part])}`);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="coordinate-system-labels">
      {systems.map((mark) => (
        <div key={mark.step} data-testid={`ucs-${mark.step}`} data-part={mark.part ?? undefined}>
          {mark.discs.map((d) => {
            const fill = d.state === "rest" ? axisToken[d.axis] : d.state === "hover" ? tokens.hover : tokens.selection;
            const colours = discColours(fill, tokens.surface, tokens.text, look.highContrast);
            return (
              <span
                key={d.axis}
                role="img"
                aria-label={t(PART_WORD[d.axis])}
                data-testid={`ucs-${mark.step}-disc-${d.axis}`}
                data-axis={d.axis}
                data-state={d.state}
                className="absolute grid place-items-center rounded-full text-[11.5px] leading-none font-bold select-none"
                style={{ left: d.x - DISC_PX / 2, top: d.y - DISC_PX / 2, width: DISC_PX, height: DISC_PX, background: colours.fill, color: colours.letter }}
              >
                {d.axis.toUpperCase()}
              </span>
            );
          })}
          {mark.name !== null ? (
            <span
              data-testid={`ucs-${mark.step}-tag`}
              className="absolute rounded-[4px] border border-line-strong bg-surface px-[7px] py-[2px] text-[11px] leading-[1.35] font-medium whitespace-nowrap text-fg select-none"
              style={{ left: mark.origin.x + 12, top: mark.origin.y + 20 }}
            >
              {tagText(mark)}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
