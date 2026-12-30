// The lamps of a document as lights in the world: where each stands, where it shines, how large and how bright it is. Pure. The 3D view, a rendered picture and every
// picture of a film read the same list, so a lamp stands at the same place everywhere.
//
// A lamp is at every place of the component it belongs to, wherever its body is shown at that moment: at its place in the assembly, turned on a turntable, on its way
// in an animation or drawn apart in the exploded view. A body that is not shown gives no light, and neither does a lamp on it.
//
// A lamp is also on every copy that a pattern or a mirror step makes of its body (lamp-copies.ts), at the matching place and shining the matching way: what the copy is
// to the original, its light is to the light of the original, a point it shines at included. These lights have the id of the one lamp the document has, so switching,
// changing or deleting that one does it for all, and they count wherever lights are counted.
//
// Colour. A light has the colour stored for it, except in a light group with a gradient: there gradientColours says which colour every shining place has, and the
// 3D view, a rendered picture, a film and the parts that glow all take it from there.
//
// How bright. The strength of a lamp is on the scale of a glowing part, and a small glowing part gives off as much light as a surface of GLOW_AREA_SHARE times the
// square of the scene radius (render/glow-light.ts). A lamp gives off the same, so a bulb of strength 50 lights a scene like a modelled one, whatever its size.
import { placedKey, placesOfBodies, type PlacedBody } from "../assembly/placed-bodies.ts";
import { composePlacements, IDENTITY_PLACEMENT, invertPlacement, type Placement } from "../assembly/placement.ts";
import { repeatsOfBody, type BodyCopy } from "../document/body-copies.ts";
import { groupLookup, lampById, lampsOf, lampStrength, lightGroupsOf, placeOfLamp, targetOfLamp } from "../document/lights.ts";
import { placementOf } from "../document/occurrences.ts";
import type { HalfCubeDocument, Lamp } from "../document/types.ts";
import { MAX_RENDER_OWN_LAMPS } from "../render/generated/protocol.ts";
import { glowBoost, GLOW_AREA_SHARE } from "../render/glow-light.ts";
import { linearColor } from "../render/light.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "../viewport/math.ts";
import { gradientColors, MAX_WALKED, rowOf, type RowPoint } from "./gradient.ts";
import { copiedDirection, copiedPoint, lampOnCopy } from "./lamp-copies.ts";
import { lightList } from "./light-list.ts";
import { intoBody, lampOnBody, placedDirection, placedPoint, targetPoint, type LampBody, type LampOnBody } from "./lamp-geometry.ts";

export type LinearRgb = readonly [number, number, number];

interface LightBase {
  /** Id of the lamp. */
  readonly lamp: string;
  /** Which entry of the places it hangs on. */
  readonly place: number;
  /** In mm. */
  readonly position: Vec3;
  /** Unit vector the light goes along; of a bulb: away from the face. */
  readonly direction: Vec3;
}

/** A point or a cone. */
export interface PointWorldLight extends LightBase {
  readonly kind: "spot" | "bulb";
  /** Of the ball the light comes from (mm). */
  readonly radius: number;
  /** The whole angle of the cone in radians; a bulb has none. */
  readonly cone?: number;
  /** Radiant intensity: linear light times mm², where a surface of brightness 1 is a white sheet in even daylight. */
  readonly intensity: LinearRgb;
}

/** A flat rectangle that shines to one side: a panel, or one straight piece of a strip. */
export interface AreaWorldLight extends LightBase {
  readonly kind: "panel" | "strip";
  /** Unit vector along the width, square to the direction. */
  readonly right: Vec3;
  readonly width: number;
  readonly height: number;
  /** Brightness of its surface. */
  readonly radiance: LinearRgb;
}

export type WorldLight = PointWorldLight | AreaWorldLight;

/** Which bodies are shown and what they are, for where the lamps are. */
export interface LightScene {
  readonly doc: HalfCubeDocument;
  readonly bodies: ReadonlyMap<string, LampBody>;
  readonly places: readonly PlacedBody[];
  /** How everything together is turned, on a turntable: points in space that belong to no part turn too. */
  readonly whole?: Placement | undefined;
  /** Half the diagonal of the box around everything that is shown (mm). */
  readonly radius: number;
}

