// The contract of "surfaces from the net" between the main process (desktop/src/net-surfaces/) and the page. The page never names an address: it hands over the words
// the user typed or the id of a find, and the main process asks the one service there is, Poly Haven (polyhaven.com, everything there is CC0). Nothing is asked for
// before the user searches. The words stay on this computer: the main process fetches the service's whole list and searches in it.
import { branding } from "../branding.ts";

export const IPC_NET_SURFACES_SEARCH = `${branding.slug}:net-surfaces-search`;
export const IPC_NET_SURFACES_LOAD = `${branding.slug}:net-surfaces-load`;
export const IPC_NET_SURFACES_CANCEL = `${branding.slug}:net-surfaces-cancel`;
export const IPC_NET_SURFACES_PROGRESS = `${branding.slug}:net-surfaces-progress`;

/** The groups of the shipped surfaces (surfaces.json); a search can be narrowed to one of them. */
export const NET_SURFACE_GROUPS = ["wood", "soft", "metal", "stone", "other"] as const;
export type NetSurfaceGroup = (typeof NET_SURFACE_GROUPS)[number];

/** The longest search text; the page cuts a longer one. */
export const MAX_NET_QUERY = 100;
/** An id of the service. */
export const NET_SURFACE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface NetSearchRequest {
  /** What the user typed, in any language of the program. Empty: everything, the most used first. */
  query: string;
  group: NetSurfaceGroup | null;
  /** 0, or `next` of the answer before. */
  from: number;
}

export interface NetFound {
  id: string;
  /** English, as the service names it. */
  name: string;
  author: string;
  /** What is downloaded when it is used: the three pictures together, and the one that says where it is metal when there is one. */
  bytes: number;
  /** How wide one repeat is in reality, in mm, as the service says. It is laid on the part at this size. */
  width: number;
  /** The same as `width`. */
  realWidth: number;
  /** A picture of a ball with the surface on it (WebP, at most 256 x 256, transparent around it); null when it could not be had. */
  ball: Uint8Array<ArrayBuffer> | null;
}

/**
 * HC-SURFACE-005 no connection, -006 the service does not answer as it should (gone, busy, too slow), -007 its answer has another form than this version of the program
 * knows, -008 a downloaded picture is not the one the service lists, -009 an answer is larger than anything the program takes, -010 the program's own part failed, -011 so much
 * was asked for within a minute that the program takes a break.
 */
export const NET_SURFACE_CODES = {
  offline: "HC-SURFACE-005",
  service: "HC-SURFACE-006",
  changed: "HC-SURFACE-007",
  checksum: "HC-SURFACE-008",
  tooLarge: "HC-SURFACE-009",
  internal: "HC-SURFACE-010",
  tooMany: "HC-SURFACE-011",
} as const;
export type NetSurfaceCode = (typeof NET_SURFACE_CODES)[keyof typeof NET_SURFACE_CODES];

export interface NetSurfaceError {
  code: NetSurfaceCode;
  /** The technical reason in English, e.g. "net::ERR_INTERNET_DISCONNECTED" or "HTTP 503". */
  systemText: string;
}

type Failed = { kind: "failed"; error: NetSurfaceError } | { kind: "cancelled" };
/** `next`: where the following finds start, null when there are no more. */
export type NetSearchResult = { kind: "found"; finds: NetFound[]; next: number | null } | Failed;
/**
 * A picture that says where the surface is metal: only its average is used, it does not go into the project. `packed`: three pictures in one, and the metal is the blue
 * part; otherwise it is grey.
 */
export interface NetMetalPicture {
  file: Uint8Array<ArrayBuffer>;
  packed: boolean;
}
/** The pictures as files (JPEG), checked against the checksums of the service. `metal`: null for a surface that has none, which is no metal. */
export type NetLoadResult = { kind: "loaded"; color: Uint8Array<ArrayBuffer>; roughness: Uint8Array<ArrayBuffer>; height: Uint8Array<ArrayBuffer>; metal: NetMetalPicture | null } | Failed;

/** How far the running search or download is. `total` can still grow in a search. */
export interface NetProgress {
  of: "search" | "load";
  done: number;
  total: number;
}

export interface NetSurfacesBridge {
  /** A new search cancels the one that runs. */
  search(request: NetSearchRequest): Promise<NetSearchResult>;
  /** Only the id of a find of this session is taken. A new download cancels the one that runs. */
  load(id: string): Promise<NetLoadResult>;
  /** The running search or download answers "cancelled". Does nothing when none runs. */
  cancel(what: NetProgress["of"]): Promise<void>;
  onProgress(listener: (progress: NetProgress) => void): () => void;
}
