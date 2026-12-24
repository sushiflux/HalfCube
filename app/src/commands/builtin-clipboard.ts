// The commands behind Ctrl+C and Ctrl+V: `clipboard.copy` puts what is chosen on the program's own clipboard and
// `clipboard.paste` puts a copy where the target point says, in one undo step, with no dialog. The window runs them on the keys; scripts and the later AI
// interface call the same ones, with an exact target point instead of the pointer.
//
//   - Bodies: the paste is a `move` step with copy: true (steps/move/*), made with the same building blocks the command `move.create` uses
//     (not by calling that command: a command that runs while another one runs would wait for it for ever, see CommandRegistry.run). The move is from the
//     centre of the original's bounding box to the target (clipboard/place.ts has the rules for a surface and for free space).
//   - Sketch elements: only into the open sketch they were copied from, through the modification "copy" of the sketch editor, the way of the Move tool
//     with the switch "copy" (model/sketch-modify/copy.ts): one undo step of the sketch, constraints among the copied elements go along.
//
// The clipboard holds references (clipboard/store.ts); a paste reads the document as it is then. Every refusal has a `details.reason` the window words
// calmly (steps.clipboard.notice.*).
import { boundsOfBox, isNoMove, placeCentre, placeCopy, unionBox, type PasteHit } from "../clipboard/place.ts";
import { rectCentre, sketchSelectionRect } from "../clipboard/sketch-bounds.ts";
import { clipboardOf } from "../clipboard/store.ts";
import { homeFor, placePart, type PartTarget } from "../clipboard/part-place.ts";
import { activePlaceOf } from "../document/active-place.ts";
import { componentOf, componentOfBody, ROOT_COMPONENT } from "../document/components.ts";
import { spaceOf } from "../document/occurrences.ts";
import { withinModelExtent } from "../document/model-limits.ts";
import { curveElements } from "../document/sketch-elements.ts";
import { isProjectedId, type SketchData } from "../document/types.ts";
import { copyIds } from "../model/sketch-relations.ts";
import { Invalid } from "../model/sketch-shape.ts";
import { commitMotion, motionHostFor, moveDraftFrom } from "../steps/move/commands.ts";
import { defaultDraft } from "../steps/move/draft.ts";
import { startMove } from "../steps/move/start.ts";
import type { Vec3 } from "../viewport/math.ts";
import { addedIds, expectOk, noOpenSketch, openSketchData, sketchIsOpen, type SketchIds } from "./common.ts";
import { insertPart, partBoxIn } from "./builtin-occurrence.ts";
import { array, number, object, optional, string, vec2 } from "./params.ts";
import { fail, failParams, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";

const point3 = (description: string) => object({ x: number(), y: number(), z: number() }, { description });

const triple = (v: { x: number; y: number; z: number }): Vec3 => [v.x, v.y, v.z];
const mm = (value: number) => ({ value, unit: "mm" as const });

/** Why a paste cannot run now, from what is on the clipboard and whether a sketch is open; true when it can. */
export function pasteAvailability(ctx: AvailabilityContext): true | Unavailable {
  const content = clipboardOf(ctx.store).get();
  if (!content) return { reason: "clipboard_empty", message: "The clipboard is empty; copy bodies or sketch elements first (clipboard.copy)." };
  if (content.kind === "part") return ctx.workspace.sketch ? { ...sketchIsOpen, message: "Parts cannot be pasted into a sketch; finish it with sketch.finish first." } : true;
  if (content.kind === "bodies") return ctx.workspace.sketch ? { ...sketchIsOpen, message: "Bodies cannot be pasted into a sketch; finish it with sketch.finish first." } : true;
  return ctx.workspace.sketch ? true : { ...noOpenSketch, message: "Sketch elements can only be pasted into a sketch; open the sketch they came from." };
}

/** The elements of a sketch the ids name: points, curves and patterns (constraints and dimensions go along with a copy, they are never chosen). */
function missingElements(sketch: SketchData, ids: readonly string[]): string[] {
  const known = new Set<string>([...sketch.points.map((p) => p.id), ...curveElements(sketch).map((c) => c.id), ...(sketch.patterns ?? []).map((p) => p.id)]);
  return ids.filter((id) => !known.has(id));
}

/**
 * What a copy leaves chosen: the curves it made (a pattern's own copies follow their sources and are no part of a choice) and the points it made that no
 * made curve owns. The same set a user would have chosen by hand to copy the same again.
 */
export function chosenAfterCopy(added: SketchIds, after: SketchData): string[] {
  const addedCurves = new Set<string>([added.lines, added.circles, added.arcs ?? [], added.ellipses ?? [], added.ellipseArcs ?? [], added.splines ?? [], added.conics ?? [], added.texts ?? []].flat());
  const followers = copyIds(after);
  const curves = curveElements(after).filter((c) => addedCurves.has(c.id) && !followers.has(c.id));
  const owned = new Set(curveElements(after).filter((c) => addedCurves.has(c.id)).flatMap((c) => c.points));
  return [...curves.map((c) => c.id), ...added.points.filter((p) => !owned.has(p))];
}

/** The details of a choice the sketch cannot copy: the reason, and the code and numbers of its own refusal when it has them (commandErrorText words them). */
const notCopyable = (e: Invalid): Record<string, unknown> => ({ reason: "not_copyable", ...(e.code ? { invalidCode: e.code, ...(e.params ? { invalidParams: e.params } : {}) } : {}) });

export function defineClipboardCommands(registry: CommandRegistry): void {
  registry.define({
    id: "clipboard.copy",
    title: "commands.clipboard.copy",
    params: object(
      {
        bodies: optional(array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the bodies to copy (whole bodies, as they are when pasted). Give exactly one of bodies, elements and component." })),
        elements: optional(array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the points, curves and patterns of the open sketch to copy. Projected geometry is not copied. Give exactly one of bodies, elements and component." })),
        component: optional(string({ minLength: 1, description: "Id of a component: a paste puts the same part in once more, so a change to it changes it at every place." })),
        place: optional(string({ description: "With component: the place that is copied, as the ids of the occurrences on the way to it (i7/i3). Absent: its first place." })),
      },
      { description: "Puts bodies, sketch elements or a whole part on the program's own clipboard (Ctrl+C). Nothing in the document changes; what was on the clipboard is replaced." },
    ),
    undo: "none",
    run: (ctx, p) => {
      if ([p.bodies, p.elements, p.component].filter((x) => x !== undefined).length !== 1) failParams([{ path: "", message: "Give exactly one of bodies, elements and component.", code: "required" }]);
      const clipboard = clipboardOf(ctx.store);
      if (p.component !== undefined) {
        const doc = ctx.store.getSnapshot();
        const component = componentOf(doc, p.component);
        if (!component) return fail("not_found", `The document has no component "${p.component}".`, { reason: "copy_source_gone", ids: [p.component] });
        if (component.id === ROOT_COMPONENT) return fail("refused", "The top component is there once and cannot be copied.", { reason: "root" });
        clipboard.set({ kind: "part", component: component.id, name: component.name, path: activePlaceOf(doc, component.id, p.place ?? ctx.store.activePlace) });
        return { kind: "part" as const, count: 1 };
      }
      if (p.bodies !== undefined) {
        const ids = [...new Set(p.bodies)];
        const bodies = ctx.model.getModelView().bodies;
        const missing = ids.filter((id) => !bodies.some((b) => b.id === id));
        if (missing.length > 0) return fail("not_found", `The shown model has no body ${missing.map((id) => `"${id}"`).join(", ")}.`, { reason: "copy_source_gone", ids: missing });
        const doc = ctx.store.getSnapshot();
        const names = ids.map((id) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id);
        clipboard.set({ kind: "bodies", ids, names });
        return { kind: "bodies" as const, count: ids.length };
      }
      const editor = ctx.workspace.sketch ?? fail("unavailable", noOpenSketch.message, { reason: noOpenSketch.reason });
      const view = editor.getView();
      const data = openSketchData(ctx);
      // A choice in a sketch may hold dimensions and constraints (they can be picked); they go along with the elements they belong to and are no
      // elements of their own, so they are left out here instead of counting as elements the sketch does not have.
      const held = new Set((data?.constraints ?? []).map((c) => c.id));
      const unique = [...new Set(p.elements)];
      const chosen = unique.filter((id) => !isProjectedId(id) && !held.has(id));
      if (chosen.length === 0) {
        if (unique.some((id) => held.has(id))) return fail("refused", "Dimensions and constraints cannot be copied on their own; they go along with the elements they belong to. Choose points, curves or patterns.", { reason: "constraints_only" });
        return fail("refused", "Projected geometry cannot be copied; choose elements of the sketch itself.", { reason: "projected_only" });
      }
      const missing = data ? missingElements(data, chosen) : [];
      if (missing.length > 0) return fail("not_found", `The open sketch has no element ${missing.map((id) => `"${id}"`).join(", ")}.`, { reason: "copy_source_gone", ids: missing });
      try {
        // The same reading of the choice the paste will use: a choice that cannot be copied (a copy of a pattern, nothing at all) is refused now, not at the paste.
        if (sketchSelectionRect(view, chosen) === null) return fail("refused", "Nothing of the choice can be copied.", { reason: "projected_only" });
      } catch (e) {
        if (e instanceof Invalid) return fail("invalid", e.message, notCopyable(e));
        throw e;
      }
      clipboard.set({ kind: "sketch", sketchId: editor.sketchId, ids: chosen });
      return { kind: "sketch" as const, count: chosen.length, sketch: editor.sketchId };
    },
  });

  registry.define({
    id: "clipboard.paste",
    title: "commands.clipboard.paste",
    params: object(
      {
        point: optional(point3("Bodies and parts: the target in the world (mm). Without normal, the centre of the copy's bounding box comes to this point. Required for bodies; a part without it goes beside the one that was copied.")),
        normal: optional(point3("Bodies and parts, with point: the outward direction of the body surface at point. The copy then rests on the tangent plane there, moved and not turned, with the side of its box that faces the surface on the plane and the centre of that side over point (the rule of the pointer paste).")),
        at: optional(vec2({ description: "Sketch elements: the target in the sketch (mm). The centre of the rectangle around the copied elements comes to this point. Required for sketch elements." })),
      },
      { description: "Pastes what Ctrl+C put on the clipboard at a target, in one undo step and with no dialog (Ctrl+V). Bodies become a move step with copy; the copy is independent of the original and made from the original as it is now. A part is put in once more: it stays one component with one more place. Sketch elements go into the open sketch they came from." },
    ),
    available: pasteAvailability,
    run: async (ctx, p) => {
      const content = clipboardOf(ctx.store).get();
      // The availability was checked a moment ago; the clipboard may have been emptied since.
      if (!content) return fail("unavailable", "The clipboard is empty.", { reason: "clipboard_empty" });

      if (content.kind === "part") {
        const doc = ctx.store.getSnapshot();
        if (!componentOf(doc, content.component)) return fail("not_found", `The copied part "${content.name}" is not in the document any more, so nothing was pasted.`, { reason: "part_gone", name: content.name });
        if (p.normal !== undefined && Math.hypot(p.normal.x, p.normal.y, p.normal.z) < 1e-9) return failParams([{ path: "normal", message: "The normal must not be the zero vector.", code: "zero" }]);
        const to: PartTarget = p.point === undefined ? { kind: "beside" } : p.normal !== undefined ? { kind: "surface", point: triple(p.point), normal: triple(p.normal) } : { kind: "centre", point: triple(p.point) };
        const home = homeFor(doc, content.component, content.path, { in: ctx.store.activeComponent, path: ctx.store.activePlace });
        const place = placePart(doc, { component: content.component, from: content.path, box: partBoxIn(ctx, content.component), home, to });
        if (isNoMove(place.vector)) return fail("refused", "The copy would lie exactly on its original; point somewhere else.", { reason: "on_original" });
        const placed = insertPart(ctx, { component: content.component, in: home.in, placement: place.placement });
        // The assembly the part was put into is the one worked on now, not the part itself.
        ctx.store.activateComponent(home.in, home.path);
        return { ...placed, in: home.in, path: home.path === "" ? placed.occurrence : `${home.path}/${placed.occurrence}`, vector: { x: place.vector[0], y: place.vector[1], z: place.vector[2] }, target: place.target };
      }
      if (content.kind === "bodies") {
        if (p.point === undefined) return failParams([{ path: "point", message: "Pasting bodies needs the target point.", code: "required" }]);
        if (p.normal !== undefined && Math.hypot(p.normal.x, p.normal.y, p.normal.z) < 1e-9) return failParams([{ path: "normal", message: "The normal must not be the zero vector.", code: "zero" }]);
        const shown = ctx.model.getModelView().bodies;
        const found = content.ids.map((id) => shown.find((b) => b.id === id));
        const gone = content.ids.flatMap((id, i) => (found[i] ? [] : [i]));
        if (gone.length > 0) {
          return fail("not_found", `The copied ${gone.length === 1 ? "body" : "bodies"} ${gone.map((i) => `"${content.names[i]}"`).join(", ")} ${gone.length === 1 ? "is" : "are"} not in the model any more, so nothing was pasted.`, {
            reason: "source_gone",
            ids: gone.map((i) => content.ids[i]),
            names: gone.map((i) => content.names[i]),
          });
        }
        const doc = ctx.store.getSnapshot();
        const here = spaceOf(doc, ctx.store.activeComponent);
        const foreign = content.ids.find((id) => spaceOf(doc, componentOfBody(doc, id)?.id ?? ROOT_COMPONENT) !== here);
        if (foreign !== undefined) {
          const owner = componentOfBody(doc, foreign)!;
          return fail("refused", `The body "${foreign}" belongs to the part "${owner.id}", which has places of its own; a step of another component cannot copy it.`, {
            reason: "other_part",
            name: owner.bodies.find((b) => b.id === foreign)?.name ?? foreign,
            component: componentOf(doc, spaceOf(doc, owner.id))?.name ?? owner.name,
          });
        }
        const box = unionBox(found.map((b) => boundsOfBox(b!.bbox)));
        const hit: PasteHit | null = p.normal !== undefined ? { kind: "surface", point: triple(p.point), normal: triple(p.normal) } : null;
        const placement = hit ? placeCopy(box, hit) : placeCentre(box, triple(p.point));
        if (isNoMove(placement.vector)) return fail("refused", "The copy would lie exactly on its original; point somewhere else.", { reason: "on_original" });
        if (![...placement.vector, ...placement.centre].every(withinModelExtent)) return fail("refused", "The target is too far from the model.", { reason: "out_of_range" });
        const draft = moveDraftFrom({ objects: [...content.ids], copy: true, kind: "translate", x: mm(placement.vector[0]), y: mm(placement.vector[1]), z: mm(placement.vector[2]) }, defaultDraft());
        const done = await commitMotion(startMove(motionHostFor(ctx, "move"), draft));
        return { ...done, vector: { x: placement.vector[0], y: placement.vector[1], z: placement.vector[2] }, target: placement.target };
      }

      // Sketch elements.
      const editor = ctx.workspace.sketch ?? fail("unavailable", noOpenSketch.message, { reason: noOpenSketch.reason });
      if (p.at === undefined) return failParams([{ path: "at", message: "Pasting sketch elements needs the target point in the sketch.", code: "required" }]);
      if (editor.sketchId !== content.sketchId) {
        return fail("refused", `The copied elements belong to the sketch "${content.sketchId}", not to the open sketch "${editor.sketchId}".`, { reason: "other_sketch", sketch: content.sketchId });
      }
      const before = openSketchData(ctx);
      const missing = before ? missingElements(before, content.ids) : [...content.ids];
      if (missing.length > 0) return fail("not_found", `The copied element${missing.length === 1 ? "" : "s"} ${missing.map((id) => `"${id}"`).join(", ")} ${missing.length === 1 ? "is" : "are"} not in the sketch any more, so nothing was pasted.`, { reason: "source_gone", ids: missing });
      let centre: readonly [number, number];
      try {
        const read = sketchSelectionRect(editor.getView(), content.ids);
        if (!read) return fail("refused", "Nothing of the copied elements can be placed.", { reason: "projected_only" });
        centre = rectCentre(read.rect);
      } catch (e) {
        if (e instanceof Invalid) return fail("invalid", e.message, notCopyable(e));
        throw e;
      }
      const dx = Math.round((p.at.x - centre[0]) * 1e6) / 1e6;
      const dy = Math.round((p.at.y - centre[1]) * 1e6) / 1e6;
      if (dx === 0 && dy === 0) return fail("refused", "The copy would lie exactly on its original; point somewhere else.", { reason: "on_original" });
      if (![dx, dy, p.at.x, p.at.y].every(withinModelExtent)) return fail("refused", "The target is too far from the model.", { reason: "out_of_range" });
      const outcome = await editor.modify("copy", { ids: content.ids, dx, dy });
      expectOk(outcome);
      const added = addedIds(before, openSketchData(ctx));
      const after = openSketchData(ctx);
      return { sketch: editor.sketchId, added, chosen: after ? chosenAfterCopy(added, after) : [], shift: { dx, dy } };
    },
  });
}
