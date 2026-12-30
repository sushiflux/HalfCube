// Several files of one output into one folder: the user chooses the folder once, is asked once about the files that are there already, and what goes wrong with one
// file does not keep the others from being saved. Nothing here shows anything.
import type { ExportBridge, ExportError, ExportFormatId } from "../../../../files/export-types.ts";

export interface FileFailure {
  readonly name: string;
  /** What is wrong, in the words of the screen. */
  readonly reason: string;
  readonly code: string;
  /** What the system or the writer says, for the details. */
  readonly detail: string;
}

export type SeveralOutcome =
  /** The user closed the folder dialog, or did not want to replace what is there: nothing is written. */
  | { readonly kind: "cancelled" }
  /** The folder cannot be used. */
  | { readonly kind: "refused"; readonly error: ExportError }
  | { readonly kind: "done"; readonly folder: string; readonly saved: number; readonly failed: readonly FileFailure[]; /** Ended by the user before the last file. */ readonly stopped: boolean };

export interface SeveralInput {
  readonly bridge: Required<Pick<ExportBridge, "chooseFolder" | "savePart">>;
  readonly format: ExportFormatId;
  /** The names of the files in the order they are made. */
  readonly names: readonly string[];
  /** The title of the folder dialog. */
  readonly title: string;
  /** Whether these files of the folder may be replaced. Asked once, only when there are some. */
  readonly agree: (existing: readonly string[], folder: string) => Promise<boolean>;
  /** Makes the content of a file. What it throws is the failure of this file. */
  readonly make: (index: number) => Promise<Uint8Array>;
  /** The words for a file that could not be made, one that could not be written and one that has come into the folder in the meantime. */
  readonly words: {
    readonly made: (error: unknown) => Omit<FileFailure, "name">;
    readonly written: (error: ExportError) => Omit<FileFailure, "name">;
    readonly appeared: (path: string) => Omit<FileFailure, "name">;
  };
  readonly onSaved?: () => void;
  readonly signal: AbortSignal;
}

export async function saveSeveral({ bridge, format, names, title, agree, make, words, onSaved, signal }: SeveralInput): Promise<SeveralOutcome> {
  const chosen = await bridge.chooseFolder({ format, names: [...names], labels: { title } });
  if (chosen.kind === "cancelled") return chosen;
  if (chosen.kind === "error") return { kind: "refused", error: chosen.error };
  const { ticket, displayPath: folder } = chosen;
  const existing = new Set(chosen.existing);
  if (existing.size > 0 && !(await agree(names.filter((_, i) => existing.has(i)), folder))) return { kind: "cancelled" };
  const failed: FileFailure[] = [];
  let saved = 0;
  for (const [index, name] of names.entries()) {
    if (signal.aborted) return { kind: "done", folder, saved, failed, stopped: true };
    let bytes: Uint8Array;
    try {
      bytes = await make(index);
    } catch (error) {
      // Stopped while this file was made: that is no failure of the file.
      if (signal.aborted) continue;
      failed.push({ name, ...words.made(error) });
      continue;
    }
    if (signal.aborted) continue;
    try {
      const result = await bridge.savePart({ ticket, index, bytes, replace: existing.has(index) });
      if (result.kind === "saved") {
        saved++;
        onSaved?.();
      } else failed.push({ name, ...(result.kind === "exists" ? words.appeared(result.displayPath) : words.written(result.error)) });
    } catch (error) {
      failed.push({ name, ...words.made(error) });
    }
  }
  return { kind: "done", folder, saved, failed, stopped: signal.aborted && saved + failed.length < names.length };
}
