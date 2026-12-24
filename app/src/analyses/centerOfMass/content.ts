// What a centre-of-mass entry makes of the bodies it covers: the numbers (each body, all together, the principal moments), the marks for the 3D view and
// the text beside them. No request goes to the engine: the volume, the centre and the inertia of every body come with the model itself
// (BodyView.mass), so the entry follows every change of the model by itself.
//
// Two readings, by what the document knows. When every body the entry weighs has a material, the point is the centre of mass: each body is weighed with the
// density of its own material, the inertia is in mass units (g*mm^2, kg*m^2, lb*in^2, by the document's mass unit) and the card shows the mass. When any of them has
// none, no density is guessed: every body weighs the same (density 1), the point is the centre of the volume, the entry says so in its titles and names the bodies
// that have no material. The sums are made by model/mass-combine.ts and materials/physical.ts, which take a density per part.
import { placedKey, placedName, placesOfTarget, placeText } from "../../assembly/placed-bodies.ts";
import { allBodies } from "../../document/body-transparency.ts";
import { bodyMassGrams, massNumber, massUnitLabel, physicalTotal, summarizeMass, type MassSummary, type PhysicalTotal } from "../../materials/physical.ts";
import type { AnalysisOf } from "../types.ts";
import { combineMass, isWeighable, placedPart, principalAxes, type MassPart, type MassTotal, type PrincipalAxes } from "../../model/mass-combine.ts";
import type { AnalysisMarker } from "../../viewport/types.ts";
import type { BuildContext, EntryContent, EntryStatus, PlanContext } from "../content.ts";
import { bodyName, committedBody, unbuiltNote } from "../common/surfaces.ts";
import { coordinatesLine, massLine, titleOfBody, titleOfTotal, volumeLine, type MassFormat } from "./format.ts";

type Entry = AnalysisOf<"centerOfMass">;

/** One body that was weighed, at one place: what the engine gave and its name. */
export interface MassBodyFact {
  /** The body and the way to its place (placedKey): its id, where it is there once. */
  readonly id: string;
  /** The id of the body in the document. */
  readonly bodyId: string;
  readonly name: string;
  readonly part: MassPart;
  /** What the body weighs made of its material, in grams; null while it has none. */
  readonly grams: number | null;
}

/** Why a body of the target is left out of the sum. */
export type SkipReason =
  /** A body of the triangles of a mesh file whose surface is not closed: it has no volume. */
  | "mesh"
  /** A solid for which the engine sent no mass data (an older engine, or the kernel found no centre). */
  | "noData";

export interface SkippedBody {
  readonly id: string;
  readonly name: string;
  readonly reason: SkipReason;
}

/** "mass": every weighed body has a material, the point is the centre of mass; "volume": at least one has none, every body weighs the same and the point is the centre of the volume. */
export type MassMode = "mass" | "volume";

/** What the properties of the kind show beside the settings (EntryStatus.facts). */
export interface MassFacts {
  readonly mode: MassMode;
  /** All the weighed bodies together at equal density (the centre of the volume, the inertia in mm^5); null when none could be weighed. Also the volume in mass mode. */
  readonly total: MassTotal | null;
  /** The weighed bodies together with their own materials (grams, the centre of mass, the inertia in g*mm^2); only in mass mode. */
  readonly physical: PhysicalTotal | null;
  /** The principal moments of the inertia that is shown: the one of `physical` (g*mm^2) in mass mode, else the one of `total` (mm^5); null when there is none. */
  readonly principal: PrincipalAxes | null;
  readonly bodies: readonly MassBodyFact[];
  /** What the weighed bodies weigh together made of their own materials; the sum is null while any of them has no material. */
  readonly mass: MassSummary;
  /** The names of the weighed bodies that have no material: the reason the point is the centre of the volume. */
  readonly withoutMaterial: readonly string[];
  /** Bodies of the target that are built but cannot be weighed, named; bodies that are not built at all are in EntryStatus.unbuilt. */
  readonly skipped: readonly SkippedBody[];
}

