// The values a user types while a tool draws: length and angle of a line, width and height of a rectangle, the
// diameter of a circle. Pure state with live parsing: every keystroke re-reads the text, so the rubber band and the message
// follow the typing. A value may be a formula over the names of the document ("d0 / 2", "Breite + 5 mm"). Nothing here touches the sketch.
// A field of the kind "count" is a whole number (the sides of a polygon, the places of a pattern): no unit, no conversion. It takes a formula that
// gives a whole number ("if(Breite >= 200 mm; 2; 1)"); one that gives anything else is refused, never rounded.
// A field of the kind "factor" is a number without a unit that scales something (the factor of the scale tool): a plain number or a formula, greater than 0.
import { isPlainValueText, parseCount, parseScalarInput, parseValueInput, type CountParse, type CountRule, type NameScope, type ParseOptions, type QuantityKind, type QuantityParse } from "../../document/index.ts";
import type { DocumentSettings, Quantity, Scalar } from "../../document/types.ts";

/** A length or an angle (a number with a unit, or a formula), read with the document unit. */
export interface QuantityFieldDef<Id extends string = string> {
  id: Id;
  kind: QuantityKind;
  sign: NonNullable<ParseOptions["sign"]>;
}

/** A whole number within the limits of the rule, or a formula that gives one. formulaMin: the smallest count a formula may give, where it differs. */
export interface CountFieldDef<Id extends string = string> {
  id: Id;
  kind: "count";
  rule: CountRule;
  formulaMin?: number;
}

/** A number without a unit (a plain number or a formula), greater than 0: shown as "× 1,5", never with a length unit. */
export interface FactorFieldDef<Id extends string = string> {
  id: Id;
  kind: "factor";
}

export type FieldDef<Id extends string = string> = QuantityFieldDef<Id> | CountFieldDef<Id> | FactorFieldDef<Id>;
/** What a field holds: a length, an angle, a count or a factor. */
export type FieldKind = FieldDef["kind"];
/** The reading of a factor field: the number (with its formula when there is one), or what is wrong with the text. */
export type FactorParse = { ok: true; scalar: Scalar } | Extract<QuantityParse, { ok: false }>;
/** How a typed text reads: as a quantity, as a count in a count field, or as a number without a unit in a factor field. */
export type FieldParse = QuantityParse | CountParse | FactorParse;
/** The failures of a field text. */
export type FieldFailure = Extract<FieldParse, { ok: false }>;

