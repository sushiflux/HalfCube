// The bill of materials as data: one row per body that exists at the end of the last rebuild, grouped by component in the order of the tree, with the material, the density,
// the volume and the mass of each. Pure functions over the document and the model's bodies (no engine call, no React), so the dialog and the CSV
// share one table and one set of sums.
//
// What the table is: a list of what is built, not of what is visible, so a hidden body is a row like any other and only carries a mark. Bodies are
// never merged because they look alike. A component that is there at several places is listed once, and its rows have the number of its places as their
// quantity (nested ones multiplied, hidden ones counted); the volume and the mass of a row are those of all of them. A body without a material has no mass, and neither has one with a material but no volume (a mesh that is not closed): the
// cell is empty, no density and no volume is ever assumed. A sum with such a body in it is no number either (the same rule as the mass of a selection):
// it is empty and says how many bodies are missing in it, never a total that leaves them out and reads as complete, never 0 when nothing was weighed.
// The mass is the mass of a full body (volume times density); voids and print infill are not part of it.
//
// Units: the volume is shown in cm^3 and the density in g/cm^3 whatever the length unit is; the mass is shown in the unit of the document's mass
// setting (g, kg, lb). The stored volume of the engine is in mm^3.
import { bodiesNotShown } from "../assembly/placed-bodies.ts";
import { componentsHolding, inTreeOrder } from "../document/components.ts";
import { massUnitOf, type MassUnit } from "../document/settings.ts";
import type { Translate } from "../i18n/core.ts";
import { materialsOf } from "../document/materials.ts";
import { occurrencesOf, placesByComponent } from "../document/occurrences.ts";
import type { HalfCubeDocument, PhysicalMaterial } from "../document/types.ts";
import { fromGrams, massInGrams } from "./physical.ts";

/** The materials of a document by id (a map: a table of many bodies looks each one up once, never by a search of the list). The first of an id wins, as in findMaterial. */
function materialsById(doc: HalfCubeDocument): ReadonlyMap<string, PhysicalMaterial> {
  const byId = new Map<string, PhysicalMaterial>();
  for (const material of materialsOf(doc)) if (!byId.has(material.id)) byId.set(material.id, material);
  return byId;
}

const MM3_PER_CM3 = 1000;

/** The columns of the table, in the order they are shown. */
export type BomColumn = "nr" | "component" | "body" | "quantity" | "material" | "density" | "volume" | "mass";
export const BOM_COLUMNS: readonly BomColumn[] = ["nr", "component", "body", "quantity", "material", "density", "volume", "mass"];

export interface BomRow {
  /** Position in the order of the tree (a component's bodies, then the components in it), starting at 1; it does not change with the sorting. */
  nr: number;
  componentId: string;
  component: string;
  /** The names of the components around the body, the top one first, its own last. */
  path: string[];
  bodyId: string;
  body: string;
  /** The body is hidden in the view; it is listed all the same. */
  hidden: boolean;
  quantity: number;
  /** The id of the body's material; null: it has none (or names one the document does not have). */
  materialId: string | null;
  material: string | null;
  /** g/cm^3; null without a material. */
  density: number | null;
  /** cm^3, for the whole row (the volume of one body times the quantity); null when the model has no volume for the body (a mesh that is not closed). */
  volume: number | null;
  /** Grams, for the whole row; null without a material or without a volume. The display writes it with massNumber (physical.ts), whatever the unit. */
  grams: number | null;
  /** In the document's mass unit, for the whole row; null without a material or without a volume. */
  mass: number | null;
}

export interface BomTotals {
  /** The number of rows. */
  rows: number;
  /** The sum of the quantities. */
  quantity: number;
  /** The sum of the masses in grams; null unless every row has one (a sum with a hole in it is no number) and there is at least one row. */
  grams: number | null;
  /** The same in the mass unit. */
  mass: number | null;
  /** How many rows have no material and so have no mass. */
  withoutMaterial: number;
  /** How many rows have a material but no volume and so have no mass. */
  withoutVolume: number;
}

export interface BomGroup {
  componentId: string;
  component: string;
  /** How many of the listed components lie around it. */
  level: number;
  /** The bodies in the component itself; none when it only holds components. */
  rows: BomRow[];
  /** Components of the list lie in it, so its totals are more than its own rows. */
  nested: boolean;
  /** The sums over its own bodies and those of every component in it. */
  totals: BomTotals;
}

export interface Bom {
  unit: MassUnit;
  rows: BomRow[];
  /** The components in the order of the tree; one without a body, in itself and below, is left out, and so is the top one when no body lies in it directly. */
  groups: BomGroup[];
  totals: BomTotals;
}

/** What the table needs of a body of the model: its id and its volume in mm^3. A preview body (a function being edited) is not part of the document. */
export interface BomModelBody {
  id: string;
  volume: number;
  preview?: boolean;
}

/** What the table needs of the model: the bodies it holds at the end of the last rebuild (ModelView has more; this is the part used). */
export interface BomModelView {
  bodies: readonly BomModelBody[];
}

export function totalsOf(rows: readonly BomRow[], unit: MassUnit): BomTotals {
  let quantity = 0;
  let grams = 0;
  let weighed = 0;
  let withoutMaterial = 0;
  let withoutVolume = 0;
  for (const row of rows) {
    quantity += row.quantity;
    if (row.materialId === null) withoutMaterial += 1;
    else if (row.grams === null) withoutVolume += 1;
    else {
      grams += row.grams;
      weighed += 1;
    }
  }
  const complete = weighed > 0 && withoutMaterial === 0 && withoutVolume === 0;
  return { rows: rows.length, quantity, grams: complete ? grams : null, mass: complete ? fromGrams(grams, unit) : null, withoutMaterial, withoutVolume };
}

