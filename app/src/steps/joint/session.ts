// What the tool "Verbinden" holds while it runs: the kind, the two points, the other position and "Wie gebaut", the menu "Mehr", and the one preview of where the
// part goes. The order is the one the window shows: the kind first, then the point on the part that moves, then the point it goes to. After the second point the
// part jumps there (one preview, never a list of positions); Tab or the flip button changes to the other position. Nothing here writes into the document: the
// window runs the command "joint.create" with the request this session gives. Pure, tested in Node.
import type { Joint } from "../../document/types.ts";
import type { NewJoint } from "../../model/joint-edit.ts";
import { pairOf, type JointPick, type JointPickRefusal, type JointPoint, type PairRefusal } from "./pick.ts";

export type JointKind = Joint["kind"];

/** The kinds the bar shows with their names; the others are under "Mehr". */
export const MAIN_KINDS = ["rigid", "revolute", "slider"] as const satisfies readonly JointKind[];
export const MORE_KINDS = ["cylindrical", "pinSlot", "planar", "ball"] as const satisfies readonly JointKind[];

/** Why the last click was not taken, said in the window until the next click. */
export type JointNote = JointPickRefusal | PairRefusal;

/** The preview of the position: worked out, being worked out, or refused (with the words of the refusal). */
export type JointPreview = { state: "none" } | { state: "computing" } | { state: "ready" } | { state: "failed"; text: string };

export interface JointToolState {
  readonly active: boolean;
  readonly kind: JointKind;
  /** The point on the part that moves (the first click). */
  readonly moving: JointPoint | null;
  /** The point it goes to (the second click). */
  readonly target: JointPoint | null;
  readonly flip: boolean;
  readonly asBuilt: boolean;
  readonly more: boolean;
  readonly note: JointNote | null;
  readonly preview: JointPreview;
  /** "Verbinden" was pressed and the command runs. */
  readonly busy: boolean;
}

const IDLE: JointToolState = {
  active: false,
  kind: "rigid",
  moving: null,
  target: null,
  flip: false,
  asBuilt: false,
  more: false,
  note: null,
  preview: { state: "none" },
  busy: false,
};

/** 1: the point on the moving part is asked; 2: the point it goes to; 3: both are there. */
export const stepOf = (s: Pick<JointToolState, "moving" | "target">): 1 | 2 | 3 => (s.moving === null ? 1 : s.target === null ? 2 : 3);

/** The connection the two points ask for, in the component `component`; null before both points are there or when they cannot be joined. */
export function requestOf(s: JointToolState, component: string, name: (moving: string, staying: string) => string): NewJoint | null {
  if (!s.moving || !s.target) return null;
  const pair = pairOf(s.moving, s.target);
  if (!pair.ok) return null;
  // b is the point on the part meant to move, a the point it goes to; when the first part is held the other one moves (moves: "a").
  const mover = pair.moves === "b" ? s.moving : s.target;
  const staying = pair.moves === "b" ? s.target : s.moving;
  return {
    in: component,
    name: name(mover.partName, staying.partName),
    kind: s.kind,
    a: s.target.side,
    b: s.moving.side,
    moves: pair.moves,
    ...(s.flip ? { flip: true } : {}),
    ...(s.asBuilt ? { asBuilt: true } : {}),
  };
}

export class JointToolSession {
  private state: JointToolState = IDLE;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): JointToolState => this.state;

  private set(patch: Partial<JointToolState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  begin(): void {
    this.set({ ...IDLE, active: true });
  }

  end(): void {
    if (this.state !== IDLE) {
      this.state = IDLE;
      for (const l of this.listeners) l();
    }
  }

  setKind(kind: JointKind): void {
    if (!this.state.active || this.state.busy) return;
    this.set({ kind, more: false, ...(stepOf(this.state) === 3 && kind !== this.state.kind ? { preview: { state: "computing" } } : {}) });
  }

  toggleMore(open = !this.state.more): void {
    if (this.state.active && this.state.more !== open) this.set({ more: open });
  }

  /** A click in the view: the first point, then the second; a click after both replaces the second. */
  click(pick: JointPick | null): void {
    const s = this.state;
    if (!s.active || s.busy || pick === null) return;
    if (!pick.ok) {
      this.set({ note: pick.refusal });
      return;
    }
    if (s.moving === null) {
      this.set({ moving: pick.point, note: null });
      return;
    }
    const pair = pairOf(s.moving, pick.point);
    if (!pair.ok) {
      this.set({ note: pair.refusal });
      return;
    }
    this.set({ target: pick.point, note: null, preview: { state: "computing" } });
  }

  /** The other position (Tab): the part turned over on the same axis. Only with both points. */
  flip(): void {
    if (stepOf(this.state) !== 3 || this.state.busy) return;
    this.set({ flip: !this.state.flip, preview: { state: "computing" } });
  }

  toggleAsBuilt(): void {
    if (stepOf(this.state) !== 3 || this.state.busy) return;
    this.set({ asBuilt: !this.state.asBuilt, preview: { state: "computing" } });
  }

  /** The answer of a preview worked out for the state `asked`; an answer for an older state is dropped. */
  previewDone(asked: JointToolState, preview: JointPreview): boolean {
    if (!this.state.active || !samePreview(asked, this.state)) return false;
    this.set({ preview });
    return true;
  }

  setBusy(busy: boolean): void {
    if (this.state.active) this.set({ busy });
  }
}

/** Whether two states ask for the same preview (the same points, kind, position and "Wie gebaut"). */
export const samePreview = (a: JointToolState, b: JointToolState): boolean =>
  a.moving === b.moving && a.target === b.target && a.kind === b.kind && a.flip === b.flip && a.asBuilt === b.asBuilt;
