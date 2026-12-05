// The command of a construction plane, axis or point as a small state machine, independent of React and of the 3D view (so it is tested with a
// made-up model):
//
//   idle --begin(method)--> dialog (a new step; its references are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step, its method fixed)
//   dialog --confirm (OK)--> idle, ONE undo step      dialog --cancel--> idle, nothing changed
//
// The values go to a DatumEditor, which previews them through the engine and commits them once. While the command runs it holds the model
// preview in the command workspace (DialogOwner), so the commands answer busy instead of replacing the preview under the open dialog; it
// does not start while the workspace refuses the claim (a sketch is open, a command waits for the engine).
import type { DialogOwner } from "../../commands/workspace.ts";
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import type { NameScope } from "../../document/expression-input.ts";
import { parseValueInput } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, DocumentSettings, GeomRef, Quantity } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/editors.ts";
import { DatumEditor, datumDeps, type DatumEditorDeps, type DatumFeature, type DatumView } from "./datum-editor.ts";
import {
  axisDefinition,
  formOfAxis,
  formOfPlane,
  formOfPoint,
  isAxisMethod,
  isPlaneMethod,
  planeDefinition,
  pointDefinition,
  toggleOriginPoint,
  valueOf,
  type DatumForm,
  type DatumMethod,
  type DatumRefs,
  type SlotKey,
} from "./methods.ts";

export type DatumType = DatumFeature["type"];

/** Why the dialog shows a failure: the engine refused OK, or did not answer. */
export type DatumFailure = { kind: "rejected"; problem: Problem } | { kind: "engine"; error: Error } | { kind: "invalid"; message: string };

export interface DatumState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  /** The step's name ("Ebene1"), for the timeline's draft step and the status line. */
  name: string | null;
  method: DatumMethod | null;
  refs: DatumRefs;
  /** The text of the number field (distance or angle); "" for a method without a number. */
  text: string;
  /** The text read as the method's value; null for a method without a number. */
  value: QuantityParse | null;
  /** The user typed in the field or tried OK: only then does a value that is not valid show red. */
  touched: boolean;
  /** What the engine said about the current values. */
  view: DatumView;
  /** OK was pressed and the answer has not come yet. */
  confirming: boolean;
  failure: DatumFailure | null;
}

export interface DatumCommandOptions {
  type: DatumType;
  /** The default name of a new step ("Ebene{n}", "Achse{n}", "Punkt{n}"). */
  defaultName: (n: number) => string;
  settings: () => DocumentSettings;
  decimalComma: boolean;
  /** The names a formula in the number field may use, with this step's own value as the one being edited. */
  scope?: (featureId: string, field: string) => NameScope;
  onCommitted?: (featureId: string) => void;
  /** Where the preview goes; default: the model's own (datumDeps). */
  deps?: DatumEditorDeps;
}

const IDLE_VIEW: DatumView = { step: null, pending: false, error: null, invalid: null };

const idle = (): DatumState => ({
  phase: "idle",
  mode: "create",
  featureId: null,
  name: null,
  method: null,
  refs: {},
  text: "",
  value: null,
  touched: false,
  view: IDLE_VIEW,
  confirming: false,
  failure: null,
});

/** The text a stored value is shown as: its formula, or the number in the document unit (lengths) or in degrees (angles). */
export function valueText(value: Quantity, kind: "length" | "angle", settings: DocumentSettings, decimalComma: boolean): string {
  if (value.expression !== undefined) return value.expression;
  return kind === "length" ? lengthNumberText(value.value, settings, decimalComma) : angleNumberText(value.value, settings, decimalComma);
}

export class DatumCommand {
  private state: DatumState = idle();
  private readonly listeners = new Set<() => void>();
  private editor: DatumEditor<DatumFeature> | null = null;
  private offEditor: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  /** The text the field was given by the program and the value it stands for (a rounded display must not change the value). */
  private baseline: { text: string; value: Quantity } | null = null;
  /** The step being edited, as the document had it (name, eye, component and switch stay). */
  private base: DatumFeature | null = null;

  private readonly model: HalfCubeModel;
  private options: DatumCommandOptions;
  private readonly dialogs: DialogOwner | null;

