"use client";

import { STOCK_WORDS, trimQty, type StockItem } from "@/lib/analytics";
import { dateLabel } from "@/lib/format";
import { State } from "./ui";

/**
 * One item in a "days of stock left" list. Shared by the Overview's "Running out soon" card and the Insights tab, so
 * the two can never word or round the same item differently again (review findings 5 and 9).
 */
export function StockRow({ item: i }: { item: StockItem }) {
  return (
    <div className="row">
      <span className="row-title">{i.name}</span>
      <span className="row-amount text-xl font-bold tabular">
        {i.status === "out_now" ? "0" : i.days_left}
        <span className="ml-1 text-sm font-medium text-slate-500">{i.days_left === 1 ? "day" : "days"}</span>
      </span>
      <span className="row-detail">
        {i.status === "out_now"
          ? i.daily_use
            ? `Out of stock. You were selling about ${trimQty(i.daily_use)} a day`
            : "Out of stock"
          : `${trimQty(i.stock_qty)}${i.unit ? ` ${i.unit}` : ""} left, about ${trimQty(i.daily_use ?? 0)} a day`}
        {i.runout_date ? `, runs out ${dateLabel(i.runout_date)}` : ""}
      </span>
      <State tone={STOCK_WORDS[i.status].tone}>{STOCK_WORDS[i.status].label}</State>
    </div>
  );
}
