// The two actions an autosave scheduler needs for one document (autosave.ts): write the recovery entry and delete it. The
// scheduler decides when; this decides what goes over the bridge. The document id names the entry in the main process.
import type { HalfCubeDocument } from "../document/types.ts";
import type { AutosaveOptions } from "./autosave.ts";
import type { RecoveryBridge } from "./types.ts";

export interface RecoveryWriterOptions {
  recovery: Pick<RecoveryBridge, "write" | "discard">;
  /** The document id: see newRecoveryId. One entry per id, kept for as long as the document is open. */
  id: string;
  /** The document as it is now, with the counters to write (DocumentStore.snapshotToWrite). */
  getDocument: () => HalfCubeDocument;
  /** The name the title bar shows ("Halter.hcube", "Unbenannt"). */
  getDisplayName: () => string;
  /** The token of the file the document was saved to or opened from; null while it was never saved. */
  getToken: () => string | null;
  /** Packs the document without a thumbnail (backup-pack.ts). */
  pack: (doc: HalfCubeDocument) => Promise<Uint8Array>;
}

/** A fresh document id for the recovery entries: 36 characters, the shape the main process accepts. */
export function newRecoveryId(): string {
  return globalThis.crypto.randomUUID();
}

export function createRecoveryWriter(options: RecoveryWriterOptions): Pick<AutosaveOptions, "write" | "discard"> {
  return {
    async write() {
      // Captured before the first await: edits made while the engine packs belong to the next write.
      const doc = options.getDocument();
      const displayName = options.getDisplayName();
      const bytes = await options.pack(doc);
      const size = bytes.byteLength;
      const result = await options.recovery.write({ id: options.id, displayName, token: options.getToken(), bytes });
      return result.kind === "written" ? { ok: true, bytes: size } : { ok: false, error: result.error };
    },
    async discard() {
      const result = await options.recovery.discard(options.id);
      if (result.kind === "error") throw new Error(`${result.error.code}: ${result.error.systemText}`);
    },
  };
}
