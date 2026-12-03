# BizPilot — Design System

_Version 2.1 · 12 Nov 2026 · Built with Tailwind CSS on CSS-variable tokens (`app/globals.css`, `tailwind.config.ts`). Palette: **Midnight Emerald** (Deep Pine, Emerald Mint, Elegant Gold on near-black pine), with a matching light theme._

**Rule for every screen:** use the tokens, classes and components in this file. No raw hex colours, no font sizes below 13 px, no new component when a listed one fits. If something is missing, add it here first.

---

## 1. Principles
1. **Easy to read comes first.** Body text is 17 px on phones. Nothing is smaller than 13 px. Secondary text holds at least 5:1 contrast.
2. **Numbers are the product.** One headline amount per screen; every amount right-aligned, tabular, two decimals, in the main text colour. Only negative amounts turn red, with a minus sign.
3. **Lists, not cards.** Related figures and records sit in one grouped list with hairline dividers. No grids of stat boxes, no icon tiles, no shadows. **One exception: the Overview** is a grid of cards so it fits one laptop screen (D-26, §4.3). Every other screen keeps lists.
4. **Colour never works alone.** Every state is an icon plus words ("Owes ₱5,200.00", "Running low").
5. **Plain words.** "Customers owe you", not "Accounts receivable". Sentence case everywhere, never uppercase labels.
6. **Phone first.** Design at 390 px; nothing may scroll sideways at 320 px except a table inside its own scroller.

---

## 2. Tokens

All colours are CSS variables stored as `r g b` channels, so Tailwind opacity modifiers work (`bg-black/40`). Light is the default theme. Dark applies when the owner picks it in **Settings → Appearance** (`<html data-theme="dark">`), or picks *Match this device* (`data-theme="system"`) and the device is dark. The choice is a cookie (`bp-theme`, `lib/theme.ts`) read by `app/layout.tsx`, so the page never flashes the wrong theme.

### 2.1 Brand colours (one job each)
| Colour | Value | Token / class | Job |
|---|---|---|---|
| Midnight Emerald | `#0C1514` page, `#122120` surface | `page`, `surface` | Dark backgrounds: near-black with a pine tint |
| Deep Pine | `#123D3D` | `pine`, `emerald-50` (dark), `emerald-900` (light) | Light-theme primary button and logo; dark-theme active menu item and success grounds |
| Emerald Mint | `#3CD98E` | `mint`, `emerald-600` (dark) | Dark-theme primary button and logo; links, money in, success, the money-in chart |
| Elegant Gold | `#D4AF37` | `gold`, `blue-*` | Highlights: the active menu marker and icon, picked chips, info, the money-out chart, the dark focus ring |

### 2.2 Palette mapping
Tailwind's palette names are kept so classes stay familiar, but each now means one thing and is defined for both themes:

| Palette | Means | Typical classes |
|---|---|---|
| `slate` | Neutrals with a pine tint | `text-slate-500` secondary text, `text-slate-400` captions, `border-slate-200` hairlines, `bg-slate-50/100` fills |
| `emerald` | Deep Pine to Emerald Mint: brand, links, money in, success | `text-emerald-700`, `bg-emerald-50` |
| `blue` | **Elegant Gold** (the name is historical) | `text-blue-600` gold ink, `bg-blue-50` gold tint, `bg-blue-500` gold bars |
| `amber` | Warning orange: low stock, part paid, preview mode | `text-amber-600`, `bg-amber-50` |
| `rose` | Negative, unpaid, errors, delete | `text-rose-600`, `bg-rose-50` |
| `white` | **The surface colour** (white in light, `#122120` in dark) | `bg-white` = `bg-surface` |

Semantic tokens: `page`, `surface`, `ink` (main text), `brand`, `brand-edge`, `on-brand`, `danger`, `on-danger`, `focus`, `mint`, `pine`, `gold`. There are no `gray`, `red`, `green`, `violet`, `indigo` or `orange` classes; Tailwind will not generate them.

