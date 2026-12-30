// The encoders of the browser engine (WebCodecs) behind the interface of encoder.ts. The only file of the video output that
// needs WebCodecs.
import type { EncoderFactory, EncoderKind, EncoderSettings } from "./encoder.ts";
import { H264Error } from "./h264.ts";

/** The configuration of one kind of encoder. */
export function webCodecsConfig(kind: EncoderKind, settings: EncoderSettings): VideoEncoderConfig {
  return {
    codec: settings.codec,
    width: settings.width,
    height: settings.height,
    framerate: settings.fps,
    bitrate: settings.bitrate,
    bitrateMode: "variable",
    // Every picture counts and none is shown live: never drop one to keep up.
    latencyMode: "quality",
    hardwareAcceleration: kind === "hardware" ? "prefer-hardware" : "prefer-software",
    // Units with their length before them and the parameter sets apart, which is how an MP4 file stores H.264.
    avc: { format: "avc" },
  };
}

const bytesOf = (source: AllowSharedBufferSource): Uint8Array =>
  ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice() : new Uint8Array(source).slice();

export function webCodecsEncoders(api: typeof VideoEncoder = VideoEncoder): EncoderFactory<VideoFrame> {
  return async (kind, settings, events) => {
    const config = webCodecsConfig(kind, settings);
    const support = await api.isConfigSupported(config);
    if (support.supported !== true) return null;
    const encoder = new api({
      output: (chunk, metadata) => {
        try {
          // Encoders of graphics cards do not write it into the pictures themselves, so this is the only place to notice it: the video would be too bright.
          if (metadata?.decoderConfig?.colorSpace?.fullRange === true) throw new H264Error("The encoder writes full-range pictures.");
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          const description = metadata?.decoderConfig?.description;
          events.picture({ data, timestampUs: chunk.timestamp, key: chunk.type === "key", configuration: description === undefined ? undefined : bytesOf(description) });
        } catch (error) {
          events.error(error);
        }
      },
      error: (error) => events.error(error),
    });
    encoder.configure(config);
    return {
      encode: (frame, keyFrame) => encoder.encode(frame, { keyFrame }),
      flush: () => encoder.flush(),
      close: () => {
        // An encoder that failed has closed itself; closing it again would throw.
        if (encoder.state !== "closed") encoder.close();
      },
    };
  };
}
