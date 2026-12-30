// The tab "Erscheinungsbild" beside the model in the render workspace: what is selected, the surfaces as tiles, whether it gives off light, and how the pattern lies.
// The light and the pattern share the lower area of a fixed height, so nothing above moves when the sliders of the light unfold. In a window too low for all of
// it the panel below the tabs scrolls as a whole.
import { useEffect, useMemo } from "react";
import { useI18n } from "../../../i18n/runtime.ts";
import { shippedLibrary } from "../../../materials/shipped.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { targetCount } from "../appearance-model.ts";
import { GlowSwitch, GlowValues } from "./GlowSection.tsx";
import { PatternValues } from "./PatternValues.tsx";
import { SurfaceTiles } from "./SurfaceTiles.tsx";
import { TargetChip } from "./TargetChip.tsx";
import type { Surfaces } from "./use-surfaces.ts";

export function SurfacePanel({ model, surfaces }: { model: HalfCubeModelImpl; surfaces: Surfaces }) {
  const { t } = useI18n();
  const library = useMemo(() => shippedLibrary(), []);
  const { doc, target, values, blocked, failure } = surfaces;
  // A slider that is still held when the panel goes away leaves no half change behind; what was let go of is stored all the same.
  const { surfaceEditor } = model;
  useEffect(() => () => surfaceEditor.cancel(), [surfaceEditor]);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="surface-panel">
      <ScrollArea className="flex-1" viewportClassName="flex flex-col" edgeCues data-testid="surface-scroll">
        <TargetChip target={target} />
        <div className="flex min-h-[170px] flex-[1_0_170px] flex-col">
          <SurfaceTiles
            doc={doc}
            library={library}
            pictures={model.surfacePictures}
            marks={surfaces.marks}
            onChoose={surfaces.choose}
            onFile={surfaces.takeFile}
            blocked={blocked}
            noneTip={t(target.mode === "faces" ? "steps.appearance.noneNoteFaces" : "steps.appearance.noneNoteBody")}
            net={surfaces.net}
            onRemove={surfaces.remove}
            className="flex-1"
          />
        </div>
        <GlowSwitch surfaces={surfaces} />
        <div className="flex min-h-[150px] flex-[0_1000_240px] flex-col">
          <ScrollArea className="flex-1" viewportClassName="overscroll-auto!" data-testid="surface-values">
            <GlowValues surfaces={surfaces} />
            <PatternValues
              settings={doc.settings}
              values={values}
              sizeRange={surfaces.range}
              note={targetCount(target) === 0 ? "" : t("steps.appearance.pattern.smooth")}
              disabled={blocked !== null}
              onPreview={surfaces.preview}
              onCommit={surfaces.commit}
              onCancel={surfaces.cancel}
              onReset={surfaces.reset}
            />
          </ScrollArea>
        </div>
      </ScrollArea>
      {failure ? (
        <div className="absolute inset-x-2 top-2 z-10">
          <ErrorNotice headline={failure.headline} code={failure.code} details={failure.details} reportable="small" close={{ label: t("main.render.dismiss"), onClick: surfaces.dismiss, testId: "surface-failure-close" }} data-testid="surface-failure" />
        </div>
      ) : null}
    </div>
  );
}
