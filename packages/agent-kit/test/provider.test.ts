import { it, expect, vi, afterEach } from "vitest";
import { retryModel, retryDelay, CANCELLED } from "../src/provider.js";
afterEach(() => {
  vi.useRealTimers();
});
it.each([429, 503])("retries %i three times using live countdowns", async (status) => {
  vi.useFakeTimers();
  const invoke = vi.fn().mockRejectedValue({ status });
  const show = vi.fn();
  const result = expect(retryModel(invoke, undefined, show)).rejects.toMatchObject({ status });
  await vi.advanceTimersByTimeAsync(50000);
  await result;
  expect(invoke).toHaveBeenCalledTimes(4);
  for (const seconds of [5, 15, 30, 29, 1])
    expect(show).toHaveBeenCalledWith(seconds, expect.any(Function), status);
});
it("supports seconds and HTTP date headers", () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  expect(retryDelay("12", 0)).toBe(12000);
  expect(retryDelay(new Date(42000).toUTCString(), 0)).toBe(42000);
  expect(retryDelay("unknown", 1)).toBe(15000);
});
it("cancels pending retries immediately", async () => {
  const invoke = vi.fn().mockRejectedValue({ status: 429 });
  await expect(
    retryModel(invoke, undefined, (seconds, cancel) => {
      if (seconds) cancel();
    }),
  ).rejects.toThrow(CANCELLED);
  expect(invoke).toHaveBeenCalledTimes(1);
});
it("does not retry other errors", async () => {
  const invoke = vi.fn().mockRejectedValue({ status: 401 });
  await expect(retryModel(invoke)).rejects.toMatchObject({ status: 401 });
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("names the provider problem plainly, wherever the text comes from", async () => {
  const { providerProblem, waitingText } = await import("../src/provider-messages.js");
  expect(providerProblem('{"error":"Resource has been exhausted (e.g. check quota)."}')).toMatch(
    /^AI provider rate limit reached \(HTTP 429\)/,
  );
  expect(providerProblem("status 503 Service Unavailable")).toMatch(/^AI provider overloaded/);
  expect(providerProblem("401 invalid api key")).toMatch(/^AI provider denied access/);
  expect(providerProblem("all fine")).toBeUndefined();
  expect(waitingText(15, 429)).toBe("AI provider rate limit reached (429). Trying again in 15 s");
});
