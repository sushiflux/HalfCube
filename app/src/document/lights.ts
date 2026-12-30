// The lamps and the light groups of the document (HalfCubeDocument.lamps, lightGroups), and how the light of a thing follows from them. The light a body or a face
// gives off by itself is part of its appearance (surface.ts); a group only switches it and makes it brighter or darker.
//
// A lamp belongs to a component (`in`) and is at every place of it, like a glowing part. It names the body it sits on, and the one it shines at, by the way from the
// space of that component (`path`, like the side of a joint). So a lamp and its target can be on two parts: each end follows its own part. A lamp whose face, edge,
// body or place is gone stays in the document and is shown as missing; whether it is, only the model can say (lights/lamp-geometry.ts).
//
// A lamp also shines on the copies a pattern or a mirror step makes of its body. That follows from the steps (body-copies.ts), the document has no word of it.
//
// A thing is in one group at most. Where groups overlap (a body, and the component around it), the closest one counts and the others do nothing.
// Pure functions; the engine never reads any of this.
import { MAX_COMPONENT_DEPTH, MAX_GLOW_STRENGTH, MAX_LAMPS, MAX_LIGHT_GROUP_MEMBERS, MAX_LIGHT_GROUPS } from "../engine/generated/protocol.ts";
import { componentOf, componentOfBody, containersOf } from "./components.ts";
import { withCurrentFormat } from "./create.ts";
import { spaceLookup } from "./joints.ts";
import { HIDDEN_CHARACTERS, linkedParts } from "./links.ts";
import { hasOwnSpace } from "./occurrences.ts";
import { MAX_SELECTION_SET_NAME_LENGTH, memberKey, selectionSetNameIssue } from "./selection-sets.ts";
import { DOCUMENT_FORMAT_SURFACES, type HalfCubeDocument, type Lamp, type LampEdge, type LampSeat, type LampTarget, type LightGroup, type LightGroupMember } from "./types.ts";

export { MAX_LAMPS, MAX_LIGHT_GROUP_MEMBERS, MAX_LIGHT_GROUPS };
/** The longest name of a lamp or a group, counted like that of a selection set. */
export const MAX_LIGHT_NAME_LENGTH = MAX_SELECTION_SET_NAME_LENGTH;
export const MIN_GROUP_BRIGHTNESS = 0.01;
export const MAX_GROUP_BRIGHTNESS = 4;
/** So many colours the gradient of a group has. */
export const MIN_GRADIENT_COLORS = 2;
export const MAX_GRADIENT_COLORS = 6;

export type LampKind = Lamp["kind"];
type Lights = Pick<HalfCubeDocument, "lamps" | "lightGroups">;

export const lampsOf = (doc: Pick<HalfCubeDocument, "lamps">): readonly Lamp[] => doc.lamps ?? [];
export const lightGroupsOf = (doc: Pick<HalfCubeDocument, "lightGroups">): readonly LightGroup[] => doc.lightGroups ?? [];
export const lampById = (doc: Pick<HalfCubeDocument, "lamps">, id: string): Lamp | undefined => lampsOf(doc).find((l) => l.id === id);
export const lightGroupById = (doc: Pick<HalfCubeDocument, "lightGroups">, id: string): LightGroup | undefined => lightGroupsOf(doc).find((g) => g.id === id);

/** What a lamp sits on: the face, or the edge of a strip. */
export const placeOfLamp = (lamp: Lamp): LampSeat | LampEdge => (lamp.kind === "strip" ? lamp.edge : lamp.seat);
export const targetOfLamp = (lamp: Lamp): LampTarget | undefined => (lamp.kind === "spot" || lamp.kind === "panel" ? lamp.target : undefined);

/** What identifies a member: two with the same key are the same thing. */
export const lightMemberKey = (m: LightGroupMember): string => (m.kind === "lamp" ? `lamp:${m.lamp}` : memberKey(m));

