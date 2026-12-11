// What trim, extend and break (screens/sketch/modify/{trim,extend,break}.ts) have in common: a tool that does nothing until the click. While the
// pointer moves it shows what a click would do (the piece that goes, the stretch that is added, the piece that becomes a curve of its own) and,
// when a click would be refused, says why in the hint line. The click makes ONE modification (SketchEditor.modify) and the tool stays active, so
// the next piece can be cut at once; Esc and the right mouse button have nothing to take back and never leave the tool themselves.
//
// Where the curves cut each other the engine says (sketch.curveOps, op cuts), once per state of the sketch (CurveCutsCache): moving
// the pointer asks the engine nothing, the piece under it is worked out here from the answer (model/curve-cuts.ts). Nothing is cut by itself while
// something is drawn: only the click asks for it (patent rule of trim, extend and break). The pointer picks the curve through its own pick
// (the layer's hit), and near a point through the nearest curve within a fixed number of pixels, so the end piece of a curve can be reached next
// to a corner; no pick target is computed anywhere but here and nothing is drawn offscreen for picking.
import type { CurveCuts } from "../../engine/generated/protocol.ts";
import { CurveCutsCache, curveUnderPointer, cutsOf } from "../../model/curve-cuts.ts";
import { curveGeometry, curvePiece, nearestParameter, parameterRange, pointAt, type CurveGeom } from "../../model/curve-pieces.ts";
import { modifyRefusal, type CurvePieceSpec } from "../../model/curve-rewrite.ts";
import type { CurveOpsOutcome, EditOutcome, ModifyId, SketchView } from "../../model/index.ts";
import { Invalid, invalidParts, type InvalidCode } from "../../model/sketch-shape.ts";
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import type { P } from "./geometry.ts";
import { BaseTool, curveOpsThrough, modifyThrough, notifyOutcome, type EditAction, type Pointer, type PromptId } from "./tool.ts";

declare module "./tool.ts" {
  interface DrawPromptIds {
    cutRefusedProjected: true;
    cutRefusedText: true;
    cutRefusedCopy: true;
    cutRefusedConic: true;
    cutRefusedLimit: true;
    cutRefusedFailed: true;
  }
}

/** How far (px) a curve may be from the pointer to be the one a click works on when the layer's pick found a point instead. Fixed in pixels, never derived from the zoom. */
export const CUT_PICK_PX = 8;

/** The kinds of the layer's hit that are a curve a cut tool can work on. */
const CURVE_HITS: ReadonlySet<string> = new Set(["line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic"]);

/** The curve under the pointer and where on it (the parameter of the nearest point, as CurveCut.t). */
export interface CutTarget {
  curve: string;
  t: number;
  geometry: CurveGeom;
}

/** What a click on the target would do: the pieces to hand to the modification, and what the pointer shows meanwhile. */
export interface CutPlan {
  pieces: readonly CurvePieceSpec[];
  keep?: number;
  preview: SketchPreview;
}

interface Hovered {
  target: CutTarget | null;
  /** Why a click would be refused, from the view alone (a text, projected geometry, a copy of a pattern, a conic with a formula). */
  refusal: Invalid | null;
  /** The plan, or null when a click would have nothing to cut (the tool's own "nothing" refusal). */
  plan: CutPlan | null;
  /** The cuts of this state have not arrived yet: nothing is shown. */
  pending: boolean;
}

const REFUSED_PROMPT: Partial<Record<InvalidCode, PromptId>> = {
  modifyProjected: "cutRefusedProjected",
  modifyText: "cutRefusedText",
  modifyPatternCopy: "cutRefusedCopy",
  conicRhoFormula: "cutRefusedConic",
  curveCutsLimit: "cutRefusedLimit",
  curveOpsFailed: "cutRefusedFailed",
};

type CutsFailure = Exclude<CurveOpsOutcome<CurveCuts[]>, { ok: true }>;

