// Packing a document into the bytes of a .hcube file through the engine (document.pack). The engine writes the manifest and
// the digest; this side only sends the canonical history.json text (and, optionally, a thumbnail PNG) and gets the
// container back. Used by the autosave; an explicit save packs the same way.
import type { EngineClient } from "../engine/client.ts";
import { MAX_HISTORY_BYTES, MAX_THUMBNAIL_BYTES, PAYLOAD_ALIGNMENT } from "../engine/generated/protocol.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { withCurrentFormat } from "../document/create.ts";
import { serializeDocument } from "../document/validate.ts";

const alignUp = (n: number): number => Math.ceil(n / PAYLOAD_ALIGNMENT) * PAYLOAD_ALIGNMENT;

/**
 * Packs the document as it is at the moment of the call (the history text is made before the first await). Throws with a
 * complete cause when the history or the thumbnail exceeds the protocol limits, when the engine refuses or is not running
 * (the engine's own error), or when its answer is not a container. The thumbnail may be left out (autosave). A document of an older format version is written with the current one.
 */
export async function packDocument(client: Pick<EngineClient, "request">, doc: HalfCubeDocument, thumbnail?: Uint8Array): Promise<Uint8Array> {
  const history = new TextEncoder().encode(serializeDocument(withCurrentFormat(doc)));
  if (history.byteLength > MAX_HISTORY_BYTES) throw new Error(`The document history has ${history.byteLength} bytes; at most ${MAX_HISTORY_BYTES} bytes can be saved.`);
  if (thumbnail && thumbnail.byteLength > MAX_THUMBNAIL_BYTES) throw new Error(`The thumbnail has ${thumbnail.byteLength} bytes; at most ${MAX_THUMBNAIL_BYTES} bytes are allowed.`);

  const thumbnailOffset = alignUp(history.byteLength);
  const payload = new Uint8Array(thumbnail ? thumbnailOffset + thumbnail.byteLength : history.byteLength);
  payload.set(history, 0);
  if (thumbnail) payload.set(thumbnail, thumbnailOffset);

  const { message, payload: answer } = await client.request(
    {
      type: "document.pack",
      history: { offset: 0, byteLength: history.byteLength },
      ...(thumbnail ? { thumbnail: { offset: thumbnailOffset, byteLength: thumbnail.byteLength } } : {}),
    },
    { payload: payload.buffer },
  ).reply;
  const { offset, byteLength } = message.file;
  if (!answer || offset < 0 || byteLength <= 0 || offset + byteLength > answer.byteLength) {
    throw new Error("The engine's answer to document.pack carries no valid container.");
  }
  return new Uint8Array(answer.slice(offset, offset + byteLength));
}