/** Of the scene radius: how far a lamp stands off its face, the ball a spotlight shines from, the width of a strip. */
const CLEAR = 0.002, SPOT_RADIUS = 0.008, STRIP_WIDTH = 0.012;
const DEGREE = Math.PI / 180;

const times = (c: LinearRgb, f: number): LinearRgb => [c[0] * f, c[1] * f, c[2] * f];
export const brightnessOf = ([r, g, b]: LinearRgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const keyOf = (body: string, path: string): string => `${body}@${path}`;
const joined = (start: string, path: readonly string[]): string => (path.length === 0 ? start : start === "" ? path.join("/") : `${start}/${path.join("/")}`);

/** A level direction across `direction`, as the width of a panel lies. */
function levelAcross(direction: Vec3): Vec3 {
  const level = cross([0, 0, 1], direction);
  return length(level) > 1e-4 ? normalize(level) : [1, 0, 0];
}

function turnedAbout(v: Vec3, axis: Vec3, degrees: number): Vec3 {
  const c = Math.cos(degrees * DEGREE), s = Math.sin(degrees * DEGREE);
  return add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c)));
}

/** Where the places of a scene lie, found by what a lamp names. */
class Places {
  private readonly byBody = new Map<string, number[]>();
  private readonly byKey = new Map<string, number>();
  private readonly occurrences: ReadonlyMap<string, Placement>;
  /** What each occurrence places. */
  private readonly placed: ReadonlyMap<string, string>;
  private readonly around: ReadonlyMap<string, string>;
  /** The first shown place at the end of a way or behind it; made when it is asked for. */
  private firstBehind: Map<string, number> | null = null;
  private readonly places: readonly PlacedBody[];
  private readonly whole: Placement | undefined;

  constructor({ doc, places, whole }: LightScene) {
    this.places = places;
    this.whole = whole;
    this.occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, placementOf(o)]));
    this.placed = new Map((doc.occurrences ?? []).map((o) => [o.id, o.component]));
    // A component that has places of its own is a space of its own.
    const spaces = new Set(this.placed.values());
    this.around = new Map(doc.components.flatMap((c) => (c.id === "root" || spaces.has(c.id) ? [] : [[c.id, c.parent ?? "root"] as const])));
    places.forEach((p, i) => {
      (this.byBody.get(p.body) ?? this.byBody.set(p.body, []).get(p.body)!).push(i);
      this.byKey.set(keyOf(p.body, p.path), i);
    });
  }

  /**
   * The shown places of a lamp, each with the way to the part it belongs to. `body`: a copy of the one it sits on, which lies in the same space, because a step makes
   * its bodies in the space of the bodies it reads.
   */
  *of(lamp: Lamp, body = placeOfLamp(lamp).body): Generator<{ place: number; start: string }> {
    const { path } = placeOfLamp(lamp), end = path.join("/"), behind = `/${end}`;
    const spaces = this.spacesOf(lamp.in);
    for (const place of this.byBody.get(body) ?? []) {
      const whole = this.places[place]!.path;
      if (end !== "" && whole !== end && !whole.endsWith(behind)) continue;
      const start = end === "" ? whole : whole.slice(0, Math.max(0, whole.length - behind.length));
      const space = start === "" ? "root" : this.placed.get(start.slice(start.lastIndexOf("/") + 1));
      if (space !== undefined && spaces.has(space)) yield { place, start };
    }
  }

  /** The component and those around it up to the one whose space it is: a way to a lamp in it ends in one of them. */
  private spacesOf(component: string): ReadonlySet<string> {
    const out = new Set<string>();
    for (let at: string | undefined = component; at !== undefined && !out.has(at); at = this.around.get(at)) out.add(at);
    return out;
  }

  /** The first shown place at the end of this way or behind it. */
  private behind(path: string): PlacedBody | undefined {
    if (!this.firstBehind) {
      const first = (this.firstBehind = new Map<string, number>());
      this.places.forEach((p, i) => {
        for (let end = p.path.length; end > 0; end = p.path.lastIndexOf("/", end - 1)) {
          const way = p.path.slice(0, end);
          if (!first.has(way)) first.set(way, i);
        }
      });
    }
    const at = this.firstBehind.get(path);
    return at === undefined ? undefined : this.places[at];
  }

  at(place: number): Placement | undefined {
    return this.places[place]!.at;
  }

  /** The way as the document has it. */
  private stored(ids: readonly string[]): Placement {
    return ids.reduce<Placement>((at, id) => composePlacements(at, this.occurrences.get(id) ?? IDENTITY_PLACEMENT), IDENTITY_PLACEMENT);
  }

  /** Where the coordinates at the end of a way lie: with the body there, else with what is shown of that place, the part of the lamp first, else as the document has it. */
  frame(path: string, body: string | undefined, beside: number): Placement | undefined {
    const shown = body === undefined ? undefined : this.byKey.get(keyOf(body, path));
    if (shown !== undefined) return this.at(shown);
    if (path === "") return this.whole;
    const within = ({ path: other }: PlacedBody): boolean => other === path || other.startsWith(`${path}/`);
    const near = within(this.places[beside]!) ? this.places[beside]! : this.behind(path);
    if (near) {
      const at = near.at ?? IDENTITY_PLACEMENT;
      return near.path === path ? at : composePlacements(at, invertPlacement(this.stored(near.path.slice(path.length + 1).split("/"))));
    }
    const at = this.stored(path.split("/"));
    return this.whole ? composePlacements(this.whole, at) : at;
  }
}