/**
 * Why the engine did not give the cuts when it answered with a reason of the sketch (not when it did not answer): too many places where the curves
 * meet (curveCutsLimit, with its numbers), any other limit it refused at, or a problem of the sketch (curveOpsFailed; the engine's own text stays in the
 * English message). Null for a failure of the engine itself.
 */
export function cutsFailureRefusal(out: CutsFailure): Invalid | null {
  if (out.reason === "engine") return null;
  if (out.reason === "problem") return new Invalid(`The places where the curves cut each other could not be worked out: ${out.problem.message}`, "curveOpsFailed");
  if (out.limit.what === "curveCuts") {
    return new Invalid(`The sketch has too many places where curves cut each other: at least ${out.limit.actual}, at most ${out.limit.allowed} are allowed.`, "curveCutsLimit", {
      found: out.limit.actual,
      allowed: out.limit.allowed,
    });
  }
  return new Invalid(`The engine refused to work out where the curves cut each other: ${out.error.message}`, "curveOpsFailed");
}

/** The refusal of the outcome of a failed curveOps, worded for the modification's dialog (a reason of the sketch, or the engine that did not answer). */
function cutsRefusal(out: CutsFailure): EditOutcome {
  const reason = cutsFailureRefusal(out);
  return reason ? refused(reason) : { ok: false, reason: "engine", error: (out as Extract<CutsFailure, { reason: "engine" }>).error };
}

const refused = (e: Invalid): EditOutcome => ({ ok: false, reason: "invalid", message: e.message, ...invalidParts(e) });

/** A tool that cuts one curve at the click: trim, extend and break differ in the piece they work out and in the words they use. */
export abstract class CutTool extends BaseTool {
  /** The modification this tool makes (the id of the tool and of the module). */
  protected abstract readonly modification: Extract<ModifyId, "trim" | "extend" | "break">;
  /** The hint while the pointer is on nothing, and while a click would have nothing to cut. */
  protected abstract readonly pickPrompt: PromptId;
  protected abstract readonly nothingPrompt: PromptId;
  /** The code of the refusal when nothing is there to cut. */
  protected abstract readonly nothingCode: "trimNoCut" | "extendNoHit" | "breakNoCut";
  /** What a click on the target does, or null when there is nothing to cut there. */
  protected abstract plan(view: SketchView, entry: CurveCuts | null, target: CutTarget, at: P): CutPlan | null;

  readonly picksPlaces = true;
  private readonly cache = new CurveCutsCache();
  private cursor: Pointer | null = null;
  private hovered: Hovered | null = null;
  private failed: CurveOpsOutcome<CurveCuts[]> | null = null;
  private working = false;
  /** The sketch state the cuts were last asked for (the committed view, which changes with every edit, undo and redo). */
  private asked: SketchView | null = null;
  /**
   * The sketch state `hovered` was worked out for. An undo, a redo or any other edit gives the sketch a new state while the pointer rests, and nothing
   * calls hover then: without this the piece of the OLD state stayed on the screen (and its prompt with it) until the pointer moved.
   */
  private shownFor: SketchView | null = null;
  /**
   * The sketch state at the last reset (undo and redo reset the tool while the pointer rests, and the sketch's new state arrives a moment later
   * from the engine). Null when nothing is waiting for a new state.
   */
  private resetAt: SketchView | null = null;

  inProgress(): boolean {
    return false;
  }

  /**
   * Works `hovered` out again for the sketch as it is now when the sketch changed under a resting pointer (the cuts of the new state are asked for):
   * after a hover, and after a reset too, so that the hint of the new state (e.g. "nothing to cut here") is there without a pointer move.
   */
  private sync(): void {
    if (!this.cursor) return;
    const view = this.ctx.view();
    if (this.shownFor !== null ? this.shownFor !== view : this.resetAt !== null && this.resetAt !== view) this.update(this.cursor);
  }