/** The document with this list, without the field when it is empty. The format version is not touched (create.ts, withCurrentFormat). */
export function withLampList(doc: HalfCubeDocument, lamps: readonly Lamp[]): HalfCubeDocument {
  const { lamps: _before, ...rest } = doc;
  return lamps.length === 0 ? rest : { ...rest, lamps: [...lamps] };
}
export function withLightGroupList(doc: HalfCubeDocument, groups: readonly LightGroup[]): HalfCubeDocument {
  const { lightGroups: _before, ...rest } = doc;
  return groups.length === 0 ? rest : { ...rest, lightGroups: [...groups] };
}

// ------------------------------------------------------------------------------------------------ groups

/** The group each thing is in, by its key. */
export function groupsByMember(doc: Pick<HalfCubeDocument, "lightGroups">): ReadonlyMap<string, LightGroup> {
  const list = lightGroupsOf(doc);
  if (list.length === 0) return NO_GROUPS;
  let known = BY_MEMBER.get(list);
  if (!known) BY_MEMBER.set(list, (known = new Map(list.flatMap((g) => g.members.map((m) => [lightMemberKey(m), g] as const)))));
  return known;
}
const NO_GROUPS: ReadonlyMap<string, LightGroup> = new Map();
const BY_MEMBER = new WeakMap<readonly LightGroup[], Map<string, LightGroup>>();

/** The group that counts for a thing: a face, a body as a whole, or a lamp. */
export interface GroupLookup {
  body(id: string): LightGroup | undefined;
  face(body: string, face: string): LightGroup | undefined;
  lamp(lamp: Lamp): LightGroup | undefined;
}

type GroupDoc = Pick<HalfCubeDocument, "components" | "occurrences" | "lightGroups">;
const LOOKUPS = new WeakMap<readonly LightGroup[], { components: HalfCubeDocument["components"]; occurrences: HalfCubeDocument["occurrences"]; lookup: GroupLookup }>();
const NO_LOOKUP: GroupLookup = { body: () => undefined, face: () => undefined, lamp: () => undefined };

/** The same object for the same groups in the same components, so asking for every body of a large document costs one walk. */
export function groupLookup(doc: GroupDoc): GroupLookup {
  const list = lightGroupsOf(doc);
  if (list.length === 0) return NO_LOOKUP;
  const known = LOOKUPS.get(list);
  if (known?.components === doc.components && known.occurrences === doc.occurrences) return known.lookup;
  const byKey = groupsByMember(doc);
  const home = new Map(doc.components.flatMap((c) => c.bodies.map((b) => [b.id, c.id] as const)));
  const ofComponent = new Map<string, LightGroup | undefined>();
  // Level by level outwards, so the closest component with a group is found first.
  const component = (id: string): LightGroup | undefined => {
    if (ofComponent.has(id)) return ofComponent.get(id);
    let found: LightGroup | undefined;
    const asked = new Set([id]);
    for (const at of asked) {
      found = byKey.get(`component:${at}`);
      if (found) break;
      const c = componentOf(doc, at);
      if (c) for (const up of containersOf(doc, c)) asked.add(up);
    }
    ofComponent.set(id, found);
    return found;
  };
  const body = (id: string): LightGroup | undefined => byKey.get(`body:${id}`) ?? component(home.get(id) ?? "");
  const lookup: GroupLookup = {
    body,
    face: (id, face) => byKey.get(`face:${id}:${face}`) ?? body(id),
    lamp: (lamp) => byKey.get(`lamp:${lamp.id}`) ?? component(home.get(placeOfLamp(lamp).body) ?? lamp.in),
  };
  LOOKUPS.set(list, { components: doc.components, occurrences: doc.occurrences, lookup });
  return lookup;
}

/** What a group makes of the strength of a light in it: 0 when it is off. */
export const groupFactor = (group: LightGroup | undefined): number => (group === undefined ? 1 : group.off ? 0 : (group.brightness ?? 1));

/** The strength a lamp shines with, 0 when it or its group is off. */
export const lampStrength = (lamp: Lamp, groups: GroupLookup): number => (lamp.off ? 0 : lamp.strength * groupFactor(groups.lamp(lamp)));

// ------------------------------------------------------------------------------------------------ rules

