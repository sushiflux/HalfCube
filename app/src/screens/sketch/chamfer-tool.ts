// What the three chamfer tools (modify/chamferEqual.ts, chamferDistAngle.ts, chamferTwoDist.ts) share: they choose corners like every corner tool
// (corner-tool.ts) and differ in the values: equal legs (one length), a leg and an angle, two legs. The fields stand on the legs of the chamfer's
// triangle (a length beside its leg, the angle at the end of the first leg); a value that does not fit is said at its own field.
import { mm } from "../../document/index.ts";
import type { Quantity } from "../../document/types.ts";
import type { EditOutcome, SketchView } from "../../model/index.ts";
import { geometryReader, planChamfers, type ChamferField, type ChamferSpec } from "../../model/fillet-math.ts";
import type { ChamferMode } from "../../model/sketch-modify/chamfer.ts";
import { lengthAlong, tup } from "./arc-tool-parts.ts";
import { CornerTool, removingPreview, type CornerOutcome, type PickedCorner } from "./corner-tool.ts";
import { modifyThrough, type LiveField } from "./tool.ts";
import { TypedFields, type FieldDef } from "./typed-fields.ts";

/** The length a new chamfer starts with (10 mm everywhere) and the angle (45 degrees: equal legs in a right-angled corner). */
export const DEFAULT_CHAMFER_MM = 10;
export const DEFAULT_CHAMFER_DEG = 45;

export type ChamferFieldId = "chamferDistance" | "chamferDistance2" | "chamferAngle";

const DEFS: Record<ChamferFieldId, FieldDef<ChamferFieldId>> = {
  chamferDistance: { id: "chamferDistance", kind: "length", sign: "positive" },
  chamferDistance2: { id: "chamferDistance2", kind: "length", sign: "positive" },
  chamferAngle: { id: "chamferAngle", kind: "angle", sign: "positive" },
};

type P = readonly [number, number];
const unit = (a: P): P => {
  const l = Math.hypot(a[0], a[1]);
  return l > 0 ? [a[0] / l, a[1] / l] : [0, 1];
};

/** A length measured from `from` to `to`, its dimension line beside the leg on the side away from `away`. */
function beside(from: P, to: P, away: P): LiveField["dim"] {
  const d = unit([to[0] - from[0], to[1] - from[1]]);
  let n: P = [-d[1], d[0]];
  if (n[0] * (away[0] - from[0]) + n[1] * (away[1] - from[1]) > 0) n = [-n[0], -n[1]];
  return { shape: "linear", a: tup(from), b: tup(to), n: [n[0], n[1]], offsetPx: 28 };
}

export abstract class ChamferTool extends CornerTool {
  protected abstract readonly mode: ChamferMode;
  override readonly typed: TypedFields<ChamferFieldId>;

  constructor(ctx: ConstructorParameters<typeof CornerTool>[0], fields: readonly ChamferFieldId[]) {
    super(ctx);
    this.typed = new TypedFields<ChamferFieldId>(fields.map((f) => DEFS[f]), () => ctx.settings?.(), () => ctx.scope?.());
  }

  protected get fieldIds(): readonly string[] {
    return this.typed.defs.map((d) => d.id);
  }

  private distance(): Quantity {
    return this.typed.value("chamferDistance") ?? mm(DEFAULT_CHAMFER_MM);
  }
  private distance2(): Quantity {
    return this.typed.value("chamferDistance2") ?? mm(DEFAULT_CHAMFER_MM);
  }
  private angle(): Quantity {
    return this.typed.value("chamferAngle") ?? { value: DEFAULT_CHAMFER_DEG, unit: "deg" };
  }

  protected textWrong(): boolean {
    return this.typed.hasError();
  }

  protected valueKey(): string {
    return `${this.mode}|${this.distance().value}|${this.distance2().value}|${this.angle().value}`;
  }

