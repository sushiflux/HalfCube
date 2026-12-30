// Every change of the lights of a document: its lamps, what glows by itself, and the light groups. Pure edits: a live preview (light-editor.ts) and the command that
// stores the same change (commands/builtin-light.ts) make it with withLightChange, so what is seen while dragging is what is stored. Nothing is stored here.
//
// Where a lamp belongs. A new lamp belongs to the innermost part that both the lamp and its target lie in, so it is at every place of that part, as everything else in
// it is. `onlyHere`: it is at this one place. Later changes never take it into a part by themselves: with a target outside of it, a lamp of a part that is there once
// goes over to what is around both; a lamp of a part that is there several times stays in it and shines at the point as seen from there (`fixed` in the answer).
import { tupleOf } from "../assembly/doc-vectors.ts";
import { applyPlacement, composePlacements, IDENTITY_PLACEMENT, invertPlacement, type Placement } from "../assembly/placement.ts";
import { bodiesInSubtree, componentOf, componentOfBody } from "../document/components.ts";
import { withCurrentFormat } from "../document/create.ts";
import { spaceLookup } from "../document/joints.ts";
import {
  freeLightName,
  groupLookup,
  homeOfLamp,
  lampById,
  lampsOf,
  lightGroupById,
  lightGroupsOf,
  lightMemberKey,
  MAX_GRADIENT_COLORS,
  MAX_GROUP_BRIGHTNESS,
  MAX_LAMPS,
  MAX_LIGHT_GROUP_MEMBERS,
  MAX_LIGHT_GROUPS,
  MIN_GRADIENT_COLORS,
  MIN_GROUP_BRIGHTNESS,
  placeOfLamp,
  targetOfLamp,
  withLampList,
  withLightGroupList,
  type LampKind,
} from "../document/lights.ts";
import { lockedPart, type LinkedRefusal } from "../document/link-lock.ts";
import { effectiveAppearance } from "../materials/appearance.ts";
import { withoutHidden } from "../document/links.ts";
import { findAppearance } from "../document/materials.ts";
import { placementOf } from "../document/occurrences.ts";
import { selectionSetNameIssue } from "../document/selection-sets.ts";
import type { HalfCubeDocument, Lamp, LampTarget, LightGroup, LightGroupMember } from "../document/types.ts";
import type { Language } from "../i18n/registry.ts";
import { GLOW_DEFAULT_STRENGTH, KELVIN_DEFAULT, kelvinColor } from "../materials/glow.ts";
import { withSurface, type GlowChange, type SurfaceRefusal } from "../materials/surface-edit.ts";
import type { Vec3 } from "../viewport/math.ts";
import { edgeNameOf, seatAt, stored, targetAt, type LampBody } from "./lamp-geometry.ts";

/** A point in the coordinates of a body (mm); intoBody (lamp-geometry.ts) makes it from a point in the 3D view. */
export type LightPoint = { x: number; y: number; z: number };

/** Where a lamp is put: on a face at the point of it nearest to `point`, a strip along an edge. `at`: which place of the body, the way to it ("i7/i3"); absent: the first. */
export interface SeatInput {
  readonly body: string;
  readonly at?: string | undefined;
  readonly face?: string | undefined;
  readonly edge?: string | undefined;
  readonly point?: LightPoint | undefined;
}
/** What a lamp shines at: a point of a body, which it then follows; without a body a point in the coordinates of the body the lamp sits on. */
export interface AimInput {
  readonly body?: string | undefined;
  readonly at?: string | undefined;
  readonly point: LightPoint;
}

/** What can be set of a lamp; what its kind does not have is left out for it. */
export interface LampValues {
  readonly on?: boolean | undefined;
  readonly color?: string | undefined;
  readonly strength?: number | undefined;
  /** Whole angle of a spotlight in degrees. */
  readonly cone?: number | undefined;
  /** Diameter of a bulb in mm. */
  readonly size?: number | undefined;
  /** Of a panel in mm. */
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  /** Degrees a panel is turned about its own direction. */
  readonly turn?: number | undefined;
  /** How far it stands off its face in mm; not for a strip. */
  readonly lift?: number | undefined;
}

