// The three plans of a part from a file (link-types.ts): putting the file in so that the part stays the part of it, taking over a newer state of the file, and letting
// go of the file. Pure functions of the open document and of what was read; nothing is changed. Whether the engine can build a plan, and what the document loses by
// it, only shows when it is built (link-project-run.ts, link-report.ts).
//
// Taking over puts the file in again in place of the old content. The component stays, and with it the mark, so the same thing of the file has the same id as before
// and everything that points at it goes on doing so. What the user set here on a thing that is still there stays (link-lock.ts FREE), and so do the names and the
// numbers of dimensions it was given here. Another project is another matter: the same number means another thing in it. It gets a new component with a mark of its
// own, so whatever pointed at the old content points at nothing, instead of at something by chance; only the places of the part move over. The same is done for single
// things when a state of the same project gave their numbers to others (link-identity.ts): what points at them gets a number that nothing has or ever will have.
import { withCurrentFormat } from "../document/create.ts";
import { pruneAnalyses } from "../document/analysis-targets.ts";
import { componentOf, nextComponentColor, withParent } from "../document/components.ts";
import { idNumber } from "../document/id-number.ts";
import { JOINT_VALUE_COUNT } from "../document/joint-rules.ts";
import { jointsOf, settleJoints, withJoints } from "../document/joints.ts";
import { alike, FREE, linkPermit } from "../document/link-lock.ts";
import { directLinks, fileNameFault, linkedParts, linksOf, MAX_DOCUMENT_LINKS, partMark, withLinks } from "../document/links.ts";
import { giveOwnSpace, occurrencesOf } from "../document/occurrences.ts";
import { groupsOf } from "../document/step-groups.ts";
import { replaceIds } from "../document/renumber.ts";
import { isDimension, type Body, type Component, type FileLink, type HalfCubeDocument, type Joint } from "../document/types.ts";
import { checkedPlace, depthRefusal, dimensionKey, embedProject, hasMark, settledPlan, type FormerNames } from "./insert-project.ts";
import { otherThings } from "./link-identity.ts";
import { folderText } from "./link-place.ts";
import type { Counted, DetachPlan, LinkIds, LinkNotes, LinkPlan, LinkRefusal, PlanDetach, PlanLink, PlanTakeOver, Refused, SourceFile, SourceState, TakeOverPlan } from "./link-types.ts";

const refused = (refusal: LinkRefusal): Refused => ({ ok: false, refusal });

/** The most names a counted list carries. */
const MAX_NAMES = 100;

export const counted = (names: readonly string[]): Counted => ({ count: names.length, names: names.slice(0, MAX_NAMES) });

/** The lists of a document whose entries can belong to a part; the links tell theirs by the component. */
const LISTS = ["timeline", "components", "occurrences", "joints", "stepGroups", "parameters", "materials", "appearances", "selectionSets", "lamps", "lightGroups"] as const;
type ListKey = (typeof LISTS)[number];
type Entry = { id: string };

const listOf = (doc: HalfCubeDocument, key: ListKey): readonly Entry[] => doc[key] ?? [];

/** Whether an id has the mark of the part, so the thing belongs to it or to a part inside it. */
const markedBy = (mark: string) => (id: string): boolean => id.startsWith(mark, 1);

// ------------------------------------------------------------------------------------------------ the file

/** Why this file cannot be a part of this document, whatever it is to be used for, or null. */
function fileRefusal(doc: HalfCubeDocument, source: SourceFile): LinkRefusal | null {
  if (source.doc.documentId === doc.documentId) return { reason: "itself" };
  const own = linksOf(source.doc).find((l) => l.document === doc.documentId);
  if (own) return { reason: "circle", through: wayTo(source.doc, own) };
  return fileNameFault(source.file) === null ? null : { reason: "unsafe_name", file: source.file };
}

/** The files a linked part of the file lies in, the outermost first. */
function wayTo(file: HalfCubeDocument, link: FileLink): string[] {
  const parts = linkedParts(file);
  const files = new Map(linksOf(file).map((l) => [l.component, l.file]));
  const way: string[] = [];
  for (let at = parts.owner(link.component); at !== null; at = parts.owner(at)) way.unshift(files.get(at) ?? at);
  return way;
}

