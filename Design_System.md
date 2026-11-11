# BizPilot — Design System

_Version 2.0 · 12 Nov 2026 · Built with Tailwind CSS on CSS-variable tokens (`app/globals.css`, `tailwind.config.ts`). The reference with live previews is the **BizPilot** design system artifact in Claude (Deep Emerald, Lilac Mist, Volt Yellow)._

**Rule for every screen:** use the tokens, classes and components in this file. No raw hex colours, no font sizes below 13 px, no new component when a listed one fits. If something is missing, add it here first.

---

## 1. Principles
1. **Easy to read comes first.** Body text is 17 px on phones. Nothing is smaller than 13 px. Secondary text holds at least 5:1 contrast.
2. **Numbers are the product.** One headline amount per screen; every amount right-aligned, tabular, two decimals, in the main text colour. Only negative amounts turn red, with a minus sign.
3. **Lists, not cards.** Related figures and records sit in one grouped list with hairline dividers. No grids of stat boxes, no icon tiles, no shadows.
4. **Colour never works alone.** Every state is an icon plus words ("Owes ₱5,200.00", "Running low").
5. **Plain words.** "Customers owe you", not "Accounts receivable". Sentence case everywhere, never uppercase labels.
6. **Phone first.** Design at 390 px; nothing may scroll sideways at 320 px except a table inside its own scroller.

---

## 2. Tokens

All colours are CSS variables stored as `r g b` channels, so Tailwind opacity modifiers work (`bg-black/40`). Light is the default theme. Dark applies when the owner picks it in **Settings → Appearance** (`<html data-theme="dark">`), or picks *Match this device* (`data-theme="system"`) and the device is dark. The choice is a cookie (`bp-theme`, `lib/theme.ts`) read by `app/layout.tsx`, so the page never flashes the wrong theme.

### 2.1 Brand colours (one job each)
| Colour | Value | Token / class | Job |
|---|---|---|---|
| Deep Emerald | `#00674F` | `brand`, `emerald-*` | Primary button, brand mark, money coming in, success, the selected nav icon |
| Lilac Mist | `#B57EDC` | `lilac` (fill), `blue-*` (ink) | Text actions (View, Retry, Clear filters), focused input, picked chips, info notes. Never a button or a background |
| Volt Yellow | `#CEFF00` | `volt` | Keyboard focus ring in dark only. Not on buttons, chips or tags |

### 2.2 Palette mapping
Tailwind's palette names are kept so classes stay familiar, but each now means one thing and is defined for both themes:

| Palette | Means | Typical classes |
|---|---|---|
| `slate` | Neutrals | `text-slate-500` secondary text, `text-slate-400` captions, `border-slate-200` hairlines, `bg-slate-50/100` fills |
| `emerald` | Brand, money in, success | `text-emerald-700`, `bg-emerald-50` |
| `blue` | Lilac Mist ink | `text-blue-600` links, `bg-blue-50` info |
| `amber` | Warning, low stock, part paid, money out in charts | `text-amber-600`, `bg-amber-50` |
| `rose` | Negative, unpaid, errors, delete | `text-rose-600`, `bg-rose-50` |
| `white` | **The surface colour** (white in light, `#181C1A` in dark) | `bg-white` = `bg-surface` |

Semantic tokens: `page` (screen background), `surface`, `ink` (main text), `brand`, `brand-edge`, `on-brand`, `danger`, `on-danger`, `focus`. There are no `gray`, `red`, `green`, `violet`, `indigo` or `orange` classes; Tailwind will not generate them.

### 2.3 Key values
| Token | Light | Dark |
|---|---|---|
| `page` | `#F4F5F3` | `#101312` |
| `surface` | `#FFFFFF` | `#181C1A` |
| `ink` | `#111413` | `#E5E5E5` |
| `slate-500` (secondary) | `#414A45` | `#B4BBB7` |
| `slate-400` (captions) | `#5B655F` | `#969E99` |
| `slate-300` (control outlines) | `#858E88` | `#6B7470` |
| `slate-200` (hairlines) | `#CFD5D0` | `#363D3A` |
| `emerald-700` | `#00674F` | `#5FD9B0` |
| `blue-600` (lilac ink) | `#6D3BA3` | `#C9A0E8` |
| `amber-600` | `#8A5200` | `#FFB547` |
| `rose-600` | `#B8321F` | `#FF7A6B` |
| `focus` | `#00674F` | `#CEFF00` |