  prompt(): PromptId {
    this.sync();
    const h = this.hovered;
    if (!h) return this.pickPrompt;
    if (h.refusal) return (h.refusal.code !== undefined ? REFUSED_PROMPT[h.refusal.code] : undefined) ?? this.pickPrompt;
    if (h.pending || !h.target) return this.pickPrompt;
    return h.plan ? this.pickPrompt : this.nothingPrompt;
  }

  override preview(): SketchPreview | null {
    this.sync();
    return this.hovered?.plan?.preview ?? null;
  }

  /**
   * Takes the shown piece away. The last pointer position stays: it is still over the same place, and the next state of the sketch (the undo or redo
   * that caused this reset) is looked at with it, see sync.
   */
  reset(): void {
    this.hovered = null;
    this.shownFor = null;
    this.resetAt = this.ctx.view();
  }

  // ------------------------------------------------------------------------------------------------ the engine's cuts

  /** Asks for the cuts of the sketch as it is now (once per state; a state already asked about is not asked again). */
  private load(view: SketchView): Promise<CurveOpsOutcome<CurveCuts[]>> {
    this.asked = view;
    this.failed = null;
    const answer = this.cache.get(view, () => curveOpsThrough(this.ctx, { op: "cuts" }));
    void answer.then((out) => {
      this.failed = out.ok ? null : out;
      // The answer has arrived for the state the pointer is still over: the piece shows at the next change of the tool.
      if (this.asked === view && this.cursor && this.ctx.view() === view) {
        this.update(this.cursor);
        // The pointer may be at rest: without this the piece would show only after the next move.
        this.ctx.refresh?.();
      }
    });
    return answer;
  }

  // ------------------------------------------------------------------------------------------------ what is under the pointer

  private targetOf(view: SketchView, pointer: Pointer): CutTarget | "text" | null {
    const hit = pointer.hit;
    if (hit?.kind === "text") return "text";
    let id: string | null = null;
    if (hit && CURVE_HITS.has(hit.kind) && "id" in hit) id = hit.id;
    else if (hit?.kind === "point") {
      // A point is picked before any curve; the curve that ends there is what the user reaches for next to a corner.
      const near = curveUnderPointer(view, pointer.at, CUT_PICK_PX / Math.max(this.ctx.pxPerMm(), 1e-9), { projected: true });
      id = near?.curve ?? null;
    }
    if (id === null) return null;
    const geometry = curveGeometry(view, id);
    return geometry ? { curve: id, t: nearestParameter(geometry, pointer.at).t, geometry } : null;
  }

  /** The refusal a click on this curve would meet before anything is worked out (see modifyRefusal; it reads the texts, patterns and conics, which the view has too). */
  private refusalOf(view: SketchView, id: string): Invalid | null {
    return modifyRefusal(view, id);
  }

  private update(pointer: Pointer): void {
    this.shownFor = this.ctx.view();
    this.resetAt = null;
    this.work(pointer, this.shownFor);
  }

  private work(pointer: Pointer, view: SketchView): void {
    if (view.preview) {
      this.hovered = null;
      return;
    }
    const target = this.targetOf(view, pointer);
    if (target === null) {
      this.hovered = null;
      return;
    }
    if (target === "text") {
      this.hovered = { target: null, refusal: new Invalid("A text is never trimmed, extended or broken.", "modifyText"), plan: null, pending: false };
      return;
    }
    const refusal = this.refusalOf(view, target.curve);
    if (refusal) {
      this.hovered = { target, refusal, plan: null, pending: false };
      return;
    }
    const cuts = this.cache.current(view);
    if (!cuts) {
      if (this.asked !== view) void this.load(view);
      // The engine answered for this state with a reason that stays until the sketch changes (too many places, a problem of the sketch): the hint says so
      // while the pointer is over a curve, instead of leaving the tool silent until the click.
      const why = this.asked === view && this.failed && !this.failed.ok ? cutsFailureRefusal(this.failed) : null;
      if (why) {
        this.hovered = { target, refusal: why, plan: null, pending: false };
        return;
      }
      this.hovered = { target, refusal: null, plan: null, pending: true };
      return;
    }
    this.hovered = { target, refusal: null, plan: this.plan(view, cutsOf(cuts, target.curve), target, pointer.at), pending: false };
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
    this.update(pointer);
  }

