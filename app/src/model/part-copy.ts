// An independent copy of a component: its own steps, sketches, bodies and the joints inside it, so a change to the copy changes nothing else and the other way round. Everything in
// it is copied too, the components placed in it included. A pure function: the ids get a mark of their own (document/renumber.ts), so the copy is built to the
// same geometry, and the automatic names of its dimensions get new numbers. What belongs to the whole document stays shared: the user's parameters, the
// materials and the appearances. Only for a closed component (document/occurrences.ts): then no step of the copy names anything outside it.
//
// The copy of a linked part (document/links.ts), and of anything a linked part lies in, is an ordinary part: no link is copied, and the parameters, materials and
// appearances that belong to the linked part are copied with it instead of being shared, so the copy can be changed and stays when the part changes with its file.
import { withCurrentFormat } from "../document/create.ts";
import { componentOfBody, nextComponentColor, parentOf, settleBodyPlaces } from "../document/components.ts";
import { drawingsOverToCopy, passesThrough } from "../document/drawing-places.ts";
import { drawingsOf, withDrawingList } from "../document/drawings.ts";
import { settleExpressions, refusalMessage } from "../document/expression-bindings.ts";
import { nameKey } from "../document/expressions.ts";
import { idNumber, markedId, markOf } from "../document/id-number.ts";
import { appearancesOf, materialsOf } from "../document/materials.ts";
import { holderOfRef, jointsOf, withoutLostLinks } from "../document/joints.ts";
import { formulaWords } from "../document/link-lock.ts";
import { freeLightName, lampsOf, lightGroupsOf, placeOfLamp, targetOfLamp, withJoined, withLampList } from "../document/lights.ts";
import { linkedParts } from "../document/links.ts";
import { hasOwnSpace, occurrencesOf } from "../document/occurrences.ts";
import { nextParameterOf } from "../document/parameter-names.ts";
import { MAX_PARAMETER_NAME_LENGTH } from "../document/parameters.ts";
import { renumberDocument } from "../document/renumber.ts";
import { groupsOf, groupSpan, settleStepGroups } from "../document/step-groups.ts";
import { isDimension, type Appearance, type Component, type Feature, type HalfCubeDocument, type JointSide, type Lamp, type LightGroupMember, type Parameter, type PhysicalMaterial } from "../document/types.ts";
import { documentProblems } from "../document/validate.ts";
import { FreeNames, hasMark } from "../files/insert-project.ts";
import { insertionIndex } from "./doc-edit.ts";
import { MAX_NAME_LENGTH, withSuppressed } from "./timeline-edit.ts";

/** The component with everything in it: the ones that share its space and the ones placed in it, and so on. */
export function contentOf(doc: HalfCubeDocument, component: string): Set<string> {
  const out = new Set<string>();
  const open = [component];
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    if (out.has(at)) continue;
    out.add(at);
    for (const c of doc.components) if (!hasOwnSpace(doc, c.id) && parentOf(doc, c) === at) open.push(c.id);
    for (const o of occurrencesOf(doc)) if (o.in === at) open.push(o.component);
  }
  return out;
}

export interface PartCopy {
  doc: HalfCubeDocument;
  /** The component of the copy. It names no parent yet: the caller places it. */
  component: string;
}

export interface PartCopyOptions {
  name: string;
  /** Gives numbers of the document's counter; one makes the mark, so no mark comes back, not after an undo either. */
  newId: () => string;
  /** The counter of the automatic names, which may be ahead of the document. */
  nextParameter: number;
  /** The occurrence that will show the copy instead of the original: the lamps that belong to something around it and stand on it go over to the copy, and so does what drawings name behind it. */
  through?: string;
}

