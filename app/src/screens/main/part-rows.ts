// What the menus, the keys and the search can do with a part: which part a row of the browser tree stands for (one place of it, or the row of all the equal
// ones), and the entries for it. Pure, tested in Node; use-part-actions.ts runs them.
import { activePlaceOf, pathsOf } from "../../document/active-place.ts";
import { ROOT_COMPONENT } from "../../document/components.ts";
import { occurrencesOf, occurrencesOfComponent } from "../../document/occurrences.ts";
import type { HalfCubeDocument, Occurrence } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { canPutBack, placeNames } from "../../model/occurrence-edit.ts";
import type { ComponentEntry } from "./ComponentMenus.tsx";
import { baseOfRowId, componentOfRowId, inComponent, placeOfRowId } from "./tree-model.ts";

export interface PartOfRow {
  component: string;
  /** The place it is at ("i7/i3"); for a row of equal parts that of the first one. */
  path: string;
  /** The one place that is meant; null for a row of equal parts, and for a component without a place of its own. */
  occurrence: Occurrence | null;
  /** The equal parts a row stands for, or null when it is about one. */
  equal: readonly Occurrence[] | null;
  /** How often the part is put in (a place in something that is there twice counts once). */
  count: number;
}

/** The part a row is about; without a row (a pick in the view) the one place there is, or all of them. Null for the top component. */
export function partOfRow(doc: HalfCubeDocument, component: string, rowId: string | undefined, near: string): PartOfRow | null {
  if (component === ROOT_COMPONENT || !doc.components.some((c) => c.id === component)) return null;
  const all = occurrencesOfComponent(doc, component);
  const count = Math.max(1, all.length);
  const group = `places:${component}`;
  const base = rowId === undefined ? "" : baseOfRowId(rowId);
  const ofRow = base === group || base.startsWith(`${group}:`);
  if (ofRow || (rowId === undefined && all.length > 1)) {
    const equal = ofRow ? all.filter((o) => inComponent(group, o.in) === base) : all;
    if (equal.length === 0) return null;
    const around = rowId === undefined ? null : placeOfRowId(rowId);
    const path = around === null ? activePlaceOf(doc, component, equal[0]!.id) : `${around}/${equal[0]!.id}`;
    return { component, path: activePlaceOf(doc, component, path), occurrence: null, equal, count };
  }
  const path = activePlaceOf(doc, component, (rowId === undefined ? null : placeOfRowId(rowId)) ?? near);
  const last = path.split("/").at(-1);
  return { component, path, occurrence: all.find((o) => o.id === last) ?? null, equal: null, count };
}

/** The part of the row with this id in the tree; null for a row that is about none. */
export function partOfTreeRow(doc: HalfCubeDocument, rowId: string | null, near: string): PartOfRow | null {
  const component = rowId === null ? null : componentOfRowId(rowId);
  return component === null ? null : partOfRow(doc, component, rowId!, near);
}

/** The places a row stands for: its one, or those of all its equal parts. */
export function partPlacesOf(doc: HalfCubeDocument, part: PartOfRow): { component: string; path: string }[] {
  const { component, path, equal } = part;
  if (!equal) return [{ component, path }];
  const around = path.split("/").slice(0, -1);
  return equal.map((o) => ({ component, path: activePlaceOf(doc, component, [...around, o.id].join("/")) }));
}

/** What the badge over the view says of the active component when it is there several times: how many more places its changes reach. */
export function alsoReaches(t: Translate, doc: HalfCubeDocument, active: string): string | undefined {
  const more = pathsOf(doc, active).length - 1;
  return more < 1 ? undefined : more === 1 ? t("steps.occurrence.alsoOne") : t("steps.occurrence.alsoMany", { count: more });
}

/** At most this many places are named in the tooltip of the badge; the rest is counted. */
const NAMED_PLACES = 8;

/**
 * The tooltip of that badge: the other places by name, each with the parts it lies in when it lies deeper ("Halter:1, Halter:3 in Gruppe"); undefined when
 * there is no other place. `place` is the path of the place being edited.
 */
