// The surfaces from the net as the list shows them: what the list needs, the words of a search, and sizes of downloads. Pure.
import type { NetFind, NetSurfaces } from "../../../net-surfaces/net-surfaces.ts";
import type { NetSurfaceGroup } from "../../../net-surfaces/types.ts";
import { shortened } from "../../../document/text.ts";

export interface NetOffer {
  /** Searches, and keeps what was found. */
  readonly finder: NetSurfaces;
  /** Downloads; the window has its own, because it only previews. */
  readonly loader: Pick<NetSurfaces, "getState" | "subscribe" | "cancelLoad">;
  /** The value of a find in the marks of the list; null: it is nowhere yet. */
  readonly valueOf: (find: NetFind) => string | null;
  readonly inProject: (find: NetFind) => boolean;
  readonly onTake: (find: NetFind) => void;
}

const NET_VALUE = "net:";
export const netValue = (id: string): string => `${NET_VALUE}${id}`;
export const netIdOf = (value: string): string | null => (value.startsWith(NET_VALUE) ? value.slice(NET_VALUE.length) : null);

/** What a search is for, in the words of the user: the text, the kind, or both; empty: anything. A long text is shortened, the field shows it whole. */
export const searchWords = (query: string, kind: string): string => {
  const text = query.trim(), short = shortened(text, 28);
  return [short === text ? text : `${short.trimEnd()}…`, kind].filter(Boolean).join(" · ");
};
export const groupOf = (kind: string): NetSurfaceGroup | null => (kind === "" ? null : (kind as NetSurfaceGroup));

/** Megabytes with one decimal, never 0. */
export const megabytes = (bytes: number, comma: boolean): string => Math.max(0.1, bytes / 1e6).toFixed(1).replace(".", comma ? "," : ".");
/** What is there of a download, on the same scale; 0 before the first part. */
export const loadedText = (bytes: number, comma: boolean): string => (bytes / 1e6).toFixed(1).replace(".", comma ? "," : ".");
