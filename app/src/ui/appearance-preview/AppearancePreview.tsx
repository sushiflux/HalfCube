// The large preview of an appearance: two balls, one on a light and one on a dark ground, and under them its name and its three values (base
// colour, metalness, roughness) as numbers with a bar. The grounds are the same in every theme (a preview must not change with the interface), so
// the same appearance reads the same in all of them. The dialog "Darstellung" and the management dialog both show it.
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../cx.ts";
import { AppearanceSphere } from "./AppearanceSphere.tsx";
import type { SphereLook } from "./render-sphere.ts";

/** The two grounds of the preview as colours of the patch and of the word on it; fixed, not from the theme. */
export const PREVIEW_PATCH = {
  light: { ground: "#f5f7f9", text: "#55606b" },
  dark: { ground: "#10151a", text: "#9fadba" },
} as const;

/** The two patches, side by side, each with its ball. `ball` is the ball's size in CSS pixels, `height` the patch's. */
export function AppearancePatches({ look, ball = 92, height = 112, name }: { look: SphereLook | null; ball?: number; height?: number; name: string | null }) {
  const t = useT();
  return (
    <div className="flex gap-2" data-testid="appearance-patches" role="group" aria-label={name === null ? t("steps.appearance.preview.none") : t("steps.appearance.preview.of", { name })}>
      {(["light", "dark"] as const).map((ground) => (
        <div
          key={ground}
          data-testid={`appearance-patch-${ground}`}
          style={{ height, background: PREVIEW_PATCH[ground].ground }}
          className="relative grid min-w-0 flex-1 place-items-center rounded-card border border-line"
        >
          <AppearanceSphere look={look} size={ball} ground={ground} label={name === null ? undefined : t(ground === "light" ? "steps.appearance.preview.onLight" : "steps.appearance.preview.onDark", { name })} />
          <span style={{ color: PREVIEW_PATCH[ground].text }} className="absolute bottom-[5px] left-2 text-[11px] leading-[14px] font-medium">
            {t(ground === "light" ? "steps.appearance.preview.light" : "steps.appearance.preview.dark")}
          </span>
        </div>
      ))}
    </div>
  );
}

/** A percentage of a value from 0 to 1, as the dialog writes it (a whole number). */
export const percentOf = (value: number): number => Math.round(value * 100);

function ValueColumn({ label, text, bar, none }: { label: string; text: string; bar: number | string | null; none?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold text-muted">{label}</div>
      <div className={cx("text-[13px] leading-5 whitespace-nowrap tabular-nums", none ? "font-medium text-muted" : "font-semibold")}>{text}</div>
      <div className="mt-0.5 h-1 overflow-hidden rounded-[2px] bg-line">
        {bar === null ? null : typeof bar === "number" ? (
          <i className="block h-full bg-primary" style={{ width: `${bar}%` }} />
        ) : (
          <i className="block h-full rounded-[2px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--c-text)_30%,transparent)]" style={{ width: "100%", background: bar }} />
        )}
      </div>
    </div>
  );
}

/** The three values of an appearance in a row of columns; null shows dashes. */
export function AppearanceValues({ look }: { look: SphereLook | null }) {
  const t = useT();
  return (
    <div data-testid="appearance-values" className="grid grid-cols-[1.3fr_1fr_1fr] gap-3">
      <ValueColumn label={t("steps.appearance.value.color")} text={look ? look.color.toUpperCase() : "–"} bar={look ? look.color : null} none={look === null} />
      <ValueColumn label={t("steps.appearance.value.metalness")} text={look ? `${percentOf(look.metalness)} %` : "–"} bar={look ? percentOf(look.metalness) : null} none={look === null} />
      <ValueColumn label={t("steps.appearance.value.roughness")} text={look ? `${percentOf(look.roughness)} %` : "–"} bar={look ? percentOf(look.roughness) : null} none={look === null} />
    </div>
  );
}

export interface AppearancePreviewProps {
  look: SphereLook | null;
  /** The name under the balls; null: nothing chosen. */
  name: string | null;
  /** Show the three values under the name (the management dialog shows its sliders instead). */
  values?: boolean;
  ball?: number;
  height?: number;
}

/** The whole preview: the two patches, the name and (unless `values` is false) the three values. */
export function AppearancePreview({ look, name, values = true, ball, height }: AppearancePreviewProps) {
  const t = useT();
  return (
    <div data-testid="appearance-preview" data-chosen={look ? "" : undefined}>
      <AppearancePatches look={look} name={name} {...(ball === undefined ? {} : { ball })} {...(height === undefined ? {} : { height })} />
      <div data-testid="appearance-preview-name" className={cx("mt-2 min-h-[18px] leading-[1.3]", name === null ? "font-medium text-muted" : "font-semibold")}>
        {name ?? t("steps.appearance.preview.empty")}
      </div>
      {values ? <div className="mt-2"><AppearanceValues look={look} /></div> : null}
    </div>
  );
}
