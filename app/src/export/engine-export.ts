// The geometry formats of the export: which bodies or which sketch go into the file, the request to the engine (export.bodies, export.sketch) with
// the names, colours and components the document holds, and the bytes of its answer. The engine builds the file and answers the bytes; the page
// hands them to the desktop program, which writes them where the user chose (the engine opens no path). Pure apart from the request itself, so it
// runs in the unit tests.
import { bodiesNotShown, enginePlace, placesOfBodies, type PlacedBody, type PlacesDoc } from "../assembly/placed-bodies.ts";
import { componentsHolding, inTreeOrder, parentOf } from "../document/components.ts";
import { expandPlaces, occurrenceNames, occurrencesOf, spacesOf } from "../document/occurrences.ts";
import type { Body, Component, HalfCubeDocument } from "../document/types.ts";
import type { CommandInput } from "../engine/client.ts";
import type { ExportBody, ExportComponent, ExportResult } from "../engine/generated/protocol.ts";
import type { BodyExportFormat, MeshQuality } from "../files/export-types.ts";
import { bodyLookOf } from "../materials/appearance.ts";
import type { ModelView } from "../model/editors.ts";
import { existingBodyIds } from "./export-file.ts";

/** The longest name the engine takes (ExportBody.name, component and title). */
const MAX_NAME_CHARS = 200;

/** The ids of the bodies that exist in the model now and are shown (their eye and those of the components around them open, at one place at least), in document order. */
export function visibleBodyIds(doc: PlacesDoc, view: Pick<ModelView, "bodies">): string[] {
  const hidden = new Set(bodiesNotShown(doc));
  return existingBodyIds(doc, view).filter((id) => !hidden.has(id));
}

/**
 * The bodies a geometry export takes when none are named: the shown ones (what the user sees is what goes to the printer), or every body of the
 * model when all are hidden, so the command never has nothing to do while there are bodies.
 */
export function defaultExportBodies(doc: PlacesDoc, view: Pick<ModelView, "bodies">): string[] {
  const shown = visibleBodyIds(doc, view);
  return shown.length > 0 ? shown : existingBodyIds(doc, view);
}

/** A name the engine accepts: control characters replaced, at most MAX_NAME_CHARS characters. */
export function fileName200(name: string): string {
  const chars = Array.from(name).map((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f) ? " " : ch;
  });
  return chars.slice(0, MAX_NAME_CHARS).join("");
}

/**
 * The entry of one body: its name, its colour (the appearance of the body or of its material; none follows the theme), its component by name and by
 * id (two components of one name stay two assemblies in STEP).
 */
export function exportBodyOf(doc: Pick<HalfCubeDocument, "materials" | "appearances">, component: Pick<Component, "id" | "name">, body: Body): ExportBody {
  const look = bodyLookOf(doc, body);
  return {
    body: body.id,
    name: fileName200(body.name),
    ...(look ? { color: look.color } : {}),
    component: fileName200(component.name),
    componentId: fileName200(component.id),
  };
}

/**
 * The components around the chosen bodies for a format that can say how they lie in each other, each after its parent; empty when all the bodies lie in the
 * top component. STEP has the top component as the one assembly around everything, as it has for bodies of the top component alone; 3MF and OBJ name only what
 * lies in it (the file itself is the top component there).
 */
function exportTree(doc: HalfCubeDocument, wanted: ReadonlySet<string>, format: BodyExportFormat): ExportComponent[] {
  if (format !== "step" && format !== "3mf" && format !== "obj") return [];
  const holding = componentsHolding(doc, (b) => wanted.has(b.id));
  const tree = inTreeOrder(doc).filter((e) => holding.has(e.component.id));
  if (!tree.some((e) => parentOf(doc, e.component) !== null && e.component.bodies.some((b) => wanted.has(b.id)))) return [];
  const listed = format === "step" ? tree : tree.filter((e) => parentOf(doc, e.component) !== null);
  const ids = new Set(listed.map((e) => e.component.id));
  return listed.map(({ component }) => {
    const parent = parentOf(doc, component);
    return { id: component.id, name: fileName200(component.name), ...(parent !== null && ids.has(parent) ? { parent } : {}) };
  });
}