const COLOUR = /^#[0-9a-fA-F]{6}$/;
const nameProblems = (name: string, path: string): string[] => {
  const issue = selectionSetNameIssue(name);
  if (HIDDEN_CHARACTERS.test(name)) return [`${path} has a line break or another character that is not seen.`];
  return issue === null ? [] : [issue === "empty" ? `${path} must not be empty.` : `${path} is ${name.length} characters long; a name has at most ${MAX_LIGHT_NAME_LENGTH}.`];
};

/** The rules the schema cannot say. A lamp or a member that points at something gone is no error. Ids: id-rules.ts. */
export function lightProblems(doc: Pick<HalfCubeDocument, "format"> & Lights): string[] {
  const { lamps = [], lightGroups = [] } = doc;
  const out: string[] = [];
  if ((doc.lamps !== undefined || doc.lightGroups !== undefined) && doc.format < DOCUMENT_FORMAT_SURFACES)
    out.push(`The document has lamps or light groups, which belong to the format version ${DOCUMENT_FORMAT_SURFACES}, but it has the version ${doc.format}.`);
  if (lamps.length > MAX_LAMPS) out.push(`document.lamps holds ${lamps.length} lamps; a document holds at most ${MAX_LAMPS}.`);
  if (lightGroups.length > MAX_LIGHT_GROUPS) out.push(`document.lightGroups holds ${lightGroups.length} groups; a document holds at most ${MAX_LIGHT_GROUPS}.`);
  lamps.forEach((l, i) => {
    const at = `document.lamps[${i}]`;
    out.push(...nameProblems(l.name, `${at}.name`));
    if (!COLOUR.test(l.color)) out.push(`${at}.color must be written #rrggbb.`);
    if (!(l.strength >= 0 && l.strength <= MAX_GLOW_STRENGTH)) out.push(`${at}.strength must be from 0 to ${MAX_GLOW_STRENGTH}.`);
    // No way is longer, and it is followed from every place of the lamp.
    const target = targetOfLamp(l);
    for (const [name, way] of [[l.kind === "strip" ? "edge" : "seat", placeOfLamp(l).path], ["target", target?.path ?? []]] as const)
      if (way.length > MAX_COMPONENT_DEPTH) out.push(`${at}.${name}.path has ${way.length} occurrences; a way to a part has at most ${MAX_COMPONENT_DEPTH}.`);
    if (l.kind !== "strip" && Math.hypot(l.seat.normal.x, l.seat.normal.y, l.seat.normal.z) < 1e-9) out.push(`${at}.seat.normal is the zero vector.`);
  });
  const taken = new Map<string, string>();
  lightGroups.forEach((g, i) => {
    const at = `document.lightGroups[${i}]`;
    out.push(...nameProblems(g.name, `${at}.name`));
    const colors = g.gradient?.colors;
    if (colors && !(colors.length >= MIN_GRADIENT_COLORS && colors.length <= MAX_GRADIENT_COLORS)) out.push(`${at}.gradient.colors holds ${colors.length} colours; a gradient has from ${MIN_GRADIENT_COLORS} to ${MAX_GRADIENT_COLORS}.`);
    else colors?.forEach((c, k) => {
      if (!COLOUR.test(c)) out.push(`${at}.gradient.colors[${k}] must be written #rrggbb.`);
    });
    if (g.members.length > MAX_LIGHT_GROUP_MEMBERS) out.push(`${at}.members holds ${g.members.length} things; a group holds at most ${MAX_LIGHT_GROUP_MEMBERS}.`);
    g.members.forEach((m, k) => {
      const key = lightMemberKey(m), first = taken.get(key);
      if (first === undefined) taken.set(key, `${at}.members[${k}]`);
      else out.push(`${at}.members[${k}] (${key}) is in a group already (${first}); a thing is in one group at most.`);
    });
  });
  return out;
}

/** A name like this one that nothing in the list has: itself, or with the next free number behind it ("Strahler 2"). */
export function freeLightName(taken: readonly { name: string }[], wanted: string): string {
  const names = new Set(taken.map((x) => x.name));
  if (!names.has(wanted)) return wanted;
  const stem = wanted.replace(/ \d{1,9}$/, "");
  for (let n = 2; ; n += 1) {
    const tail = ` ${n}`, name = `${stem.slice(0, MAX_LIGHT_NAME_LENGTH - tail.length)}${tail}`;
    if (!names.has(name)) return name;
  }
}

