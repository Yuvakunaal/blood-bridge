// @vitest-environment jsdom
import { it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReplyLanguage } from "../src/ReplyLanguage.js";
import { savedHinglish, resetChatContext } from "../src/chat.js";

it("starts in English, allows keyboard selection and remembers across chat resets", async () => {
  const user = userEvent.setup();
  render(<ReplyLanguage />);
  const english = screen.getByRole("button", { name: "English", pressed: true });
  await user.tab();
  expect(document.activeElement).toBe(english);
  await user.tab();
  await user.keyboard("{Enter}");
  expect(savedHinglish()).toBe(true);
  resetChatContext();
  expect(screen.getByRole("button", { name: "Hinglish", pressed: true })).toBe(
    document.activeElement,
  );
  await user.click(english);
  expect(savedHinglish()).toBe(false);
});

it("leaves prior replies unchanged and applies the new language to the next turn", async () => {
  const { installTurnGuard } = await import("../src/turn-guard.js");
  const engine = { runTurn: async (_message: string) => ({ text: "By when are they needed?" }) };
  installTurnGuard(engine as unknown as import("../src/runtime-types.js").RuntimeEngine);
  const first = await engine.runTurn("kab tak?");
  const { selectHinglish } = await import("../src/chat.js");
  selectHinglish(true);
  const second = await engine.runTurn("When?");
  selectHinglish(false);
  expect(first.text).toBe("By when are they needed?");
  expect(second.text).toBe("Kab tak chahiye?");
});
