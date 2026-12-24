// What the video run needs from an encoder. webcodecs.ts implements it with the encoders of the browser engine; the tests
// use a fake one.

/** The encoder of the graphics card, or the one that runs on the processor. */
export type EncoderKind = "hardware" | "software";

export interface EncoderSettings {
  width: number;
  height: number;
  fps: number;
  /** Bits per second. */
  bitrate: number;
  /** H.264 codec name with profile and level, e.g. "avc1.640028". */
  codec: string;
}

/** One encoded picture, in the order the encoder emits them. */
export interface EncodedPicture {
  /** The H.264 units of the picture, each with its length before it. */
  data: Uint8Array;
  timestampUs: number;
  key: boolean;
  /** The decoder configuration record (avcC); comes with the first picture at least. */
  configuration?: Uint8Array | undefined;
}

export interface EncoderEvents {
  picture(picture: EncodedPicture): void;
  /** The encoder has failed and will not emit anything more. */
  error(error: unknown): void;
}

export interface PictureEncoder<F> {
  /** Takes over what it needs from the frame; the caller closes the frame right after. */
  encode(frame: F, keyFrame: boolean): void;
  /** Resolves once every picture handed in so far has been emitted. Encoding can go on afterwards. */
  flush(): Promise<void>;
  close(): void;
}

/** Sets up an encoder of one kind; null when this computer has none for these settings. */
export type EncoderFactory<F> = (kind: EncoderKind, settings: EncoderSettings, events: EncoderEvents) => Promise<PictureEncoder<F> | null>;
