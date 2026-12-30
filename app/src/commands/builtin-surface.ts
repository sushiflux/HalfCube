// The command of the surfaces with pictures: a shipped one, one of the document or one from pictures that were taken over goes on bodies, components or single faces,
// or the one that is there is laid otherwise. Another command lets them give off light or stops that, and a third takes an appearance out of the document. One undo
// step each. The work is in materials/surface-edit.ts.
import { MAX_GLOW_STRENGTH, MAX_TEXTURE_RELIEF_MM, MAX_TEXTURE_TILE_MM, MIN_TEXTURE_TILE_MM, TEXTURE_ROLES } from "../document/surface.ts";
import type { SurfacePicture } from "../document/types.ts";
import { deleteAppearance, entryNameFrom } from "../document/materials.ts";
import { linkedRefusalMessage } from "../document/link-lock.ts";
import type { AppearanceTarget } from "../materials/assign-appearance.ts";
import { ownSurface, type PicturesByRole } from "../materials/own-surface.ts";
import { shippedSurface, takeShippedSurface } from "../materials/shipped-surfaces.ts";
import { applySurface, type GlowChange, type SurfaceChange, type SurfaceRefusal, type SurfaceSettings } from "../materials/surface-edit.ts";
import { isNetOrigin, NET_SURFACE_PREFIX } from "../net-surfaces/origin.ts";
import { projectSizeLimit } from "../model/meshes.ts";
import { languages } from "../i18n/registry.ts";
import { fail, failParams, type CommandRegistry } from "./registry.ts";
import { array, boolean, number, object, oneOf, optional, string } from "./params.ts";