/** The point a lamp shines at from one place; undefined: it shines straight away from its face. */
function aimOf(lamp: Lamp, place: number, start: string, places: Places, bodies: LightScene["bodies"]): Vec3 | undefined {
  const target = targetOfLamp(lamp);
  return target && placedPoint(places.frame(joined(start, target.path), target.body, place), targetPoint(target.body === undefined ? undefined : bodies.get(target.body), target));
}

/** How a lamp stands in the world. */
interface Standing {
  readonly place: number;
  readonly at: Placement | undefined;
  readonly on: Extract<LampOnBody, { state: "ok" }>;
  /** The point it shines at; undefined: straight away from its face. */
  readonly aim: Vec3 | undefined;
  /** On a copy: how much larger that is, and with it everything the lamp has a size of. It gives as much light as the original. */
  readonly size: number;
  /** Of a panel on a copy: along its width. */
  readonly right?: Vec3;
}

/** The foot of a lamp on its face, the direction out of the body there and the one it shines in. */
function facing({ lift = 0 }: Extract<Lamp, { seat: object }>, seat: { point: Vec3; normal: Vec3 }, { at, aim, size }: Standing, radius: number): { foot: Vec3; normal: Vec3; direction: Vec3 } {
  const normal = placedDirection(at, seat.normal), foot = add(placedPoint(at, seat.point), scale(normal, lift * size));
  const towards = aim && sub(aim, foot);
  return { foot, normal, direction: towards && length(towards) > 1e-6 * radius ? normalize(towards) : normal };
}

const rightOf = (turn: number | undefined, direction: Vec3): Vec3 => turnedAbout(levelAcross(direction), direction, turn ?? 0);

/** The lamp on its body at one of its places; null: it has lost its place there. */
function standing(lamp: Lamp, place: number, start: string, places: Places, bodies: LightScene["bodies"]): Standing | null {
  const on = lampOnBody(bodies.get(placeOfLamp(lamp).body), lamp);
  return on.state === "missing" ? null : { place, at: places.at(place), on, aim: aimOf(lamp, place, start, places, bodies), size: 1 };
}

/** The lamp on a copy of its body at one of the places of that; null: the copy has no such place, or the lamp has lost its own. */
function standingOnCopy(lamp: Lamp, copy: BodyCopy, place: number, start: string, places: Places, { bodies, radius }: LightScene): Standing | null {
  const { body, path } = placeOfLamp(lamp), original = bodies.get(body), made = bodies.get(copy.body);
  const there = original && made && lampOnCopy(original, made, copy, lamp);
  if (!there) return null;
  const { motion, on } = there, at = places.at(place);
  // Where the original is, or would be when it is not shown.
  const from = places.frame(joined(start, path), body, place);
  const point = (p: Vec3): Vec3 => placedPoint(at, copiedPoint(motion, intoBody(from, p)));
  const own = lampOnBody(original, lamp), aim = aimOf(lamp, place, start, places, bodies);
  const stands: Standing = { place, at, on, aim: aim && point(aim), size: motion.size };
  if (lamp.kind !== "panel" || own.state === "missing" || !("seat" in own)) return stands;
  // The width of the original lies level; on a copy it lies as the copy does.
  const { direction } = facing(lamp, own.seat, { place, at: from, on: own, aim, size: 1 }, radius);
  return { ...stands, right: placedDirection(at, copiedDirection(motion, placedDirection(from && invertPlacement(from), rightOf(lamp.turn, direction)))) };
}

