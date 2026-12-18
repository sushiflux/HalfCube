// The error codes shown last in this run, newest first, for the line "recent error codes" of a report. Only codes, never texts, and only in memory.
const CODE = /^HC-[A-Z0-9]+-[A-Za-z0-9_]{1,40}$/;
const LIMIT = 5;

let codes: readonly string[] = [];

/** Remembers the code of an error the user saw. Anything that is not a code of the program is ignored. */
export function rememberCode(code: string): void {
  if (!CODE.test(code) || codes[0] === code) return;
  codes = [code, ...codes.filter((c) => c !== code)].slice(0, LIMIT);
}

export const recentCodes = (): readonly string[] => codes;

export function forgetCodes(): void {
  codes = [];
}
