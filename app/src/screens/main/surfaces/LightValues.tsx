// How bright a light is and its colour (a white light from warm to cold, or any colour): the same sliders for a part that gives off light, for a lamp and for a group
// of lights. What a value is for is up to the caller; here it is only shown and set.
import { useRef, useState } from "react";
import { localeOf } from "../../../i18n/registry.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import { GLOW_COLOURS, KELVIN_DEFAULT, KELVIN_MAX, KELVIN_MIN, KELVIN_STEP, kelvinColor, kelvinOfColor } from "../../../materials/glow.ts";
import { hexToHsv, hsvToHex } from "../../../ui/colour-picker/colour-model.ts";
import { Segmented } from "../../../ui/Segmented.tsx";
import { evenScale, SetupSlider } from "../render/SetupSlider.tsx";
import { ColourSwatches } from "./ColourSwatches.tsx";
import { glowScale } from "./glow-model.ts";
import type { GlowValue } from "./use-surfaces.ts";

const WARMTH = evenScale({ min: KELVIN_MIN, max: KELVIN_MAX, step: KELVIN_STEP });
/** The track of the warmth slider in the colours it stands for. */
const WARMTH_TRACK = `linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map((at) => `${kelvinColor(KELVIN_MIN + at * (KELVIN_MAX - KELVIN_MIN))} ${at * 100}%`).join(", ")})`;
const HUE = evenScale({ min: 0, max: 360, step: 5 });
const SATURATION = evenScale({ min: 0, max: 100, step: 5 });
const HUE_TRACK = "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";
/** The coloured light a part gets first. */
const FIRST_COLOUR = GLOW_COLOURS[4].color;

export type LightTone = "white" | "coloured";

export interface LightValuesProps {
  /** What the values belong to: another one starts with its own kind of light. */
  of: string;
  /** Undefined: it differs within what they belong to. */
  color: string | undefined;
  strength: number | undefined;
  tone: LightTone | "mixed";
  /** False: another control sets the brightness. */
  bright?: boolean;
  /** Stands for "Lichtfarbe". */
  colourLabel?: string;
  /** Something else sets the colour: this line stands for its controls and says what. */
  colourBy?: string;
  disabled?: boolean;
  onPreview: (change: GlowValue) => void;
  onCommit: (change: GlowValue) => void;
  /** A held slider went away: what onPreview showed goes too. */
  onCancel: () => void;
  /** Begins the test ids of all of it. */
  testId: string;
}

