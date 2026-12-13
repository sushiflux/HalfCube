// Stand-ins for the sketch editor and the sketch layer. The editor keeps a tiny sketch of its own (ids from one counter,
// lines appended at the end, like the real one), records every call and can be told to refuse an edit. The layer maps
// 10 px to 1 mm with the v axis pointing up and picks from the editor's sketch with the same priority as the real layer
// (point, origin, line or circle).
import type { UndoGroup } from "../../../app/src/document/store.ts";
import type { Quantity, Vec2 } from "../../../app/src/document/types.ts";
import type { ConstraintKind, DimensionKind } from "../../../app/src/document/types.ts";
import type { ConstraintProposal, CurveOpsOutcome, EditOutcome, LineOptions, ModifyId, ModifyInputs, PointInput, SketchDrag, SketchEditor, SketchView } from "../../../app/src/model/index.ts";
import type { LineType } from "../../../app/src/model/sketch-linetype.ts";
import type { ShapeId, ShapeInputs } from "../../../app/src/model/sketch-shape.ts";
import { measureDimension } from "../../../app/src/screens/sketch/measure.ts";
import { liveDimensionGraphic } from "../../../app/src/viewport/sketch/dimensions.ts";
import type { SketchProjector } from "../../../app/src/viewport/sketch/frame.ts";
import { snapCorner } from "../../../app/src/viewport/sketch/corners.ts";
import { snapFractions } from "../../../app/src/viewport/sketch/fractions.ts";
import { buildScene } from "../../../app/src/viewport/sketch/scene.ts";
import type { CornerSnap, FractionSnap, SketchHit, SketchLayer, SketchLayerOptions, SketchPreview } from "../../../app/src/viewport/sketch/types.ts";

export interface Call {
  name: string;
  args: unknown[];
}

export const PX_PER_MM = 10;

const frame = { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };

export class FakeEditor implements SketchEditor {
  readonly sketchId = "f1";
  calls: Call[] = [];
  /** Returns an outcome to refuse the named edit, or undefined to take it. */
  refuse: (name: string, args: unknown[]) => EditOutcome | undefined = () => undefined;
  private counter = 0;
  private listeners = new Set<() => void>();
  view: SketchView = {
    sketchId: "f1",
    plane: { kind: "originPlane", plane: "xy" },
    frame,
    points: [],
    lines: [],
    circles: [],
    arcs: [],
    ellipses: [],
    ellipseArcs: [],
    splines: [],
    conics: [],
    texts: [],
    patterns: [],
    constraints: [],
    dimensions: [],
    profiles: [],
    dof: 0,
    freedom: [],
    shapes: [],
    forms: [],
    status: "solved",
    preview: false,
  };
  /**
   * Undo steps the accepted edits made, counted the way the store counts them: every accepted edit is one step, except
   * while a group is open, where only the first one is.
   */
  undoSteps = 0;
  private openGroup: { commits: number; open: boolean } | null = null;
  drags: { moves: [number, number][]; ended: boolean; cancelled: boolean; ids: string[] }[] = [];

  private id(letter: string): string {
    this.counter += 1;
    return `${letter}${this.counter}`;
  }

  private emit(): void {
    this.view = { ...this.view };
    for (const l of [...this.listeners]) l();
  }

  /**
   * A modification (trim, fillet, move ...): recorded as the call "modify" with the module id and its input; `refuse` may turn it down, otherwise it is
   * taken and changes nothing in the fake sketch. Tests of the modifying tools replace it with a property of their own.
   */
  modify = <K extends ModifyId>(id: K, input: ModifyInputs[K]): Promise<EditOutcome> => Promise.resolve(this.record("modify", [id, input]) ?? { ok: true });
  /** What the engine answers to sketch.curveOps (nothing cuts, by default); a test sets it before the tool asks. Recorded as the call "curveOps". */
  curveOpsAnswer: CurveOpsOutcome<unknown> = { ok: true, value: [] };
  curveOps = ((op: unknown) => {
    this.calls.push({ name: "curveOps", args: [op] });
    return Promise.resolve(this.curveOpsAnswer);
  }) as SketchEditor["curveOps"];

