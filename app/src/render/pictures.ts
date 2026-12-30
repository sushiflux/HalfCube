// The rendered pictures of the open project. They belong to the project file and not to the document: undo does not touch them, and the automatic backup
// does not carry them (a few pictures weigh more than everything else in a project). A picture stays until it is deleted.
import { MAX_PICTURE_BYTES, MAX_PICTURES_BYTES, MAX_PROJECT_PICTURES, type ProjectPicture as PictureFields } from "../engine/generated/protocol.ts";

export interface ProjectPicture extends Omit<PictureFields, "data"> {
  /** The PNG. Never changed. */
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** Why a picture does not fit into the project any more. */
export interface PictureLimit {
  /** fileBytes: the pictures and the model files together. */
  what: "pictureCount" | "pictureBytes" | "picturesBytes" | "fileBytes";
  actual: number;
  allowed: number;
}

export class ProjectPictures {
  private pictures: readonly ProjectPicture[] = [];
  private readonly listeners = new Set<() => void>();

  /** The pictures, oldest first; the same array until something changes. */
  list = (): readonly ProjectPicture[] => this.pictures;

  byChecksum(checksum: string): ProjectPicture | undefined {
    return this.pictures.find((p) => p.checksum === checksum);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** What keeps a picture of that many bytes from being added; null when it fits. */
  limitFor(bytes: number): PictureLimit | null {
    if (this.pictures.length >= MAX_PROJECT_PICTURES) return { what: "pictureCount", actual: this.pictures.length + 1, allowed: MAX_PROJECT_PICTURES };
    if (bytes > MAX_PICTURE_BYTES) return { what: "pictureBytes", actual: bytes, allowed: MAX_PICTURE_BYTES };
    const sum = this.pictures.reduce((n, p) => n + p.bytes.byteLength, bytes);
    return sum > MAX_PICTURES_BYTES ? { what: "picturesBytes", actual: sum, allowed: MAX_PICTURES_BYTES } : null;
  }

  /** Adds a picture at the end. The same picture (same bytes) is there once: false when nothing changed. Throws when it does not fit (ask limitFor first). */
  add(picture: ProjectPicture): boolean {
    if (this.byChecksum(picture.checksum)) return false;
    const limit = this.limitFor(picture.bytes.byteLength);
    if (limit) throw new RangeError(`The project cannot take another picture: ${limit.what} ${limit.actual} of ${limit.allowed}.`);
    this.set([...this.pictures, picture]);
    return true;
  }

  /** False when there is no such picture. */
  remove(checksum: string): boolean {
    const rest = this.pictures.filter((p) => p.checksum !== checksum);
    if (rest.length === this.pictures.length) return false;
    this.set(rest);
    return true;
  }

  /** The pictures of another project, or those of this one read again from its file. */
  replace(pictures: readonly ProjectPicture[]): void {
    if (pictures.length > 0 || this.pictures.length > 0) this.set([...pictures]);
  }

  /** Pictures read from the project file, before the ones that were made since. */
  restore(pictures: readonly ProjectPicture[]): void {
    const kept = new Set(pictures.map((p) => p.checksum));
    this.replace([...pictures, ...this.pictures.filter((p) => !kept.has(p.checksum))]);
  }

  private set(pictures: readonly ProjectPicture[]): void {
    this.pictures = pictures;
    for (const l of [...this.listeners]) l();
  }
}
