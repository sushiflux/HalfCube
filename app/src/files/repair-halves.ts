// Backups written before texts were kept whole (document/text.ts) can hold half of a character, which JavaScript writes as an escape no other reader takes: the
// engine refuses the whole file. Such a backup is made readable again here, with U+FFFD in the place of each half. Only the container plain-pack.ts writes is
// touched, and only when it is undamaged: a file that is broken in any other way stays refused.
import { jsonText } from "../document/text.ts";
import { historyDigestOf, MAX_PLAIN_BYTES, storedZip } from "./plain-pack.ts";

const LOCAL_HEADER = 0x04034b50;
/** History and files of a plain container, and the little around them. */
const MAX_BYTES = MAX_PLAIN_BYTES + 1024 * 1024;

/** The entries of a container of plain-pack.ts; null when it is any other: packed again, they have to give the same bytes. */
function entriesOf(bytes: Uint8Array): { name: string; data: Uint8Array }[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), entries: { name: string; data: Uint8Array }[] = [];
  let at = 0;
  while (at + 30 <= bytes.length && view.getUint32(at, true) === LOCAL_HEADER) {
    const size = view.getUint32(at + 18, true), start = at + 30 + view.getUint16(at + 26, true);
    if (start + size > bytes.length) return null;
    entries.push({ name: String.fromCharCode(...bytes.subarray(at + 30, Math.min(start, at + 30 + 200))), data: bytes.subarray(start, start + size) });
    at = start + size;
  }
  const again = storedZip(entries);
  return again.length === bytes.length && again.every((b, i) => b === bytes[i]) ? entries : null;
}

/** The container with whole texts, or null when half a character is not what is wrong with it. */
export async function withoutHalfCharacters(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  if (bytes.length > MAX_BYTES) return null;
  const [manifest, history, ...files] = entriesOf(bytes) ?? [];
  if (manifest?.name !== "manifest.json" || history?.name !== "history.json") return null;
  const read = (data: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(data);
  const facts = JSON.parse(read(manifest.data)) as { historyDigest?: unknown };
  if (facts.historyDigest !== (await historyDigestOf(history.data))) return null;
  const text = read(history.data);
  // JSON.parse takes halves; written again, each is a replacement character.
  const whole = jsonText(JSON.parse(text));
  if (!/\\ud[89a-f][0-9a-f]{2}/.test(text) || whole === text) return null;
  const data = new TextEncoder().encode(whole);
  return storedZip([
    { name: manifest.name, data: new TextEncoder().encode(`${JSON.stringify({ ...facts, historyDigest: await historyDigestOf(data) }, null, 2)}\n`) },
    { name: history.name, data },
    ...files,
  ]);
}