  getView = (): SketchView => this.view;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private record(name: string, args: unknown[]): EditOutcome | undefined {
    this.calls.push({ name, args });
    const refused = this.refuse(name, args);
    if (!refused) this.step();
    return refused;
  }

  /** An accepted edit: one undo step, or a join into the open group's step. */
  private step(): void {
    const g = this.openGroup;
    if (g?.open) {
      if (g.commits === 0) this.undoSteps += 1;
      g.commits += 1;
    } else this.undoSteps += 1;
  }

  /** True while an undo group is open. */
  get grouping(): boolean {
    return this.openGroup?.open === true;
  }

  beginGroup(): UndoGroup {
    if (this.openGroup?.open) throw new Error("An undo group is already open; groups cannot be nested.");
    this.calls.push({ name: "beginGroup", args: [] });
    const state = { commits: 0, open: true };
    this.openGroup = state;
    return {
      get open() {
        return state.open;
      },
      close: () => {
        if (state.open) this.calls.push({ name: "closeGroup", args: [] });
        state.open = false;
      },
      cancel: () => {
        if (state.open) this.calls.push({ name: "cancelGroup", args: [] });
        state.open = false;
      },
    };
  }

  async group<T>(action: () => Promise<T>): Promise<T> {
    const g = this.beginGroup();
    try {
      return await action();
    } finally {
      g.close();
    }
  }

  private point(input: PointInput): string {
    if ("snap" in input) {
      if (input.snap === "@origin") {
        const id = this.id("p");
        this.view.points.push({ id, x: 0, y: 0, state: "under" });
        return id;
      }
      return input.snap;
    }
    const id = this.id("p");
    this.view.points.push({ id, x: input.x, y: input.y, state: "under" });
    return id;
  }

  /** The generic entry for shapes the fake does not draw itself: recorded and accepted like any other edit. */
  addShape<K extends ShapeId>(id: K, input: ShapeInputs[K]): Promise<EditOutcome> {
    const refused = this.record("addShape", [id, input]);
    if (refused) return Promise.resolve(refused);
    this.emit();
    return Promise.resolve({ ok: true });
  }

  addLine(a: PointInput, b: PointInput, opts?: LineOptions): Promise<EditOutcome> {
    const refused = this.record("addLine", [a, b, opts]);
    if (refused) return Promise.resolve(refused);
    const p1 = this.point(a);
    const p2 = this.point(b);
    this.view.lines.push({ id: this.id("l"), p1, p2, construction: false, state: "under" });
    this.emit();
    return Promise.resolve({ ok: true });
  }

  addRectangle(c1: PointInput, c2: PointInput): Promise<EditOutcome> {
    const refused = this.record("addRectangle", [c1, c2]);
    if (refused) return Promise.resolve(refused);
    const a = this.point(c1);
    const c = this.point(c2);
    const A = this.view.points.find((p) => p.id === a)!;
    const C = this.view.points.find((p) => p.id === c)!;
    const b = this.point({ x: C.x, y: A.y });
    const d = this.point({ x: A.x, y: C.y });
    for (const [p1, p2] of [[a, b], [b, c], [c, d], [d, a]] as const) this.view.lines.push({ id: this.id("l"), p1, p2, construction: false, state: "under" });
    this.emit();
    return Promise.resolve({ ok: true });
  }

  addCircle(center: PointInput, diameter: Quantity): Promise<EditOutcome> {
    const refused = this.record("addCircle", [center, diameter]);
    if (refused) return Promise.resolve(refused);
    const m = this.point(center);
    this.view.circles.push({ id: this.id("c"), center: m, radius: diameter.value / 2, construction: false, state: "under" });
    this.emit();
    return Promise.resolve({ ok: true });
  }

  addConstraint(kind: ConstraintKind, refs: string[], opts?: { explain?: boolean }): Promise<EditOutcome> {
    const refused = this.record("addConstraint", opts ? [kind, refs, opts] : [kind, refs]);
    if (refused) return Promise.resolve(refused);
    this.view.constraints.push({ id: this.id("k"), kind, refs, state: "ok" });
    this.emit();
    return Promise.resolve({ ok: true });
  }

