import { createStore } from "zustand/vanilla";

/*
 * API usage, counted in this browser. Every model call the page makes (Blood Bridge's
 * agents and the partner agents that run on its key) is recorded by the provider
 * boundary as a time and an HTTP status, per provider and model. Nothing else is kept:
 * never the key, never a message. localStorage holds only those numbers and names.
 *
 * Free tiers limit requests per minute (a rolling 60 s window) and per day. Google's
 * daily quota resets at midnight Pacific time; the reset is shown in local time.
 */

export interface Limits {
  perMinute: number;
  perDay: number;
}

/**
 * Gemini's free tier for gemini-3.5-flash-lite. Google's rate-limit page does not
 * publish per-model free-tier numbers (it points to the AI Studio dashboard); these are
 * the figures third-party trackers report. They are estimates, editable in settings.
 */
export const DEFAULT_LIMITS: Limits = { perMinute: 15, perDay: 500 };
export const DEFAULT_PROVIDER = "generativelanguage.googleapis.com";
export const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const CALLS_KEY = "bb-usage-v1";
const LIMITS_KEY = "bb-usage-limits-v1";
const MINUTE = 60_000;
const HOUR = 3_600_000;
/** Kept a little over two days, so yesterday's Pacific day can still be read. */
const KEEP_MS = 50 * HOUR;
const MAX_RECORDS = 3000;

/** [time in ms, HTTP status]; status 0 when the request failed without a response. */
type Call = [number, number];

/** What the provider said in x-ratelimit headers, when the browser may read them. */
export interface ProviderHeader {
  limit: number;
  remaining: number;
  window: "minute" | "day";
  at: number;
}

interface Bucket {
  calls: Call[];
  header?: ProviderHeader;
}

type Calls = Record<string, Bucket>;

export const usageKey = (provider: string, model: string) => `${provider} · ${model}`;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* Private mode or a full store: counting is best effort. */
  }
}

export const usageStore = createStore<{
  calls: Calls;
  limits: Record<string, Limits>;
  last?: string;
}>()(() => ({ calls: read<Calls>(CALLS_KEY, {}), limits: read(LIMITS_KEY, {}) }));

// Another tab of this site counts too.
globalThis.addEventListener?.("storage", (event: StorageEvent) => {
  if (event.key === CALLS_KEY) usageStore.setState({ calls: read<Calls>(CALLS_KEY, {}) });
  if (event.key === LIMITS_KEY) usageStore.setState({ limits: read(LIMITS_KEY, {}) });
});

/** Parse a reset such as "2.5s", "1m30s" or "7h12m" into milliseconds. */
function resetMs(text: string | null): number | undefined {
  if (!text) return;
  let ms = 0;
  for (const [, n, unit] of text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g))
    ms += Number(n) * (unit === "ms" ? 1 : unit === "s" ? 1000 : unit === "m" ? MINUTE : HOUR);
  return ms || undefined;
}

/** The x-ratelimit request headers, if the provider sends them and CORS lets us read them. */
export function readHeader(headers: Headers, now = Date.now()): ProviderHeader | undefined {
  const limit = Number(headers.get("x-ratelimit-limit-requests"));
  const remaining = Number(headers.get("x-ratelimit-remaining-requests"));
  if (!headers.has("x-ratelimit-limit-requests") || !Number.isFinite(limit) || limit <= 0) return;
  if (
    !headers.has("x-ratelimit-remaining-requests") ||
    !Number.isFinite(remaining) ||
    remaining < 0 ||
    remaining > limit
  )
    return;
  const reset = resetMs(headers.get("x-ratelimit-reset-requests"));
  if (reset === undefined) return;
  return {
    limit,
    remaining,
    window: reset <= 90_000 ? "minute" : "day",
    at: now,
  };
}

/** Record one model call. Only the time, the status and where it went. */
export function recordCall(
  provider: string,
  model: string,
  status: number,
  header?: ProviderHeader,
  now = Date.now(),
) {
  const key = usageKey(provider, model);
  const calls = { ...usageStore.getState().calls };
  const bucket = calls[key] ?? { calls: [] };
  const kept = bucket.calls.filter(([t]) => now - t < KEEP_MS).slice(-MAX_RECORDS + 1);
  calls[key] = {
    calls: [...kept, [now, status]],
    ...(header ? { header } : bucket.header ? { header: bucket.header } : {}),
  };
  usageStore.setState({ calls, last: key });
  write(CALLS_KEY, calls);
}