Measured contrast (both themes): main text ≥ 13:1, secondary ≥ 8:1, captions ≥ 5.4:1, links ≥ 6.8:1, state colours ≥ 5:1 on their grounds, control outlines ≥ 3:1.

### 2.4 Charts
Read colours with `useThemeColors()` (`lib/useThemeColors.ts`); Recharts needs plain colour strings, and the hook re-reads them when the theme changes. Money in = `moneyIn` (emerald), money out = `moneyOut` (amber), profit and running lines = `profit` (lilac ink). Use `tooltipStyle(colors)` for tooltips and 13 px ticks.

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
- **Motion:** buttons scale to 0.97 on press (160 ms, `cubic-bezier(0.23, 1, 0.32, 1)`); sheets and toasts rise 16 px and fade in over 200 ms. Nothing bounces, lists and amounts never animate, and reduced motion swaps movement for a short fade.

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
- **Desktop (≥ 1024 px):** fixed left sidebar 256 px on `surface` with the BizPilot mark and the menu built from enabled modules (`lib/modules.ts`). The active item has a `slate-100` fill, `ink` text and an emerald icon.
- **Phone and tablet:** a header with the business name, and a horizontal tab strip of the same menu under it. There is no bottom navigation bar and no floating add button.
- Content max width 1280 px. The page title (`text-3xl`) is the only title; screens do not repeat it inside a box.

### 4.2 List screen anatomy
1. `ListHeader`: record count on the left, the main action on the right (full width on phones).
2. Filter grid: `SearchBox` first, then selects and `DateRange`. Always `grid-cols-1` on phones.
3. `FilterSummary` while filters are on: "Showing 3 of 12, totalling ₱9,200.00" and Clear filters.
4. One `.list` of rows. Tapping a row opens or edits the record; delete is a grey `IconButton` at the end of the row that turns red on hover.
5. Empty, loading and error states inside a `.card`.

### 4.3 Summary screens (Overview, Inventory, Purchases, a customer, a project, Cash flow, Who owes you)
One headline amount (`text-4xl`) with its label above and one line of context under it, then a `StatList` of the other figures. Module sections on the Overview are titled lists with a "View all" link. On desktop the Overview uses two columns (main 1.55 : side 1).

### 4.4 Reports
Analytical reports keep real tables, because comparing columns is their purpose. Tables sit in a `.card` with their own horizontal scroller; header cells are sentence case, semibold, `text-slate-500`.

### 4.5 Forms
Labels above inputs, help text under them in `text-slate-500`, errors in an alert with an icon. Dialogs are bottom sheets on phones and centred on larger screens; the main button is full width at the bottom on phones with Cancel under it.

---

## 5. Components

### 5.1 CSS classes (`app/globals.css`)
| Class | Use |
|---|---|
| `.btn` + `.btn-primary` / `.btn-light` (`.btn-secondary`) / `.btn-outline` / `.btn-danger` / `.btn-danger-soft`, size `.btn-sm` | Buttons: 52 px on phones, 44 px on larger screens, 36 px for `.btn-sm` |
| `.field` | Text inputs, selects, textareas, date inputs |
| `.link` | Text actions |
| `.card` | A flat container with a hairline outline |
| `.list`, `.row`, `.row-title`, `.row-amount`, `.row-detail`, `.row-state` | Grouped list rows (title and amount on line one, detail and state on line two) |
| `.seg` | Segmented control |
| `.nav-item` | Sidebar and phone tab strip items |
| `input[type=checkbox][role=switch]` | On/off switch, emerald when on |

### 5.2 React components (`components/ui.tsx`)
`Modal` (sheet on phones, Esc closes, locks scrolling) · `ConfirmDialog` (every delete) · `Form`, `FormRow` · `SearchBox` · `DateRange` · `UnitSelect` · `Segmented` · `State` (icon + words, tones `pos`, `neg`, `warn`, `muted`, `info`) · `Badge` (small tags for categorical status: Booked, Active, Inactive) · `StatList` · `ListHeader` · `FilterSummary` · `IconButton` (44 px) · `BackButton` · `EmptyState`, `LoadingState`, `ErrorState`.

From `components/modules/Sales.tsx`: `PayState` (Paid / Owes ₱x / Unpaid ₱x) and `unpaidAge()`.

### 5.3 States
- **Empty:** a plain icon, a title, one sentence and the main action.
- **Loading:** a spinner with a word; never a blank page.
- **Error:** what failed in plain words and Try again. Never raw error text (Security.md §20).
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
