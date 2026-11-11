"use client";

import { useEffect, useState } from "react";

/** Chart colours read from the CSS tokens, so Recharts (which needs plain colour strings) follows light and dark. */
export type ThemeColors = { moneyIn: string; moneyOut: string; profit: string; grid: string; tick: string; ink: string; surface: string; border: string };

const read = (): ThemeColors => {
  const css = getComputedStyle(document.documentElement);
  const c = (v: string) => `rgb(${css.getPropertyValue(v).trim().replace(/\s+/g, ", ")})`;
  return { moneyIn: c("--emerald-700"), moneyOut: c("--amber-500"), profit: c("--blue-600"), grid: c("--slate-100"), tick: c("--slate-500"), ink: c("--ink"), surface: c("--surface"), border: c("--slate-200") };
};

const FALLBACK: ThemeColors = { moneyIn: "#00674f", moneyOut: "#c48416", profit: "#6d3ba3", grid: "#e4e8e4", tick: "#414a45", ink: "#111413", surface: "#ffffff", border: "#cfd5d0" };

export function useThemeColors(): ThemeColors {
  const [colors, setColors] = useState<ThemeColors>(FALLBACK);
  useEffect(() => {
    const update = () => setColors(read());
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    return () => { mo.disconnect(); mq.removeEventListener("change", update); };
  }, []);
  return colors;
}

/** Recharts tooltip styled like the rest of the app. */
export const tooltipStyle = (c: ThemeColors) => ({
  contentStyle: { background: c.surface, border: `1px solid ${c.border}`, borderRadius: 12, color: c.ink, fontSize: 15, boxShadow: "none" },
  labelStyle: { color: c.ink, fontWeight: 600 },
  itemStyle: { color: c.ink },
  cursor: { stroke: c.border, fill: c.grid },
});
