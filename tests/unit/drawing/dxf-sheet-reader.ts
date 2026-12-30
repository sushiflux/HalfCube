// The way back for the tests of a whole sheet as DXF: reads a file of AutoCAD 2000 from its bare pairs of code and value, knowing nothing of the program that wrote it. It
// is strict where other programs are: every object has a handle of its own and an owner that exists, every name is in its table, every number has the form of its code.
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";

export interface Group {
  readonly code: number;
  readonly value: string;
}
/** An object of the file: everything from a group 0 to the next. */
export interface Entity {
  readonly kind: string;
  readonly groups: readonly Group[];
}
export interface Block {
  readonly name: string;
  readonly flags: number;
  readonly record: string;
  readonly entities: readonly Entity[];
}
export interface SheetFile {
  readonly header: ReadonlyMap<string, readonly Group[]>;
  readonly tables: ReadonlyMap<string, readonly Entity[]>;
  readonly blocks: ReadonlyMap<string, Block>;
  readonly entities: readonly Entity[];
  readonly objects: readonly Entity[];
}

export const texts = (e: Entity, code: number): string[] => e.groups.filter((g) => g.code === code).map((g) => g.value);
export const numbers = (e: Entity, code: number): number[] => texts(e, code).map(Number);
export function text(e: Entity, code: number): string {
  const [found, more] = texts(e, code);
  if (found === undefined || more !== undefined) throw new Error(`${e.kind}: group ${code} is there ${more === undefined ? "not at all" : "more than once"}`);
  return found;
}
export const number = (e: Entity, code: number): number => Number(text(e, code));
export const point = (e: Entity, code: number): FlatPoint => ({ x: number(e, code), y: number(e, code + 10) });

/** What the format says about the values of a code: https://help.autodesk.com, "Group Code Value Types". */
function checkValue(code: number, value: string): void {
  const whole = (code >= 60 && code <= 79) || (code >= 90 && code <= 99) || (code >= 170 && code <= 179) || (code >= 270 && code <= 289) || (code >= 370 && code <= 389);
  const real = (code >= 10 && code <= 59) || (code >= 110 && code <= 149) || (code >= 210 && code <= 239);
  const handle = code === 5 || code === 105 || (code >= 320 && code <= 369);
  const words = (code >= 0 && code <= 9 && code !== 5) || code === 100;
  const good = whole ? /^-?\d+$/.test(value) : real ? /^-?\d+\.\d+$/.test(value) : handle ? /^[0-9A-F]{1,16}$/.test(value) : words;
  if (!good) throw new Error(`group ${code}: ${JSON.stringify(value)}`);
  if (value.length > 2049) throw new Error(`group ${code}: ${value.length} characters`);
}

