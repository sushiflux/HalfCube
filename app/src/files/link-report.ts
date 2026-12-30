// What taking over a newer state of a file does to the document, for the list the user sees before it counts (link-types.ts TakeOverReport). Pure: it compares two
// documents, each with what the engine built of it, the open one and the planned one. A loss is something that held before and does not hold after, so what was
// broken already is not told again.
//
// A thing of the document points into a part by ids (a body, a step, a place) and by the names of faces, edges and corners. The ids are in the document, the names
// only in what was built, which is why there is no report without a preview.
import { lookUpSide } from "../assembly/joint-frames.ts";
import { animationsOf, lostMoves } from "../document/animations.ts";
import { sketchStepOf } from "../document/analysis-resolve.ts";
import { jointsOf, spaceLookup } from "../document/joints.ts";
import { lampsOf, settleLights } from "../document/lights.ts";
import { alike, FREE } from "../document/link-lock.ts";
import { linksOf, partMark } from "../document/links.ts";
import { appearancesOf, materialsOf } from "../document/materials.ts";
import { occurrencesOf } from "../document/occurrences.ts";
import { selectionSetsOf } from "../document/selection-sets.ts";
import type { Analysis, Body, HalfCubeDocument, Occurrence, SelectionSetMember } from "../document/types.ts";
import { aimsAtBody, lampFault } from "../lights/light-list.ts";
import type { BodyView, ModelView } from "../model/editors.ts";
import { doubtsBetween, idsNamedIn } from "./link-identity.ts";
import { counted } from "./link-project.ts";
import type { SourceState, TakeOverLoss, TakeOverReport } from "./link-types.ts";

/** A document with what the engine built of it. */
export interface Built {
  doc: HalfCubeDocument;
  view: Pick<ModelView, "bodies" | "steps">;
}

export interface ReportInput {
  state: Exclude<SourceState, "same">;
  /** The component of the part before and after; another one only for another project. */
  component: { before: string; after: string };
  /** The ids of the part that mean another thing now (TakeOverPlan). */
  other: (id: string) => boolean;
  file: string;
  formerFile: string;
  before: Built;
  after: Built;
  /** The names of the steps that are red in the new state, here and in the file. */
  failing: readonly string[];
}

export function takeOverReport({ state, component, other, file, formerFile, before, after, failing }: ReportInput): TakeOverReport {
  const old = contentOf(before, component.before);
  const now = contentOf(after, component.after);
  /** The same body before and now: the same number, and not of another thing. */
  const both = (id: string): boolean => old.has(id) && now.has(id) && !other(id);
  const doubts = component.before === component.after ? doubtsBetween(before.doc, after.doc, component.before, other) : [];
  const names = (bodies: Iterable<PartBody>): string[] => [...bodies].map((b) => b.body.name);
  return {
    state,
    file,
    ...(formerFile === file ? {} : { formerFile }),
    bodies: {
      changed: counted(names([...now.values()].filter((b) => both(b.body.id) && !sameBody(old.get(b.body.id)!, b)))),
      added: counted(names([...now.values()].filter((b) => !both(b.body.id)))),
      removed: counted(names([...old.values()].filter((b) => !both(b.body.id)))),
    },
    innerParts: component.before === component.after ? changedInnerParts(before.doc, after.doc, component.before) : 0,
    losses: lossesBetween(before, after, component.before, other),
    ...(doubts.length > 0 ? { doubts } : {}),
    failing: counted(failing),
  };
}

const isIn = (component: string) => {
  const mark = partMark(component);
  return (id: string): boolean => id === component || (mark !== null && id.startsWith(mark, 1));
};

function changedInnerParts(before: HalfCubeDocument, after: HalfCubeDocument, component: string): number {
  const inside = isIn(component);
  const now = new Map(linksOf(after).map((l) => [l.component, l]));
  return linksOf(before).filter((l) => {
    const next = l.component !== component && inside(l.component) ? now.get(l.component) : undefined;
    return next !== undefined && (next.digest !== l.digest || next.document !== l.document);
  }).length;
}

// ------------------------------------------------------------------------------------------------ the bodies of the part

interface PartBody {
  body: Body;
  shape: BodyView | undefined;
  /** What it is made of and how it looks. */
  looks: unknown;
  /** Where it lies in the part. */
  places: unknown;
}

