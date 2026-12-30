// The words for a search or a download that failed (files.netSurface.*), with the technical reason as the part to copy.
import type { Translate } from "../i18n/core.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import type { NetSurfaceError } from "./types.ts";

export function netSurfaceText(t: Translate, { code, systemText }: NetSurfaceError): { code: string; headline: string; details: ErrorBlock[] } {
  const key = `files.netSurface.e${code.slice(-3)}`;
  return { code, headline: t(`${key}.headline` as MessageKey), details: [{ kind: "text", text: t(`${key}.text` as MessageKey) }, { kind: "code", text: systemText }] };
}
