// The words of a video that could not be made: the headline, what it means and what helps, and the technical lines under the details. What went wrong with the file
// itself has its words in files/video-failure.ts.
import { VideoFileError } from "../../../files/video-file.ts";
import { videoFailureText, type VideoFailureText } from "../../../files/video-failure.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { Language, MessageKey } from "../../../i18n/types.ts";
import { branding } from "../../../branding.ts";
import type { VideoExportFailure } from "./video-export.ts";

/** The codes of what can fail while the pictures are made. */
export const VIDEO_EXPORT_CODES = {
  format: "HC-VIDEO-009",
  no_encoder: "HC-VIDEO-010",
  encoder_failed: "HC-VIDEO-011",
  render_failed: "HC-VIDEO-012",
  graphics_lost: "HC-VIDEO-013",
  motion_failed: "HC-VIDEO-014",
} as const satisfies Record<Exclude<VideoExportFailure["reason"], "write_failed">, string>;

export function videoExportFailureText(t: Translate, language: Language, name: string, error: VideoExportFailure): VideoFailureText {
  if (error.reason === "write_failed") {
    const { cause } = error;
    return videoFailureText(t, language, cause instanceof VideoFileError ? cause.error : { code: "HC-VIDEO-007", systemCode: "", systemText: error.detail, name });
  }
  const code = VIDEO_EXPORT_CODES[error.reason];
  const key = `steps.video.error.e${code.slice(-3)}`;
  const params = { name, product: branding.name };
  return {
    code,
    headline: t(`${key}.headline` as MessageKey, params),
    details: [
      { kind: "text", text: t(`${key}.text` as MessageKey, params) },
      { kind: "code", text: `${t("steps.video.error.fileLabel")}: ${name}` },
      { kind: "code", text: `${t("steps.video.error.systemLabel")}: ${error.detail}` },
    ],
  };
}
