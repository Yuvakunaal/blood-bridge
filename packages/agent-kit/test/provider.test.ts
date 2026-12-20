import { it, expect, vi, afterEach } from "vitest";
import { retryModel, retryDelay, CANCELLED } from "../src/provider.js";
afterEach(() => {
  vi.useRealTimers();
});
it("does not retry a rate limit or quota (429): the turn ends at once", async () => {
  const invoke = vi.fn().mockRejectedValue({ status: 429 });
  const show = vi.fn();
  await expect(retryModel(invoke, undefined, show)).rejects.toMatchObject({ status: 429 });
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(show).not.toHaveBeenCalled();
});
it.each([503])("retries a busy provider (%i) three times", async (status) => {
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
  const invoke = vi.fn().mockRejectedValue({ status: 503 });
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
  expect(providerProblem('{"error":"Resource has been exhausted (e.g. check quota)."}')).toBe(
    "Your AI provider's limit was reached, so this wasn't answered. Check usage in your provider's dashboard (for example Google AI Studio or OpenRouter), or switch key in AI model settings.",
  );
  expect(providerProblem("status 503 Service Unavailable")).toMatch(/^AI provider overloaded/);
  expect(providerProblem("401 invalid api key")).toMatch(/^AI provider denied access/);
  expect(providerProblem("all fine")).toBeUndefined();
  // A busy provider: no numbers and no timer in the chat.
  expect(waitingText()).toBe("The AI provider is busy. Trying again…");
});
