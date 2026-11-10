# BizPilot — Design System

_Version 1.0 · 10 Nov 2026 · Target: **shadcn/ui on Tailwind CSS**. The app today uses hand-written Tailwind classes; new and touched screens move to these tokens and components (roadmap Phase 0, "shadcn/ui adoption")._

**Rule for every screen:** use tokens and components from this file. No raw hex colors, no one-off font sizes, no new component when a listed one fits. If something is missing, add it here first.

---

## 1. Principles
1. **Phone first.** Most owners and cashiers use a phone. Design at 360 px, then scale up.
2. **Numbers are the product.** Money and quantities are large, aligned and easy to compare.
3. **Plain words.** "Who owes you", not "Accounts receivable". Explain a term once in helper text if needed.
4. **Every number leads somewhere.** Tiles, chart points and list rows are tappable and open the filtered detail.
5. **Calm, not flashy.** Neutral surfaces, one brand color, status colors only for meaning.

---

## 2. Design tokens

Tokens are CSS variables in `app/globals.css`, mapped to Tailwind through the shadcn theme. Values below are given in hex for clarity; store them in the format your Tailwind version uses (HSL channels for Tailwind v3 shadcn, `oklch()` for Tailwind v4 shadcn).

### 2.1 Color — light theme
| Token | Hex | Use |
|---|---|---|
| `--background` | `#FFFFFF` | Page background |
| `--foreground` | `#0F172A` | Main text |
| `--muted` | `#F1F5F9` | Subtle backgrounds, table header |
| `--muted-foreground` | `#64748B` | Secondary text, labels |
| `--card` | `#FFFFFF` | Cards |
| `--card-foreground` | `#0F172A` | Card text |
| `--border` | `#E2E8F0` | Borders, dividers |
| `--input` | `#CBD5E1` | Input borders |
| `--ring` | `#0F766E` | Focus ring |
| `--primary` | `#0F766E` (teal 700) | Main actions, active nav, links |
| `--primary-foreground` | `#FFFFFF` | Text on primary |
| `--secondary` | `#F1F5F9` | Secondary buttons |
| `--secondary-foreground` | `#0F172A` | |
| `--accent` | `#CCFBF1` (teal 100) | Hover/selected rows, highlights |
| `--accent-foreground` | `#134E4A` | |
| `--destructive` | `#DC2626` | Delete, errors |
| `--destructive-foreground` | `#FFFFFF` | |

### 2.2 Color — dark theme
| Token | Hex |
|---|---|
| `--background` | `#0B1120` |
| `--foreground` | `#F1F5F9` |
| `--muted` | `#1E293B` |
| `--muted-foreground` | `#94A3B8` |
| `--card` | `#111827` |
| `--border` | `#1F2937` |
| `--input` | `#334155` |
| `--ring` | `#2DD4BF` |
| `--primary` | `#14B8A6` |
| `--primary-foreground` | `#042F2E` |
| `--accent` | `#134E4A` |
| `--accent-foreground` | `#CCFBF1` |
| `--destructive` | `#EF4444` |

### 2.3 Status colors (meaning only)
Each status has a background, text and dot color. Never use color alone: always pair with a word.

| Status token | Light bg / text | Used for |
|---|---|---|
| `--success` | `#DCFCE7` / `#166534` | Paid, In stock, Healthy food cost, profit up |
| `--warning` | `#FEF3C7` / `#92400E` | Partial, Low stock, Watch food cost, cost-coverage warning |
| `--danger` | `#FEE2E2` / `#991B1B` | Unpaid, Out of stock, High food cost, loss, negative stock |
| `--info` | `#DBEAFE` / `#1E40AF` | Neutral notices, scheduled, demo mode |
| `--neutral` | `#F1F5F9` / `#334155` | Draft, untracked, paused |

### 2.4 Chart colors
`--chart-1 #0F766E` (sales / money in) · `--chart-2 #F59E0B` (expenses / money out) · `--chart-3 #6366F1` (profit) · `--chart-4 #EC4899` · `--chart-5 #64748B` (previous period, dashed). Money in is always chart-1 and money out chart-2 across every chart.

