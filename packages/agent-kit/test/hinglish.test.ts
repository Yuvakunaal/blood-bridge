import { describe, expect, it, vi } from "vitest";
import { chatActivity, selectHinglish } from "../src/chat.js";
import { TurnPlan, holdIntentOf } from "../src/continuation.js";
import {
  HINGLISH_ASK,
  fromHinglish,
  hinglishLabel,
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

describe("normalising input never selects the output language", () => {
  it.each([
    "O+ wala blood hai kya",
    "kuch bhi",
    "pending holds dikhao",
    "2 unit O negative chahiye aaj raat 9 baje tak, urgent",
    "Northgate se compatible blood pucho",
    "sign off kar do",
  ])("%s keeps the preference", (text) => {
    selectHinglish(false);
    fromHinglish(text);
    expect(chatActivity.getState().hinglish).toBe(false);
  });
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
  ])("%s isn't", (text) => expect(fromHinglish(text)).toBe(text));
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
      "Northgate Blood Centre sabse upar hai: O− ke 6 units, 35 minute door. Exact match, poori supply, taaza stock.\n\nNorthgate staff ne stock 03:25 par update kiya.",
    ],
    [
      "**Hold NGH-8JJ2JC placed at Northgate:** 2 units of O− red cells, needed by Sun 20 Dec, 07:00 (in 3 h 31 min). **Waiting for Northgate staff** to approve it. Nothing leaves Northgate's stock until they do.",
      "**Hold NGH-8JJ2JC Northgate par lag gaya:** O− ke 2 units, Sun 20 Dec, 07:00 (3 h 31 min mein) tak chahiye. **Northgate staff ke approval ka intezaar hai.** Approval tak stock se kuch nahi jaata.",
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
      "Draft save ho gaya (version 1): O−, 2 units red cells, Urgent, Sun 20 Dec, 21:00 (18 h mein) tak chahiye. Sign-off se pehle check kar lijiye.",
    ],
    // Draft changes and confirmations (5): the whole reply in Hinglish.
    [
      "Changed: Units 2 → 3, Needed by Fri 18 Dec, 17:00 → Fri 18 Dec, 13:00. Draft saved (version 2): O+, 3 units red cells, Urgent, needed by Fri 18 Dec, 13:00 (in 1 h). Review it before sign-off.",
      "Badlav: Units 2 → 3, Kab tak Fri 18 Dec, 17:00 → Fri 18 Dec, 13:00. Draft save ho gaya (version 2): O+, 3 units red cells, Urgent, Fri 18 Dec, 13:00 (1 h mein) tak chahiye. Sign-off se pehle check kar lijiye.",
    ],
    [
      "Signing off: O+, 1 unit red cells, Emergency, needed by Fri 18 Dec, 13:00 (in 1 h). Patient details stay on this page.",
      "Sign off ho raha hai: O+, 1 unit red cells, Emergency, Fri 18 Dec, 13:00 (1 h mein) tak chahiye. Patient ki jaankari isi page par rehti hai.",
    ],
    [
      "You marked this Emergency, but it's needed in 47 h (Sun 20 Dec, 11:00). Is that right?",
      "Aapne Emergency mark kiya, lekin yeh 47 h mein chahiye (Sun 20 Dec, 11:00). Kya yeh sahi hai?",
    ],
    ["How many units of O+ red cells?", "O+ red cells ke kitne units chahiye?"],
    [
      "**Signed off** at 12:00: O+, 3 units red cells, Emergency, needed by Fri 18 Dec, 13:00 (in 1 h).\n\n**Offers:** none yet. Northgate has not been asked.\n\n**Next:** Ask Northgate for compatible units. Needed by Fri 18 Dec, 13:00 (in 1 h).",
      "**Sign off hua** 12:00 par: O+, 3 units red cells, Emergency, Fri 18 Dec, 13:00 (1 h mein) tak chahiye.\n\n**Offers:** abhi koi nahi. Northgate se abhi nahi poocha gaya.\n\n**Aage:** Northgate se compatible units poochiye. Fri 18 Dec, 13:00 (1 h mein) tak chahiye.",
    ],
    [
      "Stock updated by Northgate staff at 15:01 on 20 Dec.",
      "Northgate staff ne stock 20 Dec ko 15:01 par update kiya.",
    ],
    // Northgate's staff board (5, message 37): no English heading around Hinglish.
    [
      "**No units:** none.\n\n**Low stock:**\n- B− · 2 units · Low · earliest expiry 24 Dec · updated 3 h ago",
      "Koi group khaali nahi hai.\n\n**Kam stock wale groups:**\n- B− · 2 units · Low · sabse pehli expiry 24 Dec · 3 h pehle update hua",
    ],
  ])("%s", (english, hinglish) => {
    expect(toHinglish(english)).toBe(hinglish);
  });

  it("keeps every number, group and reference of the English reply", () => {
    const english =
      "Changed: Units 2 → 3. Draft saved (version 4): AB−, 3 units red cells, Routine, needed by Sat 19 Dec, 09:30 (in 21 h). Review it before sign-off.";
    const facts = english.match(/\d+(?::\d+)?|(?:AB|A|B|O)[+−]|NGH-\w+/g)!;
    const hinglish = toHinglish(english);
    for (const fact of facts) expect(hinglish).toContain(fact);
  });

  it("answer buttons read in Hinglish", () => {
    expect(hinglishLabel("Within 1 hour")).toBe("1 ghante ke andar");
    expect(hinglishLabel("Keep as Emergency")).toBe("Emergency hi rakhiye");
    expect(hinglishLabel("Tonight 23:00")).toBe("Aaj raat 23:00");
    expect(hinglishLabel("2 units")).toBe("2 units");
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
    selectHinglish(true);
    const e = engine("unused");
    expect(await e.runTurn("kuch bhi")).toEqual({ text: HINGLISH_ASK.desk });
  });

  it("gives a code-written reply in Hinglish, and leaves English turns alone", async () => {
    selectHinglish(true);
    const reply = "The current request is a draft. Sign it off before contacting Northgate.";
    expect((await engine(reply).runTurn("Northgate se stock pucho")) as unknown).toEqual({
      text: "Abhi request draft hai. Northgate se poochne se pehle ise sign off karein.",
    });
    selectHinglish(false);
    expect((await engine(reply).runTurn("Ask Northgate for stock")) as unknown).toMatchObject({
      text: reply,
    });
  });

  it("uses the switch even when the input is in the other language", async () => {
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
    selectHinglish(false);
    await e.runTurn("aaj mausam kaisa hai bhai, kuch batao");
    selectHinglish(true);
    await e.runTurn("what's the weather like today");
    expect(sent[0]![0]!.content).toContain("Reply only in English");
    expect(sent[1]![0]!.content).toContain("Reply only in short Hinglish");
    selectHinglish(false);
  });
});