// ------------------------------------------------------------------------------------------------ where a lamp belongs

type SpaceDoc = Pick<HalfCubeDocument, "components" | "occurrences" | "links">;

/**
 * Where a lamp belongs that sits on something at the place `seat` and shines at something at the place `target` (ways from the top, "i7/i3" as a list): the
 * innermost component both lie in, so it comes along with every further place of that component; and the ways from there. `only`: it belongs to the top and is at
 * this one place. A linked part takes nothing in, so the lamp then belongs to what is around it.
 */
export function homeOfLamp(doc: SpaceDoc, seat: readonly string[], target: readonly string[] | null, only = false): { in: string; seat: string[]; target: string[] } {
  let shared = only ? 0 : seat.length;
  if (target !== null) while (shared > 0 && seat.slice(0, shared).some((id, i) => target[i] !== id)) shared -= 1;
  const occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const linked = new Set((doc.links ?? []).map((l) => l.component));
  const outermost = seat.findIndex((id) => linked.has(occurrences.get(id)?.component ?? ""));
  if (outermost >= 0) shared = Math.min(shared, outermost);
  return { in: shared === 0 ? "root" : (occurrences.get(seat[shared - 1]!)?.component ?? "root"), seat: seat.slice(shared), target: (target ?? []).slice(shared) };
}

// ------------------------------------------------------------------------------------------------ after a change of the document

/** Which body a new one is a copy of, and what the names of its faces, edges and corners got behind them; no suffix when nobody can say. */
export interface BodyOrigin {
  readonly source: string;
  readonly suffix?: string;
}

/**
 * The document with its lamps and groups in line with everything else, run by every commit of the store:
 * - a component that got a space of its own, or went back into the one around it, or was taken apart: the lamps in it stay where they are;
 * - a new body that is a copy of another one: it joins the group of that one, and a copy made to be moved gets the lamps of it;
 * - a thing that is gone leaves its group. A lamp whose body is gone stays, and an undo brings back all of it.
 */
export function settleLights(doc: HalfCubeDocument, before: HalfCubeDocument, originOf: (doc: HalfCubeDocument, body: string) => BodyOrigin | undefined, newId: () => string): HalfCubeDocument {
  if (doc === before || (doc.lamps === undefined && doc.lightGroups === undefined)) return doc;
  let next = doc.lamps?.length === 0 ? withLampList(doc, []) : doc;
  if (next.lightGroups?.length === 0) next = withLightGroupList(next, []);
  if (doc.components === before.components && doc.occurrences === before.occurrences && doc.lamps === before.lamps) return next === doc ? doc : withCurrentFormat(next);
  if (doc.components !== before.components || doc.occurrences !== before.occurrences) {
    next = withWays(next, before);
    next = withCopies(next, before, originOf, newId);
  }
  next = withoutGone(next, before);
  return next === doc ? doc : withCurrentFormat(next);
}