### 2.5 Typography
- **Font:** Inter (via `next/font`), fallback `system-ui, sans-serif`.
- **Numbers:** `font-variant-numeric: tabular-nums` (`tabular-nums` class) on every amount, quantity, date and percentage.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `text-display` | 30 / 36 | 700 | KPI values on Overview |
| `text-h1` | 24 / 32 | 700 | Page title |
| `text-h2` | 20 / 28 | 600 | Section title, dialog title |
| `text-h3` | 16 / 24 | 600 | Card title |
| `text-body` | 14 / 20 | 400 | Default text, table cells |
| `text-small` | 12 / 16 | 500 | Labels, badges, helper text |

Inputs use 16 px text on mobile so iOS does not zoom.

### 2.6 Spacing, radius, shadow, motion
- **Spacing scale:** Tailwind 4 px scale; use 1, 2, 3, 4, 6, 8, 12 (4–48 px). Card padding `p-4` mobile, `p-6` desktop. Gap between cards `gap-4`.
- **Radius:** `--radius: 0.75rem` (cards, dialogs); inputs and buttons `rounded-md` (0.5rem); badges `rounded-full`.
- **Shadow:** cards `shadow-sm`; popovers/dialogs `shadow-lg`. No other shadows.
- **Motion:** 150 ms ease-out for hover/press, 200 ms for dialogs and sheets. Respect `prefers-reduced-motion`.
- **Z-index:** nav 40, sheet/dialog 50, toast 100.

---

## 3. Formatting rules
| Data | Format | Example |
|---|---|---|
| Money | `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })` | ₱1,234.50 |
| Negative money | Minus sign + danger color | −₱1,200.00 |
| Large KPI | Full value; compact (`₱1.2M`) only in chart axes | ₱1,250,000.00 |
| Percentage | 1 decimal | 32.5% |
| Change vs previous | Arrow + % + word | ▲ 12.4% vs last month |
| Date | `d MMM yyyy`, Asia/Manila | 10 Nov 2026 |
| Date + time | `d MMM yyyy, h:mm a` | 10 Nov 2026, 3:05 PM |
| Quantity | Up to 2 decimals, trim zeros | 2.5 kg |
| Age | `Unpaid (40 days)` | |

Use one shared formatter module (`lib/format.ts`); never format money inline.

---

## 4. Layout rules

### 4.1 Breakpoints
`sm 640` · `md 768` · `lg 1024` · `xl 1280`. Design at 360 px first.

### 4.2 App shell
- **Desktop (≥ lg):** fixed left sidebar 240 px (business name, menu built from enabled modules, user menu at bottom); top bar with page title, period selector and primary action.
- **Mobile (< lg):** top bar (title + menu button) and a bottom navigation with up to 5 items: Overview, Sales, **New sale** (center, primary), Products/Inventory, More. "More" opens a sheet with the rest of the menu.
- The menu is generated from `lib/modules.ts`; never hard-code module tabs.
- Content max width 1280 px, centered; page padding `px-4` mobile, `px-6`–`px-8` desktop.

### 4.3 Page anatomy (every list page)
1. Page header: title, short description (optional), primary action button on the right (full-width sticky bottom button on mobile for frequent actions like New sale).
2. Filter bar: search box always visible, then filters (date range, status, category) and an active-filter chip row with "Clear".
3. Content: table on desktop, card list on mobile (same data, same order).
4. Totals row/summary for the filtered set.
5. Empty, loading and error states (see §5.10).

### 4.4 Overview grid
- KPI tiles: 2 columns on mobile, 4 on desktop.
- Charts: full width on mobile, 2/3 + 1/3 split on desktop (trend + top lists).
- Module widgets (stock value, restock soon, food cost) appear below core KPIs in the order of `lib/modules.ts`.

### 4.5 Forms
- One column on mobile, two columns on desktop for short fields; long forms in a sheet (mobile) or dialog (desktop).
- Labels above inputs; required fields marked; errors under the field in danger color.
- Primary action bottom right (desktop) / full-width bottom (mobile). Cancel is secondary.

---

## 5. Components (shadcn/ui based)

Install with the shadcn CLI into `components/ui/`. App-specific components live in `components/` and are built from these.