export function readSheet(bytes: Uint8Array): SheetFile {
  const all = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (!/^[\x20-\x7e\r\n]*$/.test(all)) throw new Error("not plain ASCII");
  const rows = all.split("\r\n");
  if (rows.pop() !== "" || rows.length % 2 || rows.some((r) => /[\r\n]/.test(r))) throw new Error("not pairs of lines");
  const things: { kind: string; groups: Group[] }[] = [];
  for (let i = 0; i < rows.length; i += 2) {
    if (!/^\d+$/.test(rows[i]!)) throw new Error(`group code ${rows[i]}`);
    const code = Number(rows[i]), value = rows[i + 1]!;
    checkValue(code, value);
    if (code === 0) things.push({ kind: value, groups: [] });
    else things.at(-1)!.groups.push({ code, value });
  }
  if (things.at(-1)!.kind !== "EOF" || things.filter((t) => t.kind === "EOF").length !== 1) throw new Error("no EOF at the end");

  const sections = new Map<string, Entity[]>();
  const header = new Map<string, Group[]>();
  for (let i = 0; i < things.length - 1; i++) {
    const begin = things[i]!;
    if (begin.kind !== "SECTION") throw new Error(`${begin.kind} outside of a section`);
    const name = begin.groups[0]!.value;
    if (name === "HEADER") {
      let own: Group[] = [];
      for (const g of begin.groups.slice(1)) {
        if (g.code === 9) header.set(g.value, (own = []));
        else own.push(g);
      }
    } else if (begin.groups.length !== 1) throw new Error(`${name} has groups of its own`);
    const inside: Entity[] = [];
    for (i++; things[i]!.kind !== "ENDSEC"; i++) {
      if (things[i]!.kind === "SECTION" || things[i]!.kind === "EOF") throw new Error(`${name} does not end`);
      inside.push(things[i]!);
    }
    sections.set(name, inside);
  }
  const order = [...sections.keys()].join(" ");
  if (order !== "HEADER CLASSES TABLES BLOCKS ENTITIES OBJECTS") throw new Error(`sections: ${order}`);

  const tables = new Map<string, Entity[]>();
  const heads: Entity[] = [];
  let open: Entity[] | undefined;
  for (const t of sections.get("TABLES")!) {
    if (t.kind === "TABLE") {
      heads.push(t);
      tables.set(text(t, 2), (open = []));
    } else if (t.kind === "ENDTAB") {
      if (open!.length !== number(heads.at(-1)!, 70)) throw new Error("a table does not hold as much as it says");
      open = undefined;
    } else {
      if (t.kind !== text(heads.at(-1)!, 2)) throw new Error(`${t.kind} in the wrong table`);
      open!.push(t);
    }
  }
  for (const name of ["VPORT", "LTYPE", "LAYER", "STYLE", "VIEW", "UCS", "APPID", "DIMSTYLE", "BLOCK_RECORD"]) if (!tables.has(name)) throw new Error(`no table ${name}`);

  const blocks = new Map<string, Block>();
  const edges: Entity[] = [];
  let block: (Block & { entities: Entity[] }) | undefined;
  for (const t of sections.get("BLOCKS")!) {
    if (t.kind === "BLOCK") {
      edges.push(t);
      block = { name: text(t, 2), flags: number(t, 70), record: text(t, 330), entities: [] };
      if (blocks.has(block.name)) throw new Error(`block ${block.name} twice`);
    } else if (t.kind === "ENDBLK") {
      edges.push(t);
      blocks.set(block!.name, block!);
      block = undefined;
    } else block!.entities.push(t);
  }
  const file: SheetFile = { header, tables, blocks, entities: sections.get("ENTITIES")!, objects: sections.get("OBJECTS")! };
  checkReferences(file, heads, edges);
  return file;
}

function checkReferences(file: SheetFile, heads: readonly Entity[], edges: readonly Entity[]): void {
  const records = [...file.tables.values()].flat();
  const drawn = [...file.entities, ...[...file.blocks.values()].flatMap((b) => b.entities)];
  const everything = [...heads, ...records, ...edges, ...drawn, ...file.objects];
  const handles = new Map<string, Entity>();
  for (const e of everything) {
    const own = text(e, e.kind === "DIMSTYLE" ? 105 : 5);
    if (handles.has(own)) throw new Error(`handle ${own} twice`);
    handles.set(own, e);
  }
  const seed = Number.parseInt(file.header.get("$HANDSEED")![0]!.value, 16);
  for (const h of handles.keys()) if (Number.parseInt(h, 16) >= seed || Number.parseInt(h, 16) === 0) throw new Error(`handle ${h} is not below the next free one`);
  for (const e of everything) {
    const [owner] = texts(e, 330);
    if (owner === undefined || (owner !== "0" && !handles.has(owner))) throw new Error(`${e.kind} belongs to ${owner}, which is not there`);
    for (const code of [340, 350]) for (const to of texts(e, code)) if (to !== "0" && !handles.has(to)) throw new Error(`${e.kind} names ${to}, which is not there`);
  }
  const names = (table: string): string[] => file.tables.get(table)!.map((r) => text(r, 2));
  for (const [table] of file.tables) if (new Set(names(table).map((n) => n.toUpperCase())).size !== names(table).length) throw new Error(`a name twice in ${table}`);
  const [layers, lineTypes, styles, dimensionStyles, blockRecords] = ["LAYER", "LTYPE", "STYLE", "DIMSTYLE", "BLOCK_RECORD"].map(names) as [string[], string[], string[], string[], string[]];
  for (const needed of ["BYBLOCK", "BYLAYER", "CONTINUOUS"]) if (!lineTypes.some((n) => n.toUpperCase() === needed)) throw new Error(`no line type ${needed}`);
  if (!layers.includes("0") || !styles.includes("Standard") || !dimensionStyles.includes("Standard") || !names("APPID").includes("ACAD")) throw new Error("a name every file has is missing");
  for (const name of ["*Model_Space", "*Paper_Space"]) if (!file.blocks.has(name)) throw new Error(`no block ${name}`);
  if ([...file.blocks.keys()].sort().join() !== [...blockRecords].sort().join()) throw new Error("the blocks are not those of their table");
  const recordOf = (name: string): string => text(file.tables.get("BLOCK_RECORD")!.find((r) => text(r, 2) === name)!, 5);
  for (const b of file.blocks.values()) {
    if (b.record !== recordOf(b.name)) throw new Error(`block ${b.name} belongs to another record`);
    for (const e of b.entities) if (text(e, 330) !== b.record) throw new Error(`${e.kind} lies in ${b.name} and belongs elsewhere`);
  }
  for (const e of file.entities) if (text(e, 330) !== recordOf("*Model_Space")) throw new Error(`${e.kind} is not in the model space`);
  for (const e of [...drawn, ...file.tables.get("LAYER")!]) {
    for (const t of texts(e, 6)) if (!lineTypes.includes(t)) throw new Error(`no line type ${t}`);
    if (e.kind === "LAYER") continue;
    if (!layers.includes(text(e, 8))) throw new Error(`no layer ${text(e, 8)}`);
    if (texts(e, 100)[0] !== "AcDbEntity") throw new Error(`${e.kind} has no class`);
    if (e.kind === "TEXT" || e.kind === "MTEXT") for (const s of texts(e, 7)) if (!styles.includes(s)) throw new Error(`no text style ${s}`);
    if (e.kind !== "DIMENSION") continue;
    if (!dimensionStyles.includes(text(e, 3))) throw new Error(`no dimension style ${text(e, 3)}`);
    if (!file.blocks.has(text(e, 2))) throw new Error(`no picture ${text(e, 2)}`);
  }
}