### 2.3 Key values
| Token | Light | Dark |
|---|---|---|
| `page` | `#F3F6F5` | `#0C1514` |
| `surface` | `#FFFFFF` | `#122120` |
| `ink` | `#0E1A19` | `#E8EEEC` |
| `slate-500` (secondary) | `#3A4D4A` | `#AEBFBB` |
| `slate-400` (captions) | `#536663` | `#8FA39F` |
| `slate-300` (control outlines) | `#7F918E` | `#557070` |
| `slate-200` (hairlines) | `#CDD9D6` | `#253A38` |
| `brand` (primary button) | `#123D3D` Deep Pine, text `#F2FBF7` | `#3CD98E` Emerald Mint, text `#0B1413` |
| `emerald-700` (links, money in) | `#126B4B` | `#5FE3A5` |
| `blue-600` (gold ink) | `#86690F` | `#D4AF37` |
| `amber-600` (warning) | `#A04D0C` | `#FF9F5A` |
| `rose-600` | `#B8321F` | `#FF7A6B` |
| `focus` | `#123D3D` | `#D4AF37` |

Measured contrast (both themes): main text ≥ 14:1, secondary ≥ 8.7:1, captions ≥ 5.4:1, links ≥ 5.7:1, gold ink ≥ 4.8:1, state colours ≥ 5:1 on their grounds, control outlines ≥ 3:1, button text ≥ 10:1.

### 2.4 Charts
Read colours with `useThemeColors()` (`lib/useThemeColors.ts`); Recharts needs plain colour strings, and the hook re-reads them when the theme changes. Money in = `moneyIn` (Emerald Mint), money out = `moneyOut` (Elegant Gold), profit and running lines = `profit` (neutral slate). Use `tooltipStyle(colors)` for tooltips and 13 px ticks.

### 2.5 Typography
- **Font:** the system font (SF Pro on Apple devices, Segoe UI or Roboto elsewhere). No web font download.
- **Sizes** (Tailwind classes are remapped): `text-xs` 13/18 · `text-sm` 15/21 · `text-base` 17/24 · `text-lg` 20/26 · `text-xl` 24/30 · `text-2xl` 28/34 · `text-3xl` 32/38 (page title) · `text-4xl` 44/48 (the one headline amount). Large sizes are tracked tighter automatically.
- `font-extrabold` renders as 700. Use weight and size together for hierarchy.
- Every table and `.tabular` element uses tabular figures.
- Inputs are 17 px on phones so iOS does not zoom.

### 2.6 Spacing, radius, elevation, motion
- **Spacing:** Tailwind 4 px scale. Screen gutter 16 px on phones, 32 px on desktop. 24–32 px between sections.
- **Radius:** `rounded-md` 8 (tags) · `rounded-lg` 10 · `rounded-xl` 14 (inputs, buttons, notes) · `rounded-2xl` 20 (sheets) · lists and cards 16.
- **Elevation:** none. `shadow-*` classes are switched off. Layers are separated by hairline outlines; anything floating (toasts, sheets) gets a `slate-300` outline.
- **Motion:** buttons scale to 0.97 on press (160 ms, `cubic-bezier(0.23, 1, 0.32, 1)`); sheets and toasts rise 16 px and fade in over 200 ms. The menu drawer slides in from the left and the desktop sidebar slides to its icon strip, both 200 ms on the same curve, `transform` and `opacity` only; the content's width changes in one step, never animated. Nothing bounces, lists and amounts never animate, and reduced motion swaps movement for a short fade.

---

## 3. Formatting rules
| Data | Format | Example |
|---|---|---|
| Money | `money()` in `lib/format.ts` (`Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })`) | ₱1,234.50 |
| Negative money | Minus sign + `text-rose-600` | −₱1,200.00 |
| Large amount | Full value; compact (`₱1.2M`) only on chart axes | ₱1,250,000.00 |
| Percentage | 1 decimal | 32.5% |
| Change vs previous | Trend icon + "Up 12%" / "Down 5%" | Up 12% |
| Date | `dateLabel()`, Asia/Manila | Nov 12, 2026 |
| Joining facts | Commas, never middle dots | Nov 12, 2026, Maria Santos |
| Age of a balance | "2 days unpaid" in the detail line | |

---

## 4. Layout