/** The bodies the entry covers that the model has built: the weighed ones and the ones that cannot be. */
export function massFacts(ctx: PlanContext, entry: Entry): MassFacts {
  const bodies: MassBodyFact[] = [];
  const skipped: SkippedBody[] = [];
  for (const place of placesOfTarget(ctx.doc, entry.target)) {
    const bodyId = place.body;
    const id = placedKey(place);
    const body = committedBody(ctx.view, bodyId);
    // A body the model does not have is not built (a suppressed or failed step) or still on its way; the entry's status says which.
    if (!body) continue;
    const name = placedName(ctx.doc, place, bodyName(ctx, bodyId));
    const part: MassPart | null = body.mass ? placedPart({ volume: body.volume, centre: body.mass.center, inertia: body.mass.inertia }, place.at) : null;
    if (part && isWeighable(part)) bodies.push({ id, bodyId, name, part, grams: bodyMassGrams(ctx.doc, bodyId, part.volume) });
    else skipped.push({ id, name, reason: body.kind === "mesh" ? "mesh" : "noData" });
  }
  const total = combineMass(bodies.map((b) => b.part));
  const mass = summarizeMass(ctx.doc, bodies.map((b) => ({ bodyId: b.bodyId, volume: b.part.volume })));
  // A body that is weighable and has no grams has no material (a weighable body has a volume above 0); the point is the centre of mass only when none of them lacks one.
  const withoutMaterial = bodies.filter((b) => b.grams === null).map((b) => b.name);
  const physical = bodies.length > 0 && withoutMaterial.length === 0 ? physicalTotal(ctx.doc, bodies.map((b) => ({ bodyId: b.bodyId, volume: b.part.volume, centre: b.part.centre, inertia: b.part.inertia }))).total : null;
  const shown = physical ? physical.inertia : total?.inertia;
  return { mode: physical ? "mass" : "volume", total, physical, principal: shown && entry.showInertia ? principalAxes(shown) : null, bodies, mass, withoutMaterial, skipped };
}

/** Whether the centre of every single body is shown beside the one of all together; entries of older documents do not say it. */
export const showsEach = (entry: Pick<Entry, "showEach">): boolean => entry.showEach !== false;

const pointOf = ({ x, y, z }: { x: number; y: number; z: number }): AnalysisMarker["point"] => [x, y, z];

/**
 * The marks of the weighed bodies: one body gets one large mark with the card beside it; several get a small mark each (as far as the entry shows
 * them) and, larger and with a dotted ring, the mark of all together that carries the card. The card is there only when the entry shows its values in the view.
 */
export function massMarkers(entry: Entry, facts: MassFacts, format: MassFormat): AnalysisMarker[] {
  const { total, bodies, physical } = facts;
  if (!total || bodies.length === 0) return [];
  const massMode = facts.mode === "mass";
  // In mass mode the card also shows the mass; the volume line stays, so the card reads the same in both modes.
  const card = (title: string, centre: { x: number; y: number; z: number }, volume: number, grams: number | null): string[] => {
    if (!entry.showValues) return [];
    const lines = [title, coordinatesLine(format, centre), volumeLine(format, volume)];
    if (massMode && grams !== null) lines.push(massLine(format, massNumber(grams, format), massUnitLabel(format.settings)));
    return lines;
  };
  if (bodies.length === 1) {
    const only = bodies[0]!;
    return [{ key: `${entry.id}:${only.id}`, look: "centerOfMass", point: pointOf(only.part.centre), text: card(titleOfBody(format, only.name, massMode), only.part.centre, only.part.volume, only.grams), prominent: true }];
  }
  const each = !showsEach(entry) ? [] : bodies.map((b): AnalysisMarker => ({ key: `${entry.id}:${b.id}`, look: "centerOfMass", point: pointOf(b.part.centre), text: [] }));
  const centre = physical ? physical.centre : total.centre;
  return [...each, { key: `${entry.id}:total`, look: "centerOfMassTotal", point: pointOf(centre), text: card(titleOfTotal(format, bodies.length, massMode), centre, total.volume, physical?.grams ?? null) }];
}

/** What the entry gives the window: its marks and the numbers. */
export function buildCenterOfMass(ctx: BuildContext, entry: Entry): EntryContent {
  const places = placesOfTarget(ctx.doc, entry.target);
  const covered = places.map((p) => p.body);
  const format: MassFormat = { t: ctx.locale.t, decimalComma: ctx.locale.decimalComma, settings: ctx.doc.settings };
  // The same marks and numbers while nothing they come from changed: the mass objects stay the very same objects while a body's geometry stays.
  const sources = covered.map((id) => committedBody(ctx.view, id));
  const bodyMaterials = covered.map((id) => allBodies(ctx.doc).find((b) => b.id === id)?.material ?? "").join("|");
  const deps = [entry, ctx.doc.settings, ctx.doc.materials, bodyMaterials, ctx.locale.t, ctx.locale.decimalComma, places.map((p) => `${placedKey(p)}=${placedName(ctx.doc, p, bodyName(ctx, p.body))}${placeText(p.at)}`).join("|"), ...sources.map((b) => b?.mass), ...sources.map((b) => b?.volume), ...sources.map((b) => b?.kind)];
  const made = ctx.memo("mass", deps, () => {
    const facts = massFacts(ctx, entry);
    return { facts, markers: massMarkers(entry, facts, format) };
  });
  // Nothing to show while the model is still being built is loading, not empty.
  const state: EntryStatus["state"] = made.markers.length > 0 ? "ready" : ctx.view.pending ? "loading" : "empty";
  return { markers: made.markers, status: { state, missing: 0, facts: made.facts, ...unbuiltNote(ctx.doc, ctx.view, covered) } };
}