export type LightChange =
  | { command: "lamp.create"; params: LampValues & { kind: LampKind; name?: string | undefined; seat: SeatInput; target?: AimInput | undefined; onlyHere?: boolean | undefined } }
  | { command: "lamp.set"; params: LampValues & { lamps: readonly string[] } }
  | { command: "lamp.rename"; params: { lamp: string; name: string } }
  | { command: "lamp.delete"; params: { lamps: readonly string[] } }
  /** `target` absent: it shines straight away from its face. `place`: at which place of its part the target was chosen (the way to that part); absent: the first. */
  | { command: "lamp.setTarget"; params: { lamp: string; target?: AimInput | undefined; place?: string | undefined } }
  /** On a place of the part it belongs to, the lamp stays with the part, and that place counts. `place`: the one its target is carried over from when it leaves the part; absent: the first. */
  | { command: "lamp.setSeat"; params: { lamp: string; seat: SeatInput; place?: string | undefined } }
  /** Lights of every kind at once. A body or component: all that shines in it and on it. What has no light gets none (body.setGlow does that). */
  | { command: "light.set"; params: { members: readonly LightGroupMember[]; on?: boolean | undefined; color?: string | undefined; strength?: number | undefined; language?: Language | undefined } }
  | { command: "lightGroup.create"; params: { name?: string | undefined; members?: readonly LightGroupMember[] | undefined; brightness?: number | undefined } }
  | { command: "lightGroup.rename"; params: { group: string; name: string } }
  | { command: "lightGroup.delete"; params: { group: string } }
  /** Out of the group they are in, into this one. */
  | { command: "lightGroup.add"; params: { group: string; members: readonly LightGroupMember[] } }
  | { command: "lightGroup.remove"; params: { members: readonly LightGroupMember[] } }
  | { command: "lightGroup.set"; params: { group: string; on?: boolean | undefined; brightness?: number | undefined } }
  /** A still colour gradient along the lights of the group; absent: every light shines in its own colour again. Stores nothing on the lights. */
  | { command: "lightGroup.setGradient"; params: { group: string; gradient?: { colors: readonly string[]; reversed?: boolean | undefined } | undefined } }
  /** Gives every light the group counts for this colour as its own. */
  | { command: "lightGroup.setColor"; params: { group: string; color: string; language?: Language | undefined } };

export type LightCommand = LightChange["command"];
export type LightParams<C extends LightCommand> = Extract<LightChange, { command: C }>["params"];

export type LightRefusal =
  | { ok: false; reason: "not_found"; kind: "lamp" | "group" | "body" | "component" | "place"; id: string }
  /** The body has no such face or edge in the shown model. */
  | { ok: false; reason: "not_there"; kind: "face" | "edge"; name: string }
  /** A strip needs an edge, every other lamp a face and a point. */
  | { ok: false; reason: "wrong_place"; kind: LampKind }
  | { ok: false; reason: "no_target"; kind: LampKind }
  | { ok: false; reason: "name"; issue: "empty" | "too_long" }
  | { ok: false; reason: "too_many"; what: "lamps" | "groups" | "members"; max: number }
  | { ok: false; reason: "invalid"; path: string; text: string }
  | { ok: false; reason: "linked"; refusal: LinkedRefusal }
  | { ok: false; reason: "surface"; refusal: SurfaceRefusal };

export interface LightEdited {
  readonly ok: true;
  /** The same object when nothing changes. */
  readonly doc: HalfCubeDocument;
  /** The lamp or group that was made. */
  readonly id?: string;
  /** lamp.setTarget: the target is a fixed point now, because the lamp is at several places and the target is outside of its part. */
  readonly fixed?: boolean;
  /** lightGroup.setColor: how many lights belong to parts from files and keep their colour. */
  readonly skipped?: number;
}
export type LightEdit = LightEdited | LightRefusal;

/** The ranges the document takes. */
export const LAMP_RANGES = {
  cone: { min: 5, max: 170 },
  size: { min: 0.01, max: 10_000 },
  width: { min: 0.01, max: 100_000 },
  height: { min: 0.01, max: 100_000 },
  turn: { min: -360, max: 360 },
  lift: { min: 0, max: 100_000 },
} as const;

export const DEFAULT_CONE = 45;
/** The colour a new lamp has: that of a new glow. */
export const DEFAULT_LAMP_COLOR = kelvinColor(KELVIN_DEFAULT);

/** Two digits are enough for a size nobody typed. */
const rounded = (v: number): number => Number(v.toPrecision(2));
/** Sizes of a new lamp that fit a model of this radius (half the diagonal of its box, mm). */
export function defaultLampSizes(radius: number): { size: number; width: number; height: number } {
  const of = (part: number): number => Math.min(10_000, Math.max(0.01, rounded(part * Math.max(radius, 1e-3))));
  return { size: of(0.08), width: of(0.6), height: of(0.4) };
}

/** The names of lamps and groups made without one, before a free number. */
const PLAIN_NAMES: Readonly<Record<LampKind | "group", string>> = { spot: "Spotlight", bulb: "Bulb", panel: "Panel light", strip: "Light strip", group: "Light group" };

