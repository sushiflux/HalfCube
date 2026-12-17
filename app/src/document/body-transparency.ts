// How see-through the user has made each body: the optional field `transparency` of a body, a whole number of percent from 5 to 90 in
// steps of 5. A body without the field is opaque (0 %), so "opaque" has exactly one stored form: the value 0 is never written. Documents
// from before the field stay valid as they are, so the document format needs no new version.
//
// A component has no value of its own and passes nothing on: a value set on a component is written into every body in it and in the
// components below it, and a body added later starts at 0 %. Setting a value is one undo step for any
// number of bodies, and setting what is set already changes nothing (no undo step, the document stays clean). The engine never reads
// the field and the value never decides what can be picked. Pure functions, tested in Node.
import { bodiesInSubtree, hasComponent } from "./components.ts";
import type { DocumentStore } from "./store.ts";
import type { Body, Component, HalfCubeDocument } from "./types.ts";

export const TRANSPARENCY_MIN = 0;
export const TRANSPARENCY_MAX = 90;
export const TRANSPARENCY_STEP = 5;
/** The quick steps of the menu. */
export const TRANSPARENCY_QUICK: readonly number[] = [0, 25, 50, 75];

/** True for a value a body can have: a whole multiple of 5 from 0 to 90. */
export function isTransparencyValue(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= TRANSPARENCY_MIN && value <= TRANSPARENCY_MAX && value % TRANSPARENCY_STEP === 0;
}

/** The nearest allowed value (kept in 0 .. 90, rounded to a multiple of 5); a value that is no number gives 0. */
export function snapTransparency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const snapped = Math.round(value / TRANSPARENCY_STEP) * TRANSPARENCY_STEP;
  return Math.min(TRANSPARENCY_MAX, Math.max(TRANSPARENCY_MIN, snapped));
}

/** The value of a body in percent (0 when it has none). */
export const transparencyOf = (body: Pick<Body, "transparency">): number => body.transparency ?? 0;

/** The opacity the 3D view draws a body with: 1 for 0 %, 0.1 for 90 %. */
export const opacityOfTransparency = (percent: number): number => (100 - percent) / 100;

/** The bodies of the document, component after component. */
export function allBodies(doc: Pick<HalfCubeDocument, "components">): Body[] {
  return doc.components.flatMap((c) => c.bodies);
}

/** The value of every body that has one above 0 %, by body id. */
export function transparencyMap(doc: Pick<HalfCubeDocument, "components">): Map<string, number> {
  const out = new Map<string, number>();
  for (const body of allBodies(doc)) if (body.transparency) out.set(body.id, body.transparency);
  return out;
}

/** The ids of the bodies of a component and of the components below it (empty for an unknown id). */
export function bodyIdsOfComponent(doc: Pick<HalfCubeDocument, "components">, componentId: string): string[] {
  return bodiesInSubtree(doc, componentId).map((b) => b.id);
}

/** What a set of values says: one value, or several different ones (the distinct values, low to high). */
export type TransparencySummary = { kind: "none" } | { kind: "single"; value: number } | { kind: "mixed"; values: number[] };

export function summarizeTransparency(values: readonly number[]): TransparencySummary {
  if (values.length === 0) return { kind: "none" };
  const distinct = [...new Set(values)].sort((a, b) => a - b);
  return distinct.length === 1 ? { kind: "single", value: distinct[0]! } : { kind: "mixed", values: distinct };
}

/** What the user asked a value for: single bodies and whole components (with everything below them). */
export interface TransparencyTargets {
  bodies?: readonly string[] | undefined;
  components?: readonly string[] | undefined;
}

export type ResolvedTargets = { ok: true; bodyIds: string[] } | { ok: false; unknown: string; kind: "body" | "component" };

