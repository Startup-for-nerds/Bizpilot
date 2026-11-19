/** Each menu section has its own address after "#" (e.g. /#reports), so Refresh, Back and Forward keep the place
 *  (design: docs/superpowers/specs/2026-11-19-five-improvements-design.md §4.2). */

/** "Products & Services" → "products-services". */
export function sectionSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** The section named by the address, if this person may open it; otherwise Overview. */
export function sectionFromHash(hash: string, allowed: string[]): string {
  const slug = hash.replace(/^#/, "").toLowerCase();
  return allowed.find((n) => sectionSlug(n) === slug) ?? "Overview";
}