const not = (kind: "lamp" | "group" | "body" | "component" | "place", id: string): LightRefusal => ({ ok: false, reason: "not_found", kind, id });
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const startsWith = (way: readonly string[], start: readonly string[]): boolean => way.length >= start.length && start.every((id, i) => way[i] === id);
const wayOf = (text: string): string[] => (text === "" ? [] : text.split("/"));

/** The ways to every place of a component, the first ones first. */
function* waysTo(doc: HalfCubeDocument, component: string, space = spaceLookup(doc)): Generator<string[]> {
  const own = space(component);
  if (own === undefined) return;
  if (own === "root") {
    yield [];
    return;
  }
  for (const o of doc.occurrences ?? []) if (o.component === own) for (const way of waysTo(doc, o.in, space)) yield [...way, o.id];
}

/** The way to this place of a component, or to its first one; null: it is not there. */
function placeIn(doc: HalfCubeDocument, component: string, at: string | undefined): string[] | null {
  for (const way of waysTo(doc, component)) if (at === undefined || same(way, wayOf(at))) return way;
  return null;
}
function placeOf(doc: HalfCubeDocument, body: string, at: string | undefined): string[] | null {
  const home = componentOfBody(doc, body);
  return home ? placeIn(doc, home.id, at) : null;
}
/** The place of a component that this way goes through, or null. */
function placeOnWay(doc: HalfCubeDocument, component: string, way: readonly string[]): readonly string[] | null {
  const own = spaceLookup(doc)(component), inside = new Map((doc.occurrences ?? []).map((o) => [o.id, o.component]));
  if (own === "root") return [];
  const at = way.findIndex((id) => inside.get(id) === own);
  return at < 0 ? null : way.slice(0, at + 1);
}

function placementAlong(doc: HalfCubeDocument, way: readonly string[]): Placement {
  const byId = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  return way.reduce<Placement>((at, id) => {
    const o = byId.get(id);
    return o ? composePlacements(at, placementOf(o)) : at;
  }, IDENTITY_PLACEMENT);
}
/** A point from the coordinates at the end of one way to those at the end of another. */
const carried = (doc: HalfCubeDocument, point: Vec3, from: readonly string[], to: readonly string[]): Vec3 => (same(from, to) ? point : applyPlacement(invertPlacement(placementAlong(doc, to)), applyPlacement(placementAlong(doc, from), point)));

type Bodies = ReadonlyMap<string, LampBody>;
type Aimed = { way: readonly string[]; target: Omit<LampTarget, "path"> };

/** What a lamp shines at with the way to it from the top; one without a body lies in the space of the lamp's own body. */
function aimed(doc: HalfCubeDocument, bodies: Bodies, input: AimInput, seat: readonly string[]): Aimed | LightRefusal {
  if (input.body === undefined) return { way: seat, target: { at: { ...input.point } } };
  const way = placeOf(doc, input.body, input.at), body = bodies.get(input.body);
  if (!way) return input.at === undefined || !componentOfBody(doc, input.body) ? not("body", input.body) : not("place", input.at);
  return body ? { way, target: targetAt(body, tupleOf(input.point)) } : not("body", input.body);
}
const isRefusal = (x: object): x is LightRefusal => "ok" in x && x.ok === false;

/** The lamp with its ends where they belong; what it is stays. `seat` and `aim` count from the top. */
function settledAt(doc: HalfCubeDocument, lamp: Lamp, home: string, start: readonly string[], seat: readonly string[], aim: Aimed | null): { lamp: Lamp; fixed: boolean } {
  const path = seat.slice(start.length);
  if (lamp.kind === "strip") return { lamp: { ...lamp, in: home, edge: { ...lamp.edge, path } }, fixed: false };
  const seated = { ...lamp, in: home, seat: { ...lamp.seat, path } };
  if (seated.kind === "bulb") return { lamp: seated, fixed: false };
  const { target: _before, ...straight } = seated;
  if (!aim) return { lamp: straight, fixed: false };
  if (aim.target.body !== undefined && startsWith(aim.way, start)) return { lamp: { ...straight, target: { ...aim.target, path: aim.way.slice(start.length) } }, fixed: false };
  // A point of its own is kept in the space the lamp belongs to.
  return { lamp: { ...straight, target: { path: [], at: stored(carried(doc, tupleOf(aim.target.at), aim.way, start)) } }, fixed: aim.target.body !== undefined };
}

function seated(bodies: Bodies, kind: LampKind, input: SeatInput): { edge: string } | { seat: NonNullable<ReturnType<typeof seatAt>> } | LightRefusal {
  const body = bodies.get(input.body);
  if (!body) return not("body", input.body);
  if (kind === "strip") {
    if (input.edge === undefined) return { ok: false, reason: "wrong_place", kind };
    const edge = edgeNameOf(body, input.edge);
    return edge === null ? { ok: false, reason: "not_there", kind: "edge", name: input.edge } : { edge };
  }
  if (input.face === undefined || input.point === undefined) return { ok: false, reason: "wrong_place", kind };
  const seat = seatAt(body, input.face, tupleOf(input.point));
  return seat ? { seat } : { ok: false, reason: "not_there", kind: "face", name: input.face };
}

