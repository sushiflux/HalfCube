// A picture the user chooses as logo: PNG or JPEG, shrunk until it is within the limits of a logo. A picture that already fits is taken as it is, unless a camera
// wrote that it has to be turned: then it is drawn upright, since not every output turns it.
import { MAX_DRAWING_LOGO_BYTES, MAX_DRAWING_LOGO_PIXELS } from "../../../../engine/generated/protocol.ts";
import { jpegOrientation, pictureHeader } from "../../../../materials/picture-file.ts";

export type LogoType = "png" | "jpeg";

export type PreparedLogo = { ok: true; bytes: Uint8Array; type: LogoType; width: number; height: number } | { ok: false; reason: "notAPicture" | "damaged" };

/** Draws the picture at another size and writes it as a file of the same type. */
export type ShrinkPicture = (file: Uint8Array, type: LogoType, width: number, height: number) => Promise<Uint8Array>;

/** The size within the longest side allowed, keeping the proportions. */
export function fitWithin(width: number, height: number, most: number = MAX_DRAWING_LOGO_PIXELS): { width: number; height: number } {
  const factor = Math.min(1, most / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) };
}

export const shrinkInPage: ShrinkPicture = async (file, type, width, height) => {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(file)], { type: `image/${type}` }), { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
  try {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: `image/${type}`, quality: 0.9 });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
};

export async function prepareLogo(file: Uint8Array, shrink: ShrinkPicture = shrinkInPage): Promise<PreparedLogo> {
  const header = pictureHeader(file);
  if (!header) return { ok: false, reason: "notAPicture" };
  const { type } = header;
  const orientation = type === "jpeg" ? jpegOrientation(file) : 1;
  if (orientation === 1 && file.byteLength <= MAX_DRAWING_LOGO_BYTES && Math.max(header.width, header.height) <= MAX_DRAWING_LOGO_PIXELS) return { ok: true, bytes: file, type, width: header.width, height: header.height };
  // The decoder turns the picture as the camera says; from 5 on width and height change places.
  let size = orientation >= 5 ? fitWithin(header.height, header.width) : fitWithin(header.width, header.height);
  try {
    // Each step is smaller, so a picture that packs badly ends within the limit of bytes too.
    for (;;) {
      const bytes = await shrink(file, type, size.width, size.height);
      if (bytes.byteLength <= MAX_DRAWING_LOGO_BYTES) return { ok: true, bytes, type, ...size };
      if (Math.max(size.width, size.height) <= 64) return { ok: false, reason: "damaged" };
      size = fitWithin(size.width, size.height, Math.floor(Math.max(size.width, size.height) * 0.75));
    }
  } catch {
    return { ok: false, reason: "damaged" };
  }
}
