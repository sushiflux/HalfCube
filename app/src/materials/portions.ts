// Long work on the pictures of surfaces in portions, so that the window goes on between them. The work is a generator that stops every millisecond or so; how much of
// it is done at once is up to whoever runs it.

/** Work that can be interrupted at every yield. */
export type Portioned<T> = Generator<void, T, void>;

/** So long the window waits for one portion, in ms: about half a frame at 60 pictures a second. */
export const PORTION_MS = 8;

/** Does work until it is finished (then `done`) or `until` (performance.now) has come. */
export function workUntil<T>(work: Portioned<T>, until: number): IteratorResult<void, T> {
  for (;;) {
    const step = work.next();
    if (step.done || performance.now() >= until) return step;
  }
}

/** All of the work at once. */
export const finished = <T>(work: Portioned<T>): T => {
  const step = workUntil(work, Infinity);
  if (!step.done) throw new Error("The work did not end.");
  return step.value;
};

/** Calls `next` after what waits in the window. A message and no timer: timers of a hidden window come once a second or less. */
export function nextTurn(next: () => void): void {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    next();
  };
  port2.postMessage(null);
}

/** The work in portions. Rejects with the reason of `signal` when that is aborted meanwhile, and with what the work throws. */
export async function inPortions<T>(work: Portioned<T>, signal?: AbortSignal): Promise<T> {
  for (;;) {
    signal?.throwIfAborted();
    const step = workUntil(work, performance.now() + PORTION_MS);
    if (step.done) return step.value;
    await new Promise<void>(nextTurn);
  }
}