export function defineSurfaceCommands(registry: CommandRegistry): void {
  defineDeleteAppearance(registry);
  defineSetGlow(registry);
  const picture = (what: string) => optional(string({ minLength: 64, description: `Checksum of a picture that was taken over (surfacePictures.take), as the ${what} of a new surface.` }));
  registry.define({
    id: "body.setSurface",
    title: "commands.body.setSurface",
    inOtherDocument: "refuse",
    params: object({
      bodies: optional(array(string(), { description: "Ids of the bodies. With faces: exactly one body." })),
      components: optional(array(string(), { description: "Ids of components: every body in each and below it. Not together with faces." })),
      faces: optional(array(string({ minLength: 1 }), { description: "Names of faces of the one body in bodies: only these faces get the surface." })),
      surface: optional(string({ minLength: 1, description: "Key of a shipped surface (\"oaknatural\"): it is copied into the document with its pictures. Name one of surface, appearance, pictures and none, or nothing of it to change only how the pictures lie that the target has." })),
      appearance: optional(string({ minLength: 1, description: "Id of an appearance of the document." })),
      color: picture("colour"),
      roughness: picture("roughness"),
      height: picture("height"),
      name: optional(string({ description: "Name of the new surface, with pictures; cut when it is too long. Default: Picture." })),
      relief: optional(number({ min: 0, max: MAX_TEXTURE_RELIEF_MM, description: "With a height picture: from its lowest to its highest place, in mm." })),
      metalness: optional(number({ min: 0, max: 1, description: "With pictures: how much of the new surface is metal, one value for all of it. Default 0." })),
      origin: optional(string({ description: `Where the pictures of a new surface came from: "${NET_SURFACE_PREFIX}<id>?width=<mm>" for one of Poly Haven, with its real width (may be left out). Kept in the document; nothing is downloaded.` })),
      none: optional(boolean({ description: "true: takes the appearance of its own away from the target." })),
      size: optional(number({ min: MIN_TEXTURE_TILE_MM, max: MAX_TEXTURE_TILE_MM, description: "Width of one repeat in mm; the height follows from the shape of the picture." })),
      rotation: optional(number({ min: -360, max: 360, description: "Degrees, counter-clockwise seen from outside." })),
      strength: optional(number({ min: 0, max: 1, description: "How much of the colour, the roughness and the height shows, 0 to 1." })),
      seamless: optional(boolean({ description: "true: no edge shows where the picture repeats." })),
      language: optional(oneOf(languages, { description: "The language of the name a shipped surface gets in the document. Default en." })),
    }),
    run: async (ctx, p) => {
      const bodies = p.bodies ?? [], components = p.components ?? [];
      if (p.faces !== undefined) {
        if (bodies.length !== 1 || components.length > 0) failParams([{ path: "bodies", message: "Faces belong to exactly one body: name that body in bodies and no component." }]);
        if (p.faces.length === 0) failParams([{ path: "faces", message: "Name at least one face." }]);
      } else if (bodies.length === 0 && components.length === 0) fail("invalid_params", "Name at least one body or one component.");
      const target: AppearanceTarget = p.faces !== undefined ? { kind: "faces", body: bodies[0]!, faces: p.faces } : { kind: "bodies", targets: { bodies, components } };
      const own = TEXTURE_ROLES.some((role) => p[role] !== undefined);
      if ([p.surface !== undefined, p.appearance !== undefined, own, p.none === true].filter(Boolean).length > 1) fail("invalid_params", "Name only one of surface, appearance, pictures and none.");
      if (p.origin !== undefined && (!own || !isNetOrigin(p.origin))) failParams([{ path: "origin", message: `Goes with pictures, and is "${NET_SURFACE_PREFIX}" with an id behind it, and its width when it is known.` }]);
      const settings: Partial<SurfaceSettings> = {
        ...(p.size === undefined ? {} : { size: p.size }),
        ...(p.rotation === undefined ? {} : { rotation: p.rotation }),
        ...(p.strength === undefined ? {} : { strength: p.strength }),
        ...(p.seamless === undefined ? {} : { seamless: p.seamless }),
      };
      const done = (change: SurfaceChange) => {
        const result = applySurface(ctx.store, target, change, (doc) => (ctx.model.meshes ? projectSizeLimit(ctx.model.meshes.bytesIn(doc), ctx.model.pictures?.list().map((p) => p.bytes.byteLength)) : null));
        return result.ok ? { appearances: result.appearances, bodies: result.bodies, changed: result.changed } : refuse(result);
      };
      if (p.none === true) return done({ kind: "none" });
      if (p.appearance !== undefined) return done({ kind: "appearance", id: p.appearance, settings });
      if (p.surface === undefined && !own) {
        if (Object.keys(settings).length === 0) fail("invalid_params", "Say what to change: a surface, or one of size, rotation, strength and seamless.");
        return done({ kind: "settings", settings });
      }

      // Reading and unpacking pictures takes a moment. A project that was opened meanwhile gets nothing, though it may have bodies with the same ids.
      const { documentId } = ctx.store.getSnapshot();
      const stillOpen = (): void => {
        if (ctx.store.getSnapshot().documentId !== documentId) fail("unavailable", "Another document was opened while the pictures of the surface were loading.", { reason: "other_document" });
      };
      const pictures = ctx.model.surfacePictures ?? fail("unavailable", "This model takes no pictures.", { reason: "no_pictures" });
      if (p.surface !== undefined) {
        const shipped = shippedSurface(p.surface) ?? fail("not_found", `The program has no surface "${p.surface}".`, { id: p.surface });
        const taken = await takeShippedSurface(shipped, pictures, p.language ?? "en");
        if (!taken.ok) return fail("refused", `The pictures of the surface cannot be used (${taken.code}).`, { ...taken });
        try {
          stillOpen();
          return done({ kind: "surface", surface: taken.surface, settings });
        } finally {
          taken.release();
        }
      }
      const byRole: PicturesByRole = {}, releases: (() => void)[] = [];
      try {
        for (const role of TEXTURE_ROLES) {
          const checksum = p[role];
          if (checksum === undefined) continue;
          const facts: SurfacePicture = pictures.factsOf(checksum) ?? fail("not_found", `No picture with the checksum "${checksum}" was taken over.`, { id: checksum });
          releases.push(pictures.hold(checksum));
          byRole[role] = facts;
        }
        const surface = await ownSurface(byRole, pictures, { name: entryNameFrom(p.name ?? "") || "Picture", ...(p.size === undefined ? {} : { size: p.size }), ...(p.relief === undefined ? {} : { relief: p.relief }), ...(p.metalness === undefined ? {} : { metalness: p.metalness }), ...(p.origin === undefined ? {} : { origin: p.origin }) });
        stillOpen();
        return done({ kind: "surface", surface, settings });
      } finally {
        for (const release of releases) release();
      }
    },
  });
}

