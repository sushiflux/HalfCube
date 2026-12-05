// The move tool: choose what to move (select it first, or click it after starting the tool and click empty space), click the base point, then the
// selection follows the pointer: the length and the direction of the shift stand on the line from the base point to the pointer, and a turn about the
// base point can be typed besides. Typed: the length (starts at 10 mm while the pointer rests on the base point), the direction (starts at 0 deg)
// and the turn (starts at 0 deg). A click or Enter makes the move; with the switch "copy" on (MoveTool.copy, the checkbox under the sketch palette) it makes a copy
// instead and the selection stays where it is. Constraints and dimensions to the rest of the sketch stay; what holds the selection back is listed
// in the dialog of the refused move (screens/sketch/transform-tool.ts).
import { motionOfMove, type MoveInput } from "../../../model/sketch-modify/move.ts";
import type { Motion } from "../../../model/sketch-transform.ts";
import { liveLine } from "../field-layout.ts";
import { angleDeg, length, mid, sub, type P } from "../geometry.ts";
import { TransformTool } from "../transform-tool.ts";
import type { DrawToolModule, EditAction, LiveField, PromptId, ToolOption } from "../tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    move: true;
  }
  interface DrawPromptIds {
    moveChoose: true;
    moveBase: true;
    moveValues: true;
  }
}

type Field = "moveLength" | "moveDirection" | "moveTurn";

/** The length of the shift while the pointer rests on the base point and nothing is typed, mm (every length starts at 10 mm). */
export const START_SHIFT_MM = 10;
const EPSILON_MM = 1e-6;

export class MoveTool extends TransformTool {
  readonly id = "move" as const;
  protected readonly action: EditAction = { kind: "move" };
  override readonly typed = new TypedFields<Field>(
    [
      { id: "moveLength", kind: "length", sign: "positive" },
      { id: "moveDirection", kind: "angle", sign: "any" },
      { id: "moveTurn", kind: "angle", sign: "any" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  /** The switch "copy": the next change makes a copy of the selection and leaves it where it is. */
  private copyOn = false;

  get copy(): boolean {
    return this.copyOn;
  }

  setCopy(on: boolean): void {
    this.copyOn = on;
  }

  /** The switch "copy" is a checkbox under the sketch palette while the tool is active. */
  override options(): readonly ToolOption[] {
    return [{ id: "copy", checked: this.copyOn, set: (on) => this.setCopy(on) }];
  }

  prompt(): PromptId {
    if (!this.chosen) return "moveChoose";
    return this.base ? "moveValues" : "moveBase";
  }

  /** The shift, the direction and the turn as they stand: typed values win, else the pointer, else the start values. */
  private values(): { length: number; direction: number; turn: number } | null {
    // A field with wrong text counts as untouched here (the fields stay on the screen where they were); only a field that reads makes the change.
    const base = this.base?.at;
    if (!base) return null;
    const pointer = this.pointerAt();
    const v = pointer ? sub(pointer, base) : ([0, 0] as P);
    const moved = length(v) > EPSILON_MM;
    const length_ = this.typed.value("moveLength")?.value ?? (moved ? length(v) : START_SHIFT_MM);
    const direction = this.typed.value("moveDirection")?.value ?? (moved ? angleDeg(v) : 0);
    return { length: length_, direction, turn: this.typed.value("moveTurn")?.value ?? 0 };
  }

  protected motion(): Motion | null {
    const base = this.base?.at;
    const v = this.values();
    if (!base || !v) return null;
    const rad = (v.direction * Math.PI) / 180;
    return motionOfMove({ dx: v.length * Math.cos(rad), dy: v.length * Math.sin(rad), angle: v.turn, pivot: { x: base[0], y: base[1] } });
  }

  override liveFields(): LiveField[] {
    const base = this.base?.at;
    const v = this.values();
    if (!this.chosen || !base || !v) return [];
    const rad = (v.direction * Math.PI) / 180;
    const dir: P = [Math.cos(rad), Math.sin(rad)];
    const to: P = [base[0] + dir[0] * v.length, base[1] + dir[1] * v.length];
    const dims = liveLine(base, to, this.ctx.pxPerMm());
    const reach = Math.max(v.length, 1);
    const sweep = (v.turn * Math.PI) / 180;
    return [
      { id: "moveLength", value: v.length, dim: dims.length, at: mid(base, to), away: [-dir[1], dir[0]], either: true },
      { id: "moveDirection", value: v.direction, dim: dims.angle, at: base, away: [-dir[0], -dir[1]] },
      // The turn is an arc about the base point, drawn from the ray opposite to the shift so that its number stands on the other side of the base point
      // (a turn of 0 and a direction of 0 would otherwise put both numbers on the same spot and one would cover the other).
      {
        id: "moveTurn",
        value: v.turn,
        dim: { shape: "angle", vertex: [base[0], base[1]], start: rad + Math.PI, sweep, radiusPx: 45, reach: [reach, reach] },
        at: [base[0] + dir[0] * reach * 0.3, base[1] + dir[1] * reach * 0.3],
        away: [dir[1], -dir[0]],
      },
    ];
  }

  protected request(): { id: "move" | "copy"; input: MoveInput } | null {
    const base = this.base?.at;
    const v = this.values();
    if (!base || !v) return null;
    const rad = (v.direction * Math.PI) / 180;
    const view = this.ctx.view();
    const input: MoveInput & { projected?: NonNullable<typeof view.projected> } = {
      ids: [...this.sources],
      dx: v.length * Math.cos(rad),
      dy: v.length * Math.sin(rad),
      angle: v.turn,
      pivot: { x: base[0], y: base[1] },
      ...(this.copyOn && view.projected ? { projected: view.projected } : {}),
    };
    return { id: this.copyOn ? "copy" : "move", input };
  }
}

const move: DrawToolModule<"move"> = {
  id: "move",
  glyph: "toolSketchMove",
  draws: false,
  order: 230,
  repeatable: true,
  toolbar: { group: "modify", family: "transform" },
  create: (ctx) => new MoveTool(ctx),
};

export default move;
