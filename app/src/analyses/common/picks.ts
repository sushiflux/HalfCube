// What is usually chosen with clicks in the 3D view for an analysis entry: the faces, bodies, edges or sketch curves of its target (a click adds one or
// takes it out), and a plane or a direction that a setting stores. A kind puts the ones it has into the `picks` of its descriptor.
import { curveElements } from "../../document/sketch-elements.ts";
import type { GeomRef, SectionPlane, SketchFeature } from "../../document/types.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { entityNumber } from "../../screens/main/view-bridge.ts";
import { datumPick } from "../../steps/construction-common/pick.ts";
import { entityOfGeom } from "../../steps/construction-common/entity-of-geom.ts";
import { DIRECTION_PICK_KINDS, entityKindsOf } from "../../ui/feature-dialog/geom-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { AnalysisPick, PickChange, PickContext } from "../descriptor.ts";
import type { AnalysisKind, AnalysisOf, AnalysisTarget, SettingsOf } from "../types.ts";
import { committedBody } from "./surfaces.ts";
import { toggleInTarget } from "./targets.ts";

/** The things of the view a target names one by one; a target that covers a component, every body or a whole sketch marks nothing. */
export function targetEntities({ view }: PickContext, target: AnalysisTarget): EntityRef[] {
  switch (target.kind) {
    case "faces":
      return target.faces.flatMap((f): EntityRef[] => {
        const faceId = committedBody(view, f.body)?.faces.findIndex((x) => isNamedBy(x, f.face)) ?? -1;
        return faceId >= 0 ? [{ kind: "face", bodyId: f.body, faceId }] : [];
      });
    case "edges":
      return target.edges.flatMap((e): EntityRef[] => {
        const edgeId = committedBody(view, e.body)?.edges.findIndex((x) => isNamedBy(x, e.edge)) ?? -1;
        return edgeId >= 0 ? [{ kind: "edge", bodyId: e.body, edgeId }] : [];
      });
    case "bodies":
      return target.bodies.filter((id) => committedBody(view, id)).map((bodyId): EntityRef => ({ kind: "body", bodyId }));
    case "sketchCurves":
      return target.curves.map((id): EntityRef => ({ kind: "sketch", sketchId: target.sketch, entityId: entityNumber(id) }));
    case "component":
    case "allBodies":
    case "sketch":
      return [];
  }
}

type Toggled = ReturnType<typeof toggleInTarget>;
/**
 * The new target of a click; the kind whose pick it is has a target of that family, which the document check holds it to as well. Without one the click was on
 * the last thing that is chosen: it stays, and the status line says why.
 */
function retarget<K extends AnalysisKind>(target: Toggled): PickChange<K> {
  return target ? ({ target } as PickChange<K>) : { refused: "main.analysis.pick.last" };
}

/** Faces of bodies for a target of the surface family. A mesh body has no exact faces: the kinds leave it out, so it is refused here instead of showing nothing. */
export function facePick<K extends AnalysisKind>(): AnalysisPick<K> {
  return {
    kinds: ["face"],
    hint: "main.analysis.hint.pickFaces",
    choose({ view }, entry, ref) {
      if (ref.kind !== "face") return null;
      const body = committedBody(view, ref.bodyId);
      const face = body?.faces[ref.faceId];
      if (!body || !face) return null;
      const chosen = entry.target.kind === "faces" && entry.target.faces.some((f) => f.body === ref.bodyId && isNamedBy(face, f.face));
      // One that a script has put in can still be taken out.
      if (body.kind === "mesh" && !chosen) return { refused: "main.analysis.pick.noMeshFace" };
      return retarget(toggleInTarget(entry, { faces: { body: ref.bodyId, face: face.name } }));
    },
    marked: (ctx, entry) => targetEntities(ctx, entry.target),
  };
}