const linkTo = (source: SourceFile, component: string): FileLink => {
  const folder = folderText(source.place, undefined);
  return { component, document: source.doc.documentId, digest: source.digest, file: source.file, ...(folder === undefined ? {} : { folder }), counter: source.doc.nextId };
};

const tooManyLinks = (others: number, source: SourceFile): LinkRefusal | null => {
  const actual = others + 1 + linksOf(source.doc).length;
  return actual > MAX_DOCUMENT_LINKS ? { reason: "too_many_links", actual, allowed: MAX_DOCUMENT_LINKS } : null;
};

/** The id for a new component whose mark nothing in the document has (a document made elsewhere can have ids of any shape). */
function newComponent(doc: HalfCubeDocument, newId: LinkIds["newId"]): string {
  for (;;) {
    const id = newId("h");
    if (!hasMark(doc, partMark(id)!) && componentOf(doc, id) === undefined) return id;
  }
}

// ------------------------------------------------------------------------------------------------ linking

export const planLink: PlanLink = (doc, source, options): LinkPlan => {
  const unfit = fileRefusal(doc, source) ?? tooManyLinks(linksOf(doc).length, source);
  if (unfit) return refused(unfit);
  const place = checkedPlace(doc, source.doc, options);
  if (!place.ok) return place;
  const component = newComponent(doc, options.newId);
  const occurrence = options.newId("i");
  const embedded = embedProject(doc, source.doc, {
    component,
    linked: true,
    ...(options.nextParameter === undefined ? {} : { nextParameter: options.nextParameter }),
    top: (top) => withParent({ ...top, name: place.name, color: nextComponentColor(doc) }, options.parent),
  });
  if (!embedded.ok) return embedded;
  const { facts } = embedded;
  const own = giveOwnSpace(counterPast(embedded.doc, occurrence), component, occurrence);
  // Nothing outside an embedded file names anything in it, so it always can have a space; the places can be too many.
  if (!own.ok) return refused({ reason: "invalid", problems: [`The part cannot have a space of its own: ${JSON.stringify(own.refusal)}`] });
  // A joint of the file means the space of the file on every side, also where it stands on the origin or on something that is gone. That is the space the part has now,
  // so all of them stay as they came. giveOwnSpace has to read such a side as one of the space around, because for a part of this document that is what it was.
  const inPart = jointsOf(embedded.doc).length === 0 ? own.doc : withJoints(own.doc, [...jointsOf(embedded.doc)]);
  const linked = withLinks(inPart, [...linksOf(doc), linkTo(source, component), ...linksOf(own.doc).slice(linksOf(doc).length)]);
  const settled = settledPlan(linked, doc, options.fileBytes);
  return settled.ok ? { ok: true, doc: settled.doc, component, occurrence, facts, notes: notesOf(doc, source) } : settled;
};

const counterPast = (doc: HalfCubeDocument, id: string): HalfCubeDocument => ({ ...doc, nextId: Math.max(doc.nextId, idNumber(id)! + 1) });

/** The parts of the same project the document has already, and how their state stands to the one that is put in. */
function notesOf(doc: HalfCubeDocument, source: SourceFile): LinkNotes {
  const same = directLinks(doc).filter((l) => l.document === source.doc.documentId);
  const other = same.filter((l) => l.digest !== source.digest);
  return {
    alreadyHere: same.map((l) => ({ component: l.component, name: componentOf(doc, l.component)?.name ?? l.component })),
    otherState: other.length === 0 ? null : other.some((l) => l.counter > source.doc.nextId) ? "newer" : "older",
  };
}

// ------------------------------------------------------------------------------------------------ taking over a newer state

