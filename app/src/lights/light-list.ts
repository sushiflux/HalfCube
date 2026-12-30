// Everything that shines in a document, for the list of lights: the lamps, the parts and faces that glow, and the light groups. One entry per thing, however often it
// stands in the model. Pure and in one pass over the document, so 500 glowing parts cost no more than 500 entries.
import { allBodies } from "../document/body-transparency.ts";
import { componentOfBody } from "../document/components.ts";
import { spaceLookup } from "../document/joints.ts";
import { groupFactor, groupLookup, lampsOf, lightGroupsOf, placeOfLamp, targetOfLamp, type GroupLookup, type LampKind } from "../document/lights.ts";
import { appearancesOf } from "../document/materials.ts";
import type { HalfCubeDocument, Lamp, LightGroup, LightGroupMember, SurfaceGlow } from "../document/types.ts";
import { effectiveAppearance } from "../materials/appearance.ts";
import { lampOnBody, type LampBody, type LampFault } from "./lamp-geometry.ts";

export interface LightEntry {
  /** The same thing has the same key all the time (lightMemberKey of `member`). */
  readonly key: string;
  /** For light.set and the commands of the groups. */
  readonly member: LightGroupMember;
  readonly kind: LampKind | "body" | "face";
  /** Of the lamp, or of the body that glows or has the face. */
  readonly name: string;
  /** Persistent name of the face, for kind "face". */
  readonly face?: string;
  /** The component its body is in; of a lamp without its body: the one it belongs to. */
  readonly component: string;
  /** Its own switch. */
  readonly on: boolean;
  /** Whether it gives light: it and its group are on and nothing is missing. */
  readonly shines: boolean;
  /** Its own, without the factor of its group. */
  readonly color: string;
  readonly strength: number;
  /** The group that counts for it, or null. */
  readonly group: string | null;
  /** Of a lamp: what it has lost. It gives no light then. */
  readonly missing: LampFault | null;
  /** It belongs to a part from a file: only its group can switch it or make it brighter. */
  readonly linked: boolean;
}

export interface LightGroupEntry {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
  readonly brightness: number;
  /** The colour gradient over it; undefined: every light shines in its own colour. */
  readonly gradient?: LightGroup["gradient"];
  readonly members: readonly LightGroupMember[];
  /** The keys of the lights it counts for, in the order of `lights`. */
  readonly lights: readonly string[];
  readonly linked: boolean;
}

export interface LightList {
  readonly lights: readonly LightEntry[];
  readonly groups: readonly LightGroupEntry[];
}

/** Whether the way from the space of a component (`from`, of a lamp) leads to a body. */
function wayLeads(doc: HalfCubeDocument, from: string, { path, body }: { path: readonly string[]; body: string }, space: ReturnType<typeof spaceLookup>): boolean {
  const home = componentOfBody(doc, body);
  if (!home) return false;
  let here = space(from);
  for (const id of path) {
    const o = doc.occurrences?.find((x) => x.id === id);
    if (!o || space(o.in) !== here) return false;
    here = o.component;
  }
  return space(home.id) === here;
}

/** What a lamp has lost, or null. `bodies`: of the shown model; null while there is none yet: then only the document is asked. */
export function lampFault(doc: HalfCubeDocument, bodies: ReadonlyMap<string, LampBody> | null, lamp: Lamp, space = spaceLookup(doc)): LampFault | null {
  if (!wayLeads(doc, lamp.in, placeOfLamp(lamp), space)) return "body";
  if (bodies === null) return null;
  const on = lampOnBody(bodies.get(placeOfLamp(lamp).body), lamp);
  return on.state === "missing" ? on.fault : null;
}

/** Whether a lamp is aimed at a body and that is there. A lamp whose body is gone still shines at the point it had, so this is no fault of the lamp. */
export function aimsAtBody(doc: HalfCubeDocument, bodies: ReadonlyMap<string, LampBody>, lamp: Lamp, space = spaceLookup(doc)): boolean {
  const target = targetOfLamp(lamp);
  if (target?.body === undefined) return false;
  return bodies.has(target.body) && wayLeads(doc, lamp.in, { path: target.path, body: target.body }, space);
}

