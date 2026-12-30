// The ready colours of coloured light as a row of swatches: one of them as the colour of a light, or several of them as the colours of a gradient.
import { useI18n } from "../../../i18n/runtime.ts";
import { brightnessOf } from "../../../lights/world-lights.ts";
import { GLOW_COLOURS } from "../../../materials/glow.ts";
import { linearColor } from "../../../render/light.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";

/** Black or white, whichever is read better on the colour. */
function markOn(color: string): string {
  const { r, g, b } = linearColor(color), own = brightnessOf([r, g, b]);
  return (own + 0.05) / 0.05 >= 1.05 / (own + 0.05) ? "#000" : "#fff";
}

export interface ColourSwatchesProps {
  label: string;
  /** The colours that are picked, "#rrggbb". */
  chosen: readonly string[];
  /** Several are picked at once, each with a check mark; else it is one of them. */
  several?: boolean;
  /** Why a picked one cannot be taken away (too few would be left); undefined: it can. */
  keep?: string | undefined;
  disabled?: boolean;
  onPick: (color: string) => void;
  /** Begins the test ids. */
  testId: string;
}

export function ColourSwatches({ label, chosen, several = false, keep, disabled = false, onPick, testId }: ColourSwatchesProps) {
  const { t } = useI18n();
  const first = GLOW_COLOURS.findIndex((c) => chosen.includes(c.color));
  return (
    <div
      role={several ? "group" : "radiogroup"}
      aria-label={label}
      className="flex flex-wrap justify-between"
      onKeyDown={(event) => {
        const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
        all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
      }}
    >
      {GLOW_COLOURS.map(({ id, color }, i) => {
        const on = chosen.includes(color), stays = on && keep !== undefined, name = t(`steps.appearance.glow.name.${id}`);
        return (
          <Tip key={id} label={stays ? keep : name} fixed align="end">
            <button
              type="button"
              role={several ? "checkbox" : "radio"}
              aria-checked={on}
              aria-label={stays ? `${name}. ${keep}` : name}
              aria-disabled={stays || undefined}
              tabIndex={several || i === Math.max(0, first) ? 0 : -1}
              disabled={disabled}
              onClick={() => {
                if (!stays) onPick(color);
              }}
              data-testid={`${testId}-colour-${id}`}
              className={cx("grid size-7 place-items-center rounded-ctl border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary", stays ? "cursor-default" : "cursor-pointer", on ? "border-fg" : "border-transparent hover:border-line-strong")}
            >
              <i aria-hidden="true" className="grid size-5 place-items-center rounded-[3px] ring-1 ring-black/20" style={{ background: color, color: markOn(color) }}>
                {several && on ? <Glyph name="check" size={14} /> : null}
              </i>
            </button>
          </Tip>
        );
      })}
    </div>
  );
}