  // ------------------------------------------------------------------------------------------------ the click

  override async down(pointer: Pointer): Promise<void> {
    if (this.working || this.ctx.editor.grouping) return;
    this.cursor = pointer;
    const view = this.ctx.view();
    const target = this.targetOf(view, pointer);
    if (target === null) return;
    const action: EditAction = { kind: this.modification };
    this.working = true;
    try {
      if (target === "text") {
        await this.ctx.run(action, () => Promise.resolve(refused(new Invalid("A text is never trimmed, extended or broken.", "modifyText"))));
        return;
      }
      const refusal = this.refusalOf(view, target.curve);
      if (refusal) {
        await this.ctx.run(action, () => Promise.resolve(refused(refusal)));
        return;
      }
      const out = await this.load(view);
      if (!out.ok) {
        await this.ctx.run(action, () => Promise.resolve(cutsRefusal(out)));
        return;
      }
      const plan = this.plan(view, cutsOf(out.value, target.curve), target, pointer.at);
      if (!plan) {
        await this.ctx.run(action, () => Promise.resolve(refused(new Invalid(`There is nothing to cut at "${target.curve}" here.`, this.nothingCode))));
        return;
      }
      const input = { curve: target.curve, pieces: plan.pieces, ...(plan.keep !== undefined ? { keep: plan.keep } : {}), ...(view.projected ? { projected: view.projected } : {}) };
      const outcome = await this.ctx.run(action, () => modifyThrough(this.ctx, this.modification, input));
      if (outcome.ok) {
        this.hovered = null;
        // The sketch has a new state: its cuts are asked for now, so the next piece shows as soon as the pointer is over it.
        void this.load(this.ctx.view());
        // The tool stays, so there is no done() to clear anything: what the rules took away (extent with the curve it measured) is told at once.
        notifyOutcome(this.ctx, outcome);
      }
    } finally {
      this.working = false;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// What a piece looks like on the pointer

/** How many points a spline or a conic piece is sampled with for the pointer's preview. */
const SAMPLES = 64;

/** The part of a curve from parameter a to b as a preview: the exact piece of the curve (curvePiece), as a line, an arc, an elliptical arc or a polyline. */
export function previewOfPiece(g: CurveGeom, a: number, b: number): SketchPreview {
  const piece = curvePiece(g, a, b);
  switch (piece.kind) {
    case "line":
      return { lines: [{ a: [piece.p1[0], piece.p1[1]], b: [piece.p2[0], piece.p2[1]] }] };
    case "arc":
      return { arcs: [{ c: [piece.center[0], piece.center[1]], r: piece.radius, start: piece.startAngle, end: piece.startAngle + piece.sweep }] };
    case "ellipseArc":
      return {
        ellipseArcs: [
          {
            c: [piece.center[0], piece.center[1]],
            a: Math.hypot(piece.major[0], piece.major[1]),
            b: Math.hypot(piece.minor[0], piece.minor[1]),
            angle: Math.atan2(piece.major[1], piece.major[0]),
            start: piece.t0,
            end: piece.t1,
          },
        ],
      };
    case "spline":
    case "conic": {
      const range = parameterRange(piece);
      const points = Array.from({ length: SAMPLES + 1 }, (_, i) => {
        const q = pointAt(piece, range.lo + ((range.hi - range.lo) * i) / SAMPLES);
        return [q[0], q[1]] as [number, number];
      });
      return { polylines: [{ points }] };
    }
  }
}

/** The preview of a piece with small marks at its two ends (the cuts where it begins and ends). */
export function previewWithEnds(g: CurveGeom, a: number, b: number): SketchPreview {
  const p = pointAt(g, a);
  const q = pointAt(g, b);
  return { ...previewOfPiece(g, a, b), points: [[p[0], p[1]], [q[0], q[1]]] };
}