/** The lights of one lamp as it stands; `strength` is what it shines with. */
function lightsOfLamp(lamp: Lamp, strength: number, stands: Standing, radius: number): WorldLight[] {
  const { place, at, on, size } = stands;
  const { r, g, b } = linearColor(lamp.color);
  const light: LinearRgb = times([r, g, b], strength), given = GLOW_AREA_SHARE * radius * radius;

  if ("pieces" in on) {
    const height = STRIP_WIDTH * radius, all = on.pieces.reduce((sum, p) => sum + p.length, 0);
    return on.pieces.map((piece): WorldLight => {
      const direction = placedDirection(at, piece.out);
      return { kind: "strip", lamp: lamp.id, place, position: add(placedPoint(at, piece.middle), scale(direction, CLEAR * radius)), direction, right: placedDirection(at, piece.along), width: piece.length, height, radiance: times(light, given / (all * height)) };
    });
  }

  if (lamp.kind === "strip") return [];
  const { foot, normal, direction } = facing(lamp, on.seat, stands, radius);
  const base = { lamp: lamp.id, place, direction };

  if (lamp.kind === "panel") {
    // On the face of a copy it can be a hair beside the place that was worked out: square to the light again.
    const right = stands.right ? normalize(sub(stands.right, scale(direction, dot(stands.right, direction)))) : rightOf(lamp.turn, direction), up = cross(direction, right);
    const width = lamp.width * size, height = lamp.height * size;
    // Tilted, it moves out until no corner of it is in the body.
    const out = CLEAR * radius + (width / 2) * Math.abs(dot(right, normal)) + (height / 2) * Math.abs(dot(up, normal));
    return [{ kind: "panel", ...base, position: add(foot, scale(normal, out)), right, width, height, radiance: times(light, glowBoost(width * height, radius)) }];
  }
  const ball = lamp.kind === "bulb" ? (lamp.size / 2) * size : SPOT_RADIUS * radius;
  const position = add(foot, scale(normal, ball + CLEAR * radius));
  // The light of a surface of that size goes evenly in all directions; in its cone a spotlight is as bright as a bulb, however wide the cone is.
  const intensity = times(light, given / 4);
  return [lamp.kind === "bulb" ? { kind: "bulb", ...base, position, radius: ball, intensity } : { kind: "spot", ...base, position, radius: ball, cone: lamp.cone * DEGREE, intensity }];
}

/** The lamp at every shown place of its body, then on the copies of that. */
function* standings(lamp: Lamp, places: Places, scene: LightScene): Generator<Standing> {
  for (const { place, start } of places.of(lamp)) {
    const stands = standing(lamp, place, start, places, scene.bodies);
    if (stands) yield stands;
  }
  for (const copy of repeatsOfBody(scene.doc, placeOfLamp(lamp).body)) {
    for (const { place, start } of places.of(lamp, copy.body)) {
      const stands = standingOnCopy(lamp, copy, place, start, places, scene);
      if (stands) yield stands;
    }
  }
}

/** The colours the gradients of the light groups give. */
export interface GradientColours {
  /** Of a lamp at one of its places: by the lamp, "@" and the place of the body it stands on (placedKey). */
  readonly lamps: ReadonlyMap<string, string>;
  /** Of a light as the list has it (LightEntry.key): a body or a face that glows, and of a lamp the colour at its first place in the row. */
  readonly lights: ReadonlyMap<string, string>;
}

const NO_COLOURS: GradientColours = { lamps: new Map(), lights: new Map() };
const lampPlaceKey = (lamp: string, place: PlacedBody): string => `${lamp}@${placedKey(place)}`;

