// The pixels of a picture as a video stores them: BT.709 with limited range, a quarter of the colour resolution. Worked out here and not left to the encoder: from a
// picture in main memory the encoders of the browser engine make full-range ones, and not all of them say so in the file, which then looks too bright and too hard.

/** RGBA to the three planes of I420, one behind the other. Width and height are even. */
export function i420Of(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array<ArrayBuffer> {
  if (width % 2 !== 0 || height % 2 !== 0 || rgba.length !== width * height * 4) throw new RangeError(`No picture of ${width} x ${height} pixels for a video.`);
  const pixels = width * height, out = new Uint8Array(pixels * 1.5);
  // Whole numbers with 16 bits behind the point: 0.2126, 0.7152, 0.0722 scaled to the 219 levels from 16 to 235.
  for (let i = 0, at = 0; i < pixels; i++, at += 4) out[i] = (11966 * rgba[at]! + 40254 * rgba[at + 1]! + 4064 * rgba[at + 2]! + 1_081_344) >> 16;
  // The two differences on 224 levels about 128, of four pixels together (18 bits).
  const row = width * 4;
  let u = pixels, v = pixels + pixels / 4;
  for (let y = 0; y < height; y += 2)
    for (let at = y * row, end = at + row; at < end; at += 8) {
      const r = rgba[at]! + rgba[at + 4]! + rgba[at + row]! + rgba[at + row + 4]!;
      const g = rgba[at + 1]! + rgba[at + 5]! + rgba[at + row + 1]! + rgba[at + row + 5]!;
      const b = rgba[at + 2]! + rgba[at + 6]! + rgba[at + row + 2]! + rgba[at + row + 6]!;
      out[u++] = (-6596 * r - 22189 * g + 28785 * b + 33_685_504) >> 18;
      out[v++] = (28785 * r - 26146 * g - 2639 * b + 33_685_504) >> 18;
    }
  return out;
}

/** What is on the paper as a frame of limited-range pixels, worked out here. The paper is read, so it best lies in main memory (`willReadFrequently`). */
export function pixelFrameOf(paper: OffscreenCanvasRenderingContext2D, timestamp: number, duration: number): VideoFrame {
  const { width, height } = paper.canvas;
  return new VideoFrame(i420Of(paper.getImageData(0, 0, width, height).data, width, height), {
    format: "I420",
    codedWidth: width,
    codedHeight: height,
    timestamp,
    duration,
    colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false },
  });
}

/**
 * The same for a paper on the graphics card, without reading it: the browser engine makes limited-range pixels of those itself, in half the time at 3840 x 2160. Its
 * frames are RGBX there. Without graphics acceleration, or once the engine has moved the canvas to main memory, they are of another format and are worked out here.
 */
export function canvasFrameOf(paper: OffscreenCanvasRenderingContext2D, timestamp: number, duration: number): VideoFrame {
  const frame = new VideoFrame(paper.canvas, { timestamp, duration, alpha: "discard" });
  if (frame.format === "RGBX") return frame;
  frame.close();
  return pixelFrameOf(paper, timestamp, duration);
}
