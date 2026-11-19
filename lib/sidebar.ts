/** The computer sidebar: "full" (256 px) or "icons" (64 px). Stored in a cookie like the theme, so the server
 *  renders the right width and the page never jumps (design §4.3). Phones and tablets always use the drawer. */
export type Sidebar = "full" | "icons";
export const SIDEBAR_COOKIE = "bp-sidebar";

export function parseSidebar(v: string | undefined): Sidebar {
  return v === "icons" ? "icons" : "full";
}

export function currentSidebar(): Sidebar {
  if (typeof document === "undefined") return "full";
  return parseSidebar(document.documentElement.dataset.sidebar);
}

export function setSidebar(v: Sidebar) {
  document.documentElement.dataset.sidebar = v;
  // Not a secret, no session data: a plain preference cookie, kept for a year.
  document.cookie = `${SIDEBAR_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}
