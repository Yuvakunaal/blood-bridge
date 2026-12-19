import { onTick } from "./ticker.js";
import { modelCallOf, readHeader, recordCall } from "./usage.js";

// The runtime's HTTP error does not expose headers. Match responses by the
// per-attempt signal and retain only Retry-After, never the outgoing request.
const delays = new WeakMap<AbortSignal, string>();
let installed = false;
export function installProviderBoundary() {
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
    const auth = new Headers(
      options?.headers ?? (resource instanceof Request ? resource.headers : undefined),
    ).get("authorization");
    // A call on the visitor's key: count it (time and status only, never the request).
    let call: { provider: string; model: string } | undefined;
    if (auth && auth !== "Bearer demo") {
      const target = new URL(
        resource instanceof Request ? resource.url : String(resource),
        location.href,
      );
      if (target.origin === location.origin) throw new Error("Choose an external AI provider.");
      options = { ...options, redirect: "error" };
      call = modelCallOf(target, options.body);
    }
    let response: Response;
    try {
      response = await original(resource, options);
    } catch (error) {
      if (call && !options?.signal?.aborted) recordCall(call.provider, call.model, 0);
      throw error;
    }
    let header = readHeader(response.headers);
    let retry = response.headers.get("retry-after");
    if (call && response.status === 429 && (!retry || !header)) {
      try {
        const data = await response.clone().json();
        const details = quotaDetails(data?.error?.details);
        retry ??= details.retry;
        header ??= details.header;
      } catch {
        /* Non-JSON providers still use Retry-After. */
      }
    }
    if (call) recordCall(call.provider, call.model, response.status, header);
    if (call && response.status === 429) lastLimit = { ...call, at: Date.now() };
    if (options?.signal && (response.status === 429 || response.status === 503)) {
      const delay = retry;
      if (delay) delays.set(options.signal, delay);
    }
    return response;
  };
}

/** Retain only numeric request quotas and retry delays. Never store response bodies. */
export function quotaDetails(details: unknown) {
  let retry: string | null = null;
  let header: ReturnType<typeof readHeader>;
  if (Array.isArray(details))
    for (const d of details) {
      if (typeof d?.retryDelay === "string" && /^\d+(?:\.\d+)?s$/.test(d.retryDelay))
        retry = String(Math.ceil(parseFloat(d.retryDelay)));
      if (Array.isArray(d?.violations))
        for (const v of d.violations) {
          const id = String(v?.quotaId ?? "");
          const limit = Number(v?.quotaValue);
          if (Number.isSafeInteger(limit) && limit > 0 && /requests.*per(minute|day)/i.test(id))
            header = {
              limit,
              remaining: 0,
              window: /perminute/i.test(id) ? "minute" : "day",
              at: Date.now(),
            };
        }
    }
  return { retry, header };
}
export const CANCELLED = "Retry cancelled.";

/** The provider and model whose limit was hit last, for the chat's note. No key, no body. */
let lastLimit: { provider: string; model: string; at: number } | undefined;
export function rateLimitedBy(): { provider: string; model: string } | undefined {
  return lastLimit && { provider: providerLabel(lastLimit.provider), model: lastLimit.model };
}
/** For tests. */
export function setRateLimitedBy(value?: { provider: string; model: string }) {
  lastLimit = value && { ...value, at: Date.now() };
}

/** A provider's name as people know it, from its API host. */
export function providerLabel(host: string) {
  const known: [RegExp, string][] = [
    [/generativelanguage\.googleapis\.com$/, "Google AI Studio"],
    [/(^|\.)groq\.com$/, "Groq"],
    [/(^|\.)openai\.com$/, "OpenAI"],
    [/(^|\.)openrouter\.ai$/, "OpenRouter"],
    [/(^|\.)anthropic\.com$/, "Anthropic"],
    [/(^|\.)mistral\.ai$/, "Mistral"],
    [/(^|\.)together\.(?:xyz|ai)$/, "Together AI"],
    [/(^|\.)otari\.ai$/, "Otari"],
  ];
  return known.find(([pattern]) => pattern.test(host))?.[1] ?? host;
}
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
      if ((status !== 429 && status !== 503) || i >= waits.length) throw error;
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