### 4.1 App frame (`components/AppShell.tsx`)
- **Desktop (≥ 1024 px):** fixed left sidebar on `surface` with the BizPilot mark and the menu built from enabled modules (`lib/modules.ts`). Two states, switched by the button next to the mark and remembered on the device (`bp-sidebar` cookie, read on the server so nothing jumps): **full** (256 px, icons and names) and **icons** (a 64 px strip; the name shows as a tooltip on hover and keyboard focus and stays readable by screen readers). The active item has a Deep Pine fill (`emerald-50`), `ink` text, a gold icon and a gold marker on its right edge (in the strip: a 44 px square).
- **Phone and tablet:** a header with a ☰ button and the business name. ☰ opens the same menu as a drawer from the left (`components/MenuDrawer.tsx`, `min(280px, 85vw)`, `slate-300` outline, dim backdrop). It closes on a pick, the backdrop, X or Esc; while open, focus stays inside and the page does not scroll. There is no tab strip, no bottom navigation bar and no floating add button.
- Each section has its own address after `#` (e.g. `/#reports`, `lib/sections.ts`), so Refresh, Back and Forward keep the place.
- Content fills the width beside the sidebar (16 px gutter on phones, 32 px on desktop, 40 px from 1536 px). Only running paragraphs keep a reading width. The page title (`text-3xl`) is the only title; screens do not repeat it inside a box.

### 4.2 List screen anatomy
1. `ListHeader`: record count on the left, the main action on the right (full width on phones).
2. Filter grid: `SearchBox` first, then selects and `DateRange`. Always `grid-cols-1` on phones.
3. `FilterSummary` while filters are on: "Showing 3 of 12, totalling ₱9,200.00" and Clear filters. Counts and totals cover every match, not just the page.
4. `ListBody` wraps one `.list` of rows, **10 per page** (`PAGE_SIZE` in `lib/useServerList.ts`), with the `Pager` under it ("Showing 11 to 20 of 134", Previous, Page 2 of 14, Next). Tapping a row opens or edits the record; delete is a grey `IconButton` at the end of the row that turns red on hover.
5. Empty, loading and error states inside a `.card`. `ListBody` picks the state; only the list area changes, never the title, actions or filters.
6. Search and filters go through `useServerList`: 250 ms after the last keystroke, cursor paging, outdated answers dropped. Every list runs in the database (`list_*` functions, migrations 030–031, called from `lib/search-api.ts`). Preview mode pages the sample data in memory. `abib`'s `search_*` functions (its migration 024) were not merged.

### 4.3 Summary screens (Overview, Inventory, Purchases, a customer, a project, Cash flow, Who owes you)
One headline amount (`text-4xl`) with its label above and one line of context under it, then a `StatList` of the other figures.

**The Overview is the exception (D-26, 2 Dec 2026).** It fits a 1366×768 laptop without scrolling (about 650 px of page inside the browser) for a business with up to five small cards. Built from `components/overview/OverviewParts.tsx`:
- **Title row:** "Overview", the period being shown, and the Period picker, on one row. No greeting.
- **Band 1 (284 px from `xl`):** the one big card, Sales in this period (`text-4xl`) with the sales and expenses chart inside it, beside a 2×3 grid of `Tile`s: Cash received, Customers owe you, Expenses, Gross profit, Net profit, Projected next 7 days. A tile is a label, the full amount (`text-lg`, never shortened) and one line of change or state.
- **Band 2 (184 px rows from `xl`):** small `Card`s, module cards first (Stock, Food cost, Appointments, Projects), then Top sellers, Expenses by category and Recent activity. Each shows its figure, its state on the line under it, and its two most pressing rows (three for the ranked and recent cards). Up to five sit in one row; more wrap into two even rows, and Recent activity stretches over any empty slot.
- **Everything opens something:** a card's title (with a chevron) opens its page, a tile opens the list or report behind its figure, a row opens its record's list, a chart point opens the day sheet. Nothing on the Overview is display-only.
- **Charts:** money in is Emerald Mint, money out is Elegant Gold. Expense categories are one segmented gold bar with a legend (a ring was tried and dropped: at 200 px its legend had room for one letter). Top sellers carry a mint share bar.
- **Smaller screens:** tablets stack the bands (tiles three across, cards two across); phones are one column with Sales first, and scroll. Nothing scrolls sideways.
- Cards are `.ov-card` (the `.card` surface); a card or tile that is a button adds `.ov-hit` (hover fill, press to 0.985). Rows inside cards are `.ov-row`. No shadows, as everywhere.

### 4.4 Reports
Analytical reports keep real tables, because comparing columns is their purpose. Tables sit in a `.card` with their own horizontal scroller; header cells are sentence case, semibold, `text-slate-500`.

### 4.5 Forms
Labels above inputs, help text under them in `text-slate-500`, errors in an alert with an icon. Dialogs are bottom sheets on phones and centred on larger screens; the main button is full width at the bottom on phones with Cancel under it.

---

## 5. Components

