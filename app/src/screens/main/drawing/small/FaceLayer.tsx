// While the tool for dimensions is on and nothing is picked yet: a click on a flat face writes its thickness. This lies under the edges, so an edge wins wherever
// there is one; the faces are also reachable with Tab.
import { useMemo, useRef, type PointerEvent } from "react";
import type { DrawingSheet } from "../../../../document/types.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { BodyView } from "../../../../model/editors.ts";
import { viewOnPaper } from "../edit/sheet-geometry.ts";
import { facesSeen } from "./face-pick.ts";
import type { SmallEdit } from "./use-small.ts";

/** The most faces the keyboard walks along on one sheet. */
const MOST_FACES = 60;

export interface FaceLayerProps {
  t: Translate;
  small: SmallEdit;
  scene: SheetScene;
  sheet: DrawingSheet;
  input: SheetInput;
  bodies: readonly BodyView[];
  k: number;
  viewName: (id: string) => string;
}

export function FaceLayer({ t, small, scene, sheet, input, bodies, k, viewName }: FaceLayerProps) {
  const svg = useRef<SVGSVGElement>(null);
  const faces = useMemo(() => {
    const found: { view: string; face: ReturnType<typeof facesSeen>[number]; x: number; y: number }[] = [];
    for (const view of sheet.views) {
      if (view.off || view.shorten) continue;
      const paper = viewOnPaper(scene, input, view.id);
      if (!paper) continue;
      for (const face of facesSeen(view, input.answers.bodies, bodies, MOST_FACES - found.length)) found.push({ view: view.id, face, ...paper.at(face.spot.u, face.spot.v) });
    }
    return found;
  }, [sheet, scene, input, bodies]);

  const onPointerDown = (view: string) => (event: PointerEvent<SVGRectElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const rect = svg.current!.getBoundingClientRect();
    small.thickness(view, { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k });
  };

  return (
    <svg
      ref={svg}
      data-testid="sheet-faces"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none" }}
    >
      {[...scene.views].map(([id, box]) => (
        <rect key={id} {...box} fill="transparent" data-testid={`sheet-face-area-${id}`} style={{ pointerEvents: "all" }} onPointerDown={onPointerDown(id)} />
      ))}
      {faces.map(({ view, face, x, y }, index) => (
        <circle
          key={`${view}:${face.at.body}:${(face.at.path ?? []).join("/")}:${face.face}`}
          cx={x}
          cy={y}
          r={7 / k}
          tabIndex={0}
          role="button"
          aria-label={t("main.drawingWorkspace.small.face", { number: index + 1, view: viewName(view) })}
          data-testid="sheet-face"
          strokeWidth={2}
          className="fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] focus-visible:fill-[rgb(31_117_174/0.3)] focus-visible:stroke-[#1f75ae]"
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            small.thicknessOf(view, face, face.spot);
          }}
        />
      ))}
    </svg>
  );
}