/** The middle of the box around points of a body: of all of them, or of those of one face. */
function middleOf({ mesh: { positions, indices } }: LampBody, face?: { triangleStart: number; triangleCount: number }): Vec3 | undefined {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const count = face ? 3 * face.triangleCount : positions.length / 3;
  for (let i = 0; i < count; i++) {
    const vertex = face ? indices[3 * face.triangleStart + i]! : i;
    for (let k = 0; k < 3; k++) {
      const v = positions[3 * vertex + k]!;
      min[k] = Math.min(min[k]!, v);
      max[k] = Math.max(max[k]!, v);
    }
  }
  return count > 0 ? [(min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2] : undefined;
}

/** Where a lamp is on its face or edge, however it is aimed and whatever the size of the scene. */
function footOf(lamp: Lamp, { at, on, size }: Standing): Vec3 {
  if ("pieces" in on) return placedPoint(at, scale(on.pieces.reduce<Vec3>((sum, p) => add(sum, p.middle), [0, 0, 0]), 1 / on.pieces.length));
  const lift = (lamp.kind === "strip" ? 0 : (lamp.lift ?? 0)) * size;
  return add(placedPoint(at, on.seat.point), scale(placedDirection(at, on.seat.normal), lift));
}

/**
 * The rows of the groups that have a gradient and the colour of every step. The row follows from the model as it is built (every place of every body, the hidden
 * ones too), not from where things are shown at the moment: switching off or hiding a light, a turntable, an animation or the exploded view change no colour.
 *
 * A small file can have many groups of many lights each, so what bounds one group bounds all of them together: the steps (MAX_RENDER_OWN_LAMPS) and the walks from
 * light to light (the squares of the groups add up to that of MAX_WALKED). A group beyond the walks runs along its longest side, a light beyond the steps keeps its colour.
 */
function colouredRows(doc: HalfCubeDocument, bodies: ReadonlyMap<string, LampBody>): GradientColours {
  const groups = lightGroupsOf(doc).filter((g) => g.gradient);
  const shown = placesOfBodies(doc, [...bodies.keys()], { hidden: true });
  const places = new Places({ doc, bodies, places: shown, radius: 1 }), first = new Map<string, PlacedBody>();
  for (const p of shown) if (!first.has(p.body)) first.set(p.body, p);
  const lamps = new Map<string, string>(), lights = new Map<string, string>(), entries = lightList(doc, null).lights;
  const scene: LightScene = { doc, bodies, places: shown, radius: 1 };
  const facesOf = new Map<LampBody, Map<string, LampBody["faces"][number]>>();
  const faceNamed = (body: LampBody, name: string): LampBody["faces"][number] | undefined => {
    let named = facesOf.get(body);
    // Backwards, so that the first of two with one name counts.
    if (!named) facesOf.set(body, (named = new Map([...body.faces].reverse().map((f) => [f.name, f]))));
    return named.get(name);
  };
  let stepsLeft = MAX_RENDER_OWN_LAMPS, walksLeft = MAX_WALKED ** 2;
  for (const group of groups) {
    if (stepsLeft <= 0) break;
    /** A step of the row: a lamp at one place, or a part or face that glows at its first one. */
    const steps: (RowPoint & { light: string; lamp: boolean })[] = [];
    for (const entry of entries) {
      if (entry.group !== group.id) continue;
      if (steps.length >= stepsLeft) break;
      const { member } = entry;
      if (member.kind === "lamp") {
        const lamp = lampById(doc, member.lamp)!;
        for (const stands of standings(lamp, places, scene)) {
          steps.push({ key: lampPlaceKey(lamp.id, shown[stands.place]!), at: footOf(lamp, stands), light: entry.key, lamp: true });
          if (steps.length >= stepsLeft) break;
        }
      } else if (member.kind === "body" || member.kind === "face") {
        const body = bodies.get(member.body), place = first.get(member.body);
        const face = body && member.kind === "face" ? faceNamed(body, member.face) : undefined;
        if (!body || !place || (member.kind === "face" && !face)) continue;
        const middle = middleOf(body, face);
        if (middle) steps.push({ key: entry.key, at: placedPoint(place.at, middle), light: entry.key, lamp: false });
      }
    }
    stepsLeft -= steps.length;
    const walks = steps.length ** 2, walked = walks <= walksLeft;
    if (walked) walksLeft -= walks;
    const { order, closed } = rowOf(steps, walked), colours = gradientColors(group.gradient!, order.length, closed);
    order.forEach((index, i) => {
      const step = steps[index]!;
      if (step.lamp) lamps.set(step.key, colours[i]!);
      if (!lights.has(step.light)) lights.set(step.light, colours[i]!);
    });
  }
  return { lamps, lights };
}

const sameMeshes = (a: ReadonlyMap<string, LampBody>, b: ReadonlyMap<string, LampBody>): boolean => a === b || (a.size === b.size && [...a].every(([id, body]) => b.get(id)?.mesh === body.mesh));
/** Worked out once for a document and its shown bodies: the view and a film ask for every picture anew. */
const COLOURED = new WeakMap<HalfCubeDocument, { bodies: ReadonlyMap<string, LampBody>; colours: GradientColours }>();

/** Which colours the gradients give the lights of a document; empty without any gradient. `bodies`: of the shown model, by id. */
export function gradientColours(doc: HalfCubeDocument, bodies: ReadonlyMap<string, LampBody>): GradientColours {
  if (!lightGroupsOf(doc).some((g) => g.gradient)) return NO_COLOURS;
  const known = COLOURED.get(doc);
  if (known && sameMeshes(known.bodies, bodies)) return known.colours;
  const colours = colouredRows(doc, bodies);
  COLOURED.set(doc, { bodies, colours });
  return colours;
}

/**
 * Every light of the lamps that shine, lamp by lamp in the order of the document. Empty at once for a document without lamps. Lamps multiply with the places of their
 * part, so a small file can have millions of lights: it ends after the first lamp that goes beyond what a picture takes (MAX_RENDER_OWN_LAMPS), which then says so.
 */
export function worldLights(scene: LightScene): WorldLight[] {
  const lamps = lampsOf(scene.doc);
  if (lamps.length === 0 || scene.places.length === 0) return [];
  const groups = groupLookup(scene.doc);
  const shining = lamps.flatMap((lamp) => {
    const strength = lampStrength(lamp, groups);
    return strength > 0 ? [{ lamp, strength }] : [];
  });
  if (shining.length === 0) return [];
  const places = new Places(scene), out: WorldLight[] = [];
  const tinted = gradientColours(scene.doc, scene.bodies).lamps;
  for (const { lamp, strength } of shining) {
    for (const stands of standings(lamp, places, scene)) {
      const color = tinted.size === 0 ? undefined : tinted.get(lampPlaceKey(lamp.id, scene.places[stands.place]!));
      out.push(...lightsOfLamp(color === undefined ? lamp : { ...lamp, color }, strength, stands, scene.radius));
      if (out.length > MAX_RENDER_OWN_LAMPS) return out;
    }
  }
  return out;
}

/** Where a lamp stands at one of its places and what it shines at, whether it is on or not: for what is drawn of the lamp itself, never of its light. */
export interface LampSign {
  /** Id of the lamp. */
  readonly lamp: string;
  readonly kind: Lamp["kind"];
  /** The way to the part it belongs to, as lamp.setTarget and lamp.setSeat take it ("i7/i3"; "" at the top). */
  readonly place: string;
  /** Its light at strength 1: one entry, of a strip one per piece. */
  readonly lights: readonly WorldLight[];
  /** The point it shines at; null: straight away from its face. */
  readonly target: Vec3 | null;
}

/** So many signs are drawn at most, shared evenly by the lamps. */
export const MAX_LAMP_SIGNS = 2000;

/** Every lamp at every place it is shown at, not on the copies of its body, because it is moved and aimed where it is; as far as MAX_LAMP_SIGNS reaches, lamp by lamp in the order of the document. One that has lost its place is not in it. */
export function lampSigns(scene: LightScene): LampSign[] {
  const lamps = lampsOf(scene.doc);
  if (lamps.length === 0 || scene.places.length === 0) return [];
  const places = new Places(scene), each = Math.max(1, Math.floor(MAX_LAMP_SIGNS / lamps.length)), out: LampSign[] = [];
  for (const lamp of lamps) {
    let left = each;
    for (const { place, start } of places.of(lamp)) {
      const stands = standing(lamp, place, start, places, scene.bodies), lights = stands ? lightsOfLamp(lamp, 1, stands, scene.radius) : [];
      if (!stands || lights.length === 0) continue;
      out.push({ lamp: lamp.id, kind: lamp.kind, place: start, lights, target: stands.aim ?? null });
      if (--left === 0) break;
    }
  }
  return out;
}