/** Codes for characters, which programs read before anything else, each once. */
const decoded = (value: string): string => value.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));

export interface Said {
  readonly text: string;
  /** Whatever acted as a command instead of a letter. */
  readonly commands: readonly string[];
}

/** What a program shows of a text. `rich`: MTEXT and the text of a dimension, with their own formatting. */
export function said(raw: string, rich: boolean): Said {
  const commands: string[] = [];
  const value = decoded(raw);
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!, next = value[i + 1] ?? "";
    if (c === "%" && next === "%") {
      const sign = { c: "\u2300", d: "°", p: "±" }[(value[i + 2] ?? "").toLowerCase()];
      if (!sign) commands.push(value.slice(i, i + 3));
      out += sign ?? "";
      i += 2;
    } else if (c === "^") {
      if (next === " ") out += "^";
      else commands.push(`^${next}`);
      i++;
    } else if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(c)) commands.push(c);
    else if (!rich) {
      if (c === "\\" && /[UuMm]/.test(next) && value[i + 2] === "+" && raw.includes(value.slice(i, i + 7))) commands.push(value.slice(i, i + 7));
      out += c;
    } else if (c === "\\") {
      if (next === "\\" || next === "{" || next === "}") out += next;
      else commands.push(`\\${next}`);
      i++;
    } else if (c === "{" || c === "}") commands.push(c);
    else out += c;
  }
  return { text: out, commands };
}

/** The whole text of an entity, its chunks joined. */
export const wordsOf = (e: Entity): string => (e.kind === "MTEXT" ? [...texts(e, 3), text(e, 1)].join("") : text(e, 1));

