import { expect, it, vi } from "vitest";
import { createBankApi } from "../src/bank/api.js";
import { apiFetch } from "./api-fetch.js";

const request = {
  group: "O-",
  units: 2,
  requestRef: "BB-AB1234",
  neededBy: "2026-12-18T09:30:00Z",
  callerOrigin: "http://127.0.0.1:8090",
};
const base = "http://localhost:8081/api/";

it("never retries a timed-out confirmation even if the bank already saved it", async () => {
  const api = apiFetch({ now: () => new Date("2026-12-18T06:30:00Z") });
  const send = vi.fn<typeof fetch>(async (url, init) => {
    const response = await api.fetch(url, init);
    expect(response.status).toBe(201);
    throw new DOMException("PRIVATE_MARKER", "TimeoutError");
  });
  const client = createBankApi({ shortName: "Northgate", base, fetch: send });
  const result = await client.createHold(request);
  expect(result).toEqual({
    ok: false,
    uncertain: true,
    reason: "Confirmation uncertain. Check hold status before trying again.",
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(api.db.sqlite.prepare("SELECT status FROM holds").all()).toEqual([{ status: "pending" }]);
});

it("does not trust a success body on a gateway timeout", async () => {
  const send = vi.fn(async () =>
    Response.json(
      { ok: true, hold: { status: "approved", summary: "PRIVATE_MARKER" } },
      { status: 504 },
    ),
  );
  const client = createBankApi({ shortName: "Northgate", base, fetch: send });
  const result = await client.createHold(request);
  expect(result).toMatchObject({ ok: false, uncertain: true });
  expect(JSON.stringify(result)).not.toContain("PRIVATE_MARKER");
  expect(send).toHaveBeenCalledTimes(1);
});