/** The list. `linked` answers whether an id belongs to a part from a file (lockedPart(doc, id) !== null). */
export function lightList(doc: HalfCubeDocument, bodies: ReadonlyMap<string, LampBody> | null, linked: (id: string) => boolean = () => false): LightList {
  const groups = groupLookup(doc), lights: LightEntry[] = [], space = spaceLookup(doc);
  const homes = new Map(doc.components.flatMap((c) => c.bodies.map((b) => [b.id, c.id] as const)));
  for (const lamp of lampsOf(doc)) {
    const missing = lampFault(doc, bodies, lamp, space), group = groups.lamp(lamp);
    lights.push({ key: `lamp:${lamp.id}`, member: { kind: "lamp", lamp: lamp.id }, kind: lamp.kind, name: lamp.name, component: homes.get(placeOfLamp(lamp).body) ?? lamp.in, on: !lamp.off, shines: !lamp.off && lamp.strength * groupFactor(group) > 0 && missing === null, color: lamp.color, strength: lamp.strength, group: group?.id ?? null, missing, linked: linked(lamp.id) });
  }
  glowing(doc, homes, groups, linked, lights);
  const byGroup = new Map<string, string[]>();
  for (const l of lights) if (l.group !== null) (byGroup.get(l.group) ?? byGroup.set(l.group, []).get(l.group)!).push(l.key);
  return { lights, groups: lightGroupsOf(doc).map((g) => ({ id: g.id, name: g.name, on: !g.off, brightness: g.brightness ?? 1, ...(g.gradient ? { gradient: g.gradient } : {}), members: g.members, lights: byGroup.get(g.id) ?? [], linked: linked(g.id) })) };
}

function glowing(doc: HalfCubeDocument, homes: ReadonlyMap<string, string>, groups: GroupLookup, linked: (id: string) => boolean, out: LightEntry[]): void {
  const glows = new Map(appearancesOf(doc).flatMap((a) => (a.glow ? [[a.id, a.glow] as const] : [])));
  if (glows.size === 0) return;
  /** The faces of a body that are in a group by themselves: they can shine otherwise than their body. */
  const facesInGroups = new Map<string, string[]>();
  for (const g of lightGroupsOf(doc)) for (const m of g.members) if (m.kind === "face") (facesInGroups.get(m.body) ?? facesInGroups.set(m.body, []).get(m.body)!).push(m.face);
  for (const body of allBodies(doc)) {
    const { appearanceId, faces } = effectiveAppearance(doc, body), own = appearanceId === null ? undefined : glows.get(appearanceId);
    const lit = new Map(faces.flatMap((f) => (glows.has(f.appearanceId) ? [[f.face, glows.get(f.appearanceId)!] as const] : [])));
    const covered = new Set(faces.map((f) => f.face));
    if (own) for (const face of facesInGroups.get(body.id) ?? []) if (!covered.has(face)) lit.set(face, own);
    if (!own && lit.size === 0) continue;
    const entry = (key: string, member: LightGroupMember, glow: SurfaceGlow, group: LightGroup | undefined): Omit<LightEntry, "kind"> => ({ key, member, name: body.name, component: homes.get(body.id)!, on: !glow.off, shines: !glow.off && glow.strength * groupFactor(group) > 0, color: glow.color, strength: glow.strength, group: group?.id ?? null, missing: null, linked: linked(body.id) });
    if (own) out.push({ ...entry(`body:${body.id}`, { kind: "body", body: body.id }, own, groups.body(body.id)), kind: "body" });
    for (const [face, glow] of lit) out.push({ ...entry(`face:${body.id}:${face}`, { kind: "face", body: body.id, face }, glow, groups.face(body.id, face)), kind: "face", face });
  }
}
