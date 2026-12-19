/*
 * One 1-second clock for every countdown on the page: the retry wait after a busy
 * provider and the usage pill's "Next call free in 23 s". It runs only while something
 * listens, so an idle page has no timer.
 */
type Listener = (now: number) => void;
const listeners = new Set<Listener>();
let timer: ReturnType<typeof setInterval> | undefined;

export function onTick(listener: Listener): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => {
    const now = Date.now();
    for (const l of [...listeners]) l(now);
  }, 1000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
