// What the service Poly Haven answers, read strictly: nothing of an answer is taken over that was not checked here. Names and authors are texts of strangers, sizes
// and addresses can be anything. An entry that cannot be used is left out; an answer that is none of the known form is an AnswerChanged.
import { shortened } from "../../../app/src/document/text.ts";
import { MAX_TEXTURE_TILE_MM } from "../../../app/src/engine/generated/protocol.ts";
import { NET_SURFACE_ID } from "../../../app/src/net-surfaces/types.ts";
import { cleanLine } from "../../../app/src/report/wire.ts";

export const API_HOST = "api.polyhaven.com";
export const FILE_HOST = "dl.polyhaven.org";
export const PICTURE_HOST = "cdn.polyhaven.com";
export const SERVICE_HOSTS: readonly string[] = [API_HOST, FILE_HOST, PICTURE_HOST];

export const LIST_URL = `https://${API_HOST}/assets?type=textures`;
export const filesUrl = (id: string): string => `https://${API_HOST}/files/${id}`;

/** More entries than this are no list of surfaces. */
export const MAX_LIST_ENTRIES = 20_000;
/** The largest picture that is downloaded. One of 1K has a few MB. */
export const MAX_MAP_BYTES = 16 * 1024 * 1024;
const MIN_WIDTH_MM = 1;
const MAX_NAME = 80;
const MAX_AUTHORS = 100;
const MAX_TAGS = 60;

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export class AnswerChanged extends Error {}

/** An entry of the list. */
export interface ListedSurface {
  id: string;
  name: string;
  author: string;
  /** How wide one repeat is in reality, in mm. */
  width: number;
  /** Path of categories in English, e.g. "Wood/Veneer/Oak Veneer". */
  category: string;
  tags: readonly string[];
  downloads: number;
  /** Address of the picture of a ball, or null. */
  ball: string | null;
}

export interface MapFile {
  url: string;
  bytes: number;
  md5: string;
}
export interface MapFiles {
  color: MapFile;
  roughness: MapFile;
  height: MapFile;
  /** Where the surface is metal; null: nowhere. `packed`: the blue part of a picture of three. */
  metal: (MapFile & { packed: boolean }) | null;
}

/** One line of a stranger's text: without control and direction characters and halves of characters, and not longer than `max`. */
const lineOf = (raw: unknown, max: number): string => (typeof raw === "string" ? shortened(cleanLine(raw.slice(0, 4 * max)), max).trim() : "");

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** The address when it is one of the service's own: https, exactly that host, no port, no user. */
function addressAt(raw: unknown, host: string): URL | null {
  if (typeof raw !== "string" || raw.length > 500 || !URL.canParse(raw)) return null;
  const url = new URL(raw);
  return url.protocol === "https:" && url.host === host && url.username === "" && url.password === "" ? url : null;
}

function surfaceOf(id: string, raw: unknown): ListedSurface | null {
  if (!NET_SURFACE_ID.test(id) || !isPlainObject(raw)) return null;
  const size = raw.dimensions;
  // A ground seen from the air can be wider than one repeat may be on a part. It would not have its real size, so it is left out.
  if (!Array.isArray(size) || size.length !== 2 || !size.every((mm) => typeof mm === "number" && mm >= MIN_WIDTH_MM && mm <= MAX_TEXTURE_TILE_MM)) return null;
  const ball = addressAt(raw.thumbnail_url, PICTURE_HOST);
  return {
    id,
    name: lineOf(raw.name, MAX_NAME) || id,
    author: isPlainObject(raw.authors) ? lineOf(Object.keys(raw.authors).slice(0, 5).join(", "), MAX_AUTHORS) : "",
    width: Math.round((size[0] as number) * 10) / 10,
    category: lineOf(raw.category, 200),
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, MAX_TAGS).flatMap((tag) => lineOf(tag, 60) || []) : [],
    downloads: isCount(raw.download_count) ? raw.download_count : 0,
    ball: ball?.pathname.startsWith("/asset_img/thumbs/") ? ball.href : null,
  };
}

