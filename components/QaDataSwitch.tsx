"use client";
// Dev-only data switch, shown at the bottom of the screen in demo mode. It lives here rather than beside the
// variants in lib/qa-data.ts because that file has to stay plain TypeScript: the test build (tsconfig.test.json)
// compiles the modules a test imports, and it cannot compile JSX.
import { qaData, type QaData } from "@/lib/qa-data";

/** Dev-only switch shown at the bottom of the screen in demo mode. Switching reloads the page with ?data=… */
export function QaDataSwitch() {
  if (process.env.NODE_ENV === "production") return null;
  const opts: [QaData | null, string][] = [[null, "Demo data"], ["worst", "Worst case"], ["empty", "Empty"], ["one", "One"], ["huge", "6,000 rows"], ["new", "3 days old"], ["rough", "12 days old"], ["sparse", "Barely sells"], ["backstage", "Backstage PH"], ["max", "Max amounts"]];
  return (
    <div style={{ position: "fixed", bottom: 12, left: "50%", transform: "translateX(-50%)", zIndex: 1000, display: "flex", gap: 2, padding: 3, borderRadius: 999, background: "#e5e7eb", font: "12px system-ui", boxShadow: "0 1px 4px rgba(0,0,0,.15)" }} aria-label="QA data (dev only)">
      {opts.map(([v, label]) => (
        <a key={label} href={v ? `?data=${v}` : "?"} style={{ padding: "4px 10px", borderRadius: 999, color: "#111", textDecoration: "none", background: qaData === v ? "#fff" : "transparent", fontWeight: qaData === v ? 600 : 400 }}>{label}</a>
      ))}
    </div>
  );
}