/** The places of the chosen bodies that go into a file: those that are shown, and every one of a body that is shown nowhere (it was chosen all the same). */
function exportPlaces(doc: HalfCubeDocument, wanted: ReadonlySet<string>): PlacedBody[] {
  const ids = doc.components.flatMap((c) => c.bodies.filter((b) => wanted.has(b.id)).map((b) => b.id));
  const shown = placesOfBodies(doc, ids);
  const seen = new Set(shown.map((p) => p.body));
  const places = [...shown, ...placesOfBodies(doc, ids.filter((id) => !seen.has(id)), { hidden: true })];
  const byBody = new Map<string, PlacedBody[]>();
  for (const p of places) (byBody.get(p.body) ?? byBody.set(p.body, []).get(p.body)!).push(p);
  return ids.flatMap((id) => byBody.get(id) ?? []);
}

/**
 * The same for a document with occurrences. A format that can hold a tree gets every component once per place it is at, with the place of its own occurrence (the
 * places within an assembly add up in the file, as they do here), and `of` says which entries are the same part: STEP and 3MF then hold it once. The others
 * get each body at each of its places.
 */
function placedContent(doc: HalfCubeDocument, wanted: ReadonlySet<string>, format: BodyExportFormat, nested: boolean): { bodies: ExportBody[]; components: ExportComponent[] } {
  const places = exportPlaces(doc, wanted);
  const owner = new Map(doc.components.flatMap((component) => component.bodies.map((body) => [body.id, { component, body }] as const)));
  const flat = (): ExportBody[] =>
    places.map(({ body, path, at }) => {
      const own = owner.get(body)!;
      return { ...exportBodyOf(doc, own.component, own.body), ...(path === "" ? {} : { at: enginePlace(at) }) };
    });
  if (!nested || (format !== "step" && format !== "3mf" && format !== "obj")) return { bodies: flat(), components: [] };

  const names = occurrenceNames(doc);
  const occurrences = new Map(occurrencesOf(doc).map((o) => [o.id, o]));
  const spaces = spacesOf(doc);
  const order = inTreeOrder(doc).map((e) => e.component);
  const taken = new Map<string, Set<string>>();
  for (const p of places) (taken.get(p.path) ?? taken.set(p.path, new Set()).get(p.path)!).add(p.body);
  // Every component at every place, each after the one it lies in: the places come after the one around them, and so do the components of a space.
  interface Node { id: string; component: (typeof order)[number]; path: string; parent: string | null; entry: ExportComponent; bodies: ExportBody[] }
  const nodes: Node[] = [];
  const idAt = new Map<string, string>();
  expandPlaces(doc).forEach((place, index) => {
    const last = place.occurrences[place.occurrences.length - 1];
    const occurrence = last === undefined ? undefined : occurrences.get(last);
    const around = place.occurrences.slice(0, -1).join("/");
    for (const component of order) {
      if (spaces.get(component.id) !== place.component) continue;
      // The engine takes ids of 200 characters at most, so a place is named by its number and not by the way to it.
      const id = index === 0 ? component.id : `${component.id}@${index}`;
      idAt.set(`${place.path}|${component.id}`, id);
      const placedHere = occurrence !== undefined && component.id === place.component;
      const up = placedHere ? idAt.get(`${around}|${occurrence.in}`) : parentOf(doc, component) === null ? undefined : idAt.get(`${place.path}|${parentOf(doc, component)}`);
      const bodies = component.bodies.filter((b) => taken.get(place.path)?.has(b.id)).map((b): ExportBody => ({ ...exportBodyOf(doc, component, b), componentId: id }));
      const entry: ExportComponent = {
        id,
        name: fileName200(component.name),
        ...(placedHere && occurrence.place ? { at: occurrence.place } : {}),
        ...(index === 0 ? {} : { of: fileName200(component.id) }),
        ...(placedHere ? { placeName: fileName200(names.get(occurrence.id) ?? "") } : {}),
      };
      nodes.push({ id, component, path: place.path, parent: up ?? null, entry, bodies });
    }
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const holding = new Set<string>();
  for (const n of nodes) if (n.bodies.length > 0) for (let at: Node | undefined = n; at && !holding.has(at.id); at = at.parent === null ? undefined : byId.get(at.parent)) holding.add(at.id);
  const listed = nodes.filter((n) => holding.has(n.id) && (format === "step" || n.parent !== null));
  if (!listed.some((n) => n.parent !== null)) return { bodies: flat(), components: [] };
  const ids = new Set(listed.map((n) => n.id));
  return {
    bodies: nodes.flatMap((n) => n.bodies.map(({ component, componentId, ...b }): ExportBody => (ids.has(n.id) ? { ...b, component: component!, componentId: componentId! } : b))),
    components: listed.map(({ entry, parent }) => ({ ...entry, ...(parent !== null && ids.has(parent) ? { parent } : {}) })),
  };
}

/**
 * The request export.bodies for the chosen bodies, in document order. `title` names the whole file (the name of the top component). `nested`: the file says how
 * the components lie in each other where its format can (false for what goes to a slicer, which takes every body as an object of its own). In a document with
 * occurrences a body goes into the file at every place it is shown at.
 */
export function bodiesCommand(doc: HalfCubeDocument, ids: readonly string[], format: BodyExportFormat, quality: MeshQuality, nested = true): CommandInput & { type: "export.bodies" } {
  const wanted = new Set(ids);
  const placed = occurrencesOf(doc).length > 0 ? placedContent(doc, wanted, format, nested) : null;
  const components = placed?.components ?? (nested ? exportTree(doc, wanted, format) : []);
  const listed = new Set(components.map((c) => c.id));
  const bodies: ExportBody[] = placed?.bodies ?? [];
  if (!placed) for (const component of doc.components) for (const body of component.bodies) if (wanted.has(body.id)) bodies.push(exportBodyOf(doc, component, body));
  // A body at the top of the file names no component.
  if (!placed && components.length > 0)
    for (const body of bodies)
      if (body.componentId === undefined || !listed.has(body.componentId)) {
        delete body.component;
        delete body.componentId;
      }
  const title = fileName200(doc.components[0]?.name ?? "");
  return { type: "export.bodies", format, bodies, ...(components.length > 0 ? { components } : {}), ...(format === "stl" || format === "3mf" || format === "obj" ? { quality } : {}), ...(title ? { title } : {}) };
}

export function sketchCommand(sketch: string): CommandInput & { type: "export.sketch" } {
  return { type: "export.sketch", format: "dxf", sketch };
}

/** A sketch of the document that can go into a DXF file: built and solved in the shown model. */
export interface ExportSketch {
  id: string;
  name: string;
}

/** The sketches of the timeline whose step worked in the shown model (state ok or warning), in timeline order. */
export function exportableSketches(doc: Pick<HalfCubeDocument, "timeline">, view: Pick<ModelView, "steps">): ExportSketch[] {
  const worked = new Set(view.steps.filter((s) => s.state === "ok" || s.state === "warning").map((s) => s.featureId));
  return doc.timeline.filter((step) => step.type === "sketch" && worked.has(step.id)).map((step) => ({ id: step.id, name: step.name }));
}

/** The bytes of the file of an exportResult, copied out of the payload (the answer's buffer can then go). Throws when the answer names bytes it does not have. */
export function fileOf(message: Pick<ExportResult, "file">, payload: ArrayBuffer | null): Uint8Array {
  const { offset, byteLength } = message.file;
  if (!payload || offset < 0 || byteLength <= 0 || offset + byteLength > payload.byteLength) throw new Error("The engine's answer to the export names a file outside its bytes.");
  return new Uint8Array(payload.slice(offset, offset + byteLength));
}

/** The bodies of the answer whose mesh key is not the one the model shows: the engine wrote an older state of them. */
export function staleBodies(message: Pick<ExportResult, "bodies">, view: Pick<ModelView, "bodies">): string[] {
  const shown = new Map(view.bodies.map((b) => [b.id, b.meshKey]));
  return message.bodies.filter((b) => shown.get(b.body) !== b.meshKey).map((b) => b.body);
}

/** Sends one export request to the engine and answers its message with the payload (AnalysisService.request in the program, a stand-in in the tests). */
export type ExportRequester = (command: CommandInput & { type: "export.bodies" | "export.sketch" }) => Promise<{ message: ExportResult; payload: ArrayBuffer | null }>;

export interface EngineExportInput {
  format: BodyExportFormat | "dxf";
  doc: HalfCubeDocument;
  view: ModelView;
  /** The ids of the bodies (body formats); absent: the shown bodies (defaultExportBodies). */
  bodies?: readonly string[] | undefined;
  /** The mesh quality of STL, 3MF and OBJ; absent: normal. */
  quality?: MeshQuality | undefined;
  /** Whether the file says how the components lie in each other (bodiesCommand). Absent: it does. */
  nested?: boolean | undefined;
  /** DXF: the id of the sketch step. */
  sketch?: string | undefined;
  /** Absent: no engine runs (the request fails with engine_failed and the cause no_engine). */
  request: ExportRequester | undefined;
}

export type EngineExportResult =
  | { ok: true; bytes: Uint8Array; bodies: string[]; skipped: string[]; triangleCount: number; entityCount: number }
  | { ok: false; reason: "no_bodies" }
  | { ok: false; reason: "unknown_body"; id: string }
  | { ok: false; reason: "no_sketch" }
  | { ok: false; reason: "unknown_sketch"; id: string }
  | { ok: false; reason: "too_large"; size: number; maxSize: number }
  | { ok: false; reason: "engine_failed"; cause: EngineFailureCause; message: string; engineCode?: string | undefined; detail?: string | undefined };

/**
 * Why the engine built no file: no engine runs; only mesh bodies for STEP or IGES (they have no exact faces); the model changed while the file was built
 * (an older state of a body, or a body the engine no longer has); the sketch is not solved; anything else the engine answered (its writer failed).
 */
export type EngineFailureCause = "no_engine" | "only_meshes" | "model_changed" | "sketch_failed" | "other";

const errorFields = (error: unknown): { code?: string; message: string; detail?: string; limit?: { actual: number; allowed: number } } => {
  if (typeof error !== "object" || error === null) return { message: String(error) };
  const e = error as { code?: unknown; message?: unknown; detail?: unknown; limit?: { what?: unknown; actual?: unknown; allowed?: unknown } };
  // Only the size of the file: any other limit (the number of components) is told in the engine's words.
  const limit = e.limit && e.limit.what !== "importComponents" && typeof e.limit.actual === "number" && typeof e.limit.allowed === "number" ? { actual: e.limit.actual, allowed: e.limit.allowed } : undefined;
  return {
    ...(typeof e.code === "string" ? { code: e.code } : {}),
    message: typeof e.message === "string" ? e.message : JSON.stringify(error),
    ...(typeof e.detail === "string" && e.detail ? { detail: e.detail } : {}),
    ...(limit ? { limit } : {}),
  };
};

/** The file of a geometry format, built by the engine from the bodies or the sketch of its last model.sync. Nothing is written. */
export async function buildEngineExport(input: EngineExportInput): Promise<EngineExportResult> {
  let command: CommandInput & { type: "export.bodies" | "export.sketch" };
  let chosen: string[] = [];
  if (input.format === "dxf") {
    if (input.sketch === undefined) return { ok: false, reason: "no_sketch" };
    if (!exportableSketches(input.doc, input.view).some((s) => s.id === input.sketch)) return { ok: false, reason: "unknown_sketch", id: input.sketch };
    command = sketchCommand(input.sketch);
  } else {
    const available = existingBodyIds(input.doc, input.view);
    chosen = input.bodies ? [...input.bodies] : defaultExportBodies(input.doc, input.view);
    const known = new Set(available);
    for (const id of chosen) if (!known.has(id)) return { ok: false, reason: "unknown_body", id };
    if (chosen.length === 0) return { ok: false, reason: "no_bodies" };
    command = bodiesCommand(input.doc, chosen, input.format, input.quality ?? "normal", input.nested ?? true);
  }
  if (!input.request) return { ok: false, reason: "engine_failed", cause: "no_engine", message: "No engine runs, so no geometry file can be built." };
  let answer: { message: ExportResult; payload: ArrayBuffer | null };
  try {
    answer = await input.request(command);
  } catch (error) {
    const e = errorFields(error);
    if (e.code === "limit_exceeded" && e.limit) return { ok: false, reason: "too_large", size: e.limit.actual, maxSize: e.limit.allowed };
    const cause: EngineFailureCause =
      e.code === "unsuitable_body" ? "only_meshes" : e.code === "unknown_body" ? "model_changed" : e.code === "unknown_sketch" ? "sketch_failed" : e.code === undefined && /not running|no engine/i.test(e.message) ? "no_engine" : "other";
    return { ok: false, reason: "engine_failed", cause, message: e.message, ...(e.code ? { engineCode: e.code } : {}), ...(e.detail ? { detail: e.detail } : {}) };
  }
  // A body the engine wrote from an older rebuild than the one the page shows: the file would not be what the user sees.
  const stale = staleBodies(answer.message, input.view);
  if (stale.length > 0) {
    return { ok: false, reason: "engine_failed", cause: "model_changed", message: `The model changed while the file was built (bodies ${stale.join(", ")}); nothing was written.` };
  }
  let bytes: Uint8Array;
  try {
    bytes = fileOf(answer.message, answer.payload);
  } catch (error) {
    return { ok: false, reason: "engine_failed", cause: "other", message: error instanceof Error ? error.message : String(error) };
  }
  return {
    ok: true,
    bytes,
    bodies: answer.message.bodies.map((b) => b.body),
    skipped: [...answer.message.skipped],
    triangleCount: answer.message.triangleCount,
    entityCount: answer.message.entityCount,
  };
}
