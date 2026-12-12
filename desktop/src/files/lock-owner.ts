// Who holds a lock file, without saying who it is.
//
// The lock file next to a project (~$<name>.lock, file-service.ts) used to carry the Windows user name and the computer
// name in plain text (format 1). A project folder is often shared (network drive, synced cloud folder, a USB stick that
// travels), so everyone who could see the folder could read who works on what and on which computer. Format 2 carries
// none of that. It keeps what the lock is for:
//
//   - the owner must recognise its own lock: a lock left behind by a crash of this very user on this very computer is
//     taken over silently (its process is gone), and a second program of the same user on the same computer is named as
//     such;
//   - everybody else sees that someone else holds it, and since when.
//
// The owner mark does both. It is an HMAC-SHA256 over the user name, the computer name, the process id and the time of
// the lock, keyed with a random 256-bit secret that never leaves the user's data folder (lock-key, created once). Only
// the holder of that secret can compute the mark, so:
//
//   - the program recognises its own locks by computing the mark again with its own user, computer and key;
//   - nobody else can test a guess ("is this my colleague on that computer?"): without the key every mark is equally
//     likely, however small the set of possible names is (a plain hash of the names could be checked against them);
//   - two lock files of the same person cannot be linked: the time of the lock is part of every mark.
//
// What a format 2 lock file shows in plain text: the program name, a process id (a number of the holder's computer,
// needed to see that a crashed holder's process is gone) and the time of opening. A user data folder that roams to
// another computer (roaming profile) takes the key along; the computer name in the mark keeps such a lock foreign there.
import { createHmac, randomBytes } from "node:crypto";
import { constants, closeSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/** Bytes of the secret key (HMAC-SHA256 takes up to 64 without hashing; 32 is its full strength). */
export const LOCK_KEY_BYTES = 32;

/** What goes into the owner mark. The computer name is compared without case (Windows names are case-insensitive). */
export interface OwnerFields {
  user: string;
  host: string;
  pid: number;
  since: string;
}

/**
 * The owner mark of a lock: base64url of HMAC-SHA256(key, a fixed tag and the fields). The tag (without the product name,
 * so a rename keeps old locks recognisable) binds the mark to this use
 * of the key; the fields are length-prefixed (JSON), so no two field sets give the same input.
 */
export function ownerMark(key: Uint8Array, fields: OwnerFields): string {
  const input = JSON.stringify(["lock-owner/2", fields.user, fields.host.toLowerCase(), fields.pid, fields.since]);
  return createHmac("sha256", key).update(input, "utf8").digest("base64url");
}

/** Whether a mark is a well-formed owner mark (43 characters of base64url: 32 bytes). */
export function isOwnerMark(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Compares two marks in constant time (a mark is no secret, but the comparison should not hint at one either). */
export function sameMark(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The content of a key file: 64 lower-case hex digits (a trailing line break is allowed). */
const KEY_TEXT = /^[0-9a-f]{64}$/;

type KeyFile = { kind: "key"; key: Uint8Array } | { kind: "missing" } | { kind: "invalid" } | { kind: "unreadable"; error: unknown };

function readKeyFile(path: string): KeyFile {
  try {
    const text = readFileSync(path, "utf8").trim();
    return KEY_TEXT.test(text) ? { kind: "key", key: new Uint8Array(Buffer.from(text, "hex")) } : { kind: "invalid" };
  } catch (error) {
    return (error as { code?: string }).code === "ENOENT" ? { kind: "missing" } : { kind: "unreadable", error };
  }
}

/** Writes `key` to a fresh file next to `path` (exclusive, owner-only where the system has modes, flushed); returns its path. */
function writeTempKey(path: string, key: Uint8Array): string {
  const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  try {
    writeSync(fd, `${Buffer.from(key).toString("hex")}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return temp;
}

/**
 * Reads the secret key from `path`, creating it first when it is missing (once per user data folder) and replacing it when
 * it is empty or damaged. A key file is never written in place: the key goes to a temporary file next to it, which is then
 * published in one step, so no program ever reads a half-written key (a crash while writing used to leave an empty file,
 * and an empty file was kept for good: every later run then had its own key and took its own old locks for foreign ones).
 *
 *   - missing: published with a hard link, which fails when another program published one in between; then that one is used,
 *     so two programs starting at once agree on one key. Where the file system has no hard links, a rename publishes it.
 *   - empty or damaged: replaced with a rename (atomic on the same volume), then read back: if another program replaced it at
 *     the same moment, the file that won is the key from now on. Locks made with the lost key count as foreign (the user is
 *     asked, as for anyone else's lock); `problem` says so for the log.
 *   - unreadable (no access, a folder in its place) or not writable: a key for this run only, and `problem` says why. The
 *     program's own locks still work while it runs; only a lock left behind by a crash is no longer recognised as its own
 *     after a restart.
 *
 * The file is readable for its owner only where the system has modes. `problem` is an operator log line (German, like the
 * others), null when everything was in order.
 */
export function loadOrCreateLockKey(path: string): { key: Uint8Array; problem: string | null } {
  const found = readKeyFile(path);
  if (found.kind === "key") return { key: found.key, problem: null };
  if (found.kind === "unreadable") {
    return { key: new Uint8Array(randomBytes(LOCK_KEY_BYTES)), problem: `Die Schlüsseldatei ${path} ist nicht lesbar (${String(found.error)}); für diesen Lauf gilt ein eigener Schlüssel.` };
  }
  const key = new Uint8Array(randomBytes(LOCK_KEY_BYTES));
  const replaced = `Die Schlüsseldatei ${path} war leer oder beschädigt und ist durch einen neuen Schlüssel ersetzt; Sperren aus früheren Läufen gelten jetzt als fremd.`;
  let temp: string | null = null;
  try {
    mkdirSync(dirname(path), { recursive: true });
    temp = writeTempKey(path, key);
    if (found.kind === "missing") {
      try {
        linkSync(temp, path);
        return { key, problem: null };
      } catch (error) {
        if ((error as { code?: string }).code === "EEXIST") {
          // Another program published its key in between: use that one.
          const theirs = readKeyFile(path);
          if (theirs.kind === "key") return { key: theirs.key, problem: null };
          // Theirs is damaged too (a program older than the atomic write crashed while writing): replace it below.
        } else if (!["EPERM", "ENOTSUP", "ENOSYS", "EXDEV"].includes((error as { code?: string }).code ?? "")) {
          throw error;
        }
        // No hard links on this file system (FAT, some network shares): publish with a rename below.
      }
    }
    renameSync(temp, path);
    temp = null;
    const now = readKeyFile(path);
    return { key: now.kind === "key" ? now.key : key, problem: found.kind === "invalid" ? replaced : null };
  } catch (error) {
    return { key, problem: `Die Schlüsseldatei ${path} lässt sich nicht anlegen (${String(error)}); für diesen Lauf gilt ein eigener Schlüssel.` };
  } finally {
    if (temp !== null) {
      try {
        unlinkSync(temp);
      } catch {
        // a temporary file left behind does no harm; the next run does not read it
      }
    }
  }
}
