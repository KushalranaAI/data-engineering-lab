import { useSyncExternalStore } from "react";

/** Day is the default; index.html applies a saved "dark" before first paint. The shared tokens switch on <html data-theme>. */
export type Theme = "light" | "dark";
const KEY = "data-engineer:theme";
const listeners = new Set<() => void>();
const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

export function toggleTheme() {
  const next: Theme = read() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* the choice just won't persist */
  }
  listeners.forEach((l) => l());
}

export const useTheme = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, read);
