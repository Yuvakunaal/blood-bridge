import { useStore } from "zustand";
import { chatActivity, selectHinglish } from "./chat.js";

export function ReplyLanguage() {
  const hinglish = useStore(chatActivity, (s) => s.hinglish);
  return (
    <div
      role="group"
      aria-label="Assistant reply language"
      className="inline-flex shrink-0 rounded-md border border-line-strong bg-canvas p-0.5"
    >
      {(["English", "Hinglish"] as const).map((language) => (
        <button
          key={language}
          type="button"
          aria-pressed={hinglish === (language === "Hinglish")}
          className="rounded-sm px-2 py-1 text-xs font-medium text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-pressed:bg-primary aria-pressed:text-on-primary"
          onClick={() => selectHinglish(language === "Hinglish")}
        >
          {language}
        </button>
      ))}
    </div>
  );
}
