// @vitest-environment jsdom
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { installProviderBoundary } from "../src/provider.js";

/*
 * With a key saved, the runtime asks the provider's origin for /agent-manifest.json, which
 * fails with a CORS error on every load. The page answers that itself.
 */

const BANK = "http://localhost:8081";
const network = vi.fn(async (_url: RequestInfo | URL, _options?: RequestInit) =>
  Response.json({ llm_router: { mock: true, base_url: `${BANK}/demo-llm/v1` } }),
);
let isPublishedMockRouter: (router: string) => Promise<boolean>;

beforeAll(async () => {
  window.fetch = network as typeof fetch;
  installProviderBoundary([BANK]);
  vi.stubGlobal("fetch", window.fetch);
  // The runtime's own check, from the copy the desk serves.
  const engine = "../../../apps/blood-bridge/public/runtime/engine.js";
  ({ isPublishedMockRouter } = await import(engine));
});
beforeEach(() => network.mockClear());

it.each([
  "https://generativelanguage.googleapis.com/v1beta/openai/",
  "https://openrouter.ai/api/v1",
  "https://api.openai.com/v1",
])("never asks the AI provider at %s for a site manifest", async (router) => {
  expect(await isPublishedMockRouter(router)).toBe(false);
  expect(network).not.toHaveBeenCalled();
});

it("still reads a partner bank's manifest and this site's own", async () => {
  expect(await isPublishedMockRouter(`${BANK}/demo-llm/v1`)).toBe(true);
  await window.fetch("/agent-manifest.json");
  expect(network).toHaveBeenCalledTimes(2);
});

it("still sends model calls to the provider", async () => {
  const url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
  await window.fetch(url, { method: "POST", headers: { authorization: "Bearer test" } });
  expect(network).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: "error" }));
});
