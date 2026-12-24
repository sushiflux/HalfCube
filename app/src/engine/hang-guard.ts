// Guard against restart loops: work that hung or ended the engine twice is not sent again in this program run.
//
// Why: after a hang or crash the session restarts the engine and the requesters send their work again (ModelSync sends
// the current document after every restart). A document whose computation never finishes would restart the engine
// forever. The guard counts strikes per fingerprint, the content of the command without its request id, the
// model revision and the meshes the window holds, so the same document gives the same value after closing and reopening it and any change (undo
// included) gives another one. The first strike may be chance (a busy PC); the second with the same content is not.
//
// A stop the user asked for (a cancel the engine did not obey in time) is no strike: the cancelled state is never sent again by
// itself (ModelSync, the sketch editor and the file flow see to that), so it cannot start a restart loop, and two impatient
// cancels must not lock a document that merely computes slowly. Its cause is still written into the record (note) for the
// report; the same content hanging later without a cancel counts as usual.
//
// The checksum is two FNV-1a-32 runs with different offsets over the UTF-16 code units of the JSON text plus the binary
// payload, written out as 16 hex digits. It only has to tell documents apart, not resist an attacker.

/** How often the same work may stop the engine before it is refused. */
export const HANG_GUARD_THRESHOLD = 2;

/** Why the engine stopped while working on a command. */
export interface StrikeCause {
  kind: "exit" | "hang" | "error";
  /** The user had cancelled the command and the engine did not stop in time. */
  userCancelled: boolean;
  /** Complete English cause from the exit report. */
  message: string;
}

export interface StrikeRecord {
  fingerprint: string;
  type: string;
  strikes: number;
  causes: StrikeCause[];
}

const FNV_PRIME = 0x01000193;
const OFFSET_A = 0x811c9dc5;
// Any other offset gives an independent second run; this one is the FNV offset with its bits reversed.
const OFFSET_B = 0xa3b9c881;

function fnvText(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), FNV_PRIME);
    h = Math.imul(h ^ (c >>> 8), FNV_PRIME);
  }
  return h >>> 0;
}

function fnvBytes(hash: number, bytes: Uint8Array): number {
  let h = hash;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, FNV_PRIME);
  return h >>> 0;
}

const hex8 = (n: number) => n.toString(16).padStart(8, "0");

/**
 * Fingerprint of a command: its JSON without `id`, `revision`, `heldMeshes` and `omitHeldBodies` (what need not be sent again changes with
 * every answer and says nothing about the work), plus the binary payload when there is one. Key order follows the command object; requesters
 * build their commands the same way each time.
 */
export function fingerprint(command: object, payload?: ArrayBuffer | null): string {
  const { id: _id, revision: _revision, heldMeshes: _held, omitHeldBodies: _omit, ...content } = command as Record<string, unknown>;
  const text = JSON.stringify(content);
  let a = fnvText(OFFSET_A, text);
  let b = fnvText(OFFSET_B, text);
  if (payload && payload.byteLength > 0) {
    const bytes = new Uint8Array(payload);
    a = fnvBytes(a, bytes);
    b = fnvBytes(b, bytes);
  }
  return hex8(a) + hex8(b);
}

export class HangGuard {
  private readonly records = new Map<string, StrikeRecord>();
  private readonly threshold: number;
  /** Records with at least one strike; requests are fingerprinted only while there is one. */
  private struck = 0;

  constructor(threshold = HANG_GUARD_THRESHOLD) {
    this.threshold = threshold;
  }

  /** Nothing has struck yet (noted causes do not count): requests need not be fingerprinted at all. */
  get empty(): boolean {
    return this.struck === 0;
  }

  /** Counts one strike and returns the updated record. */
  strike(fp: string, type: string, cause: StrikeCause): StrikeRecord {
    const old = this.records.get(fp);
    if (!old || old.strikes === 0) this.struck++;
    const record: StrikeRecord = old
      ? { ...old, strikes: old.strikes + 1, causes: [...old.causes, cause] }
      : { fingerprint: fp, type, strikes: 1, causes: [cause] };
    this.records.set(fp, record);
    return record;
  }

  /**
   * Writes the cause of a stop the user asked for into the record without counting a strike, and returns the record (strikes
   * as before, 0 for new content). Costs nothing for the lock: it neither locks nor makes the guard non-empty.
   */
  note(fp: string, type: string, cause: StrikeCause): StrikeRecord {
    const old = this.records.get(fp);
    const record: StrikeRecord = old ? { ...old, causes: [...old.causes, cause] } : { fingerprint: fp, type, strikes: 0, causes: [cause] };
    this.records.set(fp, record);
    return record;
  }

  /** The record of a fingerprint that has reached the threshold, otherwise undefined. */
  locked(fp: string): StrikeRecord | undefined {
    const record = this.records.get(fp);
    return record && record.strikes >= this.threshold ? record : undefined;
  }

  /** Strikes of a fingerprint so far (0 when none). */
  strikes(fp: string): number {
    return this.records.get(fp)?.strikes ?? 0;
  }
}
