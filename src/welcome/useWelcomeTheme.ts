import { useCallback, useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY, type Theme } from "../hooks/useTheme";
import { writeStorage } from "../lib/readerPrefs";

/**
 * The product's theme on the landing (DESIGN.md §4.17, §5.11): the same key and
 * the same attribute on `<html>`, which the script in `welcome/index.html` has
 * set before the first paint. Not `useTheme` itself, whose first render reads
 * the reader's storage — markup printed at build time knows no reader, so here
 * the attribute is the state and the first render is the same for everybody.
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
    writeStorage(THEME_STORAGE_KEY, next);
    listeners.forEach((changed) => changed());
  }, []);
  return { theme, toggleTheme };
}