### 5.1 CSS classes (`app/globals.css`)
| Class | Use |
|---|---|
| `.btn` + `.btn-primary` (Deep Pine in light, Emerald Mint in dark) / `.btn-light` (`.btn-secondary`) / `.btn-outline` / `.btn-danger` / `.btn-danger-soft`, size `.btn-sm` | Buttons: 52 px on phones, 44 px on larger screens, 36 px for `.btn-sm` |
| `.field` | Text inputs, selects, textareas, date inputs |
| `.link` | Text actions, in `emerald-700` |
| `.card` | A flat container with a hairline outline |
| `.list`, `.row`, `.row-title`, `.row-amount`, `.row-detail`, `.row-state` | Grouped list rows (title and amount on line one, detail and state on line two) |
| `.ov-card`, `.ov-hit`, `.ov-row`, `.ov-text-hit` | Overview only (D-26): a card surface, the hover and press response of a card that is a button, a compact row inside a card, a figure that opens its page |
| `.seg` | Segmented control |
| `.nav-item` | Sidebar and phone tab strip items |
| `input[type=checkbox][role=switch]` | On/off switch, emerald when on |
| `.skel` | Skeleton placeholder bar with a slow shimmer (none with reduced motion) |
| `.search-loader-box`, `.search-loader` | The searching loader: three columns of 16 px squares stepping in turn, in `emerald-600`; it fades instead with reduced motion |
| `.dp-*` | The calendar: `.dp-trigger` (the field), `.dp-pop`, `.dp-head`, `.dp-nav`, `.dp-day`, `.dp-today` (gold ring), `.dp-sel` (filled), `.dp-mid` (days inside a range), `.dp-out` (other month), `.dp-preset` / `.dp-preset-on` |

### 5.2 React components (`components/ui.tsx`)
`Modal` (sheet on phones, Esc closes, locks scrolling) · `ConfirmDialog` (every delete) · `Form`, `FormRow` · `SearchBox` · `DateRange` (wraps `DateRangePicker`) · `ListBody`, `Pager` · `SkeletonRows`, `SkeletonStats`, `SearchingState` · `UnitSelect` · `Segmented` · `State` (icon + words, tones `pos`, `neg`, `warn`, `muted`, `info`) · `Badge` (small tags for categorical status: Booked, Active, Inactive) · `StatList` · `ListHeader` · `FilterSummary` · `IconButton` (44 px) · `BackButton` · `EmptyState`, `LoadingState`, `ErrorState`.

From `components/DatePicker.tsx`: `DatePicker` (one date; `min`, `max`, `clearable`) and `DateRangePicker` (quick picks plus a two-click range). Both open a popover under the field on larger screens and a bottom sheet on phones, with day, month and year views and full keyboard use (arrows, Page Up/Down, Home/End, Enter, Esc). Never use `<input type="date">`.

From `components/modules/Sales.tsx`: `PayState` (Paid / Owes ₱x / Unpaid ₱x) and `unpaidAge()`.

### 5.3 States
- **Empty:** a plain icon, a title, one sentence and the main action.
- **Loading:** skeleton rows or skeleton figures shaped like what is coming; never a blank page or a full-screen spinner.
- **Searching:** the searching loader, inside the list area only.
- **Error:** what failed in plain words and Try again. Never raw error text (Security.md rule 28).
- **Notes and warnings:** an icon plus a sentence in `text-slate-600`; a tinted box only for preview mode and links that are shown once.

### 5.4 Icons
lucide-react, 1.75 px stroke in navigation, 16–18 px in buttons and rows, 28 px in empty states. Icons appear only where they carry a state or an action, never as decoration.

---

## 6. Accessibility
- Contrast: WCAG 2.1 AA in both themes (figures in §2.3).
- Visible 2 px focus ring (`focus` token) on every interactive element.
- Touch targets at least 44 × 44 px; chips and icon buttons extend their hit area.
- Every input has a visible label; placeholders only show a format.
- Status always has words, never colour alone.
- Dialogs close with Esc and lock page scrolling; the toast region is `aria-live`.
- Reduced motion is respected everywhere.

## 7. Writing style
- Sentence case everywhere, including buttons and table headers.
- A button says what happens ("Record payment"), and the toast confirms it ("Payment recorded").
- Money terms: Sales, Cash received, Customers owe you, You owe suppliers, Gross profit, Net profit.
- Confirmations say the consequence: "Delete this sale? Its stock will be returned and its payments removed."
- No exclamation marks, no emoji, no middle dots.
