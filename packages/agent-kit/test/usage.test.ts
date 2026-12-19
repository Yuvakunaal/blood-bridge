// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  nextPacificReset,
  pacificDayStart,
  readHeader,
  recordCall,
  setLimits,
  usageKey,
  usageStore,
  usageView,
} from "../src/usage.js";

const G = "generativelanguage.googleapis.com";
const M = "gemini-3.5-flash-lite";
const KEY = usageKey(G, M);
// Thu 17 Dec 2026, 23:59:30 in Los Angeles (PST, UTC−8) = Fri 18 Dec 07:59:30 UTC.
const BEFORE_MIDNIGHT_PT = Date.parse("2026-12-18T07:59:30Z");

beforeEach(() => {
  localStorage.clear();
  usageStore.setState({ calls: {}, limits: {} }, true);
});
afterEach(() => vi.restoreAllMocks());

describe("usage counted in this browser", () => {
  it("counts a rolling 60-second minute", () => {
    const t = 1_800_000_000_000;
    recordCall(G, M, 200, undefined, t);
    recordCall(G, M, 200, undefined, t + 30_000);
    expect(usageView(KEY, t + 45_000).minute).toBe(2);
    expect(usageView(KEY, t + 61_000).minute).toBe(1); // the first left the window
    expect(usageView(KEY, t + 91_000).minute).toBe(0);
  });

  it("the day resets at midnight Pacific, not local midnight", () => {
    recordCall(G, M, 200, undefined, BEFORE_MIDNIGHT_PT - 3_600_000);
    recordCall(G, M, 200, undefined, BEFORE_MIDNIGHT_PT);
    expect(usageView(KEY, BEFORE_MIDNIGHT_PT + 10_000).today).toBe(2);
    // 31 s later it is Friday in Los Angeles: a new day.
    expect(usageView(KEY, BEFORE_MIDNIGHT_PT + 31_000).today).toBe(0);
    expect(new Date(pacificDayStart(BEFORE_MIDNIGHT_PT + 31_000)).toISOString()).toBe(
      "2026-12-18T08:00:00.000Z",
    );
    expect(new Date(nextPacificReset(BEFORE_MIDNIGHT_PT)).toISOString()).toBe(
      "2026-12-18T08:00:00.000Z",
    );
  });

  it("finds the next Pacific midnight across a daylight-saving change", () => {
    // Sun 8 Mar 2026 is 23 hours long in Los Angeles; Sun 1 Nov 2026 is 25.
    expect(new Date(nextPacificReset(Date.parse("2026-03-08T12:00:00Z"))).toISOString()).toBe(
      "2026-03-09T07:00:00.000Z",
    );
    expect(new Date(nextPacificReset(Date.parse("2026-11-01T12:00:00Z"))).toISOString()).toBe(
      "2026-11-02T08:00:00.000Z",
    );
  });

  it("counts 429 answers today", () => {
    const t = BEFORE_MIDNIGHT_PT + 3_600_000;
    recordCall(G, M, 200, undefined, t);
    recordCall(G, M, 429, undefined, t + 1000);
    recordCall(G, M, 429, undefined, t + 2000);
    expect(usageView(KEY, t + 3000)).toMatchObject({ today: 3, rateLimited: 2 });
  });

  it("uses edited limits, amber from 80 %, red and a countdown at 100 %", () => {
    const t = BEFORE_MIDNIGHT_PT + 3_600_000;
    expect(usageView(KEY, t)).toMatchObject({ perMinute: 15, perDay: 500, level: "ok" });
    setLimits(KEY, { perMinute: 5, perDay: 1000 });
    for (let i = 0; i < 4; i++) recordCall(G, M, 200, undefined, t + i * 1000);
    expect(usageView(KEY, t + 5000)).toMatchObject({
      perMinute: 5,
      level: "warn",
      nextFreeInMs: null,
    });
    recordCall(G, M, 200, undefined, t + 5000);
    expect(usageView(KEY, t + 23_000)).toMatchObject({ level: "full", nextFreeInMs: 37_000 });
    expect(JSON.parse(localStorage.getItem("bb-usage-limits-v1")!)).toEqual({
      [KEY]: { perMinute: 5, perDay: 1000 },
    });
  });

  it("uses the provider's x-ratelimit headers when the browser can read them", () => {
    const h = new Headers({
      "x-ratelimit-limit-requests": "1000",
      "x-ratelimit-remaining-requests": "860",
      "x-ratelimit-reset-requests": "7h12m",
    });
    const header = readHeader(h, 1)!;
    expect(header).toMatchObject({ limit: 1000, remaining: 860, window: "day" });
    expect(readHeader(new Headers())).toBeUndefined();
    const t = BEFORE_MIDNIGHT_PT + 3_600_000;
    recordCall(G, M, 200, { ...header, at: t }, t);
    expect(usageView(KEY, t + 1000)).toMatchObject({
      source: "provider",
      perDay: 1000,
      today: 140,
    });
    expect(usageView(usageKey(G, "other"), t)).toMatchObject({ source: "estimate" });
  });
});

describe("the provider boundary counts calls and stores nothing else", () => {
  it("keeps only times, statuses, provider and model: never the key or a message", async () => {
    const { installProviderBoundary } = await import("../src/provider.js");
    const secret = crypto.randomUUID();
    const message = "Patient Jane Doe, MRN 445566, needs 2 units O neg";
    const fetchMock = vi.fn(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    window.fetch = fetchMock as typeof fetch;
    installProviderBoundary();
    await window.fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ model: M, messages: [{ role: "user", content: message }] }),
    });
    // The demo's own router is not a provider call.
    await window.fetch(`${location.origin}/demo-llm/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: "Bearer demo" },
      body: "{}",
    });
    const stored = Object.keys(localStorage)
      .map((k) => k + localStorage.getItem(k))
      .join("");
    expect(stored).toContain(M);
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain("Jane");
    expect(stored).not.toContain("445566");
    expect(stored).not.toContain("O neg");
    expect(usageView(KEY)).toMatchObject({ rateLimited: 1 });
    expect(usageStore.getState().calls[KEY]!.calls).toHaveLength(1);
  });
});
it("uses a provider retry delay and request quota without retaining response text", async () => {
  const { quotaDetails } = await import("../src/provider.js");
  expect(
    quotaDetails([
      { retryDelay: "8.2s" },
      { violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel", quotaValue: "7" }] },
    ]),
  ).toMatchObject({ retry: "9", header: { limit: 7, remaining: 0, window: "minute" } });
  expect(readHeader(new Headers({ "x-ratelimit-limit-requests": "20" }))).toBeUndefined();
});
