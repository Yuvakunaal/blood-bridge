import { describe, expect, it } from "vitest";
import { TurnPlan } from "../src/continuation.js";

/*
 * Northgate's stock agent, asked by the desk, reads the stock in code through Northgate's
 * bridge, with one automatic retry. A model that answers without calling the tool, or a
 * cold first read, no longer loses the stock.
 */

const ENQUIRY = "Red cells O-: units, earliest expiry, last update?";
const ROWS = [
  { group: "O-", units: 6, earliestExpiry: "2026-12-27", updatedAt: "2026-12-18T11:56:00Z" },
];
const stockTool = (content: unknown) => ({
  role: "tool",
  name: "website_get_stock",
  content: JSON.stringify(content),
});
const checkerTurn = (plan: TurnPlan, ...results: ReturnType<typeof stockTool>[]) =>
  plan.next(
    {
      messages: [{ role: "user", content: ENQUIRY }, ...results],
      tools: [{ function: { name: "website_get_stock" } }],
    },
    true,
  ) as { content: string; toolCalls: { function: { name: string; arguments: string } }[] };

describe("Northgate's stock agent", () => {
  it("reads the stock in code, with no model call", () => {
    const plan = new TurnPlan("Ask Northgate for compatible units");
    const reply = checkerTurn(plan);
    expect(reply.toolCalls.map((c) => [c.function.name, c.function.arguments])).toEqual([
      ["website_get_stock", "{}"],
    ]);
  });

  it("retries once when the read fails, then answers from the stock", () => {
    const plan = new TurnPlan("Ask Northgate for compatible units");
    checkerTurn(plan);
    const failed = stockTool({
      status: "succeeded",
      result: { ok: false, reason: "Couldn't reach Northgate's stock service." },
    });
    expect(checkerTurn(plan, failed).toolCalls[0]!.function.name).toBe("website_get_stock");
    const ok = stockTool({
      status: "succeeded",
      result: { ok: true, bank: { id: "northgate", name: "Northgate Blood Centre" }, rows: ROWS },
    });
    expect(checkerTurn(plan, failed, ok).content).toContain("O−");
  });

  it("gives Northgate's reason after the retry fails", () => {
    const plan = new TurnPlan("Ask Northgate for compatible units");
    checkerTurn(plan);
    const failed = stockTool({
      status: "succeeded",
      result: { ok: false, reason: "Couldn't reach Northgate's stock service." },
    });
    checkerTurn(plan, failed);
    expect(checkerTurn(plan, failed, failed).content).toBe(
      "Not done: Couldn't reach Northgate's stock service.",
    );
  });
});

it("the desk names Northgate's reason when its stock read failed after the retry", () => {
  const plan = new TurnPlan("Ask Northgate for compatible units");
  plan.next(
    {
      messages: [
        { role: "user", content: "Ask Northgate for compatible units" },
        {
          role: "tool",
          name: "website_get_desk_state",
          content: JSON.stringify({
            status: "succeeded",
            result: {
              status: "signed_off",
              signedOffAt: "2026-12-18T12:00:00Z",
              request: { recipient: "O-" },
            },
          }),
        },
      ],
      tools: [
        { function: { name: "website_compatible_groups" } },
        { function: { name: "northgate_blood_centre" } },
      ],
    },
    false,
  );
  plan.observe([
    {
      action: "http://localhost:8081/northgate_blood_centre#get_stock",
      status: "succeeded",
      result: { ok: false, reason: "Couldn't reach Northgate's stock service." },
    },
  ]);
  const reply = plan.next(
    {
      messages: [
        { role: "user", content: "Ask Northgate for compatible units" },
        { role: "tool", name: "northgate_blood_centre", content: '{"cruse":1,"text":"Not done"}' },
      ],
      tools: [{ function: { name: "website_record_offer" } }],
    },
    false,
  ) as { content: string };
  expect(reply.content).toBe(
    "Northgate couldn't read its stock, even after one retry: Couldn't reach Northgate's stock service. Nothing was recorded, and the request stays signed off.",
  );
});

it("Northgate's front agent relays a failed stock read in code", () => {
  const plan = new TurnPlan("Ask Northgate for compatible units");
  plan.observe([
    {
      action: "http://localhost:8081/northgate_blood_centre#get_stock",
      status: "succeeded",
      result: { ok: false, reason: "Couldn't reach Northgate's stock service." },
    },
  ]);
  const reply = plan.next(
    {
      messages: [
        { role: "user", content: ENQUIRY },
        { role: "tool", name: "stock_checker", content: '{"text":"Not done"}' },
      ],
      tools: [{ function: { name: "stock_checker" } }],
    },
    true,
  ) as { content: string };
  expect(reply.content).toBe("Not done: Couldn't reach Northgate's stock service.");
});