/** The list of all surfaces. */
export function parseList(raw: unknown): ListedSurface[] {
  if (!isPlainObject(raw)) throw new AnswerChanged("The list is not an object.");
  const entries = Object.entries(raw);
  if (entries.length > MAX_LIST_ENTRIES) throw new AnswerChanged(`The list has ${entries.length} entries.`);
  const surfaces = entries.flatMap(([id, entry]) => surfaceOf(id, entry) ?? []);
  if (surfaces.length === 0) throw new AnswerChanged("The list has no entry of the known form.");
  return surfaces;
}

function mapOf(files: Record<string, unknown>, map: string): MapFile | null {
  let at: unknown = files[map];
  for (const key of ["1k", "jpg"]) at = isPlainObject(at) ? at[key] : undefined;
  if (at === undefined) return null;
  if (!isPlainObject(at) || !isCount(at.size) || at.size === 0 || typeof at.md5 !== "string" || !/^[0-9a-f]{32}$/i.test(at.md5)) throw new AnswerChanged(`The file of ${map} is not described as expected.`);
  const url = addressAt(at.url, FILE_HOST);
  if (url === null) throw new AnswerChanged(`The file of ${map} is at an unknown address.`);
  return at.size > MAX_MAP_BYTES ? null : { url: url.href, bytes: at.size, md5: at.md5.toLowerCase() };
}

/**
 * The pictures of a surface at 1K; null when it does not have the three it needs. A picture of its own says where it is metal. The packed one ("arm": shade, roughness,
 * metal) is there for wood and stone too, so it is only asked of a surface the service lists as `metallic`.
 */
export function parseFiles(raw: unknown, metallic: boolean): MapFiles | null {
  if (!isPlainObject(raw)) throw new AnswerChanged("The list of files is not an object.");
  const color = mapOf(raw, "Diffuse"), roughness = mapOf(raw, "Rough"), height = mapOf(raw, "Displacement");
  const own = mapOf(raw, "Metal"), packed = own === null && metallic ? mapOf(raw, "arm") : null;
  const metal = own ? { ...own, packed: false } : packed && { ...packed, packed: true };
  return color && roughness && height && { color, roughness, height, metal };
}

const BALL_SIDE = 256;

/** Whether the bytes begin like a WebP picture that stands still and is at most 256 x 256. The page draws it, so its size is known before anything is decoded. */
export function isBallPicture(bytes: Uint8Array): boolean {
  if (bytes.length < 30) return false;
  const text = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (text(0) !== "RIFF" || text(8) !== "WEBP") return false;
  const fits = (width: number, height: number): boolean => width > 0 && height > 0 && width <= BALL_SIDE && height <= BALL_SIDE;
  const still = (at: number): boolean => {
    if (at + 18 > bytes.length) return false;
    const kind = text(at);
    if (kind === "VP8 ") return fits(view.getUint16(at + 14, true) & 0x3fff, view.getUint16(at + 16, true) & 0x3fff);
    if (kind !== "VP8L" || bytes[at + 8] !== 0x2f) return false;
    const packed = view.getUint32(at + 9, true);
    return fits((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
  };
  if (text(12) !== "VP8X") return still(12);
  const three = (at: number): number => view.getUint16(at, true) + (bytes[at + 2]! << 16) + 1;
  // Bit 1 of the flags: an animation.
  if ((bytes[20]! & 2) !== 0 || !fits(three(24), three(27))) return false;
  // The pictures inside say their own size once more.
  let pictures = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const kind = text(at), length = view.getUint32(at + 4, true);
    if (kind === "ANMF") return false;
    if (kind === "VP8 " || kind === "VP8L") {
      if (!still(at)) return false;
      pictures++;
    }
    at += 8 + length + (length % 2);
  }
  return pictures === 1;
}
