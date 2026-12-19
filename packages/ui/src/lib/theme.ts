import { useEffect, useState } from "react";

/*
 * Light, dark, or the device's setting. The choice is a display preference only, kept in
 * localStorage under THEME_KEY. index.html applies it before first paint with the same
 * rule as resolveTheme, so the page never flashes the wrong theme.
 */

export type ThemeChoice = "light" | "dark" | "system";

export const THEME_KEY = "bb-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): "light" | "dark" {
  return choice === "system" ? (systemDark ? "dark" : "light") : choice;
}

function systemIsDark() {
  return typeof matchMedia === "function" && matchMedia(DARK_QUERY).matches;
}

function apply(choice: ThemeChoice) {
  document.documentElement.dataset.theme = resolveTheme(choice, systemIsDark());
}

/** The visitor's theme choice, kept on <html data-theme>, in storage and across tabs. */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);

  useEffect(() => {
    apply(choice);
    if (choice !== "system" || typeof matchMedia !== "function") return;
    // Following the device: change when the device does.
    const media = matchMedia(DARK_QUERY);
    const follow = () => apply("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [choice]);

  useEffect(() => {
    // Another tab of this site changed the theme.
    const sync = (event: StorageEvent) => {
      if (event.key === THEME_KEY) setChoice(readThemeChoice());
    };
    addEventListener("storage", sync);
    return () => removeEventListener("storage", sync);
  }, []);

  const choose = (next: ThemeChoice) => {
    try {
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage blocked: the choice still applies to this page.
    }
    setChoice(next);
  };
  return [choice, choose];
}
