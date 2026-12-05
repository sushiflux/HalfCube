// What tells one failure from another in an ErrorNotice. A notice that stays in place while another failure replaces the first (the notice under
// a function dialog is one element for every failure of the command) is keyed by this, so the time in its copied text is the moment the failure
// it shows first appeared, not the first failure's. Pure, so it runs in the unit tests.
import type { ErrorBlock } from "./errorText.ts";

/** One string for what a notice says: headline, code and every block (kind, text, whether it is copy-only). Two notices with the same words are the same failure. */
export function noticeSignature(headline: string, code: string, details: readonly ErrorBlock[]): string {
  return JSON.stringify([headline, code, details.map((b) => [b.kind, b.text, b.copyOnly === true])]);
}