### 5.1 Button
Variants: `default` (primary), `secondary`, `outline`, `ghost`, `destructive`, `link`. Sizes: `sm` (32 px), `default` (40 px), `lg` (44 px, mobile primary). Icon buttons always have `aria-label`. Show a spinner and disable while submitting; never allow double submit on money actions.

### 5.2 Input, Select, Textarea, Checkbox, Switch, Date picker
- Money input: `inputMode="decimal"`, ₱ prefix, right-aligned, 2 decimals on blur.
- Quantity input: `inputMode="decimal"` with − / + steppers on mobile.
- Date picker: shadcn Calendar in a Popover; presets for ranges (Today, This week, This month, Last month, Custom).
- Switch is used for module toggles and "Track stock".

### 5.3 Card / KPI tile (`KpiTile`)
Label (`text-small`, muted) → value (`text-display`, tabular) → change line (arrow + % + "vs previous period", success/danger color) → optional warning line. Whole tile is a button that opens the filtered tab; hover uses `--accent`.

### 5.4 Badge / StatusBadge
`rounded-full`, `text-small`, status colors from §2.3, dot + text. Sale status: `Paid`, `Partial (12 days)`, `Unpaid (40 days)`. Stock: `In stock`, `Low`, `Out`, `Negative`. Food cost: `Healthy`, `Watch`, `High`.

### 5.5 Table (`DataTable`)
shadcn Table + the existing generic table hook. Sticky header, zebra off, row hover `--accent`. Numeric columns right-aligned and tabular. Sortable headers show an arrow. Row click opens detail; row actions in a `⋯` dropdown. Below `md` switch to `CardList`.

### 5.6 CardList (mobile rows)
Each row: primary text (name/customer) + amount right-aligned on line 1; secondary info + StatusBadge on line 2. Min height 56 px.

### 5.7 Dialog, Sheet, AlertDialog
- Dialog (desktop) / Sheet from bottom (mobile) for create/edit forms.
- AlertDialog for every delete: states what will be deleted and the effect (e.g. "Stock will be returned"). Destructive button on the right.

### 5.8 Toast (Sonner)
Success after save ("Sale saved"), error with a short reason. No toasts for routine navigation. Auto-dismiss 4 s; errors stay until closed.

### 5.9 Charts
Recharts (shadcn chart wrapper). Line/area for trends, horizontal bars for top lists. Tooltips show formatted money. Clickable points open the filtered tab. Previous period as dashed `--chart-5`.

### 5.10 States
- **Empty:** icon, one-sentence explanation, primary action ("Add your first product").
- **Loading:** skeletons shaped like the content; never a blank page.
- **Error:** what failed in plain words + "Try again". Never show raw error text or stack traces (Security.md §20).
- **Warning banner:** for cost-coverage and negative-stock warnings, `--warning` colors, dismissible per session.
- **Demo/preview mode:** persistent `--info` banner so nobody mistakes it for real data.

### 5.11 Navigation
Sidebar item: icon (lucide-react, 20 px) + label; active item has `--accent` background and `--primary` text. Bottom nav item: icon + 11 px label, active in `--primary`.

### 5.12 Icons
lucide-react only, 16 px inline / 20 px nav / 24 px empty states, stroke width 2.

---

## 6. Accessibility
- Contrast: WCAG 2.1 AA (4.5:1 text, 3:1 large text and UI).
- Visible focus ring (`--ring`, 2 px) on every interactive element.
- Touch targets ≥ 44 × 44 px.
- Every input has a `<label>`; errors linked with `aria-describedby`.
- Status always has text, never color alone.
- Dialogs trap focus and close with Esc.

## 7. Writing style (microcopy)
- Sentence case for everything ("New sale", not "New Sale").
- Verbs on buttons: "Save sale", "Record payment", "Add stock".
- Money terms: Sales, Cash received, Who owes you, You owe suppliers, Gross profit, Net profit.
- Confirmations say the consequence: "Delete this sale? Its stock will be returned and its payments removed."

## 8. Migration from current Tailwind classes
1. Add tokens to `globals.css` and the Tailwind theme.
2. Add shadcn components used above.
3. Replace screens one at a time when they are next touched; don't do a big-bang rewrite.
4. Remove hand-written duplicates once a screen is moved.
