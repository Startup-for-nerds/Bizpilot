/** Appearance setting. Light is the default; "system" follows the device. Stored in a cookie so the server renders the right theme. */
export type Theme = "light" | "dark" | "system";
export const THEME_COOKIE = "bp-theme";
export const THEMES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match this device" },
];

export function parseTheme(v: string | undefined): Theme {
  return v === "dark" || v === "system" ? v : "light";
}

export function currentTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return parseTheme(document.documentElement.dataset.theme);
}

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  // Not a secret, no session data: a plain preference cookie, kept for a year.
  document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}