function withWays(doc: HalfCubeDocument, before: HalfCubeDocument): HalfCubeDocument {
  const list = lampsOf(doc);
  if (list.length === 0) return doc;
  const space = spaceLookup(doc);
  const now = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const was = new Map((before.occurrences ?? []).map((o) => [o.id, o]));
  const fresh = [...now.values()].filter((o) => !was.has(o.id));
  /** The new occurrence that leads from a space to the one of a component. */
  const step = (from: string, to: string): string | undefined => fresh.find((o) => o.component === to && space(o.in) === from)?.id;
  /** The way as it is now, or null: it leads nowhere any more. */
  const way = (start: string, path: readonly string[], body: string | undefined): string[] | null => {
    const out: string[] = [];
    let here = start;
    const enter = (to: string | undefined): boolean => {
      if (to === undefined) return false;
      if (to === here) return true;
      const through = step(here, to);
      if (through === undefined) return false;
      out.push(through);
      here = to;
      return true;
    };
    for (const id of path) {
      const o = now.get(id);
      if (!o) {
        const old = was.get(id);
        // Its part went back into the space around it, or was taken apart: the same place without a step on the way.
        if (old && !hasOwnSpace(doc, old.component)) continue;
        return null;
      }
      if (!enter(space(o.in))) return null;
      out.push(id);
      here = o.component;
    }
    if (body !== undefined && !enter(space(componentOfBody(doc, body)?.id ?? ""))) return null;
    return out;
  };
  let changed = false;
  const lamps = list.map((lamp): Lamp => {
    const seat = placeOfLamp(lamp), target = targetOfLamp(lamp);
    const first = seat.path[0] === undefined ? undefined : now.get(seat.path[0]);
    // The component is taken apart: what was in it is in the one around it now.
    const home = componentOf(doc, lamp.in) ? lamp.in : (first?.in ?? componentOfBody(doc, seat.body)?.id);
    const start = home === undefined ? undefined : space(home);
    if (home === undefined || start === undefined) return lamp;
    let path = way(start, seat.path, seat.body);
    let aim = target ? (way(start, target.path, target.body) ?? target.path) : undefined;
    if (path === null) return lamp;
    let own = home === lamp.in ? home : start;
    // Both ends went into the same new space: the lamp belongs there and comes along with every further place of it.
    while (path[0] !== undefined && !was.has(path[0]) && !seat.path.includes(path[0]) && (aim === undefined || aim[0] === path[0])) {
      own = now.get(path[0])!.component;
      path = path.slice(1);
      aim = aim?.slice(1);
    }
    const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
    if (own === lamp.in && same(path, seat.path) && (!target || same(aim!, target.path))) return lamp;
    changed = true;
    return lampAt(lamp, { in: own, path, ...(aim === undefined ? {} : { aim }) });
  });
  return changed ? withLampList(doc, lamps) : doc;
}

/** The lamp with other ways. */
function lampAt(lamp: Lamp, to: { in: string; path: string[]; aim?: string[] }): Lamp {
  if (lamp.kind === "strip") return { ...lamp, in: to.in, edge: { ...lamp.edge, path: to.path } };
  const seated = { ...lamp, in: to.in, seat: { ...lamp.seat, path: to.path } };
  return seated.kind !== "bulb" && seated.target && to.aim ? { ...seated, target: { ...seated.target, path: to.aim } } : seated;
}

function withCopies(doc: HalfCubeDocument, before: HalfCubeDocument, originOf: (doc: HalfCubeDocument, body: string) => BodyOrigin | undefined, newId: () => string): HalfCubeDocument {
  const had = new Set(before.components.flatMap((c) => c.bodies.map((b) => b.id)));
  const made = doc.components.flatMap((c) => c.bodies.filter((b) => !had.has(b.id)).flatMap((b) => {
    const origin = originOf(doc, b.id);
    return origin && had.has(origin.source) ? [{ body: b.id, ...origin }] : [];
  }));
  if (made.length === 0) return doc;
  const lamps = [...lampsOf(doc)];
  /** The things that join a group, by the group of the one they are copies of. */
  const joining = new Map<string, LightGroupMember[]>();
  const join = (key: string, member: LightGroupMember): void => {
    const group = groupsByMember(doc).get(key)?.id;
    if (group !== undefined) joining.set(group, [...(joining.get(group) ?? []), member]);
  };
  for (const { body, source, suffix } of made) {
    join(`body:${source}`, { kind: "body", body });
    if (suffix === undefined) continue;
    const copyOf = new Map(made.filter((m) => m.suffix === suffix).map((m) => [m.source, m.body]));
    for (const lamp of lampsOf(doc)) {
      if (placeOfLamp(lamp).body !== source || lamps.length >= MAX_LAMPS) continue;
      const id = newId();
      lamps.push({ ...onCopy(lamp, body, suffix, copyOf), id, name: freeLightName(lamps, lamp.name) });
      join(`lamp:${lamp.id}`, { kind: "lamp", lamp: id });
    }
  }
  const next = lamps.length === lampsOf(doc).length ? doc : withLampList(doc, lamps);
  return withJoined(next, joining, newId);
}

/**
 * The document with copies in the groups of their originals (`joining`: by the id of the group). A group of a linked part is changed only in its file, so the copies of
 * its members get a group of their own that shines like it.
 */
