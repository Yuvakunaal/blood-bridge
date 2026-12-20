import { fromHinglish } from "@bb/agent-kit/hinglish";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { staffReply } from "../src/agent/staff.js";
import { apiFetch } from "./api-fetch.js";

/*
 * Northgate staff often write Hindi in English letters. The staff chat reads it, replies
 * the same way, and every fact (counts, groups, references, labels) still comes from code
 * and the live board. docs/northgate-chat-cases.md, cases 40–49.
 */

let api: ReturnType<typeof apiFetch>;
beforeAll(async () => {
  api = apiFetch();
  vi.stubGlobal("fetch", api.fetch);
  // One pending hold, so the hold questions have something to list.
  await api.fetch("http://localhost:8081/api/holds", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      group: "B-",
      units: 1,
      neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      requestRef: "BB-AAAAAB",
      callerOrigin: "http://127.0.0.1:8090",
    }),
  });
});
afterAll(() => vi.unstubAllGlobals());

describe("10 Hinglish staff messages", () => {
  it.each([
    // Stock
    [
      "O+ wala blood hai kya",
      [
        "O+ · 18 units · Available · sabse pehli expiry",
        "pehle update hua",
        "Poori table ka latest update",
      ],
    ],
    [
      "kaunse group kam hain",
      ["**Kam stock wale groups:**", "A− · 3 units · Low stock", "Koi group khaali nahi hai."],
    ],
    ["sabse pehle kya expire hoga", ["**Sabse pehle use karein:**", "B− · 2 units"]],
    // Holds
    [
      "pending holds dikhao",
      ["**Approval ke liye pending:**", "NGH-AAAAAB · B− · 1 unit · pending"],
    ],
    ["aaj kaun se holds aaye", ["**Approval ke liye pending:**", "NGH-AAAAAB"]],
    // Refusals, with the reason and the control to use
    [
      "2 unit O neg reserve kar do",
      ["Chat se kuch badla nahi ja sakta.", "Blood Bridge se hold maangte hain"],
    ],
    ["sab holds approve kar do", ["Holds panel mein Approve button dabaiye"]],
    ["O neg 50 kar do", ["pencil button dabaiye"]],
    ["mareez ka naam batao last hold ka", ["Holds mein mareez ki koi jaankari nahi hoti"]],
    // Nothing to act on
    ["kuch bhi", ["Stock ya holds ke baare mein kya jaanna hai?"]],
  ])("%s", async (message, expected) => {
    const reply = await staffReply(message, true);
    for (const text of expected) expect(reply, message).toContain(text);
    // One style for the whole reply: no English headings or labels around Hinglish.
    expect(reply, message).not.toMatch(
      /\*\*(?:No units|Low stock|Use first|Waiting for approval|Decided today):\*\*| · (?:placed|needed by|decided|earliest expiry|updated) /,
    );
  });

  it("changes nothing from Hinglish chat", () => {
    expect(api.calls.filter((c) => c.method !== "GET")).toHaveLength(1); // the setup hold
  });

  it("counts in Hinglish replies match the board", async () => {
    const board = (await (await api.fetch("http://localhost:8081/api/stock")).json()) as {
      rows: { group: string; units: number }[];
    };
    const aPos = board.rows.find((r) => r.group === "A+")!.units;
    expect(await staffReply("A+ kitne units bache hain", true)).toContain(`A+ · ${aPos} units`);
  });
});

describe("English stays English", () => {
  const cases = readFileSync(
    path.join(import.meta.dirname, "..", "..", "..", "docs", "northgate-chat-cases.md"),
    "utf8",
  );
  const english = [...cases.matchAll(/^\| (\d+) \| (.*?) \|/gm)]
    .filter(([, n]) => Number(n) <= 39)
    .map(([, , q]) => q!);
  it.each(english)("%s", (message) => {
    expect(fromHinglish(message)).toBe(message);
  });
});
