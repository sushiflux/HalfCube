// Quiet, non-blocking notices of the file functions: the lock file that could not be created (HC-FILE-030), the autosave that
// failed (HC-FILE-020), a restored document that lost its file. They are laid over the work area, never block, can be
// dismissed and copied. A notice with a key is shown once: while it is dismissed or shown, the same key is not added again.
import type { ErrorBlock } from "../ui/errorText.ts";

export interface FileNotice {
  /** Same key = same notice (it is not shown twice). */
  key: string;
  code: string;
  headline: string;
  details: readonly ErrorBlock[];
}

export class NoticeStore {
  private items: readonly FileNotice[] = [];
  private readonly dismissed = new Set<string>();
  private readonly listeners = new Set<() => void>();

  getNotices = (): readonly FileNotice[] => this.items;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Shows the notice unless one with the same key is on screen or was dismissed and not cleared since. */
  show(notice: FileNotice): void {
    if (this.dismissed.has(notice.key) || this.items.some((n) => n.key === notice.key)) return;
    this.items = [...this.items, notice];
    this.emit();
  }

  /** The user closed it: it stays away until `clear(key)`. */
  dismiss(key: string): void {
    this.dismissed.add(key);
    const next = this.items.filter((n) => n.key !== key);
    if (next.length !== this.items.length) {
      this.items = next;
      this.emit();
    }
  }

  /** The cause is gone (the autosave works again): the notice may come again if the cause returns. */
  clear(key: string): void {
    this.dismissed.delete(key);
    const next = this.items.filter((n) => n.key !== key);
    if (next.length !== this.items.length) {
      this.items = next;
      this.emit();
    }
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

export const fileNotices = new NoticeStore();