  /** One recorded call "changeConstraints": the constraints go and the new ones come in one step, or (refused) nothing changes at all. */
  changeConstraints(change: { remove: readonly string[]; add: readonly ConstraintProposal[]; explain?: number }): Promise<EditOutcome> {
    const refused = this.record("changeConstraints", [change]);
    if (refused) return Promise.resolve(refused);
    const gone = new Set(change.remove);
    this.view.constraints = this.view.constraints.filter((c) => !gone.has(c.id));
    for (const p of change.add) this.view.constraints.push({ id: this.id("k"), kind: p.kind, refs: p.refs, state: "ok" });
    this.emit();
    return Promise.resolve({ ok: true });
  }

  addDimension(kind: DimensionKind, refs: string[], value: Quantity | null, label: Vec2, opts?: { driving?: boolean; explain?: boolean }): Promise<EditOutcome> {
    const refused = this.record("addDimension", [kind, refs, value, label, opts]);
    if (refused) return Promise.resolve(refused);
    const measured = measureDimension(this.view, kind, refs) ?? 1;
    this.view.dimensions.push({ id: this.id("d"), kind, refs, value: value ?? { value: measured, unit: kind === "angle" ? "deg" : "mm" }, driving: opts?.driving ?? true, label, state: "ok" });
    this.emit();
    return Promise.resolve({ ok: true });
  }

  previewDimension(id: string, value: Quantity): void {
    this.calls.push({ name: "previewDimension", args: [id, value] });
  }
  cancelPreview(): void {
    this.calls.push({ name: "cancelPreview", args: [] });
    if (this.labelBase.size > 0) {
      const base = this.labelBase;
      this.labelBase = new Map();
      this.view = { ...this.view, dimensions: this.view.dimensions.map((d) => (base.has(d.id) ? { ...d, label: base.get(d.id)! } : d)) };
      for (const l of [...this.listeners]) l();
    }
  }
  setDimension(id: string, value: Quantity): Promise<EditOutcome> {
    const refused = this.record("setDimension", [id, value]);
    return Promise.resolve(refused ?? { ok: true });
  }
  setDriving(id: string, driving: boolean): Promise<EditOutcome> {
    const refused = this.record("setDriving", [id, driving]);
    return Promise.resolve(refused ?? { ok: true });
  }
  /** The labels the committed sketch has, while previewLabel shows others (cancelPreview puts them back). */
  private labelBase = new Map<string, Vec2>();
  previewLabel(id: string, label: Vec2): void {
    this.calls.push({ name: "previewLabel", args: [id, label] });
    const shown = this.view.dimensions.find((d) => d.id === id);
    if (!shown) return;
    if (!this.labelBase.has(id)) this.labelBase.set(id, shown.label);
    this.view = { ...this.view, dimensions: this.view.dimensions.map((d) => (d.id === id ? { ...d, label } : d)) };
    for (const l of [...this.listeners]) l();
  }
  moveLabel(id: string, label: Vec2): Promise<EditOutcome> {
    const refused = this.record("moveLabel", [id, label]);
    if (!refused) {
      this.labelBase.delete(id);
      this.view = { ...this.view, dimensions: this.view.dimensions.map((d) => (d.id === id ? { ...d, label } : d)) };
      for (const l of [...this.listeners]) l();
    }
    return Promise.resolve(refused ?? { ok: true });
  }
  remove(ids: string[]): Promise<EditOutcome> {
    const refused = this.record("remove", [ids]);
    return Promise.resolve(refused ?? { ok: true });
  }
  setLineType(ids: string[], type: LineType): Promise<EditOutcome> {
    const refused = this.record("setLineType", [ids, type]);
    return Promise.resolve(refused ?? { ok: true });
  }
  beginDrag(ids: string[]): SketchDrag {
    this.calls.push({ name: "beginDrag", args: [ids] });
    const d = { moves: [] as [number, number][], ended: false, cancelled: false, ids };
    this.drags.push(d);
    return {
      moveTo: (x, y) => void d.moves.push([x, y]),
      end: () => {
        d.ended = true;
        const refused = this.refuse("dragEnd", [ids]);
        if (!refused) this.step();
        return Promise.resolve(refused ?? { ok: true });
      },
      cancel: () => {
        d.cancelled = true;
      },
    };
  }
  finish(): Promise<void> {
    return Promise.resolve();
  }

