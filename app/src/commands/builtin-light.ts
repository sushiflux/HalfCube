// The commands of the lights: lamp.* (lamps that stand on a part), light.set (any lights at once, also parts and faces that glow) and lightGroup.*. One call is one
// undo step; a call that changes nothing makes none. What they do stands in lights/light-edit.ts, which a live preview uses too.
import { MAX_GRADIENT_COLORS, MAX_GROUP_BRIGHTNESS, MAX_LAMPS, MAX_LIGHT_GROUP_MEMBERS, MAX_LIGHT_NAME_LENGTH, MIN_GRADIENT_COLORS, MIN_GROUP_BRIGHTNESS } from "../document/lights.ts";
import { linkedRefusalMessage } from "../document/link-lock.ts";
import type { LightGroupMember } from "../document/types.ts";
import { languages } from "../i18n/registry.ts";
import { LAMP_RANGES, withLightChange, type LightChange, type LightRefusal } from "../lights/light-edit.ts";
import { GLOW_MAX_STRENGTH } from "../materials/glow.ts";
import { array, boolean, number, object, oneOf, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

const id = (description: string) => string({ minLength: 1, description });
const lampId = id("Id of the lamp.");
const groupId = id("Id of the light group.");
const lampIds = array(string({ minLength: 1 }), { minItems: 1, maxItems: MAX_LAMPS, description: "Ids of the lamps." });
const name = (description: string) => string({ minLength: 1, maxLength: MAX_LIGHT_NAME_LENGTH, description });
const color = (description: string) => string({ minLength: 7, maxLength: 7, description });
const strength = (description: string) => number({ min: 0, max: GLOW_MAX_STRENGTH, description });
const language = optional(oneOf(languages, { description: "The language of the name an appearance gets that is made. Default en." }));
const millimetre = number({ min: -1e9, max: 1e9 });
const point = object({ x: millimetre, y: millimetre, z: millimetre }, { description: "A point in mm in the coordinates of the body." });
const place = optional(string({ description: "Of a body that is there several times: at which place, the ids of the occurrences on the way to it (i7/i3). Absent: the first." }));

const seat = object(
  {
    body: id("Id of the body the lamp stands on."),
    at: place,
    face: optional(id("Persistent name of the face; every kind but a strip.")),
    edge: optional(id("Persistent name of the edge a strip runs along.")),
    point: optional(point),
  },
  { description: "Where the lamp stands: on a face, at the point of it nearest to point, or along an edge." },
);
const target = object(
  { body: optional(id("Id of the body whose point it is; the lamp then follows it. Absent: a point in the coordinates of the body the lamp stands on.")), at: place, point },
  { description: "What a spotlight or a panel shines at." },
);
const values = {
  on: optional(boolean({ description: "false: it is switched off and keeps its colour and strength." })),
  color: optional(color("Colour of the light, \"#rrggbb\".")),
  strength: optional(strength("How bright it is, on the scale of a glowing part.")),
  cone: optional(number({ ...LAMP_RANGES.cone, description: "Spotlight: the whole angle of its cone in degrees." })),
  size: optional(number({ ...LAMP_RANGES.size, description: "Bulb: its diameter in mm. The larger, the softer the shadows; the brightness stays." })),
  width: optional(number({ ...LAMP_RANGES.width, description: "Panel: its width in mm." })),
  height: optional(number({ ...LAMP_RANGES.height, description: "Panel: its height in mm." })),
  turn: optional(number({ ...LAMP_RANGES.turn, description: "Panel: degrees it is turned about the direction it shines in." })),
  lift: optional(number({ ...LAMP_RANGES.lift, description: "How far it hangs off its face in mm; not for a strip." })),
};
const member = object(
  {
    kind: oneOf(["body", "component", "face", "lamp"] as const, { description: "What it is." }),
    body: optional(id("Id of the body (kinds body, face).")),
    component: optional(id("Id of the component (kind component): all that shines in it.")),
    face: optional(id("Persistent name of the face (kind face).")),
    lamp: optional(id("Id of the lamp (kind lamp).")),
  },
  { description: "A light: a body or a face that glows, a component with all in it, or a lamp." },
);
const members = (description: string, minItems = 1) => array(member, { minItems, maxItems: MAX_LIGHT_GROUP_MEMBERS, description });

type MemberParam = { kind: LightGroupMember["kind"]; body?: string | undefined; component?: string | undefined; face?: string | undefined; lamp?: string | undefined };
function toMember(p: MemberParam, index: number): LightGroupMember {
  const need = (field: "body" | "component" | "face" | "lamp"): string => p[field] ?? failParams([{ path: `members[${index}].${field}`, message: `members[${index}] of kind "${p.kind}" needs "${field}".`, code: "required" }]);
  switch (p.kind) {
    case "body":
      return { kind: "body", body: need("body") };
    case "component":
      return { kind: "component", component: need("component") };
    case "face":
      return { kind: "face", body: need("body"), face: need("face") };
    case "lamp":
      return { kind: "lamp", lamp: need("lamp") };
  }
}

function refuse(r: LightRefusal): never {
  switch (r.reason) {
    case "not_found":
      return fail("not_found", `The ${r.kind} "${r.id}" is not in the document${r.kind === "body" ? " or not in the shown model" : ""}.`, { id: r.id, kind: r.kind });
    case "not_there":
      return fail("not_found", `The body has no ${r.kind} "${r.name}" in the shown model.`, { reason: r.reason, kind: r.kind, name: r.name });
    case "wrong_place":
      return fail("invalid_params", r.kind === "strip" ? "A strip runs along an edge: name it in seat.edge." : "This lamp stands on a face: give seat.face and seat.point.", { reason: r.reason });
    case "no_target":
      return fail("invalid_params", `A ${r.kind} shines at no target.`, { reason: r.reason });
    case "name":
      return failParams([{ path: "name", message: r.issue === "empty" ? "The name is empty." : `A name has at most ${MAX_LIGHT_NAME_LENGTH} characters.`, code: "invalid_name" }]);
    case "too_many":
      return fail("refused", `The document can take no more: at most ${r.max} ${r.what === "members" ? "things in a light group" : r.what === "groups" ? "light groups" : "lamps"}.`, { reason: r.reason, what: r.what, limit: r.max });
    case "invalid":
      return failParams([{ path: r.path, message: `${r.path} ${r.text}.` }]);
    case "linked":
      return fail("refused", linkedRefusalMessage(r.refusal), { reason: "linked", linked: r.refusal });
    case "surface":
      return fail("refused", `The light of a part cannot be changed: ${r.refusal.reason}.`, { ...r.refusal });
  }
}

function change(ctx: CommandContext, asked: LightChange): { id?: string; changed: boolean; fixed?: boolean; skipped?: number } {
  const doc = ctx.store.getSnapshot();
  const edit = withLightChange(doc, new Map(ctx.model.getModelView().bodies.map((b) => [b.id, b])), asked, (letter) => ctx.store.newId(letter));
  if (!edit.ok) return refuse(edit);
  if (edit.doc !== doc) ctx.store.commit(edit.doc);
  return { ...(edit.id === undefined ? {} : { id: edit.id }), changed: edit.doc !== doc, ...(edit.fixed ? { fixed: true } : {}), ...(edit.skipped === undefined ? {} : { skipped: edit.skipped }) };
}

export function defineLightCommands(registry: CommandRegistry): void {
  registry.define({
    id: "lamp.create",
    title: "commands.lamp.create",
    inOtherDocument: "refuse",
    params: object({
      kind: oneOf(["spot", "bulb", "panel", "strip"] as const, { description: "spot: a cone of light; bulb: light in all directions; panel: a flat rectangle; strip: a line of light along an edge." }),
      name: optional(name("Its name. Default: the kind with the next free number.")),
      seat,
      target: optional(target),
      onlyHere: optional(boolean({ description: "true: only at this place of a part that is there several times. Default: at all of them." })),
      ...values,
    }),
    run: (ctx, params) => change(ctx, { command: "lamp.create", params }),
  });
  registry.define({ id: "lamp.set", title: "commands.lamp.set", inOtherDocument: "refuse", params: object({ lamps: lampIds, ...values }), run: (ctx, params) => change(ctx, { command: "lamp.set", params }) });
  registry.define({ id: "lamp.rename", title: "commands.lamp.rename", inOtherDocument: "refuse", params: object({ lamp: lampId, name: name("The new name.") }), run: (ctx, params) => change(ctx, { command: "lamp.rename", params }) });
  registry.define({ id: "lamp.delete", title: "commands.lamp.delete", inOtherDocument: "refuse", params: object({ lamps: lampIds }), run: (ctx, params) => change(ctx, { command: "lamp.delete", params }) });
  const lampPlace = optional(string({ description: "Of a lamp in a part that is there several times: the place that is meant, the ids of the occurrences on the way to that part. Absent: the one the new end lies in, or the first." }));
  registry.define({
    id: "lamp.setTarget",
    title: "commands.lamp.setTarget",
    inOtherDocument: "refuse",
    params: object({ lamp: lampId, target: optional(target), place: lampPlace }, { description: "Without target the lamp shines straight away from its face." }),
    run: (ctx, params) => change(ctx, { command: "lamp.setTarget", params }),
  });
  registry.define({ id: "lamp.setSeat", title: "commands.lamp.setSeat", inOtherDocument: "refuse", params: object({ lamp: lampId, seat, place: lampPlace }), run: (ctx, params) => change(ctx, { command: "lamp.setSeat", params }) });
  registry.define({
    id: "light.set",
    title: "commands.light.set",
    inOtherDocument: "refuse",
    params: object({ members: members("The lights."), on: values.on, color: values.color, strength: values.strength, language }),
    run: (ctx, { members: list, ...params }) => change(ctx, { command: "light.set", params: { ...params, members: list.map(toMember) } }),
  });

  registry.define({
    id: "lightGroup.create",
    title: "commands.lightGroup.create",
    inOtherDocument: "refuse",
    params: object({
      name: optional(name("Its name. Default \"Light group\" with the next free number.")),
      members: optional(members("What is in it. A thing is in one group at most: it leaves the one it was in.", 0)),
      brightness: optional(number({ min: MIN_GROUP_BRIGHTNESS, max: MAX_GROUP_BRIGHTNESS, description: "Factor on the strength of all of it. Default 1." })),
    }),
    run: (ctx, { members: list = [], ...params }) => change(ctx, { command: "lightGroup.create", params: { ...params, members: list.map(toMember) } }),
  });
  registry.define({ id: "lightGroup.rename", title: "commands.lightGroup.rename", inOtherDocument: "refuse", params: object({ group: groupId, name: name("The new name.") }), run: (ctx, params) => change(ctx, { command: "lightGroup.rename", params }) });
  registry.define({ id: "lightGroup.delete", title: "commands.lightGroup.delete", inOtherDocument: "refuse", params: object({ group: groupId }), run: (ctx, params) => change(ctx, { command: "lightGroup.delete", params }) });
  registry.define({
    id: "lightGroup.add",
    title: "commands.lightGroup.add",
    inOtherDocument: "refuse",
    params: object({ group: groupId, members: members("What comes into it, out of the group it is in.") }),
    run: (ctx, { group, members: list }) => change(ctx, { command: "lightGroup.add", params: { group, members: list.map(toMember) } }),
  });
  registry.define({
    id: "lightGroup.remove",
    title: "commands.lightGroup.remove",
    inOtherDocument: "refuse",
    params: object({ members: members("What leaves its group.") }),
    run: (ctx, { members: list }) => change(ctx, { command: "lightGroup.remove", params: { members: list.map(toMember) } }),
  });
  registry.define({
    id: "lightGroup.set",
    title: "commands.lightGroup.set",
    inOtherDocument: "refuse",
    params: object({ group: groupId, on: optional(boolean({ description: "Switches all of it; each light keeps its own switch." })), brightness: optional(number({ min: MIN_GROUP_BRIGHTNESS, max: MAX_GROUP_BRIGHTNESS, description: "Factor on the strength of all of it." })) }),
    run: (ctx, params) => change(ctx, { command: "lightGroup.set", params }),
  });
  registry.define({
    id: "lightGroup.setGradient",
    title: "commands.lightGroup.setGradient",
    inOtherDocument: "refuse",
    params: object(
      {
        group: groupId,
        gradient: optional(
          object(
            {
              colors: array(string({ minLength: 7, maxLength: 7 }), { minItems: MIN_GRADIENT_COLORS, maxItems: MAX_GRADIENT_COLORS, description: "Colours \"#rrggbb\", from one end of the row to the other." }),
              reversed: optional(boolean({ description: "true: the row runs the other way." })),
            },
            { description: "A still colour gradient along the lights of the group." },
          ),
        ),
      },
      { description: "Without gradient every light of the group shines in its own colour again." },
    ),
    run: (ctx, params) => change(ctx, { command: "lightGroup.setGradient", params }),
  });
  registry.define({
    id: "lightGroup.setColor",
    title: "commands.lightGroup.setColor",
    inOtherDocument: "refuse",
    params: object({ group: groupId, color: color("The colour every light of it gets as its own, \"#rrggbb\"."), language }),
    run: (ctx, params) => change(ctx, { command: "lightGroup.setColor", params }),
  });
}