it.each([
  ["Hi, I'm this desk's assistant.", "Namaste"],
  ["**No request yet.**", "Abhi koi request"],
  ["An O− patient can receive red cells from **O−** only.", "sirf **O−**"],
  ["AI provider overloaded (HTTP 503).", "busy hai (HTTP 503)"],
  ["Patient details stay in the form, not the chat.", "sirf form"],
  ["There's nothing to undo.", "badlav nahi"],
])("localises desk messages including %s", (english, part) =>
  expect(toHinglish(english)).toContain(part),
);

it("keeps exact group, quantity, reference and date across display languages", async () => {
  const { formatReply } = await import("../src/reply-format.js");
  const english = formatReply(
    "NGH-A1B2C3: 1 units of O- pending approval.\nStock as of 5:23 PM on 20 Dec.",
  );
  const mixed = formatReply(toHinglish(english));
  for (const token of ["NGH-A1B2C3", "1 unit", "O−", "17:23", "20 Dec"]) {
    expect(english).toContain(token);
    expect(mixed).toContain(token);
  }
  expect(mixed).not.toContain("1 units");
});

it.each([
  [
    "That time has passed (Thu 17 Dec, 17:00). By when are they needed?",
    "Woh samay nikal chuka hai (Thu 17 Dec, 17:00). Kab tak chahiye?",
  ],
  [
    "5 PM today has passed. Do you mean tomorrow at 5 PM?",
    "Aaj 5 PM ka samay nikal chuka hai. Kya aapka matlab kal 5 PM hai?",
  ],
  ["At what time on Sat 19 Dec?", "Sat 19 Dec ko kitne baje tak chahiye?"],
  ["0 units: how many units are needed?", "0 units: kitne units chahiye?"],
])("refuses in Hinglish: %s", (english, hinglish) => {
  expect(toHinglish(english)).toBe(hinglish);
});
