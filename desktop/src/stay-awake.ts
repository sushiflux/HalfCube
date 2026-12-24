// Keeps the computer from going to sleep while a picture is being calculated; the screen may still turn off. One for all windows, so there is never more than one
// request to the system at a time. No Electron imports: its powerSaveBlocker is passed in (render-ipc.ts).

export interface SleepBlocker {
  start(type: "prevent-app-suspension"): number;
  stop(id: number): unknown;
}

export class StayAwake {
  private readonly blocker: SleepBlocker;
  /** Who needs the computer awake right now. */
  private readonly holders = new Set<object>();
  private id: number | null = null;

  constructor(blocker: SleepBlocker) {
    this.blocker = blocker;
  }

  /** Says whether this one needs it; saying the same again changes nothing. */
  set(holder: object, needed: boolean): void {
    if (needed) this.holders.add(holder);
    else this.holders.delete(holder);
    if (this.holders.size > 0) this.id ??= this.blocker.start("prevent-app-suspension");
    else if (this.id !== null) {
      this.blocker.stop(this.id);
      this.id = null;
    }
  }
}
