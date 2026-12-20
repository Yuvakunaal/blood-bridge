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
