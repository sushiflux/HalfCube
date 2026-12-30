// The colours of a light group: "Ohne" (every light in its own colour, or all given one) or a still colour gradient along the row of its lights, each choice with a
// small strip that shows it. While the gradient is on, it sets the colours and the control that gives all of them one colour is not there.
import { useState } from "react";
import { MAX_GRADIENT_COLORS, MIN_GRADIENT_COLORS } from "../../../../document/lights.ts";
import type { LightGradient } from "../../../../document/types.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { colorAt } from "../../../../lights/gradient.ts";
import type { LightEntry, LightGroupEntry } from "../../../../lights/index.ts";
import { GLOW_COLOURS } from "../../../../materials/glow.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { LightValues } from "../../surfaces/LightValues.tsx";
import { ColourSwatches } from "../../surfaces/ColourSwatches.tsx";
import { sharedColour } from "./light-model.ts";
import type { Lights } from "./use-lights.ts";

const [, ORANGE, , , BLUE, VIOLET] = GLOW_COLOURS;
/** What a gradient starts with: from a warm end over violet to a cool one. */
export const FIRST_GRADIENT: LightGradient = { colors: [ORANGE.color, VIOLET.color, BLUE.color] };
const DIODES = 8;

export function GroupColour({ group, entries, lights }: { group: LightGroupEntry; entries: readonly LightEntry[]; lights: Lights }) {
  const { t, language } = useI18n();
  const { actions } = lights, { gradient } = group, { color, tone } = sharedColour(entries);
  /** The gradient the user last switched away from, for the way back (the host keys this component by the group). */
  const [kept, setKept] = useState<LightGradient>(FIRST_GRADIENT);
  const set = (next: LightGradient | undefined): void => void actions.commit({ command: "lightGroup.setGradient", params: { group: group.id, ...(next ? { gradient: next } : {}) } });
  const heading = t("main.lights.groupLook");

  const choose = (on: boolean): void => {
    if (on === (gradient !== undefined)) return;
    if (gradient) setKept(gradient);
    set(on ? kept : undefined);
  };
  const pick = (picked: string): void => {
    const colors = gradient!.colors.includes(picked) ? gradient!.colors.filter((c) => c !== picked) : [...gradient!.colors, picked].slice(-MAX_GRADIENT_COLORS);
    set({ ...gradient!, colors });
  };
  const shown = gradient ?? kept;
  const own = Array.from({ length: DIODES }, (_, i) => entries[Math.floor((i * entries.length) / DIODES)]!.color);
  const run = Array.from({ length: DIODES }, (_, i) => colorAt(shown.colors, shown.reversed ? 1 - i / (DIODES - 1) : i / (DIODES - 1)));

  return (
    <div className="flex flex-col gap-2" data-testid="group-colour">
      <span className="text-[12.5px] font-medium">{heading}</span>
      <div
        role="radiogroup"
        aria-label={heading}
        className="grid grid-cols-2 gap-2"
        onKeyDown={(event) => {
          if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          const other = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")].find((el) => el !== document.activeElement);
          other?.focus();
          other?.click();
        }}
      >
        <ColourTile name={t("main.lights.noGradient")} colours={own} on={!gradient} onChoose={() => choose(false)} testId="group-gradient-none" />
        <ColourTile name={t("main.lights.gradient")} colours={run} on={gradient !== undefined} onChoose={() => choose(true)} testId="group-gradient-on" />
      </div>
      {gradient ? (
        <>
          <p className="text-[12px] leading-[1.4] text-muted" data-testid="group-gradient-note">
            {t("main.lights.gradientNote")}
          </p>
          <div className="-mr-2 flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-[12.5px] font-medium">{t("main.lights.gradientColours")}</span>
            <button
              type="button"
              className="ml-auto flex h-7 cursor-pointer items-center gap-1.5 rounded-ctl px-2 text-[12.5px] font-medium hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary"
              data-testid="group-gradient-reverse"
              onClick={() => set({ colors: gradient.colors, ...(gradient.reversed ? {} : { reversed: true }) })}
            >
              <Glyph name="flipSide" size={15} />
              {t("main.lights.gradientReverse")}
            </button>
          </div>
          <ColourSwatches label={t("main.lights.gradientColours")} chosen={gradient.colors} several keep={gradient.colors.length <= MIN_GRADIENT_COLORS ? t("main.lights.gradientFew") : undefined} onPick={pick} testId="group-gradient" />
        </>
      ) : (
        <LightValues
          of={group.id}
          color={color}
          strength={undefined}
          tone={tone}
          bright={false}
          colourLabel={t("main.lights.groupColour")}
          onPreview={(v) => v.color !== undefined && actions.preview({ command: "lightGroup.setColor", params: { group: group.id, color: v.color, language } })}
          onCommit={(v) => v.color !== undefined && void actions.commit({ command: "lightGroup.setColor", params: { group: group.id, color: v.color, language } })}
          onCancel={actions.cancel}
          testId="group"
        />
      )}
    </div>
  );
}

/** One choice with a still picture of an LED strip in these colours; the chosen one has the accent line on its left edge. */
function ColourTile({ name, colours, on, onChoose, testId }: { name: string; colours: readonly string[]; on: boolean; onChoose: () => void; testId: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      tabIndex={on ? 0 : -1}
      onClick={onChoose}
      data-testid={testId}
      className={cx("relative cursor-pointer overflow-hidden rounded-ctl border border-line text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary", on ? "bg-surface" : "hover:border-line-strong")}
    >
      {/* A picture of a strip in the dark, so it looks the same in both themes. */}
      <span aria-hidden="true" className="flex h-10 items-start justify-between bg-[#171b22] px-2 pt-2.5">
        {colours.map((c, i) => (
          <i key={i} className="block h-1.5 w-2 rounded-[1px]" style={{ background: c, boxShadow: `0 0 4px ${c}, 0 9px 11px 2px ${c}66` }} />
        ))}
      </span>
      <span className={cx("block py-1 pr-1 pl-2.5 text-[12.5px] leading-4", on ? "font-semibold" : "font-medium")}>{name}</span>
      {on ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" /> : null}
    </button>
  );
}