  constructor(model: HalfCubeModel, options: DatumCommandOptions, dialogs: DialogOwner | null = null) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs;
  }

  configure(options: Partial<DatumCommandOptions>): void {
    this.options = { ...this.options, ...options };
  }

  getState = (): DatumState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  /** A new step made the given way; its references are chosen in the view. */
  begin(method: DatumMethod): void {
    if (this.active || !this.claim()) return;
    const doc = this.model.document.getSnapshot();
    const featureId = this.model.document.newId("f");
    const name = this.options.defaultName(nextNumber(doc, this.options.type));
    this.base = null;
    this.openClaimed("create", featureId, name, { method, refs: {}, value: valueOf(method)?.start ?? null });
  }

  /** Opens an existing step; throws for a step that is not of this type or not made a way this package builds. */
  edit(featureId: string): void {
    if (this.active) return;
    const f = this.model.document.getSnapshot().timeline.find((step): step is DatumFeature => step.id === featureId && step.type === this.options.type);
    if (!f) throw new Error(`The document has no ${this.options.type} step "${featureId}".`);
    const form = f.type === "constructionPlane" ? formOfPlane(f.definition) : f.type === "constructionAxis" ? formOfAxis(f.definition) : formOfPoint(f.definition);
    if (!form) throw new Error(`The step "${featureId}" is made in a way this version cannot edit yet (${f.definition.kind}).`);
    if (!this.claim()) return;
    this.base = f;
    this.openClaimed("edit", f.id, f.name, form);
  }

  /** The origin point chosen as one of the points (or taken away again when it was chosen); only for the methods that take points in a list. */
  toggleOriginPoint(): void {
    const { method, refs } = this.state;
    if (!this.active || method === null) return;
    this.set({ refs: toggleOriginPoint(method, refs), failure: null });
    this.push();
  }

  /** A reference chosen in the view (or cleared with null). A failure of OK belongs to the old values and goes. */
  setRef(key: SlotKey, geom: GeomRef | null): void {
    if (!this.active) return;
    const refs = { ...this.state.refs };
    if (geom) refs[key] = geom;
    else delete refs[key];
    this.set({ refs, failure: null });
    this.push();
  }

  setText(text: string): void {
    if (!this.active || this.state.value === null) return;
    this.set({ text, value: this.read(text), touched: true, failure: null });
    this.push();
  }

  async confirm(): Promise<boolean> {
    const editor = this.editor;
    if (!editor || this.state.confirming) return false;
    if (this.state.value && !this.state.value.ok) {
      this.set({ touched: true });
      return false;
    }
    this.set({ confirming: true, failure: null });
    const outcome = await editor.commit();
    if (editor !== this.editor) return false;
    if (outcome.ok) {
      const id = editor.featureId;
      this.close();
      this.options.onCommitted?.(id);
      return true;
    }
    const failure: DatumFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
    return false;
  }

  cancel(): void {
    if (!this.active) return;
    this.editor?.cancel();
    this.close();
  }

  /** After an engine restart the preview that did not come is asked for again. */
  engineReady(): void {
    if (this.editor && this.state.view.error) this.push();
  }

  dispose(): void {
    this.cancel();
  }

  /** The step the current values make, or null while they are not complete. */
  feature(): DatumFeature | null {
    const { featureId, name, method, refs, value } = this.state;
    if (featureId === null || name === null || method === null) return null;
    const quantity = value === null ? null : value.ok ? value.value : undefined;
    if (quantity === undefined) return null;
    const head = { id: featureId, name, component: this.base?.component ?? ROOT_COMPONENT, visible: this.base?.visible ?? true, ...(this.base?.suppressed ? { suppressed: true as const } : {}) };
    if (isPlaneMethod(method)) {
      if (this.options.type !== "constructionPlane") return null;
      const definition = planeDefinition(method, refs, quantity);
      return definition ? ({ ...head, type: "constructionPlane", definition } satisfies ConstructionPlaneFeature) : null;
    }
    if (isAxisMethod(method)) {
      if (this.options.type !== "constructionAxis") return null;
      const definition = axisDefinition(method, refs);
      return definition ? ({ ...head, type: "constructionAxis", definition } satisfies ConstructionAxisFeature) : null;
    }
    if (this.options.type !== "constructionPoint") return null;
    const definition = pointDefinition(method, refs);
    return definition ? ({ ...head, type: "constructionPoint", definition } satisfies ConstructionPointFeature) : null;
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** Opens the dialog under the claim just taken; a failure to open gives the claim back. */
  private openClaimed(mode: "create" | "edit", featureId: string, name: string, form: DatumForm): void {
    try {
      this.open(mode, featureId, name, form);
    } catch (error) {
      this.base = null;
      this.unclaim();
      throw error;
    }
  }

  private open(mode: "create" | "edit", featureId: string, name: string, form: DatumForm): void {
    const spec = valueOf(form.method);
    const settings = this.options.settings();
    const text = spec && form.value ? valueText(form.value, spec.kind, settings, this.options.decimalComma) : "";
    this.baseline = spec && form.value ? { text, value: form.value } : null;
    this.state = { ...idle(), phase: "dialog", mode, featureId, name, method: form.method, refs: { ...form.refs }, text, value: spec ? this.readWith(text, featureId, form.method) : null };
    const editor = new DatumEditor<DatumFeature>(this.options.deps ?? datumDeps(this.model), featureId, mode === "edit", this.feature());
    this.editor = editor;
    this.offEditor = editor.subscribe(() => {
      if (this.editor === editor) this.set({ view: editor.getView() });
    });
    this.set({ view: editor.getView() });
  }

  private push(): void {
    this.editor?.set(this.feature());
  }

  private read(text: string): QuantityParse | null {
    const { featureId, method } = this.state;
    return featureId === null || method === null ? null : this.readWith(text, featureId, method);
  }

  private readWith(text: string, featureId: string, method: DatumMethod): QuantityParse | null {
    const spec = valueOf(method);
    if (!spec) return null;
    // Text the program wrote itself is not read again: showing 40 mm as 1.575 in must not turn it into 40.005 mm.
    if (this.baseline && text === this.baseline.text) return { ok: true, value: this.baseline.value };
    const scope = this.options.scope?.(featureId, spec.field);
    return parseValueInput(text, { kind: spec.kind, sign: "any", settings: this.options.settings(), decimalComma: this.options.decimalComma, ...(scope ? { scope } : {}) });
  }

  private close(): void {
    this.offEditor?.();
    this.offEditor = null;
    this.editor = null;
    this.base = null;
    this.baseline = null;
    this.set(idle());
  }

  private set(patch: Partial<DatumState>): void {
    this.state = { ...this.state, ...patch };
    if (this.state.phase === "idle") this.unclaim();
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog(this.options.type);
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}

