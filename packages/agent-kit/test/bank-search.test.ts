import { afterEach, expect, it, vi } from "vitest";
import { BankSearch, type BankPeer } from "../src/bank-search.js";

afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const peer: BankPeer = {
    url: "https://bank.example/desk",
    tool: "desk",
    settle: vi.fn(),
    diagnose: vi.fn(),
    read: (receipt) =>
      receipt.status === "succeeded"
        ? { facts: "stock", reply: () => "Verified stock: 2 O−." }
        : undefined,
  };
  const current = vi.fn(() => true);
  const search = new BankSearch(
    { peers: [peer], current, limited: vi.fn(), summary: () => "summary" },
    "stock",
  );
  const cancel = new AbortController();
  const action = peer.url + "#get_stock";
  const entry = { effect: "read", ref: action, timeoutMs: 180000 };
  const args = [[{ entry }], vi.fn(), "first"];
  const failed = [{ action, status: "unknown", error: "Action bridge closed." }];
  const ok = [{ action, status: "succeeded" }];
  return { peer, current, search, cancel, entry, args, failed, ok };
}

it("shares one retry between fetch and bridge without replaying the session", async () => {
  const { peer, search, cancel, args, failed } = setup();
  const execute = vi.fn().mockResolvedValue(failed);
  const invoke = vi.fn(async () => search.stockRead(peer, args, execute, cancel.signal));
  const load = vi
    .fn()
    .mockRejectedValueOnce(Error("Failed to fetch"))
    .mockResolvedValue({ invoke });
  const session = await search.remote(peer.url, load, cancel.signal);
  await session.invoke();
  expect(load).toHaveBeenCalledTimes(2);
  expect(peer.diagnose).toHaveBeenCalledWith("Fetch failed. Retrying once.");
  expect(execute).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(peer.settle).toHaveBeenCalledWith({
    error: expect.stringContaining("Bridge call failed"),
  });
});

it("uses a fresh ID and bounded registry deadline only for the interrupted read", async () => {
  const { peer, search, cancel, args, failed, ok, entry } = setup();
  const execute = vi.fn().mockResolvedValueOnce(failed).mockResolvedValue(ok);
  expect(await search.stockRead(peer, args, execute, cancel.signal)).toEqual(ok);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(execute.mock.calls[1]![2]).not.toBe("first");
  expect(execute.mock.calls[1]![0][0].entry.timeoutMs).toBe(8000);
  expect(entry.timeoutMs).toBe(180000);
  expect(peer.diagnose).toHaveBeenCalledWith("Bridge call failed. Retrying once.");
});

it("never retries writes, other reads, batches, completed refusals, or cancelled turns", async () => {
  const { peer, search, cancel, args, failed, entry } = setup();
  for (const plan of [
    [{ entry: { ...entry, effect: "write" } }],
    [{ entry: { ...entry, ref: peer.url + "#get_hold_status" } }],
    [{ entry }, { entry }],
  ]) {
    const execute = vi.fn().mockResolvedValue(failed);
    await search.stockRead(peer, [plan], execute, cancel.signal);
    expect(execute).toHaveBeenCalledTimes(1);
  }
  const execute = vi
    .fn()
    .mockResolvedValue([{ ...failed[0], status: "succeeded", result: { ok: false } }]);
  await search.stockRead(peer, args, execute, cancel.signal);
  cancel.abort();
  await expect(search.stockRead(peer, args, execute, cancel.signal)).rejects.toThrow();
  expect(execute).toHaveBeenCalledTimes(1);
});

it("expires both fetch attempts and ignores a late session", async () => {
  vi.useFakeTimers();
  const { peer, search, cancel } = setup();
  const load = vi.fn(
    () =>
      new Promise<{ invoke: () => Promise<void> }>((resolve) =>
        setTimeout(() => resolve({ invoke: vi.fn() }), 15000),
      ),
  );
  const done = expect(search.remote(peer.url, load, cancel.signal)).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(24000);
  await done;
  expect(load).toHaveBeenCalledTimes(2);
  expect(peer.settle).toHaveBeenCalledExactlyOnceWith({ error: "Fetch timed out." });
});

it("keeps verified rows when a later bridge step times out, with no second provider turn", async () => {
  vi.useFakeTimers();
  const { peer, search, cancel, ok } = setup();
  const chat = vi.fn();
  const agent = search.agent(peer, { chat }, cancel.signal, vi.fn());
  const invoke = vi.fn(async () => {
    agent.observe(ok);
    return new Promise(() => {});
  });
  const session = await search.remote(peer.url, async () => ({ invoke }), cancel.signal);
  const done = expect(session.invoke()).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(20000);
  await done;
  expect(peer.settle).toHaveBeenCalledExactlyOnceWith({ reply: "Verified stock: 2 O−." });
  expect(peer.diagnose).toHaveBeenCalledWith("Bridge call timed out. Verified stock retained.");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(chat).not.toHaveBeenCalled();
});

it("never retries policy stops or sends arbitrary fetch details to Activity", async () => {
  for (const reason of [
    "Policy: x is not in y allowed_peers; refusing to contact it.",
    "private upstream exception",
  ]) {
    const { peer, search, cancel } = setup();
    const load = vi.fn().mockRejectedValue(Error(reason));
    await expect(search.remote(peer.url, load, cancel.signal)).rejects.toThrow();
    expect(load).toHaveBeenCalledTimes(1);
    expect(peer.settle).toHaveBeenCalledWith({ error: expect.stringMatching(/^Fetch failed\./) });
    expect(JSON.stringify(vi.mocked(peer.settle).mock.calls)).not.toContain("private upstream");
  }
});
