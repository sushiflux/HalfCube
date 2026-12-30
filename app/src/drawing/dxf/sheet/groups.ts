// The pairs of code and value a DXF file is made of, and the numbers (handles) by which its objects refer to each other.
import type { FlatPoint } from "../../curves.ts";
import { real } from "../file.ts";
import { DxfError } from "../shapes.ts";

/** What the parts of one file share: the next free handle and how large the file may still get. */
export interface FileState {
  handle: number;
  bytesLeft: number;
}

export const newHandle = (file: FileState): string => (file.handle++).toString(16).toUpperCase();

/** A stretch of the file. Everything in it is printable ASCII: a line break in a value would let it pass for groups of its own. */
export class Groups {
  readonly file: FileState;
  private readonly out: string[] = [];

  constructor(file: FileState) {
    this.file = file;
  }

  /** A text that is safe already (text.ts) or a whole number. */
  put(code: number, value: string | number): void {
    if (typeof value === "string" ? !/^[\x20-\x7e]*$/.test(value) : !Number.isInteger(value)) throw new DxfError("badGeometry");
    const group = `${code}\r\n${value}\r\n`;
    this.file.bytesLeft -= group.length;
    if (this.file.bytesLeft < 0) throw new DxfError("tooLarge");
    this.out.push(group);
  }

  number(code: number, value: number, decimals = 6): void {
    this.put(code, real(value, decimals));
  }

  /** Two coordinates only, as the borders of a hatching want them. */
  flat(code: number, p: FlatPoint): void {
    this.number(code, p.x);
    this.number(code + 10, p.y);
  }

  point(code: number, p: FlatPoint, z = 0): void {
    this.flat(code, p);
    this.number(code + 20, z);
  }

  /** Begins an object: its kind, a handle of its own, the object it belongs to and its classes. Gives the handle. */
  object(kind: string, owner: string, classes: readonly string[], handle = newHandle(this.file)): string {
    this.put(0, kind);
    // The handle of a dimension style has a code of its own, because 5 means something else there.
    this.put(kind === "DIMSTYLE" ? 105 : 5, handle);
    this.put(330, owner);
    for (const name of classes) this.put(100, name);
    return handle;
  }

  text(): string {
    return this.out.join("");
  }
}
