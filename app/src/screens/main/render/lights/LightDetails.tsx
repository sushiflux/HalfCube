// What can be set of the chosen light, unfolded under its row: how bright and in which colour, and what its kind has beside that. A group has a brightness of its own
// and either gives all of its lights one colour or runs a colour gradient along them (GroupColour.tsx).
import { useId, useState } from "react";
import { angleNumberText, lengthNumberText, unitLabelOf } from "../../../../document/display.ts";
import { lampById } from "../../../../document/lights.ts";
import type { Lamp } from "../../../../document/types.ts";
import { lengthUnitOf, unitToMm } from "../../../../document/units.ts";
import { localeOf, usesDecimalComma } from "../../../../i18n/registry.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { LAMP_RANGES, type LightEntry, type LightGroupEntry } from "../../../../lights/index.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { parseNumber } from "../../../../ui/rules.ts";
import { LightValues } from "../../surfaces/LightValues.tsx";
import { PanelField } from "../../surfaces/PanelField.tsx";
import type { RenderDesk } from "../render-desk.ts";
import { evenScale, SetupSlider } from "../SetupSlider.tsx";
import { groupScale, sharedColour } from "./light-model.ts";
import { GroupColour } from "./GroupColour.tsx";
import type { Lights } from "./use-lights.ts";

const BOX = "flex flex-col gap-2.5 px-3 pt-1.5 pb-3";
const ACTION = "flex h-7 cursor-pointer items-center gap-1.5 rounded-ctl px-2 text-[12.5px] font-medium hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary";
const CONE = evenScale({ min: LAMP_RANGES.cone.min, max: LAMP_RANGES.cone.max, step: 5 });

type Measure = "size" | "width" | "height" | "turn" | "lift";
/** The sizes a kind of lamp has. */
const MEASURES: Readonly<Record<Lamp["kind"], readonly Measure[]>> = { spot: ["lift"], bulb: ["size", "lift"], panel: ["width", "height", "turn", "lift"], strip: [] };

