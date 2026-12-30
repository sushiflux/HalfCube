// What the panel and the dialog say about the target, and the target as the commands and the editor of surfaces take it. Pure.
import { allBodies } from "../../../document/body-transparency.ts";
import type { HalfCubeDocument, SurfaceTexture } from "../../../document/types.ts";
import type { AppearanceTarget } from "../../../materials/assign-appearance.ts";
import { textureAt } from "../../../materials/surface-edit.ts";
import { targetCount, type AppearanceTargetSet } from "../appearance-model.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";

export const editTargetOf = (target: AppearanceTargetSet): AppearanceTarget | null =>
  targetCount(target) === 0
    ? null
    : target.mode === "faces"
      ? { kind: "faces", body: target.bodyId, faces: target.faces }
      : { kind: "bodies", targets: { bodies: [...target.targets.bodies], components: [...target.targets.components] } };

/** The parameters of the target for the commands of the appearance. */
export function commandTarget(target: AppearanceTargetSet): { bodies?: string[]; components?: string[]; faces?: string[] } {
  if (target.mode === "faces") return { bodies: [target.bodyId], faces: [...target.faces] };
  const { bodies, components } = target.targets;
  return { ...(bodies.length > 0 ? { bodies: [...bodies] } : {}), ...(components.length > 0 ? { components: [...components] } : {}) };
}

/** Why a part from a file keeps its looks; null: it does not. */
export const linkedRefusalOf = (model: Pick<HalfCubeModelImpl, "commands">, doc: Pick<HalfCubeDocument, "links">, target: AppearanceTargetSet) =>
  doc.links === undefined || targetCount(target) === 0 ? null : model.commands.linkedRefusal("body.setAppearance", commandTarget(target));

/** Where the box of the pattern is drawn, and the pattern it frames. */
export interface HandlePlace {
  readonly body: string;
  /** The faces it can lie on, by their number in the body; null: all of them. */
  readonly faces: readonly number[] | null;
  readonly texture: SurfaceTexture;
}

/**
 * The pattern that is changed for the target, and where it is seen. A target of whole bodies changes what a body itself is drawn with: a face with an appearance of its
 * own shows something else, so neither its pattern nor its place counts. Null: nothing in the view shows a pattern of the target.
 */
export function handlePlaceOf(doc: HalfCubeDocument, target: AppearanceTargetSet, bodies: readonly { readonly id: string; readonly faces: readonly { readonly name: string }[] }[]): HandlePlace | null {
  const numbers = (body: (typeof bodies)[number], fits: (name: string) => boolean): number[] => body.faces.flatMap((f, i) => (fits(f.name) ? [i] : []));
  if (target.mode === "faces") {
    const body = bodies.find((b) => b.id === target.bodyId);
    const faces = body ? numbers(body, (name) => target.faces.includes(name) && textureAt(doc, body.id, name) !== null) : [];
    const texture = body && faces[0] !== undefined ? textureAt(doc, body.id, body.faces[faces[0]]!.name) : null;
    return body && texture ? { body: body.id, faces, texture } : null;
  }
  for (const id of target.bodyIds) {
    const body = bodies.find((b) => b.id === id), texture = body && textureAt(doc, id);
    if (!body || !texture) continue;
    const other = new Set(allBodies(doc).find((b) => b.id === id)?.faceAppearances?.map((f) => f.face));
    const faces = other.size === 0 ? null : numbers(body, (name) => !other.has(name));
    if (faces?.length !== 0) return { body: id, faces, texture };
  }
  return null;
}
