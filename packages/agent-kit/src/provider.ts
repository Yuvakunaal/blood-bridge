import { onTick } from "./ticker.js";

// The runtime's HTTP error does not expose headers. Match responses by the
// per-attempt signal and retain only Retry-After, never the outgoing request.
const delays = new WeakMap<AbortSignal, string>();
let installed = false;

/**
 * Whether a request asks some other origin for an agentic-web manifest. With a saved key the
 * runtime asks the provider's own origin for one, in case it is another site's published
 * mock model. An AI provider has none and its origin refuses the read (CORS), so only this
 * site and its partners are ever asked.
 */
function asksForeignManifest(target: URL, partners: readonly string[]) {
  return (
    target.pathname === "/agent-manifest.json" &&
    target.origin !== location.origin &&
    !partners.includes(target.origin)
  );
}

/** `partners`: the origins of the partner sites this page may contact, if any. */
export function installProviderBoundary(partners: readonly string[] = []) {
  if (installed) return;
  installed = true;
  // The reference runtime mirrors profiles across localhost ports. A profile
  // cookie would be sent to our own origin, so suppress only that cookie.
  if (location.protocol === "http:") {
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    if (!cookie?.set || !cookie.get) throw new Error("Cannot isolate local profiles");
    document.cookie = "nsweb_byok_profiles_v1=; Max-Age=0; Path=/; SameSite=Lax";
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: cookie.get,
      set(value: string) {
        if (!value.startsWith("nsweb_byok_profiles_v1=")) cookie.set!.call(document, value);
      },
    });
  }
  const original = window.fetch.bind(window);
  window.fetch = async (resource, options) => {
    const target = new URL(
      resource instanceof Request ? resource.url : String(resource),
      location.href,
    );
    // "No manifest here", without a request: what the runtime concludes from a failed one.
    if (asksForeignManifest(target, partners)) return new Response(null, { status: 404 });
    const auth = new Headers(
      options?.headers ?? (resource instanceof Request ? resource.headers : undefined),
    ).get("authorization");
    // A call on the visitor's key: it must go to an external provider, never redirected.
    const keyed = !!auth && auth !== "Bearer demo";
    if (keyed) {
      if (target.origin === location.origin) throw new Error("Choose an external AI provider.");
      options = { ...options, redirect: "error" };
    }
    const response = await original(resource, options);
    // A busy provider (503) may say when to try again. Keep only that header.
    const retry = response.headers.get("retry-after");
    if (keyed && options?.signal && response.status === 503 && retry)
      delays.set(options.signal, retry);
    return response;
  };
}

export const CANCELLED = "Retry cancelled.";

export type Countdown = (seconds: number, cancel: () => void, status?: number) => void;
const waits = [5, 15, 30];

export function retryDelay(header: string | undefined, index: number) {
  if (header && /^\d+$/.test(header)) return Number(header) * 1000;
  if (header && Number.isFinite(Date.parse(header)))
    return Math.max(0, Date.parse(header) - Date.now());
  return waits[index]! * 1000;
}

function wait(ms: number, signal?: AbortSignal, show?: Countdown) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const until = Date.now() + ms;
    let stop: () => void = () => {};
    const finish = (error?: unknown) => {
      stop();
      signal?.removeEventListener("abort", abort);
      show?.(0, cancel);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish(signal?.reason);
    const cancel = () => finish(new Error(CANCELLED));
    const tick = () => {
      const left = until - Date.now();
      if (left <= 0) finish();
      else show?.(Math.ceil(left / 1000), cancel);
    };
    // The page's one clock, shared with the usage pill's countdown.
    stop = onTick(tick);
    signal?.addEventListener("abort", abort, { once: true });
    tick();
  });
}

export interface Composition {
  deadline: number;
  clock: { pause(): void; resume(): void; signal: AbortSignal };
}

export async function retryModel<T>(
  invoke: (track: (signal: AbortSignal) => void) => Promise<T>,
  signal?: AbortSignal,
  show?: Countdown,
  composition?: Composition,
) {
  for (let i = 0; ; i++) {
    signal?.throwIfAborted();
    let attempt: AbortSignal | undefined;
    try {
      return await invoke((s) => {
        attempt = s;
      });
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      // Only a busy provider (503) is tried again. A rate limit or quota (429) is not:
      // the turn ends at once with one plain note, with no countdown.
      if (status !== 503 || i >= waits.length) throw error;
      const header = attempt ? delays.get(attempt) : undefined;
      const start = Date.now();
      // Count active work against the runtime's turn budget, not provider backoff.
      composition?.clock.pause();
      try {
        await wait(
          retryDelay(header, i),
          signal,
          show && ((seconds, cancel) => show(seconds, cancel, status)),
        );
      } finally {
        if (composition) {
          composition.deadline += Date.now() - start;
          composition.clock.resume();
        }
      }
    }
  }
}