function defineSetGlow(registry: CommandRegistry): void {
  registry.define({
    id: "body.setGlow",
    title: "commands.body.setGlow",
    inOtherDocument: "refuse",
    params: object({
      bodies: optional(array(string(), { description: "Ids of the bodies. With faces: exactly one body." })),
      components: optional(array(string(), { description: "Ids of components: every body in each and below it. Not together with faces." })),
      faces: optional(array(string({ minLength: 1 }), { description: "Names of faces of the one body in bodies: only these faces give off light or stop doing so." })),
      on: boolean({ description: "true: the target gives off light; false: it does not. A target of whole bodies includes their faces with an appearance of their own." }),
      color: optional(string({ minLength: 7, description: "With on true: the colour of the light, \"#rrggbb\". Left out: what it had, else a warm white." })),
      strength: optional(number({ min: 0, max: MAX_GLOW_STRENGTH, description: "With on true: how bright the light is. Left out: what it had, else the usual strength." })),
      onlyGlowing: optional(boolean({ description: "With on true: only what gives off light already gets the colour and the strength." })),
      language: optional(oneOf(languages, { description: "The language of the name an appearance gets that is made for a part without one. Default en." })),
    }),
    run: (ctx, p) => {
      const bodies = p.bodies ?? [], components = p.components ?? [];
      if (p.faces !== undefined) {
        if (bodies.length !== 1 || components.length > 0) failParams([{ path: "bodies", message: "Faces belong to exactly one body: name that body in bodies and no component." }]);
        if (p.faces.length === 0) failParams([{ path: "faces", message: "Name at least one face." }]);
      } else if (bodies.length === 0 && components.length === 0) fail("invalid_params", "Name at least one body or one component.");
      if (!p.on && (p.color !== undefined || p.strength !== undefined || p.onlyGlowing !== undefined)) failParams([{ path: "on", message: "A colour, a strength and onlyGlowing go with on true." }]);
      const target: AppearanceTarget = p.faces !== undefined ? { kind: "faces", body: bodies[0]!, faces: p.faces } : { kind: "bodies", targets: { bodies, components } };
      const glow: GlowChange = p.on ? { on: true, ...(p.color === undefined ? {} : { color: p.color }), ...(p.strength === undefined ? {} : { strength: p.strength }), ...(p.onlyGlowing === undefined ? {} : { onlyGlowing: p.onlyGlowing }) } : { on: false };
      const result = applySurface(ctx.store, target, { kind: "glow", glow, language: p.language ?? "en" });
      return result.ok ? { appearances: result.appearances, bodies: result.bodies, changed: result.changed } : refuse(result);
    },
  });
}

function defineDeleteAppearance(registry: CommandRegistry): void {
  registry.define({
    id: "appearance.delete",
    title: "commands.appearance.delete",
    inOtherDocument: "refuse",
    params: object({ appearance: string({ minLength: 1, description: "Id of an appearance of the document, also of a surface with pictures. Everything that is drawn with it loses it; its pictures are not in the project file any more once it is saved." }) }),
    run: (ctx, { appearance }) => {
      const result = deleteAppearance(ctx.store, appearance);
      if (result.ok) return { appearance, bodies: result.bodies };
      if (result.reason === "linked") return fail("refused", linkedRefusalMessage(result.refusal), { reason: "linked", linked: result.refusal });
      return fail("not_found", `The document has no appearance "${appearance}".`, { id: appearance });
    },
  });
}

function refuse(r: SurfaceRefusal): never {
  switch (r.reason) {
    case "unknown_target":
      return fail("not_found", `The ${r.kind} "${r.id}" is not in the document.`, { id: r.id });
    case "unknown_appearance":
      return fail("not_found", `The document has no appearance "${r.id}".`, { id: r.id });
    case "no_pictures":
      return fail("refused", "Nothing of the target is drawn with pictures.", { reason: r.reason });
    case "invalid":
      return fail("invalid_params", `${r.path} ${r.text}.`, { reason: r.reason, path: r.path });
    case "too_many":
      return fail("refused", `The document holds ${r.max} appearances already; that is the most.`, { reason: r.reason, max: r.max });
    case "limit":
      return fail("refused", `The pictures of the document would break the limit ${r.limit.what} (${r.limit.actual}, allowed are ${r.limit.allowed}).`, { reason: r.reason, limit: r.limit });
    case "linked":
      return fail("refused", linkedRefusalMessage(r.refusal), { reason: "linked", linked: r.refusal });
  }
}