const COLOUR = /^#[0-9a-fA-F]{6}$/;
function valueFault(values: LampValues & { brightness?: number | undefined }, maxStrength = 100): LightRefusal | null {
  const bad = (path: string, text: string): LightRefusal => ({ ok: false, reason: "invalid", path, text });
  if (values.color !== undefined && !COLOUR.test(values.color)) return bad("color", "must be written #rrggbb");
  const ranges = { ...LAMP_RANGES, strength: { min: 0, max: maxStrength }, brightness: { min: MIN_GROUP_BRIGHTNESS, max: MAX_GROUP_BRIGHTNESS } };
  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const v = values[key], { min, max } = ranges[key];
    if (v !== undefined && !(v >= min && v <= max)) return bad(key, `must be from ${min} to ${max}`);
  }
  return null;
}

/** The lamp with these values. */
function withValues(lamp: Lamp, v: LampValues): Lamp {
  let next: Lamp = lamp;
  const put = (values: object): void => {
    if (Object.entries(values).some(([key, value]) => (next as unknown as Record<string, unknown>)[key] !== value)) next = { ...next, ...values };
  };
  if (v.color !== undefined) put({ color: v.color.toLowerCase() });
  if (v.strength !== undefined) put({ strength: v.strength });
  if (v.on === false) put({ off: true });
  if (v.on === true && next.off) {
    const { off: _off, ...on } = next;
    next = on;
  }
  if (v.cone !== undefined && lamp.kind === "spot") put({ cone: v.cone });
  if (v.size !== undefined && lamp.kind === "bulb") put({ size: v.size });
  if (lamp.kind === "panel") {
    if (v.width !== undefined) put({ width: v.width });
    if (v.height !== undefined) put({ height: v.height });
    if (v.turn !== undefined && (v.turn !== 0 || lamp.turn !== undefined)) put({ turn: v.turn });
  }
  if (v.lift !== undefined && lamp.kind !== "strip" && (v.lift !== 0 || lamp.lift !== undefined)) put({ lift: v.lift });
  return next;
}

/** Half the diagonal of the box around the points of the bodies. */
function radiusOf(bodies: Bodies): number {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { mesh } of bodies.values()) {
    for (let i = 0; i < mesh.positions.length; i++) {
      const v = mesh.positions[i]!, axis = i % 3;
      if (v < min[axis]!) min[axis] = v;
      if (v > max[axis]!) max[axis] = v;
    }
  }
  return min[0] === Infinity ? 100 : Math.hypot(...max.map((v, i) => v - min[i]!)) / 2;
}

/** The document with the change made. `bodies`: of the shown model, by id. `newId` gives the id of what is added. */
export function withLightChange(doc: HalfCubeDocument, bodies: Bodies, change: LightChange, newId: (letter: "z" | "y") => string): LightEdit {
  const edit = made(doc, bodies, change, newId);
  return edit.ok && edit.doc !== doc ? { ...edit, doc: withCurrentFormat(edit.doc) } : edit;
}