/**
 * What the sum row says where the sum is left empty: how many bodies have no material and how many no volume ("2 Körper ohne Material"); an empty text
 * when the sum is a number or the table has no rows to say it about.
 */
export function sumNote(totals: Pick<BomTotals, "withoutMaterial" | "withoutVolume">, t: Translate): string {
  const parts: string[] = [];
  const { withoutMaterial, withoutVolume } = totals;
  if (withoutMaterial > 0) parts.push(t(withoutMaterial === 1 ? "steps.bom.sumWithoutMaterialOne" : "steps.bom.sumWithoutMaterialMany", { count: withoutMaterial }));
  if (withoutVolume > 0) parts.push(t(withoutVolume === 1 ? "steps.bom.sumWithoutVolumeOne" : "steps.bom.sumWithoutVolumeMany", { count: withoutVolume }));
  return parts.join(" · ");
}

/**
 * The bill of materials of the document: a row for every body of the document that the model holds (a body a step used up, or one the last rebuild
 * did not make, has no row). The order is the order of the document, so the numbers stay put under any sorting of the view.
 */
export function buildBom(doc: HalfCubeDocument, model: BomModelView): Bom {
  const unit = massUnitOf(doc.settings);
  const materials = materialsById(doc);
  const volumes = new Map<string, number>();
  const hidden = new Set(bodiesNotShown(doc));
  for (const body of model.bodies) if (body.preview !== true) volumes.set(body.id, body.volume);
  const rows: BomRow[] = [];
  const open: { group: Omit<BomGroup, "totals" | "nested">; all: BomRow[]; above: string[] }[] = [];
  const byId = new Map<string, { all: BomRow[]; nested: boolean }>();
  const holding = componentsHolding(doc, (b) => volumes.has(b.id));
  const names = new Map(doc.components.map((c) => [c.id, c.name]));
  const times = occurrencesOf(doc).length === 0 ? null : placesByComponent(doc);
  for (const { component, level, above } of inTreeOrder(doc)) {
    if (!holding.has(component.id)) continue;
    const path = [...above, component.id].map((id) => names.get(id) ?? "");
    const own: BomRow[] = [];
    const quantity = times?.get(component.id)?.length ?? 1;
    for (const body of component.bodies) {
      const volumeMm3 = volumes.get(body.id);
      if (volumeMm3 === undefined) continue;
      const material = body.material === undefined ? undefined : materials.get(body.material);
      // No density is assumed for a body without a material, no volume for one the model has none for: either has no mass (not 0).
      const grams = material ? massInGrams(volumeMm3 * quantity, material.density) : null;
      const row: BomRow = {
        nr: rows.length + own.length + 1,
        componentId: component.id,
        component: component.name,
        path,
        bodyId: body.id,
        body: body.name,
        hidden: hidden.has(body.id),
        quantity,
        materialId: material?.id ?? null,
        material: material?.name ?? null,
        density: material?.density ?? null,
        volume: Number.isFinite(volumeMm3) ? (volumeMm3 * quantity) / MM3_PER_CM3 : null,
        grams,
        mass: grams === null ? null : fromGrams(grams, unit),
      };
      own.push(row);
    }
    rows.push(...own);
    const all: BomRow[] = [];
    byId.set(component.id, { all, nested: false });
    for (const id of [...above, component.id]) byId.get(id)?.all.push(...own);
    for (const id of above) byId.get(id)!.nested = true;
    open.push({ group: { componentId: component.id, component: component.name, level, rows: own }, all, above });
  }
  // A top component that only holds others says nothing the sum row does not say; what lies in it then starts at the left.
  const bare = open.length > 1 && open[0]!.group.level === 0 && open[0]!.group.rows.length === 0 && open.every((o, i) => i === 0 || o.above.length > 0);
  const groups = open.slice(bare ? 1 : 0).map(({ group, all }): BomGroup => ({ ...group, level: group.level - (bare ? 1 : 0), nested: byId.get(group.componentId)!.nested, totals: totalsOf(all, unit) }));
  return { unit, rows, groups, totals: totalsOf(rows, unit) };
}

export type BomSortDirection = 1 | -1;

export interface BomSort {
  column: BomColumn;
  direction: BomSortDirection;
}

/** The order the table starts in: by number, ascending (the order of the document, grouped by component). */
export const BOM_DEFAULT_SORT: BomSort = { column: "nr", direction: 1 };

/** Whether the table is shown in the order of the document, which is where it is grouped under a header row per component. */
export const isDocumentOrder = (sort: BomSort): boolean => sort.column === BOM_DEFAULT_SORT.column && sort.direction === BOM_DEFAULT_SORT.direction;

/**
 * The rows sorted by a column; text by the rules of the language, numbers by value, a missing value (no material) before every number when ascending.
 * Equal rows keep the order of the document. A new array; the rows are not changed.
 */
export function sortBomRows(rows: readonly BomRow[], sort: BomSort, language: string): BomRow[] {
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: "base" });
  const key = (row: BomRow): string | number | null => row[sort.column];
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    let order: number;
    if (x === null || y === null) order = x === y ? 0 : x === null ? -1 : 1;
    else if (typeof x === "string" && typeof y === "string") order = collator.compare(x, y);
    else order = Number(x) - Number(y);
    return order * sort.direction || a.nr - b.nr;
  });
}