export function LightValues({ of, color, strength, tone, bright = true, colourLabel, colourBy, disabled = false, onPreview, onCommit, onCancel, testId }: LightValuesProps) {
  const { t, language } = useI18n();
  /** The white and the coloured light the user last switched away from, for the way back. */
  const white = useRef(KELVIN_DEFAULT), colour = useRef<string>(FIRST_COLOUR);
  // What the user chose for this target: a pale coloured light reads like a white one, and the sliders must not change under his hand.
  const [picked, setPicked] = useState<{ of: string; mode: LightTone } | null>(null);
  const mode: LightTone | null = picked?.of === of ? picked.mode : tone === "mixed" ? null : tone;
  const kelvin = color === undefined ? undefined : (kelvinOfColor(color) ?? undefined);
  const hsv = color === undefined ? null : hexToHsv(color);
  const hue = hsv === null ? undefined : Math.round(hsv[0]), saturation = hsv === null ? undefined : Math.round(hsv[1] * 100);
  const number = (value: number): string => value.toLocaleString(localeOf(language));
  const mixed = t("steps.appearance.glow.mixed"), label = colourLabel ?? t("steps.appearance.glow.colour");
  const made = (h: number, s: number): string => hsvToHex([h % 360, s / 100, 1]);
  const choose = (next: LightTone): void => {
    if (next === mode) return;
    if (mode === "white" && kelvin !== undefined) white.current = kelvin;
    if (mode === "coloured" && color !== undefined) colour.current = color;
    setPicked({ of, mode: next });
    onCommit({ color: next === "white" ? kelvinColor(white.current) : colour.current });
  };
  return (
    <div className="flex flex-col gap-2">
      {bright ? (
        <SetupSlider
          label={t("steps.appearance.glow.brightness")}
          ends={[t("steps.appearance.glow.darker"), t("steps.appearance.glow.brighter")]}
          scale={glowScale}
          from={glowScale.min}
          value={strength}
          text={strength === undefined ? mixed : number(strength)}
          disabled={disabled}
          onPreview={(to) => onPreview({ strength: to })}
          onCommit={(to) => onCommit({ strength: to })}
          onCancel={onCancel}
          testId={`${testId}-strength`}
        />
      ) : null}
      {colourBy !== undefined ? (
        <p className="text-[12px] leading-[1.4] text-muted" data-testid={`${testId}-colour-by`}>
          {colourBy}
        </p>
      ) : (
        <>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-medium">{label}</span>
          <span className="ml-auto flex items-center gap-2">
            {mode === null ? <span data-testid={`${testId}-mixed`} className="text-[12px] text-muted">{mixed}</span> : null}
            <Segmented<LightTone | "">
              label={label}
              value={mode ?? ""}
              size="sm"
              orientation="horizontal"
              options={[
                { value: "white", label: t("steps.appearance.glow.white"), testId: `${testId}-white` },
                { value: "coloured", label: t("steps.appearance.glow.colourful"), testId: `${testId}-coloured` },
              ]}
              onChange={(next) => {
                if (!disabled && next !== "") choose(next);
              }}
            />
          </span>
        </div>
        {mode === "coloured" ? (
          <>
            <SetupSlider
              label={t("steps.appearance.glow.hue")}
              ends={[number(0) + "°", number(360) + "°"]}
              track={HUE_TRACK}
              scale={HUE}
              from={0}
              value={hue}
              text={hue === undefined ? mixed : t("steps.appearance.glow.degrees", { value: number(hue) })}
              disabled={disabled}
              onPreview={(h) => {
                setPicked({ of, mode });
                onPreview({ color: made(h, saturation ?? 100) });
              }}
              onCommit={(h) => onCommit({ color: made(h, saturation ?? 100) })}
              onCancel={onCancel}
              testId={`${testId}-hue`}
            />
            {/* Without one hue there is nothing to make paler: it would give all of them the same colour. */}
            <SetupSlider
              label={t("steps.appearance.glow.saturation")}
              ends={[t("steps.appearance.glow.pale"), t("steps.appearance.glow.vivid")]}
              track={`linear-gradient(90deg,#fff,${made(hue ?? 0, 100)})`}
              scale={SATURATION}
              from={100}
              value={saturation}
              text={saturation === undefined ? mixed : t("steps.appearance.glow.percent", { value: number(saturation) })}
              disabled={disabled || hue === undefined}
              onPreview={(s) => {
                setPicked({ of, mode });
                onPreview({ color: made(hue!, s) });
              }}
              onCommit={(s) => onCommit({ color: made(hue!, s) })}
              onCancel={onCancel}
              testId={`${testId}-saturation`}
            />
            <ColourSwatches label={label} chosen={color === undefined ? [] : [color]} disabled={disabled} onPick={(ready) => onCommit({ color: ready })} testId={testId} />
          </>
        ) : (
          <SetupSlider
            label={t("steps.appearance.glow.warmth")}
            ends={[t("steps.appearance.glow.warm"), t("steps.appearance.glow.cold")]}
            track={WARMTH_TRACK}
            scale={WARMTH}
            from={KELVIN_DEFAULT}
            value={kelvin}
            text={kelvin === undefined ? mixed : t("steps.appearance.glow.kelvin", { value: number(kelvin) })}
            disabled={disabled}
            onPreview={(k) => onPreview({ color: kelvinColor(k) })}
            onCommit={(k) => onCommit({ color: kelvinColor(k) })}
            onCancel={onCancel}
            testId={`${testId}-kelvin`}
          />
        )}
        </>
      )}
    </div>
  );
}
