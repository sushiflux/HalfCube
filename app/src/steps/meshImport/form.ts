// The place fields of the dialog as the texts the user sees, and how they become the numbers of a step. Pure functions, no React.
//
// A text the program wrote itself is remembered with the value it stands for: while the field still holds exactly that text the value is meant, not the
// rounded number, so confirming a step again never changes it.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, MeshPlacement, Quantity } from "../../document/types.ts";
import { MESH_AXES, type MeshAxis } from "./spec.ts";

export interface PlaceForm {
  texts: Record<MeshAxis, string>;
  written: Partial<Record<MeshAxis, { text: string; value: Quantity }>>;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula in this field may use; absent: plain numbers only. */
  scope?: (axis: MeshAxis) => NameScope | undefined;
}

/** The path of a field's value in the step, for the name of its formula slot (expression-bindings fieldSlotId). */
export const fieldPath = (axis: MeshAxis): string[] => ["placement", axis];

/** A new mesh stays where its own coordinates put it. */
export const ORIGIN_PLACEMENT: MeshPlacement = { x: { value: 0, unit: "mm" }, y: { value: 0, unit: "mm" }, z: { value: 0, unit: "mm" } };

export function formOf(placement: MeshPlacement, ctx: Pick<FormContext, "settings" | "decimalComma">): PlaceForm {
  const form: PlaceForm = { texts: { x: "", y: "", z: "" }, written: {} };
  for (const axis of MESH_AXES) {
    const value = placement[axis];
    const text = value.expression ?? lengthNumberText(value.value, ctx.settings, ctx.decimalComma);
    form.texts[axis] = text;
    form.written[axis] = { text, value };
  }
  return form;
}

export interface FieldError {
  key: MeshAxis;
  parse: Extract<QuantityParse, { ok: false }>;
}

export type PlaceRead = { ok: true; placement: MeshPlacement } | { ok: false; errors: FieldError[] };

/** The place of the form, or every field that does not read. */
export function readForm(form: PlaceForm, ctx: FormContext): PlaceRead {
  const errors: FieldError[] = [];
  const read: Partial<Record<MeshAxis, Quantity>> = {};
  for (const axis of MESH_AXES) {
    const mine = form.written[axis];
    if (mine && mine.text === form.texts[axis]) {
      read[axis] = mine.value;
      continue;
    }
    const scope = ctx.scope?.(axis);
    const parsed = parseValueInput(form.texts[axis], { kind: "length", sign: "any", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
    if (parsed.ok) read[axis] = parsed.value;
    else errors.push({ key: axis, parse: parsed });
  }
  const { x, y, z } = read;
  return errors.length === 0 && x && y && z ? { ok: true, placement: { x, y, z } } : { ok: false, errors };
}
