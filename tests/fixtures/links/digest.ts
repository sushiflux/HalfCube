import { createHash } from "node:crypto";

/** The digest of a text, as a link holds it. */
export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