/** Whole bodies for a target that can be a list of bodies. `least` is the smallest list the kind takes: the click that would go below it changes nothing and says so. */
export function bodyPick<K extends AnalysisKind>(least = 1): AnalysisPick<K> {
  return {
    kinds: ["body"],
    hint: "main.analysis.hint.pickBodies",
    choose({ view }, entry, ref) {
      if (ref.kind !== "body" || !committedBody(view, ref.bodyId)) return null;
      const target = toggleInTarget(entry, { body: ref.bodyId });
      return target?.kind === "bodies" && target.bodies.length < least ? { refused: "main.analysis.pick.leastTwo" } : retarget(target);
    },
    marked: (ctx, entry) => targetEntities(ctx, entry.target),
  };
}

/** Edges of bodies for a target of the comb family. */
export function edgePick<K extends AnalysisKind>(): AnalysisPick<K> {
  return {
    kinds: ["edge"],
    hint: "main.analysis.hint.pickEdges",
    choose({ view }, entry, ref) {
      if (ref.kind !== "edge") return null;
      const edge = committedBody(view, ref.bodyId)?.edges[ref.edgeId];
      return edge ? retarget(toggleInTarget(entry, { edges: { body: ref.bodyId, edge: edge.name } })) : null;
    },
    marked: (ctx, entry) => targetEntities(ctx, entry.target),
  };
}

/** Curves of one sketch for a target of the comb family. */
export function curvePick<K extends AnalysisKind>(): AnalysisPick<K> {
  return {
    kinds: ["sketch"],
    hint: "main.analysis.hint.pickCurves",
    choose({ doc }, entry, ref) {
      if (ref.kind !== "sketch") return null;
      const step = doc.timeline.find((f): f is SketchFeature => f.type === "sketch" && f.id === ref.sketchId);
      const curve = step && curveElements(step.sketch).find((c) => c.kind !== "text" && entityNumber(c.id) === ref.entityId);
      return curve ? retarget(toggleInTarget(entry, { curve: { sketch: ref.sketchId, id: curve.id } })) : null;
    },
    marked: (ctx, entry) => targetEntities(ctx, entry.target),
  };
}

type RefOf<K extends AnalysisKind> = { [F in keyof SettingsOf<K>]: SettingsOf<K>[F] extends GeomRef | SectionPlane ? F : never }[keyof SettingsOf<K>] & keyof AnalysisOf<K>;

const markedRef = (ctx: PickContext, ref: GeomRef | SectionPlane): EntityRef[] => {
  const entity = ref.kind === "free" ? null : entityOfGeom(ref, ctx.view.bodies);
  return entity ? [entity] : [];
};

/** A plane that the setting `field` stores: an origin plane, a construction plane, a plane of a coordinate system or a flat face. One click chooses it. */
export function planePick<K extends AnalysisKind>(field: RefOf<K>): AnalysisPick<K> {
  return geomPick<K>(field, "main.analysis.hint.pickPlane", "main.analysis.pick.noPlane", entityKindsOf(["plane", "face"]), (picked) => picked.asPlane);
}

/** A direction that the setting `field` stores: an axis, a straight edge or a sketch line, or a plane or flat face (its normal). One click chooses it. */
export function directionPick<K extends AnalysisKind>(field: RefOf<K>): AnalysisPick<K> {
  // A face is a direction by its normal only, so a round face (which could be an axis) is none.
  return geomPick<K>(field, "main.analysis.hint.pickDirection", "main.analysis.pick.noDirection", entityKindsOf(DIRECTION_PICK_KINDS), (picked, ref) => picked.asPlane ?? (ref.kind === "face" ? undefined : picked.asAxis));
}

type Roles = Exclude<ReturnType<typeof datumPick>, { refusal: unknown }>;

function geomPick<K extends AnalysisKind>(field: RefOf<K>, hint: MessageKey, refused: MessageKey, kinds: readonly EntityRef["kind"][], role: (picked: Roles, ref: EntityRef) => GeomRef | undefined): AnalysisPick<K> {
  return {
    kinds,
    hint,
    once: true,
    choose({ doc, view }, _entry, ref) {
      const picked = datumPick(ref, { bodies: view.bodies, timeline: doc.timeline });
      const geom = "refusal" in picked ? undefined : role(picked, ref);
      return geom ? { settings: { [field]: geom } as Partial<SettingsOf<K>> } : { refused };
    },
    marked: (ctx, entry) => markedRef(ctx, entry[field] as GeomRef | SectionPlane),
  };
}
