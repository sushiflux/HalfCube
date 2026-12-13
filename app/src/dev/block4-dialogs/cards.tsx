// The cards of the sketch column (hint line, the switches of a tool, "Verknüpfung lösen", "Projektion entfernen") side by side, so the three can be compared by eye in every
// theme. The hint line and the switches are drawn here with the classes of SketchMode.tsx and SketchToolOptions.tsx (the real ones need a sketch session).
import { useT } from "../../i18n/runtime.ts";
import { RemoveProjectionCardView, UnlinkCardView } from "../../screens/sketch/project/UnlinkCard.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import type { GalleryVariants } from "./registry.tsx";

function Column() {
  const t = useT();
  return (
    <div data-testid="sketchcards-dialog" className="pointer-events-none absolute top-10 left-3 z-[3] flex max-w-[calc(100%-176px)] flex-col items-start gap-2">
      <div className="pointer-events-auto flex items-center gap-2 rounded-ctl border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium shadow-card">
        <span className="text-[16px] text-primary">
          <Glyph name="pencil" />
        </span>
        <span>{t("sketch.prompt.select")}</span>
      </div>
      <div role="group" className="pointer-events-auto flex flex-col rounded-ctl border border-line-strong bg-surface px-3 py-0.5 shadow-card">
        <Checkbox checked onChange={() => undefined} tone="text" label={t("sketch.transform.copy")} className="h-7 text-[12.5px]" />
      </div>
      <div className="pointer-events-none flex flex-wrap items-start gap-2">
        <UnlinkCardView label={t("sketch.project.unlink")} hint={t("sketch.project.unlinkHint")} onUnlink={() => undefined} />
        <RemoveProjectionCardView label={t("sketch.project.remove")} hint={t("sketch.project.removeHint")} onRemove={() => undefined} />
      </div>
    </div>
  );
}

export const cardVariants: GalleryVariants = { cards: () => <Column /> };