/** The document with the copy in it, not placed anywhere yet and so not checked yet (settledCopy does that once it is). */
export function withPartCopy(doc: HalfCubeDocument, component: string, { name, newId, nextParameter, through }: PartCopyOptions): PartCopy {
  const inside = contentOf(doc, component);
  let mark = "";
  do mark = markOf(idNumber(newId())!);
  while (hasMark(doc, mark));

  const steps = doc.timeline.filter((f) => inside.has(f.component));
  const stepIds = new Set(steps.map((f) => f.id));
  const numbers = steps.flatMap((f) => (f.type === "sketch" ? f.sketch.constraints.flatMap((c) => (isDimension(c) && c.number !== undefined ? [c.number] : [])) : []));
  const first = Math.max(nextParameterOf(doc), nextParameter);
  // Only the dimensions of the part get new numbers: a formula in it that uses a value from outside goes on using that one.
  const renumbered = new Map([...new Set(numbers)].sort((a, b) => a - b).map((n, i) => [n, first + i]));
  const groups = groupsOf(doc).filter((g) => g.steps.length > 0 && g.steps.every((s) => stepIds.has(s)));
  const placed = occurrencesOf(doc).filter((o) => inside.has(o.in) && inside.has(o.component));
  // The joints inside the part: in one of its components, and with every side on something of the copy. One that joins the part to anything outside stays
  // with the original; the copy is not joined to anything.
  const copied = new Set(placed.map((o) => o.id));
  const onCopy = (side: JointSide): boolean => {
    if (side.path.length > 0) return side.path.every((id) => copied.has(id));
    // The origin is that of the copy's space; anything else has to be part of the copy.
    const holder = holderOfRef(doc, side.ref);
    return holder === null || inside.has(holder);
  };
  // A link to a joint that is not copied goes: the copy moves on its own.
  const joints = withoutLostLinks(jointsOf(doc).filter((j) => inside.has(j.in) && onCopy(j.a) && onCopy(j.b)));
  const lamps = lampsOf(doc).filter((l) => inside.has(l.in));
  const passing = through === undefined ? [] : lampsOf(doc).filter((l) => placeOfLamp(l).path.includes(through) || targetOfLamp(l)?.path.includes(through));
  const copiedLight = (m: LightGroupMember): boolean => (m.kind === "lamp" ? lamps.some((l) => l.id === m.lamp) : inside.has(m.kind === "component" ? m.component : (componentOfBody(doc, m.body)?.id ?? "")));
  const drawn = through === undefined ? [] : drawingsOf(doc).filter((d) => passesThrough(d, through));
  const lightGroups = lightGroupsOf(doc).map((g) => ({ ...g, members: g.members.filter(copiedLight) })).filter((g) => g.members.length > 0);
  const linked = linkedOwn(doc, steps, inside);
  const parameterNames = new FreeNames("_", MAX_PARAMETER_NAME_LENGTH, doc.parameters.map((p) => p.name));
  const part = renumberDocument(
    {
      format: doc.format,
      documentId: doc.documentId,
      settings: doc.settings,
      nextId: doc.nextId,
      parameters: linked.parameters,
      ...(linked.materials.length > 0 ? { materials: linked.materials } : {}),
      ...(linked.appearances.length > 0 ? { appearances: linked.appearances } : {}),
      timeline: steps,
      components: doc.components.filter((c) => inside.has(c.id)).map((c) => (c.id === component ? withoutPlace(c) : c)),
      ...(groups.length > 0 ? { stepGroups: groups } : {}),
      ...(placed.length > 0 ? { occurrences: placed } : {}),
      ...(joints.length > 0 ? { joints } : {}),
      ...(lamps.length + passing.length > 0 ? { lamps: [...lamps, ...passing.filter((l) => !inside.has(l.in))] } : {}),
      ...(lightGroups.length > 0 ? { lightGroups } : {}),
      ...(drawn.length > 0 ? { drawings: drawn } : {}),
    },
    {
      mark,
      top: component,
      looks: new Map([...materialsOf(doc), ...appearancesOf(doc)].filter((e) => !linked.looks.has(e.id)).map((e) => [e.id, e.id])),
      parameters: new Map(linked.parameters.map((p) => [p.name, parameterNames.like(p.name)])),
      dimension: (n) => renumbered.get(n) ?? n,
    },
  );

  // The steps behind the rollback marker come in switched off, so the copy looks like the part does now; their names are free ones.
  const at = insertionIndex(doc);
  const behind = doc.timeline.slice(at).flatMap((f) => (stepIds.has(f.id) && f.suppressed !== true ? [markedId(f.id, mark)] : []));
  const free = new FreeNames(" ", MAX_NAME_LENGTH, [...doc.timeline, ...groupsOf(doc)].map((x) => x.name));
  const named = <T extends { name: string }>(thing: T): T => ({ ...thing, name: free.like(thing.name) });
  const timeline = [...doc.timeline.slice(0, at), ...withSuppressed(part, behind, true).timeline.map(named), ...doc.timeline.slice(at)];
  const spans = groupsOf(doc).map((g) => groupSpan(doc, g));
  const insideGroup = spans.some((s) => s !== null && s.first < at && s.last >= at);
  const before = spans.filter((s) => s !== null && s.first < at).length;
  const stepGroups = insideGroup ? groupsOf(doc) : [...groupsOf(doc).slice(0, before), ...groupsOf(part).map(named), ...groupsOf(doc).slice(before)];
  const top = markedId(component, mark);
  const list = [...occurrencesOf(doc), ...occurrencesOf(part)];
  const jointList = [...jointsOf(doc), ...jointsOf(part)];
  const copies = new Map(lampsOf(part).map((l) => [l.id, l]));
  // A copy joins the group its original is in.
  const joining = new Map((part.lightGroups ?? []).map((g, i) => [lightGroups[i]!.id, g.members]));
  const lampList = lampsOf(doc).map((l) => (passing.includes(l) && !inside.has(l.in) ? overToCopy(l, copies.get(markedId(l.id, mark))!, through!) : l));
  for (const l of lamps) {
    const copy = copies.get(markedId(l.id, mark))!;
    lampList.push({ ...copy, name: freeLightName(lampList, l.name) });
  }
  const twins = new Map(drawn.map((d, i) => [d, part.drawings![i]!]));
  const drawings = drawingsOf(doc).map((d) => {
    const twin = twins.get(d);
    return twin ? drawingsOverToCopy(d, twin, through!) : d;
  });
  return {
    component: top,
    doc: withJoined(withLampList({
      ...withDrawingList(doc, drawings),
      ...(renumbered.size > 0 ? { nextParameter: first + renumbered.size } : {}),
      components: [...doc.components, ...part.components.map((c) => (c.id === top ? { ...c, name, color: nextComponentColor(doc) } : c))],
      timeline,
      ...(part.parameters.length > 0 ? { parameters: [...doc.parameters, ...part.parameters] } : {}),
      ...(part.materials ? { materials: [...materialsOf(doc), ...part.materials] } : {}),
      ...(part.appearances ? { appearances: [...appearancesOf(doc), ...part.appearances] } : {}),
      ...(stepGroups.length > 0 ? { stepGroups: [...stepGroups] } : {}),
      ...(list.length > 0 ? { occurrences: list } : {}),
      ...(jointList.length > 0 ? { joints: jointList } : {}),
    }, lampList), joining, () => `z${idNumber(newId())!}`),
  };
}