  private spec(): ChamferSpec {
    if (this.mode === "equal") return { mode: "equal", distance: this.distance().value };
    if (this.mode === "twoDist") return { mode: "twoDist", distance: this.distance().value, distance2: this.distance2().value };
    return { mode: "distAngle", distance: this.distance().value, angleDeg: this.angle().value };
  }

  /** The id of the field a refusal about this value belongs to (a value the tool has no field for goes to the first one). */
  private fieldOf(field: ChamferField | null): string {
    if (field === "second" && this.mode === "twoDist") return "chamferDistance2";
    if (field === "angle" && this.mode === "distAngle") return "chamferAngle";
    return "chamferDistance";
  }

  protected evaluate(view: SketchView, corners: readonly PickedCorner[]): CornerOutcome[] {
    const spec = this.spec();
    const results = planChamfers(
      geometryReader(view),
      corners.map((c) => ({ a: c.a, b: c.b, pickA: c.pickA, pickB: c.pickB })),
      spec,
    );
    return results.map((r, i): CornerOutcome => {
      const c = corners[i]!;
      if (!r.ok) {
        // Nothing to draw: the fields stand where the corner is (between the two places pointed at), so the message has a place.
        const at: P = [(c.pickA[0] + c.pickB[0]) / 2, (c.pickA[1] + c.pickB[1]) / 2];
        const fields = this.typed.defs.map((d, k): LiveField => {
          const value = d.id === "chamferDistance" ? this.distance().value : d.id === "chamferDistance2" ? this.distance2().value : this.angle().value;
          return { id: d.id, value, dim: lengthAlong([at[0], at[1] + 3 * k], [at[0] + 1, at[1] + 3 * k]), at: [at[0], at[1] + 3 * k], away: [0, 1] };
        });
        return { fields, error: { invalid: r.error, field: this.fieldOf(r.field) } };
      }
      const plan = r.plan;
      const X = plan.corner;
      const A = plan.a.at;
      const B = plan.b.at;
      const fields: LiveField[] = [{ id: "chamferDistance", value: plan.legA, dim: beside(X, A, B), at: [(X[0] + A[0]) / 2, (X[1] + A[1]) / 2], away: [0, 1], either: true }];
      if (this.mode === "twoDist") {
        fields.push({ id: "chamferDistance2", value: plan.legB, dim: beside(X, B, A), at: [(X[0] + B[0]) / 2, (X[1] + B[1]) / 2], away: [0, 1], either: true });
      }
      if (this.mode === "distAngle") {
        const u = unit([X[0] - A[0], X[1] - A[1]]);
        const v = unit([B[0] - A[0], B[1] - A[1]]);
        const sweep = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
        const bis = unit([u[0] + v[0], u[1] + v[1]]);
        const reach = plan.legA * 0.3;
        fields.push({
          id: "chamferAngle",
          value: this.angle().value,
          dim: { shape: "angle", vertex: tup(A), start: Math.atan2(u[1], u[0]), sweep, radiusPx: 40, reach: [plan.legA, plan.legA] },
          at: [A[0] + bis[0] * reach, A[1] + bis[1] * reach],
          away: bis,
        });
      }
      return { fields, preview: { lines: [{ a: tup(A), b: tup(B) }], points: [tup(A), tup(B)], ...removingPreview(view, [{ id: c.a, cut: plan.a }, { id: c.b, cut: plan.b }]) } };
    });
  }

  protected modify(corners: readonly PickedCorner[]): Promise<EditOutcome> {
    const view = this.ctx.view();
    return modifyThrough(this.ctx, "chamfer", {
      corners: corners.map((c) => ({ a: c.a, b: c.b, pickA: { x: c.pickA[0], y: c.pickA[1] }, pickB: { x: c.pickB[0], y: c.pickB[1] } })),
      mode: this.mode,
      distance: this.distance(),
      ...(this.mode === "twoDist" ? { distance2: this.distance2() } : {}),
      ...(this.mode === "distAngle" ? { angle: this.angle() } : {}),
      ...(view.projected ? { projected: view.projected } : {}),
    });
  }
}