  /** Seeds the sketch with points, lines and circles for a test. */
  seed(parts: {
    points?: [string, number, number][];
    lines?: [string, string, string][];
    circles?: [string, string, number][];
    /** Arcs: id, centre, start, end (counter-clockwise from start to end). */
    arcs?: [string, string, string, string][];
    /** Ellipses: id, centre, end of the major axis, end of the minor axis. */
    ellipses?: [string, string, string, string][];
    /** Elliptical arcs: id, centre, end of the major axis, end of the minor axis, start, end. */
    ellipseArcs?: [string, string, string, string, string, string][];
  }): void {
    for (const [id, x, y] of parts.points ?? []) this.view.points.push({ id, x, y, state: "under" });
    for (const [id, p1, p2] of parts.lines ?? []) this.view.lines.push({ id, p1, p2, construction: false, state: "under" });
    for (const [id, center, radius] of parts.circles ?? []) this.view.circles.push({ id, center, radius, construction: false, state: "under" });
    for (const [id, center, start, end] of parts.arcs ?? []) {
      const c = this.view.points.find((q) => q.id === center)!, a = this.view.points.find((q) => q.id === start)!;
      this.view.arcs.push({ id, center, start, end, radius: Math.hypot(a.x - c.x, a.y - c.y), construction: false, state: "under" } as SketchView["arcs"][number]);
    }
    for (const [id, center, majorEnd, minorEnd] of parts.ellipses ?? []) this.view.ellipses.push({ id, center, majorEnd, minorEnd, construction: false, state: "under" });
    for (const [id, center, majorEnd, minorEnd, start, end] of parts.ellipseArcs ?? [])
      this.view.ellipseArcs.push({ id, center, majorEnd, minorEnd, start, end, construction: false, state: "under" });
    this.counter = 50;
    this.emit();
  }
}

export class FakeLayer implements SketchLayer {
  preview: SketchPreview | null = null;
  selection: string[] = [];
  hover: SketchHit | null = null;
  sketch: SketchView | null = null;
  options: SketchLayerOptions | null = null;
  private readonly editor: { readonly view: SketchView };
  constructor(editor: { readonly view: SketchView }) {
    this.editor = editor;
  }