export function LightDetails({ light, lights, desk, locked }: { light: LightEntry; lights: Lights; desk: RenderDesk; locked: string | null }) {
  const { t } = useI18n();
  const { actions } = lights;
  const lamp = light.member.kind === "lamp" ? lampById(lights.shown, light.member.lamp) : undefined;
  if (locked !== null)
    return (
      <p className={`${BOX} selectable text-[12px] leading-[1.4] text-muted`} data-testid="light-locked">
        <span>
          {locked} {t("main.lights.linkedInGroup")}
        </span>
      </p>
    );
  const missing = light.missing;
  /** In a group with a gradient, that sets its colour. */
  const graded = lights.list.groups.some((g) => g.id === light.group && g.gradient);
  return (
    <div className={BOX} data-testid="light-details">
      {missing ? (
        <p className="text-[12px] leading-[1.4] text-fg" data-testid="light-missing">
          {t(`main.lights.missingText.${missing}`)}
        </p>
      ) : (
        <LightValues of={light.key} color={light.color} strength={light.strength} tone={sharedColour([light]).tone} onPreview={(v) => actions.previewValue(light, v)} onCommit={(v) => actions.commitValue(light, v)} onCancel={actions.cancel} {...(graded ? { colourBy: t("main.lights.gradientSets") } : {})} testId="light" />
      )}
      {lamp && !missing ? (
        <>
          {lamp.kind === "spot" ? (
            <SetupSlider
              label={t("main.lights.cone")}
              ends={[t("main.lights.narrow"), t("main.lights.wide")]}
              scale={CONE}
              from={CONE.min}
              value={lamp.cone}
              text={t("steps.appearance.glow.degrees", { value: Math.round(lamp.cone) })}
              onPreview={(cone) => actions.previewLamp(lamp.id, { cone })}
              onCommit={(cone) => actions.setLamp(lamp.id, { cone })}
              onCancel={actions.cancel}
              testId="light-cone"
            />
          ) : null}
          <Measures key={lamp.id} lamp={lamp} lights={lights} />
        </>
      ) : null}
      {lamp ? (
        <div className="-mx-2 flex items-center justify-between">
          <button type="button" className={ACTION} data-testid="light-move" onClick={() => desk.lights.startPlacing(lamp.kind, lamp.id)}>
            <Glyph name="fnMove" size={16} />
            {t("main.lights.moveTo")}
          </button>
          <button type="button" className={`${ACTION} text-destructive`} data-testid="light-remove" onClick={() => actions.remove([lamp.id], lamp.name)}>
            <Glyph name="trash" size={15} />
            {t("main.lights.remove")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

const valueOf = (lamp: Lamp, key: Measure): number => (lamp as unknown as Partial<Record<Measure, number>>)[key] ?? 0;

function Measures({ lamp, lights }: { lamp: Lamp; lights: Lights }) {
  const { t, language } = useI18n();
  const { settings } = lights.doc, comma = usesDecimalComma(language), id = useId();
  const [typing, setTyping] = useState<{ key: Measure; text: string } | null>(null);
  const unit = (key: Measure): string => (key === "turn" ? "°" : unitLabelOf(settings));
  const text = (key: Measure, value: number): string => (key === "turn" ? angleNumberText(value, settings, comma) : lengthNumberText(value, settings, comma));
  const read = (key: Measure, typed: string): number | null => {
    const n = parseNumber(typed.replace("−", "-"));
    if (n === undefined) return null;
    const value = key === "turn" ? n : unitToMm(n, lengthUnitOf(settings)), { min, max } = LAMP_RANGES[key];
    return value >= min - 1e-9 && value <= max + 1e-9 ? Math.min(max, Math.max(min, value)) : null;
  };
  const wrong = typing && read(typing.key, typing.text) === null ? typing.key : null;
  const list = MEASURES[lamp.kind];
  if (list.length === 0) return null;
  return (
    <div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {list.map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <label htmlFor={`${id}-${key}`} className="text-[12.5px] leading-4 font-medium">
              {t(`main.lights.${key}`)}
            </label>
            <PanelField
              id={`${id}-${key}`}
              text={text(key, valueOf(lamp, key))}
              unit={unit(key)}
              label={t("steps.appearance.pattern.field", { name: t(`main.lights.${key}`), unit: unit(key) })}
              valid={(typed) => read(key, typed) !== null}
              onTyping={(typed) => setTyping(typed === null ? null : { key, text: typed })}
              onStore={(typed) => lights.actions.setLamp(lamp.id, { [key]: read(key, typed)! })}
              testId={`light-${key}`}
              wide
            />
          </div>
        ))}
      </div>
      {/* The line is there all the time, so nothing moves when it says something. */}
      <p role="status" className="mt-0.5 min-h-4 text-[12px] leading-4 font-medium text-error" data-testid="light-message">
        {wrong ? t("main.lights.range", { name: t(`main.lights.${wrong}`), min: text(wrong, LAMP_RANGES[wrong].min), max: text(wrong, LAMP_RANGES[wrong].max), unit: unit(wrong) }) : ""}
      </p>
    </div>
  );
}

export function GroupDetails({ group, lights, locked }: { group: LightGroupEntry; lights: Lights; locked: string | null }) {
  const { t, language } = useI18n();
  const { actions, list } = lights;
  if (locked !== null)
    return (
      <p className={`${BOX} selectable text-[12px] leading-[1.4] text-muted`} data-testid="light-locked">
        {locked}
      </p>
    );
  const inside = new Set(group.lights), entries = list.lights.filter((l) => inside.has(l.key));
  return (
    <div className={BOX} data-testid="group-details">
      <SetupSlider
        label={t("main.lights.groupBrightness")}
        ends={[t("steps.appearance.glow.darker"), t("steps.appearance.glow.brighter")]}
        scale={groupScale}
        from={groupScale.min}
        value={group.brightness}
        text={t("steps.appearance.glow.percent", { value: Math.round(group.brightness * 100).toLocaleString(localeOf(language)) })}
        onPreview={(brightness) => actions.preview({ command: "lightGroup.set", params: { group: group.id, brightness } })}
        onCommit={(brightness) => void actions.commit({ command: "lightGroup.set", params: { group: group.id, brightness } })}
        onCancel={actions.cancel}
        testId="group-brightness"
      />
      {entries.length > 0 ? <GroupColour key={group.id} group={group} entries={entries} lights={lights} /> : null}
    </div>
  );
}