function contentOf({ doc, view }: Built, component: string): Map<string, PartBody> {
  const inside = isIn(component);
  const shapes = new Map(view.bodies.map((b) => [b.id, b]));
  const looks = new Map<string, unknown>([...materialsOf(doc), ...appearancesOf(doc)].map((x) => [x.id, x]));
  const placed = new Map<string, Occurrence[]>();
  for (const o of occurrencesOf(doc)) if (inside(o.id)) placed.set(o.component, [...(placed.get(o.component) ?? []), o]);
  const parents = new Map(doc.components.map((c) => [c.id, c.parent]));
  /** The places of the parts inside the part, from the component up to the part. */
  const placesOf = (id: string, seen: readonly string[] = []): unknown => {
    if (id === component || seen.includes(id)) return null;
    const up = [...seen, id];
    const at = placed.get(id);
    if (at) return at.map((o) => [o.id, o.place, placesOf(o.in, up)]);
    const parent = parents.get(id);
    return parent === undefined ? null : placesOf(parent, up);
  };
  const out = new Map<string, PartBody>();
  for (const c of doc.components) {
    if (!inside(c.id)) continue;
    const places = placesOf(c.id);
    for (const body of c.bodies) {
      const material = body.material === undefined ? undefined : (looks.get(body.material) as { appearance?: string } | undefined);
      const used = [body.appearance, material?.appearance, ...(body.faceAppearances ?? []).map((f) => f.appearance)];
      out.set(body.id, { body, shape: shapes.get(body.id), looks: [material, ...used.map((id) => (id === undefined ? undefined : looks.get(id)))], places });
    }
  }
  return out;
}

const sameBody = (a: PartBody, b: PartBody): boolean => alike(a.body, b.body, FREE.body) && alike(a.looks, b.looks) && alike(a.places, b.places) && sameShape(a.shape, b.shape);

const sameNumbers = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Whether two bodies have the same form. The key alone does not say it: it also changes when a step before the body does without any effect on the form. */
function sameShape(a: BodyView | undefined, b: BodyView | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.meshKey === b.meshKey) return true;
  return a.volume === b.volume && a.area === b.area && sameNumbers(a.mesh.positions, b.mesh.positions) && sameNumbers(a.mesh.indices, b.mesh.indices);
}

// ------------------------------------------------------------------------------------------------ what the document loses

/** Whether the things a document can name are there, for one built document. */
class Holds {
  private readonly bodies: ReadonlyMap<string, BodyView>;
  private readonly bodyIds: ReadonlySet<string>;
  private readonly components: ReadonlySet<string>;
  private readonly worked: ReadonlySet<string>;
  private readonly names = new Map<string, ReadonlySet<string>>();
  private readonly doc: HalfCubeDocument;

  constructor({ doc, view }: Built) {
    this.doc = doc;
    this.bodies = new Map(view.bodies.filter((b) => !b.preview).map((b) => [b.id, b]));
    this.bodyIds = new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
    this.components = new Set(doc.components.map((c) => c.id));
    this.worked = new Set(view.steps.filter((s) => s.state === "ok" || s.state === "warning").map((s) => s.featureId));
  }

  /** A face, edge or corner by the name a reference stores: its own name or its reference name (model/reference-names.ts). */
  private named(body: string, list: "faces" | "edges" | "vertices", name: string): boolean {
    const key = `${list} ${body}`;
    let names = this.names.get(key);
    if (!names) {
      const parts: readonly { name: string; refName?: string }[] = this.bodies.get(body)?.[list] ?? [];
      this.names.set(key, (names = new Set(parts.flatMap((p) => (p.refName === undefined ? [p.name] : [p.name, p.refName])))));
    }
    return names.has(name);
  }

  member(m: SelectionSetMember): boolean {
    switch (m.kind) {
      case "body":
        return this.bodyIds.has(m.body);
      case "component":
        return this.components.has(m.component);
      case "sketch":
        return sketchStepOf(this.doc, m.sketch) !== undefined;
      case "face":
        return this.named(m.body, "faces", m.face);
      case "edge":
        return this.named(m.body, "edges", m.edge);
      case "vertex":
        return this.named(m.body, "vertices", m.vertex);
    }
  }

  /**
   * One thing an analysis names, as references carry it: a body with one of its faces, edges or corners, a step, or a sketch with one of its curves or points. The
   * fields say what it is, whatever kind of reference or target it stands in.
   */
  thing(ref: Readonly<Record<string, unknown>>): boolean {
    const text = (field: string): string | undefined => (typeof ref[field] === "string" ? ref[field] : undefined);
    const body = text("body");
    if (body !== undefined) {
      for (const [field, list] of [["face", "faces"], ["edge", "edges"], ["vertex", "vertices"]] as const) {
        const name = text(field);
        if (name !== undefined) return this.named(body, list, name);
      }
      return this.bodyIds.has(body);
    }
    const component = text("component");
    if (component !== undefined) return this.components.has(component);
    const step = text("step");
    if (step !== undefined) return this.worked.has(step);
    const sketch = text("sketch");
    if (sketch === undefined) return true;
    const feature = sketchStepOf(this.doc, sketch);
    const element = text("curve") ?? text("point");
    return feature !== undefined && (element === undefined || idsIn(feature.sketch).has(element));
  }
}

function idsIn(node: unknown, out = new Set<string>()): Set<string> {
  if (node === null || typeof node !== "object") return out;
  const { id } = node as { id?: unknown };
  if (typeof id === "string") out.add(id);
  for (const child of Object.values(node)) idsIn(child, out);
  return out;
}