/** The lamp with what lies behind the occurrence `through` taken from its renumbered twin: that is the copy from now on. */
function overToCopy(lamp: Lamp, twin: Lamp, through: string): Lamp {
  const over = <T extends { path: string[] }>(x: T, to: T): T => {
    const at = x.path.indexOf(through);
    return at < 0 ? x : { ...to, path: [...x.path.slice(0, at + 1), ...to.path.slice(at + 1)] };
  };
  if (lamp.kind === "strip") return twin.kind === "strip" ? { ...lamp, edge: over(lamp.edge, twin.edge) } : lamp;
  if (twin.kind !== lamp.kind) return lamp;
  const seated = { ...lamp, seat: over(lamp.seat, twin.seat) };
  const aim = targetOfLamp(twin);
  return seated.kind !== "bulb" && seated.target && aim ? { ...seated, target: over(seated.target, aim) } : seated;
}

interface LinkedOwn {
  parameters: Parameter[];
  materials: PhysicalMaterial[];
  appearances: Appearance[];
  /** The ids of the materials and appearances. */
  looks: ReadonlySet<string>;
}

/** What the copied steps and bodies use that belongs to linked parts: their parameters (with those these use), materials and appearances. Nothing without links. */
function linkedOwn(doc: HalfCubeDocument, steps: readonly Feature[], inside: ReadonlySet<string>): LinkedOwn {
  if (doc.links === undefined) return { parameters: [], materials: [], appearances: [], looks: new Set() };
  const { outer } = linkedParts(doc);
  const byName = new Map(doc.parameters.filter((p) => outer(p.id) !== null).map((p) => [nameKey(p.name), p]));
  const used = new Set<Parameter>();
  const open: unknown[] = [steps];
  while (open.length > 0) {
    for (const word of formulaWords(open.pop())) {
      const p = byName.get(word);
      if (p === undefined || used.has(p)) continue;
      used.add(p);
      open.push(p);
    }
  }
  const looks = new Set<string>();
  const take = (id: string | undefined): void => {
    if (id !== undefined && outer(id) !== null) looks.add(id);
  };
  for (const c of doc.components) {
    if (!inside.has(c.id)) continue;
    for (const b of c.bodies) for (const id of [b.material, b.appearance, ...(b.faceAppearances ?? []).map((f) => f.appearance)]) take(id);
  }
  const materials = materialsOf(doc).filter((m) => looks.has(m.id));
  for (const m of materials) take(m.appearance);
  return { parameters: doc.parameters.filter((p) => used.has(p)), materials, appearances: appearancesOf(doc).filter((a) => looks.has(a.id)), looks };
}

/** The component without what it lies in and without its eye being off: a copy is there to be seen. */
function withoutPlace({ parent: _parent, hidden: _hidden, ...rest }: Component): Component {
  return rest;
}

/** The document as the store will hold it, or what is wrong with it. */
export function settledCopy(doc: HalfCubeDocument, before: HalfCubeDocument): { ok: true; doc: HalfCubeDocument } | { ok: false; problems: readonly string[] } {
  const settled = settleExpressions(withCurrentFormat(doc));
  if (!settled.ok) return { ok: false, problems: [refusalMessage({ kind: "invalid", problems: settled.problems })] };
  const result = settleBodyPlaces(settleStepGroups(settled.doc), before);
  const problems = documentProblems(result);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, doc: result };
}

