// What the surface goes on: the body, the bodies or the faces that are selected, or what to do when nothing is.
import { useI18n } from "../../../i18n/runtime.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { targetCount, type AppearanceTargetSet } from "../appearance-model.ts";

export function TargetChip({ target }: { target: AppearanceTargetSet }) {
  const { t } = useI18n();
  const count = targetCount(target);
  const text =
    target.mode === "faces"
      ? count === 1
        ? t("steps.appearance.facesOne", { name: target.bodyName })
        : t("steps.appearance.facesMany", { count, name: target.bodyName })
      : target.names.length === 1
        ? target.names[0]!
        : t("steps.appearance.bodiesMany", { count });
  return (
    <div className="flex min-h-[46px] flex-none items-center gap-2.5 px-3 py-1.5 text-[12.5px]" data-testid="surface-target">
      <span className="flex-none text-muted">{t(target.mode === "faces" ? "steps.appearance.field.targetFaces" : "steps.appearance.field.target")}</span>
      {count === 0 ? (
        <span className="font-medium">{t("steps.appearance.pickHere")}</span>
      ) : (
        <Tip label={target.mode === "faces" ? "" : target.names.length > 1 ? target.names.join(", ") : t("steps.appearance.faceHint")} align="end" fixed className="min-w-0">
          <span className="inline-flex min-h-7 min-w-0 items-center gap-1.5 rounded-ctl border border-primary px-2 py-0.5 text-[13px] leading-[1.25] font-semibold">
            <span className="flex-none text-[16px] text-primary">
              <Glyph name={target.mode === "faces" ? "fFace" : "body"} />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
          </span>
        </Tip>
      )}
    </div>
  );
}