function made(doc: HalfCubeDocument, bodies: Bodies, { command, params: p }: LightChange, newId: (letter: "z" | "y") => string): LightEdit {
  switch (command) {
    case "lamp.create":
      return created(doc, bodies, p, newId);
    case "lamp.set": {
      const fault = valueFault(p) ?? firstRefusal(p.lamps, (id) => lampRefusal(doc, id));
      return fault ?? changedLamps(doc, new Set(p.lamps), (lamp) => withValues(lamp, p));
    }
    case "lamp.rename": {
      const name = withoutHidden(p.name), issue = selectionSetNameIssue(name);
      if (issue) return { ok: false, reason: "name", issue };
      return lampRefusal(doc, p.lamp) ?? changedLamps(doc, new Set([p.lamp]), (lamp) => (lamp.name === name ? lamp : { ...lamp, name }));
    }
    case "lamp.delete": {
      const gone = new Set(p.lamps), fault = firstRefusal(p.lamps, (id) => lampRefusal(doc, id));
      if (fault) return fault;
      // The groups they are in follow with the commit; a preview must not show them either.
      return { ok: true, doc: gone.size === 0 ? doc : withoutMembers(withLampList(doc, lampsOf(doc).filter((l) => !gone.has(l.id))), new Set([...gone].map((id) => `lamp:${id}`))) };
    }
    case "lamp.setTarget":
    case "lamp.setSeat": {
      const fault = lampRefusal(doc, p.lamp);
      if (fault) return fault;
      const lamp = lampById(doc, p.lamp)!;
      return moved(doc, bodies, lamp, p.place, "seat" in p ? { seat: p.seat } : { target: p.target });
    }
    case "light.set":
      return valueFault(p) ?? lightsSet(doc, p, newId);
    case "lightGroup.create": {
      const list = lightGroupsOf(doc), fault = valueFault(p) ?? firstRefusal(p.members ?? [], (m) => memberRefusal(doc, m));
      const name = p.name === undefined ? freeLightName(list, PLAIN_NAMES.group) : withoutHidden(p.name), issue = selectionSetNameIssue(name);
      if (fault) return fault;
      if (issue) return { ok: false, reason: "name", issue };
      if (list.length >= MAX_LIGHT_GROUPS) return { ok: false, reason: "too_many", what: "groups", max: MAX_LIGHT_GROUPS };
      const id = newId("z");
      const group: LightGroup = { id, name, ...(p.brightness === undefined || p.brightness === 1 ? {} : { brightness: p.brightness }), members: [] };
      const edit = joinedTo(withLightGroupList(doc, [...list, group]), id, p.members ?? []);
      return edit.ok ? { ...edit, id } : edit;
    }
    case "lightGroup.rename": {
      const name = withoutHidden(p.name), issue = selectionSetNameIssue(name);
      if (issue) return { ok: false, reason: "name", issue };
      return groupRefusal(doc, p.group) ?? changedGroup(doc, p.group, (g) => (g.name === name ? g : { ...g, name }));
    }
    case "lightGroup.delete":
      return groupRefusal(doc, p.group) ?? { ok: true, doc: withLightGroupList(doc, lightGroupsOf(doc).filter((g) => g.id !== p.group)) };
    case "lightGroup.add":
      return groupRefusal(doc, p.group) ?? firstRefusal(p.members, (m) => memberRefusal(doc, m)) ?? joinedTo(doc, p.group, p.members);
    case "lightGroup.remove": {
      const keys = new Set(p.members.map(lightMemberKey));
      for (const g of lightGroupsOf(doc)) if (g.members.some((m) => keys.has(lightMemberKey(m)))) {
        const locked = lockedPart(doc, g.id);
        if (locked) return { ok: false, reason: "linked", refusal: locked };
      }
      return { ok: true, doc: withoutMembers(doc, keys) };
    }
    case "lightGroup.set":
      return valueFault(p) ?? groupRefusal(doc, p.group) ?? changedGroup(doc, p.group, (g) => {
        const on = p.on ?? !g.off, brightness = p.brightness ?? g.brightness ?? 1;
        if (on === !g.off && brightness === (g.brightness ?? 1)) return g;
        const { off: _off, brightness: _brightness, members, ...rest } = g;
        return { ...rest, ...(on ? {} : { off: true as const }), ...(brightness === 1 ? {} : { brightness }), members };
      });
    case "lightGroup.setGradient":
      return groupRefusal(doc, p.group) ?? gradientSet(doc, p);
    case "lightGroup.setColor":
      return valueFault(p) ?? groupRefusal(doc, p.group) ?? coloured(doc, p, newId);
  }
}

function gradientSet(doc: HalfCubeDocument, { group, gradient }: LightParams<"lightGroup.setGradient">): LightEdit {
  const colors = gradient?.colors.map((c) => c.toLowerCase());
  if (colors && (colors.length < MIN_GRADIENT_COLORS || colors.length > MAX_GRADIENT_COLORS)) return { ok: false, reason: "invalid", path: "gradient.colors", text: `must have from ${MIN_GRADIENT_COLORS} to ${MAX_GRADIENT_COLORS} colours` };
  if (colors?.some((c) => !COLOUR.test(c))) return { ok: false, reason: "invalid", path: "gradient.colors", text: "must be written #rrggbb" };
  const next: LightGroup["gradient"] = colors && { colors, ...(gradient!.reversed ? { reversed: true as const } : {}) };
  return changedGroup(doc, group, (g) => {
    if (JSON.stringify(g.gradient) === JSON.stringify(next)) return g;
    const { gradient: _before, ...rest } = g;
    return next ? { ...rest, gradient: next } : rest;
  });
}