export function alsoWhere(t: Translate, doc: HalfCubeDocument, active: string, place: string): string | undefined {
  const others = pathsOf(doc, active).filter((p) => p !== place);
  if (others.length === 0) return undefined;
  const names = placeNames(doc);
  const nameOf = (path: string): string => {
    const [own, ...around] = path.split("/").reverse().map((id) => names.get(id) ?? id);
    return around.length === 0 ? own! : t("steps.occurrence.placeIn", { place: own!, around: around.reverse().join(" › ") });
  };
  const named = others.slice(0, NAMED_PLACES).map(nameOf).join(", ");
  const rest = others.length - NAMED_PLACES;
  return rest > 0 ? t("steps.occurrence.alsoWhereMore", { places: named, count: rest }) : t("steps.occurrence.alsoWhere", { places: named });
}

/** What a part is called where it stands: the place by its own name, else the component. */
export function partName(doc: HalfCubeDocument, part: PartOfRow): string {
  const own = part.occurrence ? placeNames(doc).get(part.occurrence.id) : undefined;
  return own ?? doc.components.find((c) => c.id === part.component)?.name ?? part.component;
}

/** Every place the row stands for is held, so there is nothing to move. */
const isHeld = (part: PartOfRow): boolean => (part.equal ? part.equal.every((o) => o.fixed === true) : part.occurrence?.fixed === true);

export interface PartFacts {
  /** There is a part on the clipboard. */
  canPaste: boolean;
  /** Why nothing can be changed now (an open sketch, a running function), or null. */
  blocked: string | null;
  /** The key that starts moving, from the key map; "" without one. */
  moveKey: string;
}

/** The entries between hiding and renaming: selecting all equal parts, copy and paste, independent copies. `part` null: nothing is chosen (the search says so). */
export function partEntries(t: Translate, doc: HalfCubeDocument, part: PartOfRow | null, facts: PartFacts): ComponentEntry[] {
  const none = part === null ? t("steps.occurrence.searchChoose") : undefined;
  const blocked = none ?? facts.blocked ?? undefined;
  const occurrence = part?.occurrence ?? null;
  const several = (part?.count ?? 1) > 1;
  const shown = part === null ? 0 : pathsOf(doc, part.component).length;
  return [
    ...(shown > 1 ? [{ action: "selectEqual" as const, glyph: "partsEqual" as const, label: t("steps.occurrence.menuSelectAll", { count: shown }) }] : []),
    { action: "movePart", glyph: "fnMove", label: t("steps.occurrence.menuMove"), ...(facts.moveKey === "" ? {} : { keys: facts.moveKey }), line: true, blocked: blocked ?? (part !== null && isHeld(part) ? t("steps.occurrence.heldTip", { name: partName(doc, part) }) : undefined) },
    { action: "copyPart", glyph: "partCopy", label: t("steps.occurrence.menuCopy"), keys: t("steps.occurrence.keyCopy"), blocked: none },
    { action: "pastePart", glyph: "partPaste", label: t("steps.occurrence.menuPaste"), keys: t("steps.occurrence.keyPaste"), blocked: facts.canPaste ? (facts.blocked ?? undefined) : t("steps.occurrence.menuPasteEmpty") },
    { action: "copyIndependent", glyph: "partCopyPlus", label: t("steps.occurrence.menuIndependentCopy"), blocked },
    ...(occurrence && several ? [{ action: "makeIndependent" as const, glyph: "unlink" as const, label: t("steps.occurrence.menuMakeIndependent"), blocked }] : []),
    ...(occurrence ? [{ action: occurrence.fixed ? ("release" as const) : ("hold" as const), glyph: "pin" as const, label: t(occurrence.fixed ? "steps.occurrence.menuRelease" : "steps.occurrence.menuHold"), line: true }] : []),
    ...(occurrence && canPutBack(doc, part!.component) ? [{ action: "putBack" as const, glyph: "link" as const, label: t("steps.occurrence.menuPutBack"), blocked }] : []),
  ];
}

/** Whether something of the part is to be seen: with it the entry says "Ausblenden". */
export function partShown(doc: HalfCubeDocument, part: PartOfRow): boolean {
  if (doc.components.find((c) => c.id === part.component)?.hidden === true) return false;
  if (part.equal) return part.equal.some((o) => o.hidden !== true);
  return part.occurrence?.hidden !== true;
}

/** Where the part goes on living after one place was deleted: another place beside it, or null. */
export const besideDeleted = (doc: HalfCubeDocument, gone: Occurrence): Occurrence | null => occurrencesOf(doc).find((o) => o.component === gone.component && o.in === gone.in && o.id !== gone.id) ?? null;