/** Everything an analysis names, each as one flat reference: what it looks at, and the face or step its direction or its plane follows. */
function thingsOf(analysis: Analysis): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const ref = node as Record<string, unknown>;
    if (Array.isArray(ref["bodies"])) for (const body of ref["bodies"]) out.push({ body });
    if (Array.isArray(ref["curves"])) for (const curve of ref["curves"]) out.push({ sketch: ref["sketch"], curve });
    else if (["body", "component", "step", "sketch"].some((field) => typeof ref[field] === "string")) out.push(ref);
    for (const child of Object.values(ref)) visit(child);
  };
  visit(analysis);
  return out;
}

function lossesBetween(before: Built, after: Built, part: string, other: (id: string) => boolean): TakeOverLoss[] {
  const inside = isIn(part);
  const held = new Holds(before);
  const holds = new Holds(after);
  /** The thing the document names is there, and is still the one that was meant. */
  const still = (ref: unknown): boolean => ![...idsNamedIn(ref)].some(other);
  const out: TakeOverLoss[] = [];

  // The joints of the document; those inside the part come from the file like the rest of it.
  const joints = new Map(jointsOf(after.doc).map((j) => [j.id, j]));
  const own = jointsOf(before.doc).filter((j) => !inside(j.id));
  for (const joint of own) {
    const now = joints.get(joint.id);
    if (now === undefined) continue;
    for (const side of ["a", "b"] as const)
      if (lookUpSide(before, joint, joint[side]).state !== "lost" && lookUpSide(after, now, now[side]).state === "lost") out.push({ kind: "jointReference", joint: joint.id, name: joint.name, side });
  }
  for (const joint of own) if (!joints.has(joint.id)) out.push({ kind: "jointDeleted", joint: joint.id, name: joint.name });
  for (const joint of own) {
    const now = joints.get(joint.id);
    if (joint.link && now !== undefined && !now.link) out.push({ kind: "jointLink", joint: joint.id, name: joint.name });
  }

  const now = new Map(animationsOf(after.doc).map((a) => [a.id, a]));
  for (const animation of animationsOf(before.doc)) {
    const lost = lostMoves(before.doc, animation);
    const moves = [...lostMoves(after.doc, now.get(animation.id) ?? animation)].filter((id) => !lost.has(id)).length;
    if (moves > 0) out.push({ kind: "animationMove", animation: animation.id, name: animation.name, moves });
  }

  for (const set of selectionSetsOf(before.doc)) {
    if (inside(set.id)) continue;
    const lost = set.members.filter((m) => held.member(m) && !(still(m) && holds.member(m))).length;
    if (lost > 0) out.push({ kind: "selectionSet", set: set.id, name: set.name, lost, left: set.members.filter((m) => still(m) && holds.member(m)).length });
  }

  const analyses = new Set((after.doc.analyses ?? []).map((a) => a.id));
  for (const analysis of before.doc.analyses ?? []) {
    const deleted = !analyses.has(analysis.id);
    if (deleted || thingsOf(analysis).some((ref) => held.thing(ref) && !(still(ref) && holds.thing(ref)))) out.push({ kind: "analysis", analysis: analysis.id, name: analysis.name, ...(deleted ? { deleted: true as const } : {}) });
  }
  out.push(...lampLosses(before, after, inside));
  return out;
}

/**
 * The lamps of the document that had their place or their target before and have not after, judged as the list of lights does it. Those inside the part come from the
 * file like the rest of it. A lamp that loses its place is named for that only: it gives no light, wherever it was aimed.
 */
function lampLosses(before: Built, after: Built, inside: (id: string) => boolean): TakeOverLoss[] {
  if (lampsOf(before.doc).length === 0) return [];
  // As the commit will leave them: the way of a lamp follows a component that got a space of its own, which the planned document does not have in it yet. Only
  // copied bodies would need the two last arguments, and none count as copies here.
  const planned = settleLights(after.doc, before.doc, () => undefined, () => "");
  const bodiesOf = ({ view }: Built): Map<string, BodyView> => new Map(view.bodies.filter((b) => !b.preview).map((b) => [b.id, b]));
  const was = bodiesOf(before);
  const is = bodiesOf(after);
  const spaceBefore = spaceLookup(before.doc);
  const spaceAfter = spaceLookup(planned);
  const now = new Map(lampsOf(planned).map((l) => [l.id, l]));
  const out: TakeOverLoss[] = [];
  for (const lamp of lampsOf(before.doc)) {
    const next = now.get(lamp.id);
    if (inside(lamp.id) || next === undefined || lampFault(before.doc, was, lamp, spaceBefore) !== null) continue;
    if (lampFault(planned, is, next, spaceAfter) !== null) out.push({ kind: "lampSeat", lamp: lamp.id, name: lamp.name });
    else if (aimsAtBody(before.doc, was, lamp, spaceBefore) && !aimsAtBody(planned, is, next, spaceAfter)) out.push({ kind: "lampTarget", lamp: lamp.id, name: lamp.name });
  }
  return out;
}
