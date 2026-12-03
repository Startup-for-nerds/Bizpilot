# Audit: Insights tab and Overview cards (live, "Calibrated" with 90 days of test data), 23 Nov 2026

| # | Dimension | Score | Key finding |
|---|---|---|---|
| 1 | Accessibility | 3 | Chart has a screen-reader list and keyboard layer; text sizes in px ignore the device's large-text setting |
| 2 | Performance | 3 | Sales 0.3 s, Inventory 1.1 s, Reports 2.9 s with 2,288 sales |
| 3 | Theming | 4 | Tokens throughout; dark mode correct; detector found nothing |
| 4 | Responsive | 3 | No overflow at 360 px; long item names cut off with no way to read them on the Overview |
| 5 | Implementation integrity | 3 | Overview "10 to restock" vs Inventory "6 running low + 1 out" disagree |
| **Total** | | **16/20** | **Good** |

## Findings
- [P2] Overview and Inventory count restocking differently (Implementation integrity). Overview Stock card includes items that run out within 7 days (D-20); Inventory counts reorder level only. Recommendation: one shared rule in `lib/inventory.ts`. /impeccable harden
- [P2] Item names truncated with no way to read them: Overview Stock card and Top sellers (`components/modules/Dashboard.tsx`, `row-title truncate`). Recommendation: wrap to 2 lines, or `title` attribute plus tap-through. /impeccable adapt
- [P2] Counts without thousands separators: "2288 sales recorded", "Showing 1 to 10 of 2288" (Sales list header and pager). Recommendation: `Intl.NumberFormat`. /impeccable polish
- [P2] Daily rates shown to 3 decimals ("about 3.286 a day", "about 0.036 a day"). Recommendation: 1 decimal, and "about 1 a month" below 0.1 a day. /impeccable clarify
- [P3] Reports take ~2.9 s to load with 90 days of data. /impeccable optimize
- [P3] The chart's "today" marker sits on yesterday's bar. /impeccable polish
- [P3] At 360 px, an 11-character amount (₱190,017.45) squeezes its label to three lines (row-long threshold is 12+). /impeccable adapt
- [P3] The cost-price warning tells the owner to add a cost price to a custom catering line that has no product to add it to. /impeccable clarify

## Positive findings
- 2,288 sales page in 0.3 s; search finds accented names ("Nguyễn", 23 results).
- Stock statuses all read correctly with real data: out of stock first, "Today", slow seller 56 days, "1 year+", dead stock listed apart.
- Forecast: weekday medians, "Up about 11%", accuracy "off by about 22.1% on average", Monday named as closed, catering outlier ignored.
- No sideways scroll and no tiny tap targets at 360 px; dark mode readable; compact chart axes including negatives.

## Recommended actions
1. [P2] /impeccable harden: one restock rule for Overview and Inventory
2. [P2] /impeccable adapt: readable item names on the Overview cards
3. [P2] /impeccable clarify: rates and counts in plain numbers
4. [P3] /impeccable optimize: Reports load time
5. /impeccable polish

## Status (23 Nov 2026)
Fixed on `fix/live-audit-findings`: the restock counts (D-23), readable names, thousands separators, rates, the
"today" marker, phone labels and the cost-price wording. Open: Reports load time (measure first).
