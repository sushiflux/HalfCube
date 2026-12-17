// Reads one entry of a project file (.hcube), for the specs that look at what the program wrote.
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

/** The text of one entry of a project file. */
export const projectEntry = (file: string, name: string): string => projectEntryBytes(file, name).toString("utf8");

/** The bytes of one entry of a project file (a ZIP container with the sizes in its directory). */
export function projectEntryBytes(file: string, name: string): Buffer {
  const data = readFileSync(file);
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = data.readUInt32LE(end + 16);
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    const [method, size, nameLength, extra, comment, local] = [data.readUInt16LE(at + 10), data.readUInt32LE(at + 20), data.readUInt16LE(at + 28), data.readUInt16LE(at + 30), data.readUInt16LE(at + 32), data.readUInt32LE(at + 42)];
    if (data.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const from = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
      const packed = data.subarray(from, from + size);
      return method === 0 ? packed : inflateRawSync(packed);
    }
    at += 46 + nameLength + extra + comment;
  }
  throw new Error(`${file} has no entry ${name}`);
}
