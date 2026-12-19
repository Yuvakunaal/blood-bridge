import { describe, expect, it, vi } from "vitest";
import { TurnPlan, holdIntentOf } from "../src/continuation.js";
import {
  HINGLISH_ASK,
  HINGLISH_NOTE,
  fromHinglish,
  isHinglish,
  isHinglishFiller,
  toHinglish,
} from "../src/hinglish.js";
import { installTurnGuard } from "../src/turn-guard.js";
import type { RuntimeEngine } from "../src/runtime-types.js";

/*
 * Blood Bridge's desk in Hinglish: the same requests in Hindi written in English letters
 * reach the same code paths, and code-written replies come back in Hinglish with every
 * number, group, reference and time unchanged.
 */

describe("which messages are Hinglish", () => {
  it.each([
    "O+ wala blood hai kya",
    "kuch bhi",
    "pending holds dikhao",
    "2 unit O negative chahiye aaj raat 9 baje tak, urgent",
    "Northgate se compatible blood pucho",
    "sign off kar do",
  ])("%s is", (text) => expect(isHinglish(text)).toBe(true));
  it.each([
    "Draft an urgent request for 2 units of O negative red cells, needed by 23:00 today.",
    "Ask Northgate for compatible units",
    "Reserve 2 units at Northgate",
    "Check hold status",
    "what can you do for me?",
    "Same as before",
    "2 o neg??",
    "Within 1 hour",
    "हिंदी में बताओ", // Devanagari is Hindi proper, handled separately
  ])("%s isn't", (text) => expect(isHinglish(text)).toBe(false));
});

describe("Hinglish requests take the desk's usual paths", () => {
  it.each([
    ["Northgate se O neg ka stock pucho", "ask Northgate"],
    ["Northgate se compatible blood pucho", "ask Northgate"],
    ["Northgate mein O neg hai kya", "ask Northgate"],
    ["sign off kar do", "sign-off"],
  ])("%s → step %s", (text, step) => {
    expect(new TurnPlan(fromHinglish(text)).steps).toContain(step);
  });
  it.each([
    ["2 unit Northgate par reserve kar do", "reserve"],
    ["Northgate par 2 unit rakh do", "reserve"],
    ["hold ka status batao", "status"],
  ])("%s → hold %s", (text, intent) => {
    expect(holdIntentOf(fromHinglish(text))).toBe(intent);
  });
  it("a draft in Hinglish keeps its own time words for the desk's parser", () => {
    const text = "2 unit O negative chahiye kal subah 9 baje tak, urgent";
    expect(fromHinglish(text)).toContain("kal subah 9 baje");
  });
  it("only filler is filler", () => {
    for (const t of ["kuch bhi", "kuch nahi", "bas aise hi"])
      expect(isHinglishFiller(t)).toBe(true);
    expect(isHinglishFiller("kuch O neg hai kya")).toBe(false);
  });
});

describe("code-written desk replies in Hinglish keep every fact", () => {
  it.each([
    [
      "Northgate Blood Centre ranks first with 6 units of O− red cells, 35 minutes away. Exact match, full supply, fresh stock.\n\nStock updated by Northgate staff at 03:25.",
      "Northgate Blood Centre sabse upar hai: O− ke 6 units, 35 minute door. Exact match, full supply, fresh stock.\n\nNorthgate staff ne stock 03:25 par update kiya.",
    ],
    [
      "**Hold NGH-8JJ2JC placed at Northgate:** 2 units of O− red cells, needed by Sun 20 Dec, 07:00 (in 3 h 31 min). **Waiting for Northgate staff** to approve it. Nothing leaves Northgate's stock until they do.",
      "**Hold NGH-8JJ2JC Northgate par lag gaya:** O− ke 2 units, Sun 20 Dec, 07:00 (in 3 h 31 min) tak chahiye. **Northgate staff ke approval ka intezaar hai.** Approval tak stock se kuch nahi jaata.",
    ],
    [
      "**Northgate approved hold NGH-8JJ2JC:** 2 units of O− red cells are reserved for this request.",
      "**Northgate ne hold NGH-8JJ2JC approve kar diya:** O− ke 2 units is request ke liye reserve hain.",
    ],
    [
      "The current request is a draft. Sign it off before contacting Northgate.",
      "Abhi request draft hai. Northgate se poochne se pehle ise sign off karein.",
    ],
    [
      "Draft saved (version 1): O−, 2 units red cells, Urgent, needed by Sun 20 Dec, 21:00 (in 18 h). Review it before sign-off.",
      "Draft save ho gaya (version 1): O−, 2 units red cells, Urgent, Sun 20 Dec, 21:00 (in 18 h) tak chahiye. Sign-off se pehle check kar lijiye.",
    ],
  ])("%s", (english, hinglish) => {
    expect(toHinglish(english)).toBe(hinglish);
  });

  it("leaves a sentence with no template as code wrote it", () => {
    expect(toHinglish("Some new sentence.")).toBe("Some new sentence.");
  });
});

describe("the turn guard", () => {
  const engine = (reply: string) => {
    const chat = vi.fn();
    const e = {
      runTurn: vi.fn(async (_message: string) => ({ text: reply })),
      _makeCtx: () => ({ llm: { chat } }),
    };
    installTurnGuard(e as unknown as RuntimeEngine);
    return e;
  };

  it("answers Hinglish filler with a Hinglish prompt, running nothing", async () => {
    const e = engine("unused");
    expect(await e.runTurn("kuch bhi")).toEqual({ text: HINGLISH_ASK.desk });
  });

  it("gives a code-written reply in Hinglish, and leaves English turns alone", async () => {
    const reply = "The current request is a draft. Sign it off before contacting Northgate.";
    expect((await engine(reply).runTurn("Northgate se stock pucho")) as unknown).toEqual({
      text: "Abhi request draft hai. Northgate se poochne se pehle ise sign off karein.",
    });
    expect((await engine(reply).runTurn("Ask Northgate for stock")) as unknown).toMatchObject({
      text: reply,
    });
  });

  it("tells the model to reply in Hinglish only on a Hinglish turn", async () => {
    const sent: { role: string; content: string }[][] = [];
    const chat = vi.fn(async (input: { messages: { role: string; content: string }[] }) => {
      sent.push(input.messages);
      return { content: "ok", toolCalls: [] };
    });
    const e = {
      _makeCtx: () => ({ llm: { chat } }),
      runTurn: vi.fn(async (_message: string) => {
        const ctx = e._makeCtx() as unknown as { llm: { chat: (i: unknown) => Promise<unknown> } };
        await ctx.llm.chat({
          messages: [
            { role: "system", content: "You help coordinators." },
            { role: "user", content: "what's the weather like" },
          ],
        });
        return { text: "ok" };
      }),
    };
    installTurnGuard(e as unknown as RuntimeEngine);
    await e.runTurn("aaj mausam kaisa hai bhai, kuch batao");
    await e.runTurn("what's the weather like today");
    expect(sent[0]![0]!.content).toContain(HINGLISH_NOTE);
    expect(sent[1]![0]!.content).not.toContain(HINGLISH_NOTE);
  });
});
