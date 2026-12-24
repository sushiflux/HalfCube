// What the window says and shows about components, without React: which component is drawn how in the browser tree (its colour, the band of the active one),
// the list of them with their depth, the words of a move, of a question and of a refusal. The rules themselves are in document/components.ts and
// model/component-edit.ts.
import { bodiesInSubtree, componentColors, componentOf, componentOfBody, componentPath, hiddenComponentIds, inTreeOrder, MAX_COMPONENT_DEPTH, parentOf, ROOT_COMPONENT, stepsInSubtree, subtreeIds } from "../../document/components.ts";
import type { Component, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { componentNameError, parentRefusal, type ComponentRefusal, type DeleteComponentImpact, type MoveBodiesImpact } from "../../model/component-edit.ts";
import { bindingRefusalText } from "../../model/expression-texts.ts";
import { MAX_NAME_LENGTH, type NameError } from "../../model/timeline-edit.ts";
import { componentBand, componentLine } from "../../theme/component-colours.ts";
import type { Mode, ThemeKey } from "../../theme/themes.ts";
import { contentOf } from "../../model/part-copy.ts";
import { isAtOrAround, wayUp, type TreeRow } from "./tree-model.ts";

// ---------------------------------------------------------------------------------------------------------------------
// How the tree draws them

/** How the browser tree draws the components of a document that has more than one. */
export interface TreeAssembly {
  active: string;
  /** The place the active component is worked on at ("i7/i3"); "" in the space of the document. */
  place: string;
  /** The active component and everything in it, what is placed in it included: their rows are the band. */
  band: ReadonlySet<string>;
  /** The components on the way down to the active one, itself included: their names are not muted. */
  path: ReadonlySet<string>;
  /** The colour of the band's line and of its ground; ground null: the one ground of the theme ("Einheitlich"). */
  bandLine: string;
  ground: { fill: string; hover: string } | null;
  /** The line colour of every component. */
  lines: ReadonlyMap<string, string>;
  /** The steps of every component and of what is below it. */
  steps: ReadonlyMap<string, number>;
}

/** Null for a document with one component only: the tree then looks like the tree of a single part. */
export function treeAssembly(doc: HalfCubeDocument, active: string, theme: ThemeKey, mode: Mode, band: "own" | "uniform", place = ""): TreeAssembly | null {
  if (doc.components.length <= 1) return null;
  const colors = componentColors(doc);
  const lines = new Map([...colors].map(([id, color]) => [id, componentLine(theme, mode, color)]));
  const counts = new Map<string, number>();
  for (const f of doc.timeline) counts.set(f.component, (counts.get(f.component) ?? 0) + 1);
  const kids = new Map<string, string[]>();
  for (const c of doc.components) {
    const parent = parentOf(doc, c);
    if (parent !== null) kids.set(parent, [...(kids.get(parent) ?? []), c.id]);
  }
  const steps = new Map<string, number>();
  const count = (id: string): number => {
    const all = (counts.get(id) ?? 0) + (kids.get(id) ?? []).reduce((sum, child) => sum + count(child), 0);
    steps.set(id, all);
    return all;
  };
  count(ROOT_COMPONENT);
  return {
    active,
    place,
    band: contentOf(doc, active),
    path: new Set(wayUp(doc, active, place).map((c) => c.component).reverse()),
    bandLine: lines.get(active)!,
    ground: band === "own" ? componentBand(theme, mode, colors.get(active) ?? null) : null,
    lines,
    steps,
  };
}

/** How a row stands to the active component. */
export interface RowStanding {
  /** Part of the band: the row of the active component at the place it is worked on, or below it. */
  inBand: boolean;
  active: boolean;
  /** The name is muted: neither in the band nor on the way down to it. */
  quiet: boolean;
}

/** The standing of every row of the tree, in their order. A part that is active has its band at one place only: the others show the same part, but nobody works there. */
export function rowStandings(rows: readonly TreeRow[], assembly: TreeAssembly | null): RowStanding[] {
  if (assembly === null) return rows.map((row) => ({ inBand: true, active: (row.component ?? ROOT_COMPONENT) === ROOT_COMPONENT, quiet: false }));
  let depth = -1;
  return rows.map((row) => {
    const component = row.component ?? ROOT_COMPONENT;
    const place = row.place ?? "";
    const active = component === assembly.active && place === assembly.place && row.places === undefined;
    if (active && row.kind === "component") depth = row.depth;
    else if (depth >= 0 && row.depth <= depth) depth = -1;
    const inBand = depth >= 0;
    const onWay = assembly.path.has(component) && isAtOrAround(assembly.place, place) && (row.places === undefined || row.places.some((p) => isAtOrAround(assembly.place, p.path)));
    return { inBand, active, quiet: !inBand && !onWay };
  });
}

/** The tip of a component row: its steps, and what a click and a double-click do. */
export function componentTip(t: Translate, assembly: TreeAssembly, id: string, name: string, active = id === assembly.active): string {
  const count = assembly.steps.get(id) ?? 0;
  const words = count === 0 ? t("steps.component.stepsNone", { name }) : count === 1 ? t("steps.component.stepsOne", { name }) : t("steps.component.steps", { name, count });
  return active ? `${words}, ${t("steps.component.rowActive")}` : `${words}. ${t("steps.component.rowHint")}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The list to choose one from

export interface ComponentChoice {
  id: string;
  name: string;
  /** 0 for the top component. */
  depth: number;
  line: string;
}

/** Every component in the order of the tree, with its depth and line colour. */
export function componentChoices(doc: HalfCubeDocument, theme: ThemeKey, mode: Mode): ComponentChoice[] {
  const colors = componentColors(doc);
  return inTreeOrder(doc).map(({ component, level }) => ({ id: component.id, name: component.name, depth: level, line: componentLine(theme, mode, colors.get(component.id) ?? null) }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Words

/** What is wrong with a typed name, in words; null: nothing. */
export function nameErrorText(t: Translate, error: NameError | null, draft: string): string | null {
  switch (error) {
    case null:
      return null;
    case "empty":
      return t("steps.component.nameEmpty");
    case "duplicate":
      return t("steps.component.nameDuplicate");
    case "control":
      return t("steps.component.nameControl");
    case "tooLong":
      return t("steps.component.nameTooLong", { current: draft.trim().length, max: MAX_NAME_LENGTH });
  }
}

/** What is wrong with a name for a component of the document that exists already. */
export function renameIssue(t: Translate, doc: HalfCubeDocument, id: string, draft: string): string | null {
  const component = componentOf(doc, id);
  return component ? nameErrorText(t, componentNameError(doc, parentOf(doc, component), draft, id), draft) : null;
}

const nameOf = (doc: HalfCubeDocument, id: string): string => componentOf(doc, id)?.name ?? id;
const bodyNameOf = (doc: HalfCubeDocument, id: string): string => componentOfBody(doc, id)?.bodies.find((b) => b.id === id)?.name ?? id;

/** A refusal in words; `id` is the component it is about and `target` the one it should have gone to. */
export function componentRefusalText(t: Translate, doc: HalfCubeDocument, refusal: ComponentRefusal, id: string, target: string): string {
  switch (refusal.reason) {
    case "cycle":
      return t("steps.component.dropCycle", { name: nameOf(doc, id) });
    case "too_deep":
      return t("steps.component.dropDeep", { max: MAX_COMPONENT_DEPTH });
    case "name":
      return refusal.error === "duplicate" ? t("steps.component.dropDuplicate", { target: nameOf(doc, target), name: refusal.name }) : (nameErrorText(t, refusal.error, refusal.name) ?? "");
    case "root":
      return t("steps.component.dropRoot");
    case "formula_in_use":
      return bindingRefusalText(t, refusal.refusal);
    case "placed":
      return t("steps.occurrence.bound", { name: nameOf(doc, refusal.id) });
    case "other_space":
      return otherSpaceText(t, doc, refusal.steps);
    case "not_found":
    case "color":
      return t("steps.component.failedTitle");
  }
}

/** Why something cannot go into another part: the steps that would then work across its border. */
export function otherSpaceText(t: Translate, doc: HalfCubeDocument, ids: readonly string[]): string {
  const names = ids.map((id) => quoted(t, doc.timeline.find((f) => f.id === id)?.name ?? id));
  const steps = names.length > 3 ? `${names.slice(0, 3).join(", ")} …` : listOf(t, names);
  return t(names.length === 1 ? "steps.occurrence.otherSpaceOne" : "steps.occurrence.otherSpaceMany", { steps });
}

/** "„A“", "„A“ und „B“", "„A“, „B“ und „C“". */
export function listOf(t: Translate, words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} ${t("steps.component.and")} ${words[words.length - 1]!}`;
}

export const quoted = (t: Translate, name: string): string => t("steps.component.quoted", { name });

/** What is dragged or moved, as the sentences name it: a body or component by name, several bodies by number. */
export function movedName(t: Translate, doc: HalfCubeDocument, what: Dragged): string {
  if (what.kind === "component") return quoted(t, nameOf(doc, what.id));
  return what.ids.length === 1 ? quoted(t, bodyNameOf(doc, what.ids[0]!)) : t("steps.component.bodiesMany", { count: what.ids.length });
}

/** What is being dragged in the tree: bodies, or one component with everything in it. */
export type Dragged = { kind: "bodies"; ids: readonly string[] } | { kind: "component"; id: string };

/** What can be dragged from a row: a component below the top one, or a body (with the others of `selected` when it is one of them). */
export function draggedFrom(row: TreeRow, selected: readonly string[]): Dragged | null {
  if (row.kind === "component" && row.componentId && row.componentId !== ROOT_COMPONENT) return { kind: "component", id: row.componentId };
  if (row.kind === "body" && row.bodyId && !row.endedBy) return { kind: "bodies", ids: selected.length > 1 && selected.includes(row.bodyId) ? [...selected] : [row.bodyId] };
  return null;
}

export interface DropCheck {
  /** The thing can be put there; same: it lies there already, so a drop does nothing. */
  ok: boolean;
  same: boolean;
  text: string;
}

/** What dropping on a component would do, in words (the chip at the pointer and the status line say it). */
export function checkDrop(t: Translate, doc: HalfCubeDocument, what: Dragged, target: string): DropCheck {
  const name = movedName(t, doc, what);
  const into = nameOf(doc, target);
  if (what.kind === "component") {
    const refusal = parentRefusal(doc, what.id, target);
    if (refusal) return { ok: false, same: false, text: componentRefusalText(t, doc, refusal, what.id, target) };
    if (parentOf(doc, componentOf(doc, what.id)!) === target) return { ok: true, same: true, text: t("steps.component.dropSame", { name, target: into }) };
  } else if (what.ids.every((id) => componentOfBody(doc, id)?.id === target)) return { ok: true, same: true, text: t("steps.component.dropSame", { name, target: into }) };
  return { ok: true, same: false, text: t("steps.component.dropInto", { name, target: into }) };
}

/** The status line after bodies were moved: what went along, and which steps stay because other bodies need them too. */
export function movedText(t: Translate, doc: HalfCubeDocument, ids: readonly string[], target: string, impact: Pick<MoveBodiesImpact, "steps" | "sharedSteps">): string {
  const name = movedName(t, doc, { kind: "bodies", ids });
  const into = nameOf(doc, target);
  const count = impact.steps.length;
  const first = count === 0 ? t("steps.component.movedBodies", { name, target: into }) : count === 1 ? t("steps.component.movedWithOne", { name, target: into }) : t("steps.component.movedWith", { name, count, target: into });
  if (impact.sharedSteps.length === 0) return first;
  const names = impact.sharedSteps.map((id) => quoted(t, doc.timeline.find((f) => f.id === id)?.name ?? id));
  return `${first}. ${t(names.length === 1 ? "steps.component.movedSharedOne" : "steps.component.movedShared", { list: listOf(t, names) })}`;
}

const counted = (t: Translate, count: number, one: "countComponentsOne" | "countBodiesOne" | "countStepsOne", many: "countComponents" | "countBodies" | "countSteps"): string[] =>
  count === 0 ? [] : [count === 1 ? t(`steps.component.${one}`) : t(`steps.component.${many}`, { count })];

/** "2 Komponenten, 5 Körper und 12 Schritte" of everything in a component ("" when it is empty). */
export function contentText(t: Translate, doc: HalfCubeDocument, id: string): string {
  return listOf(t, [
    ...counted(t, subtreeIds(doc, id).length - 1, "countComponentsOne", "countComponents"),
    ...counted(t, bodiesInSubtree(doc, id).length, "countBodiesOne", "countBodies"),
    ...counted(t, stepsInSubtree(doc, id).length, "countStepsOne", "countSteps"),
  ]);
}

export interface DeleteQuestion {
  title: string;
  text: string;
  /** Steps and bodies of other components that go too, and bodies that come back, each "name (component)". */
  foreignSteps: string[];
  foreignBodies: string[];
  returned: string[];
  analyses: string[];
}

/** The question before a component is deleted: always asked, and it names everything that goes. */
export function deleteQuestion(t: Translate, doc: HalfCubeDocument, id: string, impact: DeleteComponentImpact): DeleteQuestion {
  const content = contentText(t, doc, id);
  const place = (name: string, component: string | undefined): string => (component === undefined ? name : t("steps.component.stepOf", { name, component: nameOf(doc, component) }));
  return {
    title: t("steps.component.deleteTitle", { name: nameOf(doc, id) }),
    text: content === "" ? t("steps.component.deleteEmpty") : t("steps.component.deleteText", { list: content }),
    foreignSteps: impact.foreignSteps.map((step) => {
      const f = doc.timeline.find((s) => s.id === step)!;
      return place(f.name, f.component);
    }),
    foreignBodies: impact.foreignBodies.map((b) => place(bodyNameOf(doc, b), componentOfBody(doc, b)?.id)),
    returned: impact.returnedBodies.map((b) => bodyNameOf(doc, b)),
    analyses: impact.removedAnalyses.map((a) => (doc.analyses ?? []).find((entry) => entry.id === a)?.name ?? a),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The view

/** The bodies of the components outside the active one: they are drawn pale. Empty while the top component is active. */
export function paleBodies(doc: HalfCubeDocument, active: string): Set<string> {
  if (active === ROOT_COMPONENT) return new Set();
  const within = new Set(subtreeIds(doc, active));
  return new Set(doc.components.filter((c) => !within.has(c.id)).flatMap((c) => c.bodies.map((b) => b.id)));
}

/** The components whose eye is closed above a component or at it: what has to be opened to see it. */
export const hiddenOnPath = (doc: HalfCubeDocument, id: string): Component[] => (hiddenComponentIds(doc).has(id) ? componentPath(doc, id).filter((c) => c.hidden === true) : []);

/** How many components there are besides the top one. */
export const componentCount = (doc: HalfCubeDocument): number => doc.components.length - 1;
