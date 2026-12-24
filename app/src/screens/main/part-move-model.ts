// Moving parts with the arrows and rings of the 3D view: which of the chosen parts move, the box the handles sit in, and where every part ends up for a motion of the
// handles. The motion is one of the view (its axes, mm); what the document stores is the placement in the component a part lies in. Nothing here changes
// anything. Pure, tested in Node; PartHandles.tsx runs it.
import { joinBoxes, partBox } from "../../assembly/part-box.ts";
import { composePlacements, IDENTITY_PLACEMENT, relativePlacement, type Placement } from "../../assembly/placement.ts";
import { placedBox } from "../../assembly/placed-bodies.ts";
import { pathsOf } from "../../document/active-place.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { BoundingBox } from "../../engine/generated/protocol.ts";
import type { Bounds, Vec3 } from "../../viewport/math.ts";
import type { ScenePlaces } from "../../viewport/placed-content.ts";
import { sceneIdOf, type SceneId } from "../../viewport/scene-id.ts";
import type { AxisIndex, MoveHandlesData } from "../../viewport/types.ts";
import { membersOfPart, occurrenceOfPart, type PartPlaceRef } from "./part-pick.ts";

type Doc = Pick<HalfCubeDocument, "components" | "occurrences">;

/** A part that is being moved, as it lies before. */
export interface PartGrip extends PartPlaceRef {
  /** Null: it has no place of its own yet and gets one with the move. */
  occurrence: string | null;
  /** Where it lies in the view, and what it lies in does. */
  at: Placement;
  around: Placement;
}

/** What the handles hold: the parts, the box around them and its middle, all before the move. */
export interface PartGrips {
  parts: readonly PartGrip[];
  bounds: Bounds;
  pivot: Vec3;
}

/** A motion of the handles: along the axes of the view (mm), `axis` the one it is told at, or a turn about one of them through the pivot. */
export type PartMotion = { kind: "move"; offset: Vec3; axis: AxisIndex } | { kind: "turn"; axis: AxisIndex; degrees: number };

/** Shorter than this (mm or degrees) is no motion. */
const NOTHING = 1e-9;
export const isStill = (m: PartMotion): boolean => (m.kind === "move" ? m.offset.every((v) => Math.abs(v) < NOTHING) : Math.abs(m.degrees) < NOTHING);

const placeAt = (places: ScenePlaces, path: string): Placement => places.all.find((p) => p.path === path)?.at ?? IDENTITY_PLACEMENT;
const aroundPath = (path: string): string => path.split("/").slice(0, -1).join("/");

/**
 * The chosen parts that can be moved, with the box around them; null when none can: they are held, empty, or nothing is chosen. A held one among others stays
 * where it is. The same place inside two equal assemblies is one place of the document, so it moves once.
 */
export function gripsOf(doc: Doc, parts: readonly PartPlaceRef[], places: ScenePlaces, boxOf: (body: string) => BoundingBox | undefined): PartGrips | null {
  const grips: PartGrip[] = [];
  const boxes: BoundingBox[] = [];
  const inside = (path: string, outer: string): boolean => outer !== "" && path.startsWith(`${outer}/`);
  for (const part of parts) {
    const occurrence = occurrenceOfPart(doc, part);
    if (occurrence?.fixed === true) continue;
    if (occurrence ? grips.some((g) => g.occurrence === occurrence.id) : grips.some((g) => g.component === part.component)) continue;
    if (parts.some((p) => inside(part.path, p.path))) continue;
    const at = placeAt(places, part.path);
    const box = partBox(doc, part.component, boxOf);
    if (!box) continue;
    grips.push({ ...part, occurrence: occurrence?.id ?? null, at, around: occurrence ? placeAt(places, aroundPath(part.path)) : at });
    boxes.push(placedBox(box, at));
  }
  const box = joinBoxes(boxes);
  if (!box) return null;
  const bounds: Bounds = { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
  return { parts: grips, bounds, pivot: [0, 1, 2].map((i) => (bounds.min[i]! + bounds.max[i]!) / 2) as unknown as Vec3 };
}

/** The motion as a placement: p -> where it goes. */
export function placementOfMotion(motion: PartMotion, pivot: Vec3): Placement {
  if (motion.kind === "move") return { move: motion.offset, turn: IDENTITY_PLACEMENT.turn };
  const half = (motion.degrees * Math.PI) / 360;
  const s = Math.sin(half);
  const turn: Placement = { move: [0, 0, 0], turn: [motion.axis === 0 ? s : 0, motion.axis === 1 ? s : 0, motion.axis === 2 ? s : 0, Math.cos(half)] };
  // About the pivot: there, turn, and back.
  const turned = composePlacements(turn, { move: [-pivot[0], -pivot[1], -pivot[2]], turn: IDENTITY_PLACEMENT.turn });
  return { move: [turned.move[0] + pivot[0], turned.move[1] + pivot[1], turned.move[2] + pivot[2]], turn: turned.turn };
}

export interface MovedPart {
  occurrence: string | null;
  component: string;
  /** In the component it lies in, as the document stores it. */
  placement: Placement;
}

export function movedParts(grips: PartGrips, motion: PartMotion): MovedPart[] {
  const by = placementOfMotion(motion, grips.pivot);
  return grips.parts.map((g) => ({ occurrence: g.occurrence, component: g.component, placement: relativePlacement(g.around, composePlacements(by, g.at)) }));
}

/** Where things are drawn while the motion runs: parts with a place by the paths of all their places, the others by the bodies in them. */
export interface LiveParts {
  places: Map<string, Placement>;
  bodies: Map<SceneId, Placement>;
}

export function liveParts(doc: Doc, grips: PartGrips, motion: PartMotion, places: ScenePlaces): LiveParts {
  const by = placementOfMotion(motion, grips.pivot);
  const out: LiveParts = { places: new Map(), bodies: new Map() };
  const moved = new Map(movedParts(grips, motion).map((m) => [m.occurrence, m.placement]));
  for (const p of places.all) {
    const local = moved.get(p.path.split("/").at(-1)!);
    if (p.path !== "" && local) out.places.set(p.path, composePlacements(placeAt(places, aroundPath(p.path)), local));
  }
  for (const g of grips.parts) {
    if (g.occurrence !== null) continue;
    const bodies = new Map(doc.components.map((c) => [c.id, c.bodies]));
    // What lies in a component without a place of its own is there wherever the space around it is.
    for (const path of pathsOf(doc, g.component)) {
      const from = placeAt(places, path);
      const local = relativePlacement(g.around, composePlacements(by, g.at));
      for (const at of membersOfPart(doc, { component: g.component, path })) {
        const to = composePlacements(composePlacements(from, local), relativePlacement(from, placeAt(places, at.path)));
        for (const body of bodies.get(at.component) ?? []) out.bodies.set(sceneIdOf(body.id, at.path), to);
      }
    }
  }
  return out;
}

/** What the view draws: the handles where the parts are now, the box where they were, and the dimension line. */
export function handlesOf(grips: PartGrips, motion: PartMotion | null): MoveHandlesData {
  const moved = motion?.kind === "move" ? motion : null;
  return { start: grips.pivot, offset: moved?.offset ?? [0, 0, 0], bounds: grips.bounds, turned: motion?.kind === "turn" && !isStill(motion), dimension: moved?.axis ?? null, calm: true };
}