export const planTakeOver: PlanTakeOver = (doc, component, source, options): TakeOverPlan => {
  const link = directLinks(doc).find((l) => l.component === component);
  const mark = partMark(component);
  const top = componentOf(doc, component);
  if (!link || mark === null || !top) return refused({ reason: "not_linked", component });
  const unfit = fileRefusal(doc, source);
  if (unfit) return refused(unfit);
  const sameProject = source.doc.documentId === link.document;
  if (sameProject && source.digest === link.digest) {
    const found = linkTo(source, component);
    if (found.file === link.file && (source.place === undefined || found.folder === link.folder)) return { ok: true, state: "same", component };
    // The same state under another name or in another folder: the user showed where the file is now, so the link has to say it.
    return { ok: true, state: "sameContent", doc: withLinks(doc, linksOf(doc).map((l) => (l === link ? found : l))), component, permit: linkPermit(component), other: () => false };
  }

  const isPart = markedBy(mark);
  const other = sameProject ? otherThings(doc, component, source.doc) : (id: string): boolean => isPart(id);
  /** What is still the same thing, so it keeps what was set here. */
  const stays = (id: string): boolean => isPart(id) && !other(id);
  const others = linksOf(doc).filter((l) => l !== link && !isPart(l.component));
  const tooMany = tooManyLinks(others.length, source) ?? depthRefusal(doc, source.doc, occurrencesOf(doc).filter((o) => o.component === component).map((o) => o.in));
  if (tooMany) return refused(tooMany);
  // Behind the marker nothing is built, so nobody could say what the new state does to the document.
  const first = doc.timeline.findIndex((f) => isPart(f.id));
  const last = doc.timeline.findLastIndex((f) => isPart(f.id));
  const marker = doc.rollbackBefore === undefined ? -1 : doc.timeline.findIndex((f) => f.id === doc.rollbackBefore);
  if (marker >= 0 && marker <= last) return refused({ reason: "marker", name: top.name });

  const holder = groupsOf(doc).find((g) => g.steps.some(isPart));
  const outerGroup = holder && !isPart(holder.id) ? holder : undefined;
  const base = lettingGo(withoutPart(doc, component, isPart), sameProject ? other : () => false, options.newId);
  // A part that came in with another one that was let go of keeps the marks of both in its id.
  const now = sameProject ? component : newComponent(doc, options.newId);
  const embedded = embedProject(base, source.doc, {
    component: now,
    linked: true,
    ...(options.nextParameter === undefined ? {} : { nextParameter: options.nextParameter }),
    // Its name, its colour, its eye and where it lies belong to this document.
    top: (coming) => ({ ...top, id: coming.id, bodies: coming.bodies }),
    ...(sameProject ? { former: formerNames(doc, stays) } : {}),
    ...(first < 0 ? {} : { at: first }),
    grouped: outerGroup !== undefined,
  });
  if (!embedded.ok) return embedded;

  const coming = partMark(now)!;
  let next = inOldPlaces(doc, embedded.doc, { isPart, component }, { isPart: markedBy(coming), component: now });
  next = { ...next, occurrences: occurrencesOf(next).map((o) => (o.component === component ? { ...o, component: now } : o)) };
  if (outerGroup) next = intoGroup(next, outerGroup, isPart, markedBy(coming));
  const inner = linksOf(embedded.doc).filter((l) => !others.includes(l));
  const place = linksOf(doc).slice(0, linksOf(doc).indexOf(link)).filter((l) => others.includes(l)).length;
  next = withLinks(next, [...others.slice(0, place), linkTo(source, now), ...inner, ...others.slice(place)]);
  if (sameProject) next = withFreeKept(doc, next, stays);
  next = pruneAnalyses(withoutBrokenJointLinks(settleJoints(withCurrentFormat(next)))).doc;

  const settled = settledPlan(next, doc, options.fileBytes);
  if (!settled.ok) return settled;
  const permit = linkPermit(component);
  if (sameProject && sameContent(doc, settled.doc, component, isPart)) return { ok: true, state: "sameContent", doc: withLinks(doc, linksOf(settled.doc)), component, permit, other };
  const state: Exclude<SourceState, "same"> = !sameProject ? "otherProject" : source.doc.nextId < link.counter ? "older" : "newer";
  return { ok: true, state, doc: settled.doc, component: now, permit, other };
};

