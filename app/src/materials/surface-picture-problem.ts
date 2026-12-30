// The words for a file that cannot be used as the picture of a surface (files.surfacePicture.*).
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { limitValues } from "../files/problem.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import type { PictureTaken } from "./surface-pictures.ts";

/** `name`: the file as the user knows it. */
export function surfacePictureText(t: Translate, language: Language, name: string, refused: Extract<PictureTaken, { ok: false }>): { code: string; headline: string; details: ErrorBlock[] } {
  // Not the picture is too large but the project with it.
  if (refused.code === "HC-SURFACE-002" && refused.limit.what === "fileBytes") {
    const sizes = { name, ...limitValues(refused.limit, language) };
    return { code: refused.code, headline: t("files.surfacePicture.projectFull.headline", sizes), details: [{ kind: "text", text: t("files.surfacePicture.projectFull.text", sizes) }] };
  }
  const key = `files.surfacePicture.e${refused.code.slice(-3)}`;
  const params = { name, ...(refused.code === "HC-SURFACE-002" ? { what: t(`files.limit.${refused.limit.what}` as MessageKey), ...limitValues(refused.limit, language) } : { what: "", actual: "", allowed: "" }) };
  return { code: refused.code, headline: t(`${key}.headline` as MessageKey, params), details: [{ kind: "text", text: t(`${key}.text` as MessageKey, params) }] };
}
