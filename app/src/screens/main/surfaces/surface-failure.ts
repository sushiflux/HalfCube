// Why a surface was not put on a part, as the notice that stands over the tiles: a picture that cannot be used in the words of its code, anything else with what
// the program answered.
import { commandErrorText } from "../../../commands/common.ts";
import type { CommandError } from "../../../commands/registry.ts";
import { shortened } from "../../../document/text.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { Language } from "../../../i18n/registry.ts";
import { surfacePictureText } from "../../../materials/surface-picture-problem.ts";
import { SURFACE_PICTURE_CODES, type PictureTaken } from "../../../materials/surface-pictures.ts";
import type { ErrorBlock } from "../../../ui/errorText.ts";

export interface SurfaceFailure {
  readonly code: string;
  readonly headline: string;
  readonly details: readonly ErrorBlock[];
}
type Refused = Extract<PictureTaken, { ok: false }>;

export const refusedPicture = (t: Translate, language: Language, name: string, refused: Refused): SurfaceFailure => surfacePictureText(t, language, name, refused);

export function otherFailure(t: Translate, reason: string): SurfaceFailure {
  return { code: "HC-SURFACE-004", headline: t("steps.appearance.failed.headline"), details: [{ kind: "text", text: t("steps.appearance.failed.text") }, { kind: "code", text: reason }] };
}

/** The answer of a command that failed. `name`: the surface or the file it was about. */
export function failedCommand(t: Translate, language: Language, name: string, error: CommandError): SurfaceFailure {
  const details = error.details as { code?: unknown; reason?: unknown; limit?: unknown } | undefined;
  if (Object.values(SURFACE_PICTURE_CODES).some((code) => code === details?.code)) return refusedPicture(t, language, name, { ...details, ok: false } as unknown as Refused);
  if (details?.reason === "limit") return refusedPicture(t, language, name, { ok: false, code: SURFACE_PICTURE_CODES.limit, limit: details.limit } as Refused);
  return otherFailure(t, commandErrorText(t, error));
}

/** The name of a surface made from a file: the name of the file without its ending. */
export const nameOfFile = (file: string): string => shortened(file.replace(/\.[^.]*$/, "").trim() || file, 60);
