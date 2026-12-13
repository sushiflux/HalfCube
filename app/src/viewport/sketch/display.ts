// What the display checkboxes of the sketch palette ("Profil", "Punkte", "Hilfsgeometrie", "Projizierte Geometrie") leave out of the
// sketch view. They are work switches: only the view changes (what is drawn, picked and snapped to), never the document, and nothing is an
// undo step. Hidden geometry is neither drawn nor can it be hovered, picked or snapped to; constraint symbols and dimensions follow their
// own two checkboxes and are not touched here. Pure functions on the scene and the model's SketchView (no three.js, no DOM).
import type { SketchView } from "../../model/editors.ts";
import type { SceneCurve, SketchScene } from "./scene.ts";
import type { SketchLayerOptions } from "./types.ts";

/** Which kinds of things of the sketch are shown. */
export interface SketchDisplay {
  /** The band or fill of the closed regions; hidden regions cannot be picked either. */
  profile: boolean;
  /** The markers of the points (end points, centres, free points); the poles of splines included. The origin is no sketch point and always stays. */
  points: boolean;
  /** Construction lines and curves and centre lines of the sketch itself, with the points only they own. */
  helpers: boolean;
  /** The projected edges of the face a sketch lies on, with their points. */
  projected: boolean;
}

export const SHOW_ALL: SketchDisplay = { profile: true, points: true, helpers: true, projected: true };

/** The display of the layer options: a missing member means shown (the options of older callers and of the tests carry only the two older ones). */
export function displayOf(options: Pick<SketchLayerOptions, "showProfile" | "showPoints" | "showHelpers" | "showProjected">): SketchDisplay {
  return {
    profile: options.showProfile !== false,
    points: options.showPoints !== false,
    helpers: options.showHelpers !== false,
    projected: options.showProjected !== false,
  };
}

/** True when nothing is left out. */
export const allShown = (d: SketchDisplay): boolean => d.profile && d.points && d.helpers && d.projected;

/** A construction or centre line or curve of the sketch itself (projected geometry is no helper geometry of the sketch). */
export const isHelperCurve = (c: SceneCurve): boolean => c.projected !== true && (c.construction || (c.type === "line" && c.centerline === true));

/** True when the display leaves this curve out. */
export const curveHidden = (c: SceneCurve, d: SketchDisplay): boolean => (c.projected === true ? !d.projected : !d.helpers && isHelperCurve(c));

/** What is left out of the scene: the ids of curves and of points. */
export interface HiddenParts {
  curves: ReadonlySet<string>;
  points: ReadonlySet<string>;
}

interface OwnCurve {
  id: string;
  helper: boolean;
  points: readonly string[];
}

/** The curves of the sketch itself with the points each one is made of (its end points, centre, poles ...). */
function ownCurves(view: SketchView): OwnCurve[] {
  const out: OwnCurve[] = [];
  for (const l of view.lines) out.push({ id: l.id, helper: l.construction || l.role === "centerline", points: [l.p1, l.p2] });
  for (const c of view.circles) out.push({ id: c.id, helper: c.construction, points: [c.center] });
  for (const a of view.arcs ?? []) out.push({ id: a.id, helper: a.construction, points: [a.center, a.start, a.end] });
  for (const e of view.ellipses ?? []) out.push({ id: e.id, helper: e.construction, points: [e.center, e.majorEnd, e.minorEnd] });
  for (const e of view.ellipseArcs ?? []) out.push({ id: e.id, helper: e.construction, points: [e.center, e.majorEnd, e.minorEnd, e.start, e.end] });
  for (const s of view.splines ?? []) out.push({ id: s.id, helper: s.construction, points: s.poles });
  for (const c of view.conics ?? []) out.push({ id: c.id, helper: c.construction, points: [c.start, c.apex, c.end] });
  for (const t of view.texts ?? []) out.push({ id: t.id, helper: t.construction, points: [t.anchor, t.direction] });
  return out;
}

/**
 * What the display leaves out of the scene, or null when it leaves out no curve and no point (then `filterScene` is not needed). A point is left out
 * when "Punkte" is off, when it is a projected point and "Projizierte Geometrie" is off, or when it belongs to helper curves only and
 * "Hilfsgeometrie" is off (a corner a normal line shares with a construction line stays). Points that belong to no curve (free points) are
 * left out by "Punkte" only.
 */
export function hiddenParts(scene: SketchScene, view: SketchView, d: SketchDisplay): HiddenParts | null {
  if (d.points && d.helpers && d.projected) return null;
  const curves = new Set<string>();
  for (const c of scene.curves) if (curveHidden(c, d)) curves.add(c.id);
  const points = new Set<string>();
  if (!d.points) {
    for (const p of scene.points) points.add(p.id);
  } else {
    if (!d.projected) for (const p of scene.points) if (p.projected) points.add(p.id);
    if (!d.helpers) {
      const shownBy = new Set<string>();
      const hiddenBy = new Set<string>();
      for (const c of ownCurves(view)) for (const id of c.points) (c.helper ? hiddenBy : shownBy).add(id);
      for (const id of hiddenBy) if (!shownBy.has(id)) points.add(id);
    }
  }
  return { curves, points };
}

/**
 * The scene without what is left out: its points and curves are the ones drawn, picked and snapped to. `pointById` and `curveById` still know
 * every element (a constraint or a dimension may refer to a hidden one).
 */
export function filterScene(scene: SketchScene, hidden: HiddenParts | null): SketchScene {
  if (!hidden) return scene;
  return {
    ...scene,
    points: scene.points.filter((p) => !hidden.points.has(p.id)),
    curves: scene.curves.filter((c) => !hidden.curves.has(c.id)),
  };
}
