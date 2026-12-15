import { useCallback, useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY, type Theme } from "../hooks/useTheme";
import { writeStorage } from "../lib/readerPrefs";

/** What the script in `welcome/index.html` reads, and the only thing it does. */
const WELCOME_THEME_KEY = "taska.welcomeTheme";

/**
 * The landing's theme (DESIGN.md §5.11): the product's attribute on `<html>`,
 * which the script in `welcome/index.html` has set before the first paint, and
 * a key of its own. A press writes the product's key too, so a theme chosen here
 * goes on into the product; nothing comes back, because the product stores the
 * system's theme there without being asked. Not `useTheme` itself, whose first
 * render reads the reader's storage — markup printed at build time knows no
 * reader, so here the attribute is the state and the first render is the same
 * for everybody.
 */
const listeners = new Set<() => void>();

const readTheme = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function useWelcomeTheme() {
  const theme = useSyncExternalStore<Theme>(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    readTheme,
    () => "light",
  );
  const toggleTheme = useCallback(() => {
    const next: Theme = readTheme() === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    writeStorage(WELCOME_THEME_KEY, next);
    writeStorage(THEME_STORAGE_KEY, next);
    listeners.forEach((changed) => changed());
  }, []);
  return { theme, toggleTheme };
}