export function setLimits(key: string, limits: Limits) {
  const clean = {
    perMinute: Math.max(1, Math.round(limits.perMinute)),
    perDay: Math.max(1, Math.round(limits.perDay)),
  };
  const all = { ...usageStore.getState().limits, [key]: clean };
  usageStore.setState({ limits: all });
  write(LIMITS_KEY, all);
}

/** Midnight in Los Angeles that starts the Pacific day containing `at`. */
export function pacificDayStart(at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(new Date(at))
      .map((x) => [x.type, Number(x.value)]),
  ) as Record<"hour" | "minute" | "second", number>;
  const since = ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + (at % 1000);
  return at - since;
}

/** The next Pacific midnight. Days are 23, 24 or 25 hours long around DST. */
export function nextPacificReset(now: number): number {
  return pacificDayStart(pacificDayStart(now) + 25 * HOUR);
}

export interface UsageView {
  key: string;
  provider: string;
  model: string;
  minute: number;
  perMinute: number;
  today: number;
  perDay: number;
  /** 429 answers since the last Pacific midnight. */
  rateLimited: number;
  /** When the minute is full: ms until the oldest call in it leaves the window. */
  nextFreeInMs: number | null;
  resetAt: number;
  reported?: "minute" | "day";
  source: "provider" | "estimate";
  level: "ok" | "warn" | "full";
}

/** The usage for one provider and model, now. */
export function usageView(key?: string, now = Date.now()): UsageView {
  const { calls, limits, last } = usageStore.getState();
  const k = key ?? last ?? usageKey(DEFAULT_PROVIDER, DEFAULT_MODEL);
  const [provider = DEFAULT_PROVIDER, model = DEFAULT_MODEL] = k.split(" · ");
  const bucket = calls[k];
  const limit = limits[k] ?? DEFAULT_LIMITS;
  const dayStart = pacificDayStart(now);
  const inMinute = (bucket?.calls ?? []).filter(([t]) => now - t < MINUTE && t <= now);
  const inDay = (bucket?.calls ?? []).filter(([t]) => t >= dayStart && t <= now);
  let perMinute = limit.perMinute;
  let perDay = limit.perDay;
  let minute = inMinute.length;
  let today = inDay.length;
  const h = bucket?.header;
  const fresh = h && (h.window === "minute" ? now - h.at < MINUTE : h.at >= dayStart);
  if (h && fresh) {
    if (h.window === "minute") {
      perMinute = h.limit;
      minute = Math.max(minute, h.limit - h.remaining);
    } else {
      perDay = h.limit;
      today = Math.max(today, h.limit - h.remaining);
    }
  }
  const full = minute >= perMinute || today >= perDay;
  const ratio = Math.max(minute / perMinute, today / perDay);
  const oldest = inMinute[0]?.[0];
  return {
    key: k,
    provider,
    model,
    minute,
    perMinute,
    today,
    perDay,
    rateLimited: inDay.filter(([, s]) => s === 429).length,
    nextFreeInMs:
      minute >= perMinute && oldest !== undefined ? Math.max(0, oldest + MINUTE - now) : null,
    resetAt: nextPacificReset(now),
    ...(fresh ? { reported: h.window } : {}),
    source: fresh ? "provider" : "estimate",
    level: full ? "full" : ratio >= 0.8 ? "warn" : "ok",
  };
}

/** Where a model call goes, if it is one: provider host and model name, nothing else. */
export function modelCallOf(
  url: URL,
  body: unknown,
): { provider: string; model: string } | undefined {
  if (!/\/chat\/completions\/?$/.test(url.pathname)) return;
  let model = "unknown model";
  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body) as { model?: unknown };
      if (typeof parsed.model === "string") model = parsed.model.slice(0, 80);
    } catch {
      /* Not JSON: the call still counts. */
    }
  }
  return { provider: url.host, model };
}