function firstRefusal<T>(list: readonly T[], ask: (x: T) => LightRefusal | null): LightRefusal | null {
  for (const x of list) {
    const refusal = ask(x);
    if (refusal) return refusal;
  }
  return null;
}
function lampRefusal(doc: HalfCubeDocument, id: string): LightRefusal | null {
  if (!lampById(doc, id)) return not("lamp", id);
  const refusal = lockedPart(doc, id);
  return refusal && { ok: false, reason: "linked", refusal };
}
function groupRefusal(doc: HalfCubeDocument, id: string): LightRefusal | null {
  if (!lightGroupById(doc, id)) return not("group", id);
  const refusal = lockedPart(doc, id);
  return refusal && { ok: false, reason: "linked", refusal };
}
/** Whether the thing is there. A linked one may be in a group: that changes nothing of it. */
function memberRefusal(doc: HalfCubeDocument, m: LightGroupMember): LightRefusal | null {
  if (m.kind === "lamp") return lampById(doc, m.lamp) ? null : not("lamp", m.lamp);
  if (m.kind === "component") return componentOf(doc, m.component) ? null : not("component", m.component);
  return componentOfBody(doc, m.body) ? null : not("body", m.body);
}

function changedLamps(doc: HalfCubeDocument, ids: ReadonlySet<string>, change: (lamp: Lamp) => Lamp): LightEdited {
  const lamps = lampsOf(doc).map((l) => (ids.has(l.id) ? change(l) : l));
  return { ok: true, doc: lamps.every((l, i) => l === lampsOf(doc)[i]) ? doc : withLampList(doc, lamps) };
}
function changedGroup(doc: HalfCubeDocument, id: string, change: (group: LightGroup) => LightGroup): LightEdited {
  const groups = lightGroupsOf(doc).map((g) => (g.id === id ? change(g) : g));
  return { ok: true, doc: groups.every((g, i) => g === lightGroupsOf(doc)[i]) ? doc : withLightGroupList(doc, groups) };
}
function withoutMembers(doc: HalfCubeDocument, keys: ReadonlySet<string>): HalfCubeDocument {
  if (!lightGroupsOf(doc).some((g) => g.members.some((m) => keys.has(lightMemberKey(m))))) return doc;
  return withLightGroupList(doc, lightGroupsOf(doc).map((g) => (g.members.some((m) => keys.has(lightMemberKey(m))) ? { ...g, members: g.members.filter((m) => !keys.has(lightMemberKey(m))) } : g)));
}
function joinedTo(doc: HalfCubeDocument, group: string, members: readonly LightGroupMember[]): LightEdit {
  const there = new Set(lightGroupById(doc, group)!.members.map(lightMemberKey));
  const coming = [...new Map(members.map((m) => [lightMemberKey(m), m] as const))].filter(([key]) => !there.has(key));
  if (coming.length === 0) return { ok: true, doc };
  if (there.size + coming.length > MAX_LIGHT_GROUP_MEMBERS) return { ok: false, reason: "too_many", what: "members", max: MAX_LIGHT_GROUP_MEMBERS };
  // A thing leaves the group it was in; one that belongs to a part from a file cannot lose it.
  const keys = new Set(coming.map(([key]) => key));
  for (const g of lightGroupsOf(doc)) {
    const locked = g.members.some((m) => keys.has(lightMemberKey(m))) ? lockedPart(doc, g.id) : null;
    if (locked) return { ok: false, reason: "linked", refusal: locked };
  }
  return changedGroup(withoutMembers(doc, keys), group, (g) => ({ ...g, members: [...g.members, ...coming.map(([, m]) => m)] }));
}

function created(doc: HalfCubeDocument, bodies: Bodies, p: LightParams<"lamp.create">, newId: (letter: "z") => string): LightEdit {
  const list = lampsOf(doc);
  if (list.length >= MAX_LAMPS) return { ok: false, reason: "too_many", what: "lamps", max: MAX_LAMPS };
  const fault = valueFault(p);
  if (fault) return fault;
  if (p.target && (p.kind === "bulb" || p.kind === "strip")) return { ok: false, reason: "no_target", kind: p.kind };
  const name = p.name === undefined ? freeLightName(list, PLAIN_NAMES[p.kind]) : withoutHidden(p.name), issue = selectionSetNameIssue(name);
  if (issue) return { ok: false, reason: "name", issue };
  const seat = placeOf(doc, p.seat.body, p.seat.at);
  if (!seat) return p.seat.at === undefined || !componentOfBody(doc, p.seat.body) ? not("body", p.seat.body) : not("place", p.seat.at);
  const on = seated(bodies, p.kind, p.seat);
  if (isRefusal(on)) return on;
  const aim = p.target ? aimed(doc, bodies, p.target, seat) : null;
  if (aim && isRefusal(aim)) return aim;
  const home = homeOfLamp(doc, seat, aim?.target.body === undefined ? null : aim.way, p.onlyHere ?? false);
  const sizes = defaultLampSizes(p.size !== undefined || (p.width !== undefined && p.height !== undefined) || p.kind === "spot" || p.kind === "strip" ? 1 : radiusOf(bodies));
  const base = { id: newId("z"), name, in: home.in, ...(p.on === false ? { off: true as const } : {}), color: (p.color ?? DEFAULT_LAMP_COLOR).toLowerCase(), strength: p.strength ?? GLOW_DEFAULT_STRENGTH };
  const place = "edge" in on ? null : { seat: { path: home.seat, ...on.seat }, ...(p.lift ? { lift: p.lift } : {}) };
  let lamp: Lamp;
  if ("edge" in on) lamp = { ...base, kind: "strip", edge: { path: home.seat, body: p.seat.body, edge: on.edge } };
  else if (p.kind === "bulb") lamp = { ...base, kind: "bulb", ...place!, size: p.size ?? sizes.size };
  else if (p.kind === "panel") lamp = { ...base, kind: "panel", ...place!, width: p.width ?? sizes.width, height: p.height ?? sizes.height, ...(p.turn ? { turn: p.turn } : {}) };
  else lamp = { ...base, kind: "spot", ...place!, cone: p.cone ?? DEFAULT_CONE };
  const settled = settledAt(doc, lamp, home.in, seat.slice(0, seat.length - home.seat.length), seat, aim);
  return { ok: true, doc: withLampList(doc, [...list, settled.lamp]), id: base.id };
}