/** The bodies the targets stand for, each once, in the order the document lists them. A name the document does not know is reported. */
export function resolveTransparencyTargets(doc: Pick<HalfCubeDocument, "components">, targets: TransparencyTargets): ResolvedTargets {
  const wanted = new Set<string>();
  const known = new Set(allBodies(doc).map((b) => b.id));
  for (const id of targets.bodies ?? []) {
    if (!known.has(id)) return { ok: false, unknown: id, kind: "body" };
    wanted.add(id);
  }
  for (const id of targets.components ?? []) {
    if (!hasComponent(doc, id)) return { ok: false, unknown: id, kind: "component" };
    for (const b of bodiesInSubtree(doc, id)) wanted.add(b.id);
  }
  return { ok: true, bodyIds: allBodies(doc).filter((b) => wanted.has(b.id)).map((b) => b.id) };
}

/** What is wrong with the field of one body (empty = valid). */
export function bodyTransparencyProblems(body: Body, path: string): string[] {
  const value = body.transparency;
  if (value === undefined) return [];
  if (value === 0) return [`${path}.transparency is 0; leave the field out for an opaque body.`];
  if (!isTransparencyValue(value)) return [`${path}.transparency is ${String(value)}; it must be a whole multiple of ${TRANSPARENCY_STEP} from ${TRANSPARENCY_STEP} to ${TRANSPARENCY_MAX}.`];
  return [];
}

/** The problems of every body of the components (paths like document.components[0].bodies[1]). */
export function componentsTransparencyProblems(components: readonly Component[], path = "document.components"): string[] {
  return components.flatMap((c, ci) => c.bodies.flatMap((b, bi) => bodyTransparencyProblems(b, `${path}[${ci}].bodies[${bi}]`)));
}

/**
 * True when both component lists give the engine the same input: they differ at most in the names of the components and the display-only fields of the bodies
 * (`transparency` and `visible`, the eye; the engine reads neither). The lists are the ones the engine is sent (components.ts, withoutComponents).
 */
export function sameModelComponents(a: readonly Component[], b: readonly Component[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((c, i) => {
    const d = b[i]!;
    return (
      c.id === d.id &&
      c.bodies.length === d.bodies.length &&
      c.bodies.every((x, j) => {
        const y = d.bodies[j]!;
        return x.id === y.id && x.name === y.name && x.createdBy === y.createdBy;
      })
    );
  });
}

/**
 * The document with the given bodies at `percent`, in the one stored form (the field is dropped at 0). Components and bodies that do not
 * change keep their identity; when nothing changes the same document comes back.
 */
export function withBodyTransparency(doc: HalfCubeDocument, bodyIds: readonly string[], percent: number): HalfCubeDocument {
  const ids = new Set(bodyIds);
  let changed = false;
  const components = doc.components.map((component) => {
    let touched = false;
    const bodies = component.bodies.map((body) => {
      if (!ids.has(body.id) || transparencyOf(body) === percent) return body;
      touched = true;
      const next: Body = { ...body };
      delete next.transparency;
      if (percent > 0) next.transparency = percent;
      return next;
    });
    if (!touched) return component;
    changed = true;
    return { ...component, bodies };
  });
  return changed ? { ...doc, components } : doc;
}

export type SetTransparencyResult =
  | { ok: true; changed: boolean; bodies: string[]; value: number }
  | { ok: false; reason: "invalid_value"; value: number }
  | { ok: false; reason: "unknown_target"; kind: "body" | "component"; id: string };

/**
 * Sets the value of the bodies the targets stand for as one undo step. Setting what is set already changes nothing (no undo step, the
 * document is not marked as changed). Several bodies and components are still one step.
 */
export function setBodyTransparency(store: DocumentStore, targets: TransparencyTargets, percent: number): SetTransparencyResult {
  if (!isTransparencyValue(percent)) return { ok: false, reason: "invalid_value", value: percent };
  const resolved = resolveTransparencyTargets(store.getSnapshot(), targets);
  if (!resolved.ok) return { ok: false, reason: "unknown_target", kind: resolved.kind, id: resolved.unknown };
  const before = store.getSnapshot();
  const next = withBodyTransparency(before, resolved.bodyIds, percent);
  if (next === before) return { ok: true, changed: false, bodies: resolved.bodyIds, value: percent };
  store.commit(next);
  return { ok: true, changed: true, bodies: resolved.bodyIds, value: percent };
}
