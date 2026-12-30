// A stand-in for the main process's side of "surfaces from the net": no net, answers when the test says so.
import type { NetFound, NetLoadResult, NetProgress, NetSearchRequest, NetSearchResult, NetSurfacesBridge } from "../../../app/src/net-surfaces/types.ts";
import { asFile, checker, hills } from "../surfaces/patterns.ts";

export const found = (id: string, more: Partial<NetFound> = {}): NetFound => ({ id, name: `Surface ${id}`, author: "Somebody", bytes: 1_500_000, width: 1830, realWidth: 1830, ball: new Uint8Array([1, 2, 3]), ...more });

export class FakeNetBridge implements NetSurfacesBridge {
  readonly searches: { request: NetSearchRequest; answer: (r: NetSearchResult) => void; fail: (e: Error) => void }[] = [];
  readonly loads: { id: string; answer: (r: NetLoadResult) => void; fail: (e: Error) => void }[] = [];
  readonly cancelled: string[] = [];
  private readonly listeners = new Set<(p: NetProgress) => void>();

  search(request: NetSearchRequest): Promise<NetSearchResult> {
    return new Promise((answer, fail) => void this.searches.push({ request, answer, fail }));
  }
  load(id: string): Promise<NetLoadResult> {
    return new Promise((answer, fail) => void this.loads.push({ id, answer, fail }));
  }
  /** As the main process does: what runs answers "cancelled". */
  cancel(what: NetProgress["of"]): Promise<void> {
    this.cancelled.push(what);
    (what === "search" ? this.searches : this.loads).at(-1)?.answer({ kind: "cancelled" });
    return Promise.resolve();
  }
  onProgress(listener: (p: NetProgress) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  tell(progress: NetProgress): void {
    for (const l of this.listeners) l(progress);
  }
}

/** Three small pictures as a download brings them. */
export async function loaded(): Promise<Extract<NetLoadResult, { kind: "loaded" }>> {
  const [color, roughness, height] = [await asFile(checker(32)), await asFile(hills(32)), await asFile(checker(16))];
  return { kind: "loaded", color: new Uint8Array(color.bytes), roughness: new Uint8Array(roughness.bytes), height: new Uint8Array(height.bytes), metal: null };
}