/** The lamp with another place or another target. */
function moved(doc: HalfCubeDocument, bodies: Bodies, lamp: Lamp, place: string | undefined, to: { seat: SeatInput } | { target: AimInput | undefined }): LightEdit {
  const [first, second] = waysTo(doc, lamp.in), several = second !== undefined;
  const asked = place === undefined ? null : placeIn(doc, lamp.in, place);
  if (!first || (place !== undefined && !asked)) return not("place", place ?? lamp.in);
  // The place of the part the new end lies in: seen from any other one it would be outside, and the lamp would leave its part.
  const end = "seat" in to ? to.seat : to.target, endWay = end?.body === undefined ? null : placeOf(doc, end.body, end.at);
  const own = endWay && placeOnWay(doc, lamp.in, endWay);
  const start = ("seat" in to ? (own ?? asked) : (asked ?? own)) ?? first;
  const old = targetOfLamp(lamp);
  let seat = [...start, ...placeOfLamp(lamp).path], next = lamp;
  let aim: Aimed | null = old ? { way: [...start, ...old.path], target: old } : null;
  if ("seat" in to) {
    const way = placeOf(doc, to.seat.body, to.seat.at);
    if (!way) return to.seat.at === undefined || !componentOfBody(doc, to.seat.body) ? not("body", to.seat.body) : not("place", to.seat.at);
    const on = seated(bodies, lamp.kind, to.seat);
    if (isRefusal(on)) return on;
    seat = way;
    if (lamp.kind === "strip") {
      if ("edge" in on) next = { ...lamp, edge: { path: [], body: to.seat.body, edge: on.edge } };
    } else if ("seat" in on) next = { ...lamp, seat: { path: [], ...on.seat } };
  } else {
    if (lamp.kind === "bulb" || lamp.kind === "strip") return { ok: false, reason: "no_target", kind: lamp.kind };
    const found = to.target ? aimed(doc, bodies, to.target, seat) : null;
    if (found && isRefusal(found)) return found;
    aim = found;
  }
  // It stays where it belongs as long as it can.
  const outside = !startsWith(seat, start) || (!several && aim?.target.body !== undefined && !startsWith(aim.way, start));
  const home = outside ? homeOfLamp(doc, seat, aim?.target.body === undefined ? null : aim.way) : null;
  const settled = settledAt(doc, next, home?.in ?? lamp.in, home ? seat.slice(0, seat.length - home.seat.length) : start, seat, aim);
  if (JSON.stringify(settled.lamp) === JSON.stringify(lamp)) return { ok: true, doc };
  return { ...changedLamps(doc, new Set([lamp.id]), () => settled.lamp), ...(settled.fixed ? { fixed: true } : {}) };
}

/** The bodies and lamps a list of things stands for; faces stay by themselves. */
function lightsIn(doc: HalfCubeDocument, members: readonly LightGroupMember[]): { bodies: string[]; faces: Map<string, string[]>; lamps: Set<string> } {
  const bodies = new Set<string>(), lamps = new Set<string>(), faces = new Map<string, string[]>();
  for (const m of members) {
    if (m.kind === "lamp") lamps.add(m.lamp);
    else if (m.kind === "body") bodies.add(m.body);
    else if (m.kind === "face") (faces.get(m.body) ?? faces.set(m.body, []).get(m.body)!).push(m.face);
    else {
      const inside = new Set(bodiesInSubtree(doc, m.component).map((b) => b.id));
      for (const id of inside) bodies.add(id);
      for (const l of lampsOf(doc)) if (inside.has(placeOfLamp(l).body)) lamps.add(l.id);
    }
  }
  return { bodies: [...bodies], faces, lamps };
}