/** The document without the part: neither its content nor the component. What stands outside and points at it stays as it is. */
function withoutPart(doc: HalfCubeDocument, component: string, isPart: (id: string) => boolean): HalfCubeDocument {
  const out: Record<string, unknown> = { ...doc };
  for (const key of LISTS) if (doc[key] !== undefined) out[key] = listOf(doc, key).filter((x) => !isPart(x.id) && !(key === "components" && x.id === component));
  if (doc.stepGroups !== undefined) out["stepGroups"] = groupsOf(doc).filter((g) => !isPart(g.id)).map((g) => (g.steps.some(isPart) ? { ...g, steps: g.steps.filter((s) => !isPart(s)) } : g));
  if (doc.links !== undefined) out["links"] = linksOf(doc).filter((l) => l.component !== component && !isPart(l.component));
  return out as unknown as HalfCubeDocument;
}

/**
 * The document with what points at one of these things pointing at nothing. Every such id becomes one with a new number, which no thing has: so the reference is as
 * lost as that of a deleted thing, says so the same way, and no later state of the file can bring it back to life.
 */
function lettingGo(doc: HalfCubeDocument, other: (id: string) => boolean, newId: LinkIds["newId"]): HalfCubeDocument {
  const nowhere = new Map<string, string>();
  const next = replaceIds(doc, (id) => {
    if (!other(id)) return undefined;
    let to = nowhere.get(id);
    if (to === undefined) nowhere.set(id, (to = `${id.slice(0, 1)}${idNumber(newId("i"))!}`));
    return to;
  });
  return nowhere.size === 0 ? doc : [...nowhere.values()].reduce(counterPast, next);
}

/** The names and numbers the things of the part have here. */
function formerNames(doc: HalfCubeDocument, isPart: (id: string) => boolean): FormerNames {
  const named = (list: readonly { id: string; name: string }[]): [string, string][] => list.filter((x) => isPart(x.id)).map((x) => [x.id, x.name]);
  const dimensions = new Map<string, number>();
  for (const f of doc.timeline) {
    if (f.type !== "sketch" || !isPart(f.id)) continue;
    for (const c of f.sketch.constraints) if (isDimension(c) && c.number !== undefined) dimensions.set(dimensionKey(f.id, c.id), c.number);
  }
  return { parameters: new Map(named(doc.parameters)), steps: new Map([...named(doc.timeline), ...named(groupsOf(doc))]), dimensions };
}

interface PartIds {
  isPart: (id: string) => boolean;
  component: string;
}

/** The lists with what came in standing where the old content stood, so nothing changes its place in the browser tree. The time line has its order already. */
function inOldPlaces(before: HalfCubeDocument, joined: HalfCubeDocument, old: PartIds, now: PartIds): HalfCubeDocument {
  const moved = (list: readonly Entry[], was: readonly Entry[], isNow: (id: string) => boolean, isOld: (id: string) => boolean): Entry[] => {
    const rest = list.filter((x) => !isNow(x.id));
    const coming = list.filter((x) => isNow(x.id));
    const first = was.findIndex((x) => isOld(x.id));
    return first < 0 ? [...rest, ...coming] : [...rest.slice(0, first), ...coming, ...rest.slice(first)];
  };
  const out: Record<string, unknown> = { ...joined };
  for (const key of LISTS) {
    if (key === "timeline" || key === "stepGroups" || joined[key] === undefined) continue;
    if (key !== "components") {
      out[key] = moved(listOf(joined, key), listOf(before, key), now.isPart, old.isPart);
      continue;
    }
    // The component of the part first, then what lies in it.
    const plain = moved(joined.components.filter((c) => !now.isPart(c.id)), before.components.filter((c) => !old.isPart(c.id)), (id) => id === now.component, (id) => id === old.component);
    out[key] = moved([...plain, ...joined.components.filter((c) => now.isPart(c.id))], before.components, now.isPart, old.isPart);
  }
  return out as unknown as HalfCubeDocument;
}