/** Keys that start typing while a tool waits for its next point. */
export const startsTyping = (key: string): boolean => key === FORMULA_KEY || (key.length === 1 && /[0-9.,+(-]/.test(key));
/** The key that opens the field empty, for a formula that begins with a letter: a letter by itself is the shortcut of a tool. */
export const FORMULA_KEY = "=";
/** A key that types a letter (or "_"): how a formula begins. */
export const startsFormula = (key: string): boolean => /^[\p{L}_]$/u.test(key);

export class TypedFields<Id extends string = string> {
  /** The field that has the keyboard; null while no typing is open. */
  active: Id | null = null;
  /**
   * The field the next typed character goes to. Before typing opens it is the first field and Tab moves it, so the user
   * can start with the second value (height, angle) without typing into the first.
   */
  selected: Id;
  /** Tab chose the field before anything was typed: the user means the field, so a letter goes into it instead of starting a tool. */
  picked = false;
  private texts = new Map<Id, string>();
  /**
   * The text a field was filled with when a tool opened it for editing (the pattern edit): a field whose text differs from it is "changed" and is
   * marked as such. Empty for the tools that draw (every field starts empty there).
   */
  readonly baseline = new Map<Id, string>();

  readonly defs: readonly FieldDef<Id>[];
  /** The document unit: a length typed without a unit means this one. Read at every parse, so a changed unit applies at once. */
  private readonly settings: (() => Pick<DocumentSettings, "lengthUnit"> | undefined) | undefined;
  /** The names a formula may use; read only for a text that is a formula. */
  private readonly scope: (() => NameScope | undefined) | undefined;

  constructor(defs: readonly FieldDef<Id>[], settings?: () => Pick<DocumentSettings, "lengthUnit"> | undefined, scope?: () => NameScope | undefined) {
    this.defs = defs;
    this.settings = settings;
    this.scope = scope;
    this.selected = defs[0]!.id;
  }

  get isOpen(): boolean {
    return this.active !== null;
  }

  /** Opens typing with the first typed character in the selected field (or the named one); it overwrites the live value. */
  open(first: string, field: Id = this.selected): void {
    this.texts.clear();
    this.texts.set(field, first);
    this.active = field;
    this.selected = field;
    this.picked = false;
  }

  setText(id: Id, text: string): void {
    this.texts.set(id, text);
    this.active = id;
    this.selected = id;
  }

  focus(id: Id): void {
    if (this.active === null) return;
    this.active = id;
    this.selected = id;
  }

  /** Tab: the next field, round and round; before typing opens it only moves the selection. */
  next(): void {
    const i = this.defs.findIndex((d) => d.id === (this.active ?? this.selected));
    const id = this.defs[(i + 1) % this.defs.length]!.id;
    this.goTo(id);
  }

  /** Tab goes to this field (next). */
  protected goTo(id: Id): void {
    this.selected = id;
    if (this.active !== null) this.active = id;
    else this.picked = true;
  }

  close(): void {
    this.active = null;
    this.selected = this.defs[0]!.id;
    this.picked = false;
    this.texts.clear();
  }

  text(id: Id): string {
    return this.texts.get(id) ?? "";
  }

  /** The field holds a text other than the one it was filled with (only fields that have a baseline). */
  isChanged(id: Id): boolean {
    const was = this.baseline.get(id);
    return was !== undefined && this.text(id).trim() !== "" && this.text(id) !== was;
  }

  /** The user typed into this field: it keeps its value and no longer follows the pointer. */
  isLocked(id: Id): boolean {
    return this.text(id).trim() !== "";
  }

  /** null: nothing typed in this field (it stays calm, no message). */
  parse(id: Id): FieldParse | null {
    const text = this.text(id);
    if (text.trim() === "") return null;
    const def = this.defs.find((d) => d.id === id)!;
    if (def.kind === "count") {
      if (isPlainValueText(text)) return parseCount(text, def.rule);
      const read = parseScalarInput(text, { count: { min: def.formulaMin ?? def.rule.min, max: def.rule.max }, ...this.readOptions(false) });
      return read.ok ? { ok: true, count: read.value.value, ...(read.value.expression !== undefined ? { expression: read.value.expression } : {}) } : read;
    }
    if (def.kind === "factor") {
      const read = parseScalarInput(text, { sign: "positive", ...this.readOptions(isPlainValueText(text)) });
      return read.ok ? { ok: true, scalar: read.value } : read;
    }
    return parseValueInput(text, { kind: def.kind, sign: def.sign, ...this.readOptions(isPlainValueText(text)) });
  }

  /** The document unit and, for a text that is a formula, the names of the document it may use. */
  private readOptions(plain: boolean): { settings?: Pick<DocumentSettings, "lengthUnit">; scope?: NameScope } {
    const settings = this.settings?.();
    const scope = plain ? undefined : this.scope?.();
    return { ...(settings ? { settings } : {}), ...(scope ? { scope } : {}) };
  }

  /** The typed value of a length or angle field, only when it reads correctly (never for a count field: see count). */
  value(id: Id): Quantity | undefined {
    const p = this.parse(id);
    return p?.ok && "value" in p ? p.value : undefined;
  }

  /** The typed number of a factor field (with its formula), only when it reads correctly. */
  factor(id: Id): Scalar | undefined {
    const p = this.parse(id);
    return p?.ok && "scalar" in p ? p.scalar : undefined;
  }

  /** The typed number of a count field, only when it reads correctly. */
  count(id: Id): number | undefined {
    const p = this.parse(id);
    return p?.ok && "count" in p ? p.count : undefined;
  }

  /** The count of a field as the model takes it: the number, with its formula when the text is one. Only when it reads correctly. */
  countInput(id: Id): number | Scalar | undefined {
    const p = this.parse(id);
    if (!p?.ok || !("count" in p)) return undefined;
    return p.expression === undefined ? p.count : { value: p.count, expression: p.expression };
  }

  /** The count of a field: what was typed, the fallback while nothing is typed, null while the text is wrong. */
  countOr(id: Id, fallback: number): number | null {
    if (this.text(id).trim() === "") return fallback;
    return this.count(id) ?? null;
  }

  /** Some field holds text that does not read as a value. */
  hasError(): boolean {
    return this.defs.some((d) => this.parse(d.id)?.ok === false);
  }

  /** Something valid was typed and nothing wrong. */
  get hasValues(): boolean {
    return this.isOpen && !this.hasError() && this.defs.some((d) => this.parse(d.id)?.ok === true);
  }
}
