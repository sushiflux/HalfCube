// What the list of lights shows and what can be done with the chosen rows. Pure: no React, no texts.
import { lampById, lightMemberKey, MAX_GROUP_BRIGHTNESS, placeOfLamp, type LampKind } from "../../../../document/lights.ts";
import type { HalfCubeDocument, LightGroupMember } from "../../../../document/types.ts";
import type { LightEntry, LightGroupEntry, LightList } from "../../../../lights/index.ts";
import { kelvinOfColor } from "../../../../materials/glow.ts";
import type { GlyphName } from "../../../../ui/Glyph.tsx";
import { steppedScale } from "../../surfaces/glow-model.ts";
import type { LightTone } from "../../surfaces/LightValues.tsx";

export const groupKey = (id: string): string => `group:${id}`;

export type LightRow =
  | { readonly key: string; readonly kind: "group"; readonly group: LightGroupEntry; readonly open: boolean }
  | { readonly key: string; readonly kind: "light"; readonly light: LightEntry; readonly inGroup: boolean }
  /** Stands for the rows that are not drawn yet. */
  | { readonly key: string; readonly kind: "more"; readonly rest: number; readonly inGroup: boolean };

/** How many lights are listed one below the other, in the list and in each group, before the row that brings the rest. */
export const ROWS_AT_ONCE = 60;

export const KIND_GLYPH: Readonly<Record<LightEntry["kind"] | "group", GlyphName>> = { spot: "lampSpot", bulb: "lampBulb", panel: "lampPanel", strip: "lampStrip", body: "fBody", face: "fFace", group: "lightGroup" };
export const LAMP_KINDS: readonly LampKind[] = ["spot", "bulb", "panel", "strip"];
export const hasTarget = (kind: LightEntry["kind"]): boolean => kind === "spot" || kind === "panel";

/** The rows from top to bottom: the groups with what is in them, then the lights that are in none. `whole`: the lists ("" for the lights in no group) that show all. */
export function lightRows({ lights, groups }: LightList, open: ReadonlySet<string>, whole: ReadonlySet<string> = new Set()): LightRow[] {
  const byKey = new Map(lights.map((l) => [l.key, l]));
  const listed = (keys: readonly LightEntry[], of: string, inGroup: boolean): LightRow[] => {
    // One row more is no reason for a row that says so.
    const cut = !whole.has(of) && keys.length > ROWS_AT_ONCE + 1;
    const rows = (cut ? keys.slice(0, ROWS_AT_ONCE) : keys).map((light): LightRow => ({ key: light.key, kind: "light", light, inGroup }));
    return cut ? [...rows, { key: `more:${of}`, kind: "more", rest: keys.length - ROWS_AT_ONCE, inGroup }] : rows;
  };
  return [
    ...groups.flatMap((group): LightRow[] => {
      const unfolded = open.has(group.id);
      return [{ key: groupKey(group.id), kind: "group", group, open: unfolded }, ...(unfolded ? listed(group.lights.map((k) => byKey.get(k)!), group.id, true) : [])];
    }),
    ...listed(lights.filter((l) => l.group === null), "", false),
  ];
}

/** The lights that are there for good: not the one that is just being put onto the model. */
export function withoutDraft(list: LightList, doc: Pick<HalfCubeDocument, "lamps">): LightList {
  const lights = list.lights.filter((l) => l.member.kind !== "lamp" || lampById(doc, l.member.lamp) !== undefined);
  if (lights.length === list.lights.length) return list;
  const there = new Set(lights.map((l) => l.key));
  return { lights, groups: list.groups.map((g) => ({ ...g, lights: g.lights.filter((k) => there.has(k)) })) };
}

export function toggledKey(chosen: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(chosen);
  if (!next.delete(key)) next.add(key);
  return next;
}
export function rangeOf(rows: readonly string[], from: string, to: string): readonly string[] {
  const a = rows.indexOf(from), b = rows.indexOf(to);
  if (b < 0) return [];
  return a < 0 ? [to] : rows.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** What the chosen rows are and what can be done with them. */
export interface ChosenLights {
  readonly lights: readonly LightEntry[];
  readonly groups: readonly LightGroupEntry[];
  /** For the commands of the groups. */
  readonly members: readonly LightGroupMember[];
  /** Those that are in a group by themselves and not through the part they are in: they can leave it. */
  readonly leaving: readonly LightGroupMember[];
  /** The ids of the lamps among them that can be taken away. */
  readonly lamps: readonly string[];
}

export function chosenLights({ lights, groups }: LightList, chosen: ReadonlySet<string>): ChosenLights {
  const taken = lights.filter((l) => chosen.has(l.key)), free = new Map(groups.flatMap((g) => g.members.map((m) => [lightMemberKey(m), g.linked] as const)));
  return {
    lights: taken,
    groups: groups.filter((g) => chosen.has(groupKey(g.id))),
    members: taken.map((l) => l.member),
    leaving: taken.flatMap((l) => (free.get(l.key) === false ? [l.member] : [])),
    lamps: taken.flatMap((l) => (l.member.kind === "lamp" && !l.linked ? [l.member.lamp] : [])),
  };
}

/** What the Delete key takes away on this row: the chosen lamps when the row is one of the chosen, else what the row itself is; null: nothing. */
export function removedByKey(list: LightList, chosen: ReadonlySet<string>, key: string): { readonly lamps: readonly string[]; readonly name: string } | { readonly group: string } | null {
  const { lights, groups, lamps } = chosenLights(list, chosen.has(key) ? chosen : new Set([key]));
  if (lamps.length > 0) return { lamps, name: lamps.length === 1 ? (lights.find((l) => l.member.kind === "lamp" && l.member.lamp === lamps[0])?.name ?? "") : "" };
  const group = groups.find((g) => groupKey(g.id) === key && !g.linked);
  return group ? { group: group.id } : null;
}

const shared = <T>(values: readonly T[]): T | undefined => (values.length > 0 && values.every((v) => v === values[0]) ? values[0] : undefined);
const toneOf = (color: string): LightTone => (kelvinOfColor(color) === null ? "coloured" : "white");

/** The colour of all these lights; undefined where it differs. */
export function sharedColour(lights: readonly Pick<LightEntry, "color">[]): { color: string | undefined; tone: LightTone | "mixed" } {
  return { color: shared(lights.map((l) => l.color)), tone: lights.length === 0 ? "white" : (shared(lights.map((l) => toneOf(l.color))) ?? "mixed") };
}

/** The brightness of a group: a factor, fine below its own brightness and coarse above. */
export const groupScale = steppedScale([0.01, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5, 2, 2.5, 3, MAX_GROUP_BRIGHTNESS]);

/** The way to the part a lamp belongs to, from the whole way to the place of its body; as LampSign.place names it. */
export function partWay(doc: Pick<HalfCubeDocument, "lamps">, lamp: string, bodyWay: string): string {
  const own = lampById(doc, lamp);
  if (!own) return "";
  const ids = bodyWay === "" ? [] : bodyWay.split("/");
  return ids.slice(0, Math.max(0, ids.length - placeOfLamp(own).path.length)).join("/");
}