export function withJoined(doc: HalfCubeDocument, joining: ReadonlyMap<string, readonly LightGroupMember[]>, newId: () => string): HalfCubeDocument {
  if (joining.size === 0) return doc;
  const { outer } = linkedParts(doc);
  const taken = new Set(groupsByMember(doc).keys());
  const groups = [...lightGroupsOf(doc)];
  for (const [i, g] of lightGroupsOf(doc).entries()) {
    const linked = outer(g.id) !== null;
    const coming = (joining.get(g.id) ?? []).filter((m) => !taken.has(lightMemberKey(m))).slice(0, MAX_LIGHT_GROUP_MEMBERS - (linked ? 0 : g.members.length));
    if (coming.length === 0) continue;
    if (!linked) groups[i] = { ...g, members: [...g.members, ...coming] };
    else if (groups.length < MAX_LIGHT_GROUPS) groups.push({ ...g, id: newId(), name: freeLightName(groups, g.name), members: coming });
  }
  return withLightGroupList(doc, groups);
}

/** The lamp on the copy of its body: the corners keep the places they had on the original, so where it is follows from how the copy lies. */
function onCopy(lamp: Lamp, body: string, suffix: string, copyOf: ReadonlyMap<string, string>): Lamp {
  const marks = <T extends { marks?: { vertex: string; at: { x: number; y: number; z: number } }[] }>(x: T): T => (x.marks ? { ...x, marks: x.marks.map((m) => ({ ...m, vertex: m.vertex + suffix })) } : x);
  if (lamp.kind === "strip") return { ...lamp, edge: { ...lamp.edge, body, edge: lamp.edge.edge + suffix } };
  const seated = { ...lamp, seat: marks({ ...lamp.seat, body, face: lamp.seat.face + suffix }) };
  const aimed = seated.kind === "bulb" || seated.target?.body === undefined ? undefined : copyOf.get(seated.target.body);
  return aimed === undefined || seated.kind === "bulb" ? seated : { ...seated, target: marks({ ...seated.target!, body: aimed }) };
}

/** Only what was there before leaves a group: a member that already pointed nowhere (a group that came with a file) stays as it is. */
function withoutGone(doc: HalfCubeDocument, before: HalfCubeDocument): HalfCubeDocument {
  if (lightGroupsOf(doc).length === 0) return doc;
  const idsIn = (d: HalfCubeDocument): { bodies: Set<string>; components: Set<string>; lamps: Set<string> } => ({
    bodies: new Set(d.components.flatMap((c) => c.bodies.map((b) => b.id))),
    components: new Set(d.components.map((c) => c.id)),
    lamps: new Set(lampsOf(d).map((l) => l.id)),
  });
  const now = idsIn(doc), was = idsIn(before);
  const idOf = (m: LightGroupMember): [keyof typeof now, string] => (m.kind === "lamp" ? ["lamps", m.lamp] : m.kind === "component" ? ["components", m.component] : ["bodies", m.body]);
  const gone = (m: LightGroupMember): boolean => {
    const [list, id] = idOf(m);
    return !now[list].has(id) && was[list].has(id);
  };
  const taken = new Set(groupsByMember(doc).keys());
  let changed = false;
  const groups = lightGroupsOf(doc).map((g): LightGroup => {
    if (!g.members.some(gone)) return g;
    changed = true;
    return {
      ...g,
      members: g.members.flatMap((m): LightGroupMember[] => {
        if (!gone(m)) return [m];
        if (m.kind !== "component") return [];
        // A component that was taken apart leaves its place to what was directly in it.
        const old = componentOf(before, m.component)!;
        return [
          ...old.bodies.filter((b) => now.bodies.has(b.id)).map((b): LightGroupMember => ({ kind: "body", body: b.id })),
          ...before.components.filter((c) => now.components.has(c.id) && containersOf(before, c).includes(m.component)).map((c): LightGroupMember => ({ kind: "component", component: c.id })),
        ].filter((x) => {
          const key = lightMemberKey(x);
          return !taken.has(key) && taken.add(key);
        });
      }),
    };
  });
  return changed ? withLightGroupList(doc, groups) : doc;
}