/** The new steps in the group of the document that held the old ones. */
function intoGroup(doc: HalfCubeDocument, group: { id: string; steps: readonly string[] }, wasPart: (id: string) => boolean, isPart: (id: string) => boolean): HalfCubeDocument {
  const steps = doc.timeline.filter((f) => isPart(f.id)).map((f) => f.id);
  const at = group.steps.findIndex(wasPart);
  return { ...doc, stepGroups: groupsOf(doc).map((g) => (g.id === group.id ? { ...g, steps: [...group.steps.slice(0, at), ...steps, ...group.steps.slice(at).filter((s) => !wasPart(s))] } : g)) };
}

/** The new content with what the user set here on the things that are still there. */
function withFreeKept(before: HalfCubeDocument, doc: HalfCubeDocument, isPart: (id: string) => boolean): HalfCubeDocument {
  const keep = <T extends Entry>(list: readonly T[], old: readonly T[], free: readonly string[], sameKind: (a: T, b: T) => boolean = () => true): T[] => {
    const was = new Map(old.map((x) => [x.id, x]));
    return list.map((thing) => {
      const had = isPart(thing.id) ? was.get(thing.id) : undefined;
      if (had === undefined || !sameKind(thing, had)) return thing;
      const from = had as unknown as Record<string, unknown>;
      const out: Record<string, unknown> = { ...thing };
      for (const field of free) {
        if (from[field] === undefined) delete out[field];
        else out[field] = from[field];
      }
      return out as unknown as T;
    });
  };
  const bodies = (d: HalfCubeDocument): Body[] => d.components.flatMap((c) => c.bodies);
  const kept = new Map(keep(bodies(doc), bodies(before), FREE.body).map((b) => [b.id, b]));
  return {
    ...doc,
    timeline: keep(doc.timeline, before.timeline, FREE.step, (a, b) => a.type === b.type),
    components: keep(doc.components, before.components, FREE.component).map((c): Component => ({ ...c, bodies: c.bodies.map((b) => kept.get(b.id)!) })),
    ...(doc.occurrences ? { occurrences: keep(doc.occurrences, occurrencesOf(before), FREE.occurrence) } : {}),
    ...(doc.joints ? { joints: keep(doc.joints, jointsOf(before), FREE.joint) } : {}),
  };
}

/** A joint of the document that followed one of the part moves on its own when that one is gone, or became a kind that cannot be followed. */
function withoutBrokenJointLinks(doc: HalfCubeDocument): HalfCubeDocument {
  const byId = new Map(jointsOf(doc).map((j) => [j.id, j]));
  const holds = (j: Joint): boolean => {
    if (!j.link) return true;
    const led = byId.get(j.link.joint);
    return led !== undefined && !led.link && JOINT_VALUE_COUNT[led.kind] === 1;
  };
  if (jointsOf(doc).every(holds)) return doc;
  return withJoints(
    doc,
    jointsOf(doc).map((j) => {
      if (holds(j)) return j;
      const { link: _link, ...rest } = j;
      return rest;
    }),
  );
}

/** Whether everything of the part is the same in both documents; what its links say about their files is not part of it. */
function sameContent(before: HalfCubeDocument, after: HalfCubeDocument, component: string, isPart: (id: string) => boolean): boolean {
  const things = (doc: HalfCubeDocument) => ({
    lists: LISTS.map((key) => listOf(doc, key).filter((x) => isPart(x.id) || (key === "components" && x.id === component))),
    links: linksOf(doc).flatMap((l) => (isPart(l.component) ? [[l.component, l.document]] : [])),
  });
  return alike(things(before), things(after));
}

// ------------------------------------------------------------------------------------------------ letting go of the file

export const planDetach: PlanDetach = (doc, component): DetachPlan => {
  if (!directLinks(doc).some((l) => l.component === component)) return refused({ reason: "not_linked", component });
  const next = withLinks(doc, linksOf(doc).filter((l) => l.component !== component));
  const before = new Set(directLinks(doc).map((l) => l.component));
  const inside = directLinks(next).filter((l) => !before.has(l.component));
  return { ok: true, doc: next, permit: linkPermit(component), stillLinked: counted(inside.map((l) => componentOf(next, l.component)?.name ?? l.component)) };
};
