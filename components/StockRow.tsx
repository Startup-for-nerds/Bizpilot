"use client";

import { AlertTriangle, Check } from "lucide-react";
import { IN_STOCK, STOCK_WORDS, rateLabel, stockTiming, type StockItem } from "@/lib/analytics";
import { dateLabel, qtyUnit } from "@/lib/format";
import { State } from "./ui";

/**
 * One item in the Insights "Days of stock left" list (review findings 5 and 9, UI review 21 Nov 2026).
 *
 * - The unit is written after "Stock:", the way the Overview's Stock card does it, so a free-text unit such as
 *   "bottle (500 ml)" never needs a guessed plural.
 * - "Running out" is kept for items that really are close (RUNNING_OUT_DAYS); anything further off reads "In stock".
 * - Under a day reads "Today", past a year reads "1 year+", never "0 days" or a date centuries away.
 */
export function StockRow({ item: i }: { item: StockItem }) {
  const t = stockTiming(i, dateLabel);
  const stock = `Stock: ${qtyUnit(Number(i.stock_qty), i.unit)}`;
  // A rate is only shown where it is still true: not for an item that stopped selling (QA 2 Dec 2026, finding 8).
  const rate = i.daily_use && i.status !== "not_selling" ? rateLabel(i.daily_use, i.unit) : null;
  const lastSold = i.status === "not_selling" && i.last_sold ? `last sold ${dateLabel(i.last_sold)}` : null;
  const words = i.status === "ok" && !t.urgent ? IN_STOCK : STOCK_WORDS[i.status];
  return (
    <div className="row">
      <span className="row-title">{i.name}</span>
      <span className="row-amount text-xl font-bold tabular">
        {t.amount}
        {t.unit && <span className="ml-1 text-sm font-medium text-slate-500">{t.unit}</span>}
      </span>
      <span className="row-detail">
        {i.status === "out_now"
          ? (rate ? `Out of stock, you were selling ${rate}` : "Out of stock")
          : [stock, rate, lastSold, t.when].filter(Boolean).join(", ")}
      </span>
      <State tone={words.tone} icon={words.tone === "muted" ? Check : AlertTriangle}>{words.label}</State>
    </div>
  );
}