function withGlows(doc: HalfCubeDocument, { bodies, faces }: Pick<ReturnType<typeof lightsIn>, "bodies" | "faces">, glow: GlowChange, language: Language | undefined, newId: (letter: "y") => string): LightEdit {
  let next = doc;
  const put = (target: Parameters<typeof withSurface>[1]): LightRefusal | null => {
    const edit = withSurface(next, target, { kind: "glow", glow, ...(language === undefined ? {} : { language }) }, () => newId("y"));
    if (!edit.ok) return edit.reason === "linked" ? edit : { ok: false, reason: "surface", refusal: edit };
    next = edit.doc;
    return null;
  };
  const fault = (bodies.length > 0 ? put({ kind: "bodies", targets: { bodies } }) : null) ?? firstRefusal([...faces], ([body, names]) => put({ kind: "faces", body, faces: names }));
  return fault ?? { ok: true, doc: next };
}

function lightsSet(doc: HalfCubeDocument, p: LightParams<"light.set">, newId: (letter: "y") => string): LightEdit {
  const missing = firstRefusal(p.members, (m) => memberRefusal(doc, m));
  if (missing) return missing;
  const lights = lightsIn(doc, p.members);
  const locked = firstRefusal([...lights.lamps], (id) => lampRefusal(doc, id));
  if (locked) return locked;
  let next = changedLamps(doc, lights.lamps, (lamp) => withValues(lamp, { on: p.on, color: p.color, strength: p.strength })).doc;
  if (p.color !== undefined || p.strength !== undefined) {
    const edit = withGlows(next, lights, { on: true, onlyGlowing: true, ...(p.color === undefined ? {} : { color: p.color }), ...(p.strength === undefined ? {} : { strength: p.strength }) }, p.language, newId);
    if (!edit.ok) return edit;
    next = edit.doc;
  }
  if (p.on !== undefined) {
    const edit = withGlows(next, lights, { off: !p.on }, p.language, newId);
    if (!edit.ok) return edit;
    next = edit.doc;
  }
  return { ok: true, doc: next };
}

function coloured(doc: HalfCubeDocument, { group: id, color, language }: LightParams<"lightGroup.setColor">, newId: (letter: "y") => string): LightEdit {
  const group = lightGroupById(doc, id)!, groups = groupLookup(doc), lights = lightsIn(doc, group.members);
  const free = (x: string): boolean => lockedPart(doc, x) === null;
  const all = doc.components.flatMap((c) => c.bodies), glows = (appearance: string | null | undefined): boolean => appearance !== null && appearance !== undefined && findAppearance(doc, appearance)?.glow !== undefined;
  const byId = new Map(all.map((b) => [b.id, b]));
  // Only what this group counts for: a part of it can be in a group of its own.
  const bodies = lights.bodies.filter((b) => groups.body(b) === group), lamps = [...lights.lamps].filter((l) => groups.lamp(lampById(doc, l)!) === group);
  const glowing = bodies.filter((b) => {
    const look = effectiveAppearance(doc, byId.get(b)!);
    return glows(look.appearanceId) || look.faces.some((f) => glows(f.appearanceId));
  });
  const faces = [...lights.faces].filter(([body]) => byId.has(body));
  const skipped = glowing.filter((b) => !free(b)).length + lamps.filter((l) => !free(l)).length + faces.reduce((n, [body, names]) => n + (free(body) ? 0 : names.length), 0);
  let next = changedLamps(doc, new Set(lamps.filter(free)), (lamp) => withValues(lamp, { color })).doc;
  const own = glowing.filter(free);
  const first = withGlows(next, { bodies: own, faces: new Map(faces.filter(([body]) => free(body))) }, { on: true, onlyGlowing: true, color }, language, newId);
  if (!first.ok) return first;
  next = first.doc;
  // The faces of these bodies that are in another group keep their colour.
  const mine = new Set(own);
  for (const other of lightGroupsOf(doc)) {
    if (other === group) continue;
    for (const m of other.members) {
      if (m.kind !== "face" || !mine.has(m.body)) continue;
      const look = effectiveAppearance(doc, byId.get(m.body)!), had = findAppearance(doc, look.faces.find((f) => f.face === m.face)?.appearanceId ?? look.appearanceId ?? "")?.glow;
      if (!had) continue;
      const kept = withGlows(next, { bodies: [], faces: new Map([[m.body, [m.face]]]) }, { on: true, onlyGlowing: true, color: had.color }, language, newId);
      if (!kept.ok) return kept;
      next = kept.doc;
    }
  }
  return { ok: true, doc: next, ...(skipped > 0 ? { skipped } : {}) };
}