  setSketch(view: SketchView | null, options: SketchLayerOptions): void {
    this.sketch = view;
    this.options = options;
  }
  setPreview(preview: SketchPreview | null): void {
    this.preview = preview;
  }
  setHover(hit: SketchHit | null): void {
    this.hover = hit;
  }
  setSelection(ids: string[]): void {
    this.selection = ids;
  }
  pick(x: number, y: number, tolerancePx = 8): SketchHit | null {
    const u = x / PX_PER_MM;
    const v = -y / PX_PER_MM;
    const tol = tolerancePx / PX_PER_MM;
    const view = this.editor.view;
    // Own and projected geometry (a sketch on a body face) alike; projected arcs are not picked here.
    const points = [...view.points, ...(view.projected?.points ?? [])];
    for (const p of points) if (Math.hypot(p.x - u, p.y - v) <= tol) return { kind: "point", id: p.id };
    if (Math.hypot(u, v) <= tol) return { kind: "origin" };
    const at = (id: string) => points.find((p) => p.id === id)!;
    for (const l of [...view.lines, ...(view.projected?.lines ?? [])]) {
      const a = at(l.p1);
      const b = at(l.p2);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((u - a.x) * dx + (v - a.y) * dy) / (dx * dx + dy * dy)));
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      if (Math.hypot(px - u, py - v) <= tol) return { kind: "line", id: l.id, u: px, v: py };
    }
    for (const c of [...view.circles, ...(view.projected?.circles ?? [])]) {
      const m = at(c.center);
      const d = Math.hypot(u - m.x, v - m.y);
      if (Math.abs(d - c.radius) <= tol) return { kind: "circle", id: c.id, u: m.x + ((u - m.x) / d) * c.radius, v: m.y + ((v - m.y) / d) * c.radius };
    }
    // Arcs (only on the arc itself) and ellipses (found by sampling the curve; an elliptical arc is hit on its whole ellipse in this stand-in).
    for (const a of view.arcs) {
      const m = at(a.center), s = at(a.start), e = at(a.end);
      const r = Math.hypot(s.x - m.x, s.y - m.y), d = Math.hypot(u - m.x, v - m.y);
      const from = Math.atan2(s.y - m.y, s.x - m.x);
      const sweep = ((((Math.atan2(e.y - m.y, e.x - m.x) - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI;
      const along = ((((Math.atan2(v - m.y, u - m.x) - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
      if (Math.abs(d - r) <= tol && along <= sweep) return { kind: "arc", id: a.id, u: m.x + ((u - m.x) / d) * r, v: m.y + ((v - m.y) / d) * r };
    }
    for (const e of [...view.ellipses, ...view.ellipseArcs]) {
      const m = at(e.center), major = at(e.majorEnd), minor = at(e.minorEnd);
      const ux = major.x - m.x, uy = major.y - m.y, a = Math.hypot(ux, uy), b = Math.hypot(minor.x - m.x, minor.y - m.y);
      let best: { u: number; v: number } | null = null, bestD = tol;
      for (let k = 0; k < 720; k++) {
        const t = (k / 720) * 2 * Math.PI;
        const pu = m.x + (ux / a) * a * Math.cos(t) - (uy / a) * b * Math.sin(t);
        const pv = m.y + (uy / a) * a * Math.cos(t) + (ux / a) * b * Math.sin(t);
        const dd = Math.hypot(pu - u, pv - v);
        if (dd <= bestD) { bestD = dd; best = { u: pu, v: pv }; }
      }
      if (best) return { kind: "start" in e ? "ellipseArc" : "ellipse", id: e.id, ...best };
    }
    return null;
  }
  private snapContext(): { scene: ReturnType<typeof buildScene>; projector: SketchProjector } {
    // The frame is never read by the snap points.
    const projector: SketchProjector = {
      frame: {} as SketchProjector["frame"],
      toScreen: (u: number, v: number) => this.toScreen(u, v),
      toSketch: (px: number, py: number) => this.toSketch(px, py),
      pxPerMm: PX_PER_MM,
      mmPerPx: 1 / PX_PER_MM,
    };
    return { scene: buildScene(this.editor.view), projector };
  }
  snapFractions(x: number, y: number): FractionSnap | null {
    return snapFractions(this.snapContext(), x, y);
  }
  snapCorner(x: number, y: number): CornerSnap | null {
    return snapCorner(this.snapContext(), x, y);
  }
  toSketch(x: number, y: number): { u: number; v: number } | null {
    return { u: x / PX_PER_MM, v: -y / PX_PER_MM };
  }
  toScreen(u: number, v: number): { x: number; y: number } {
    return { x: u * PX_PER_MM, y: -v * PX_PER_MM };
  }
  pxPerMm(): number {
    return PX_PER_MM;
  }
  dimensionAnchors(): { id: string; x: number; y: number }[] {
    return [];
  }
  /** Where the value of each live dimension of the preview sits: the label point of its graphics, as the real layer reports it. */
  liveAnchors(): { id: string; x: number; y: number }[] {
    return (this.preview?.live ?? []).map((item) => {
      const g = liveDimensionGraphic(item.id, item.dim, 1 / PX_PER_MM, item.tone === "invalid");
      return { id: item.id, ...this.toScreen(g.label[0], g.label[1]) };
    });
  }
  constraintAnchors(): { id: string; x: number; y: number }[] {
    return [];
  }
  subscribe(): () => void {
    return () => undefined;
  }
  alignToSketch(): void {}
  focused: string[][] = [];
  focusOn(ids: readonly string[]): boolean {
    this.focused.push([...ids]);
    return true;
  }
}

/** Screen position of a sketch point of the fake layer. */
export const px = (u: number, v: number): [number, number] => [u * PX_PER_MM, -v * PX_PER_MM];