/** Points along what is drawn, near enough to each other to hold a sheet against them; nothing for a text, a filled shape, a hatching and a dimension. */
export function track(e: Entity): FlatPoint[] {
  const round = (at: (t: number) => FlatPoint, from: number, to: number): FlatPoint[] => Array.from({ length: 257 }, (_, i) => at(from + ((to - from) * i) / 256));
  switch (e.kind) {
    case "LINE":
      return [point(e, 10), point(e, 11)];
    case "CIRCLE":
    case "ARC": {
      const c = point(e, 10), r = number(e, 40);
      const from = e.kind === "ARC" ? number(e, 50) : 0, end = e.kind === "ARC" ? number(e, 51) : 360;
      const at = (t: number): FlatPoint => ({ x: c.x + r * Math.cos((t * Math.PI) / 180), y: c.y + r * Math.sin((t * Math.PI) / 180) });
      return round(at, from, end <= from ? end + 360 : end);
    }
    case "ELLIPSE": {
      const c = point(e, 10), m = point(e, 11), k = number(e, 40);
      if (!(k > 0 && k <= 1)) throw new Error(`ratio ${k}`);
      return round((t) => ({ x: c.x + m.x * Math.cos(t) - m.y * k * Math.sin(t), y: c.y + m.y * Math.cos(t) + m.x * k * Math.sin(t) }), number(e, 41), number(e, 42));
    }
    case "LWPOLYLINE": {
      const x = numbers(e, 10), y = numbers(e, 20);
      if (x.length !== number(e, 90) || y.length !== x.length) throw new Error("a polyline does not have the points it says");
      return x.map((v, i) => ({ x: v, y: y[i]! }));
    }
    case "SPLINE": {
      const p = number(e, 71), knots = numbers(e, 40), x = numbers(e, 10), y = numbers(e, 20), w = texts(e, 41).length ? numbers(e, 41) : x.map(() => 1);
      if (knots.length !== number(e, 72) || x.length !== number(e, 73) || knots.length !== x.length + p + 1 || w.length !== x.length) throw new Error("the lists of a spline do not fit together");
      if (knots.some((k, i) => i > 0 && k < knots[i - 1]!)) throw new Error("knots fall");
      return round((u) => {
        let k = p;
        while (k < x.length - 1 && knots[k + 1]! <= u) k++;
        const d = Array.from({ length: p + 1 }, (_, j) => [x[k - p + j]! * w[k - p + j]!, y[k - p + j]! * w[k - p + j]!, w[k - p + j]!]);
        for (let r = 1; r <= p; r++)
          for (let j = p; j >= r; j--) {
            const low = knots[k - p + j]!, a = (u - low) / (knots[k + j - r + 1]! - low);
            d[j] = d[j]!.map((v, n) => (1 - a) * d[j - 1]![n]! + a * v);
          }
        return { x: d[p]![0]! / d[p]![2]!, y: d[p]![1]! / d[p]![2]! };
      }, knots[p]!, knots[x.length]!);
    }
    default:
      return [];
  }
}

export interface Hatch {
  readonly solid: boolean;
  readonly rings: readonly (readonly FlatPoint[])[];
  readonly pattern?: { readonly angle: number; readonly base: FlatPoint; readonly offset: FlatPoint };
}

/** A hatching, read group by group in the order the format prescribes. */
export function readHatch(e: Entity): Hatch {
  let i = e.groups.findIndex((g) => g.code === 100 && g.value === "AcDbHatch") + 1;
  const take = (code: number): number => {
    const g = e.groups[i++];
    if (g?.code !== code) throw new Error(`HATCH: group ${code} expected, ${g?.code} found`);
    return Number(g.value);
  };
  const at = (code: number): FlatPoint => ({ x: take(code), y: take(code + 10) });
  at(10);
  take(30);
  at(210);
  take(230);
  take(2);
  const solid = take(70) === 1;
  take(71);
  const rings = Array.from({ length: take(91) }, () => {
    if (!(take(92) & 2)) throw new Error("a border that is no polyline");
    if (take(72) !== 0 || take(73) !== 1) throw new Error("a border that is not closed");
    const ring = Array.from({ length: take(93) }, () => at(10));
    if (take(97) !== 0) throw new Error("a border with sources");
    return ring;
  });
  if (rings.length === 0 || rings.some((r) => r.length < 3)) throw new Error("a hatching without a border");
  if (take(75) !== 0) throw new Error("not the even-odd rule");
  take(76);
  let pattern: Hatch["pattern"];
  if (!solid) {
    take(52);
    take(41);
    take(77);
    if (take(78) !== 1) throw new Error("more than one line in the pattern");
    pattern = { angle: take(53), base: { x: take(43), y: take(44) }, offset: { x: take(45), y: take(46) } };
    if (take(79) !== 0) throw new Error("dashes in the pattern");
  }
  for (let n = take(98); n > 0; n--) at(10);
  if (i !== e.groups.length) throw new Error("more groups than a hatching has");
  return { solid, rings, ...(pattern ? { pattern } : {}) };
}
