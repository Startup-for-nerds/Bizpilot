> **Archived 16 Nov 2026. This file is no longer the speed rule file.** The owner replaced it with the root `Optimization.md` (the owner's own rules). It is kept as reference for BizPilot-specific details the new file does not spell out: the speed budgets, the 535,000-sale benchmark dataset, RLS speed rules, Redis caching design, receipt compression. **Where this file and the root `Optimization.md` disagree, the root file wins** (exceptions are listed in `Agents.md` §10). Older documents and code comments that cite "Performance.md §N" mean a section of this archived file.

# BizPilot — Performance & Optimization Rules

_Version 1.1 · 10 Nov 2026 · Applies to every change, like `Security.md`. Stack: **Supabase-first** (Postgres functions + Edge Functions) · Next.js front end (Vercel, not set up yet) · Upstash Redis (planned, from Edge Functions) · users mostly on phones and mobile data in Davao City._

**How to use this file.** Every feature, query, component and dependency must stay within the budgets in §1 and follow the rules below. If a change can't, say so and propose a fix before merging.

**When performance and security disagree, security wins.** Never skip RLS, cache across businesses, or move money calculations into the browser to make something faster.

Status legend: ✅ in place · 🟡 partial · ⬜ not done · 📋 when the planned feature is built

---

## 0. Golden rules
1. **Measure before and after.** No optimization without a number, no "it feels faster".
2. **Do the work where the data is.** Totals, filters and joins happen in Postgres, not by downloading rows to the phone.
3. **Send less.** Fewer bytes of JavaScript, fewer rows, fewer columns, smaller images.
4. **Don't block the screen.** Show the page shell immediately and stream or skeleton the slow parts.
5. **Cache only what is safe and measured** (§6), with a tenant key and a time limit.
6. **Design for a mid-range Android phone on prepaid 4G**, not a laptop on office Wi-Fi.

---

## 1. Performance budgets (targets)

Measured on a mid-range Android phone profile (Lighthouse mobile / Moto G-class, slow 4G), production build.

| Metric | Budget | Notes |
|---|---|---|
| Largest Contentful Paint (LCP) | ≤ 2.5 s | Overview, Sales, Products |
| Interaction to Next Paint (INP) | ≤ 200 ms | Typing in search, adding sale items |
| Cumulative Layout Shift (CLS) | ≤ 0.1 | Skeletons must match final layout |
| Time to First Byte (TTFB) | ≤ 800 ms | Needs Supabase, Upstash and Vercel all in Singapore (§4.1) |
| Edge Function response (p95, warm) | ≤ 300 ms | Including any database calls |
| Initial JavaScript per route | ≤ 200 KB gzipped | Charts, PDF and spreadsheet libraries excluded (lazy-loaded) |
| Any single route JS increase per change | ≤ 20 KB gzipped | Above that, explain why in the delivery note |
| "Save sale" round trip | ≤ 1 s on 4G | Most frequent action in the app |
| Database: list/read query (p95) | ≤ 100 ms | On the benchmark dataset (§9.3) |
| Database: `dashboard_summary` / reports (p95) | ≤ 300 ms | Currently ~19 ms for a 60,000-sale business ✅ |
| Page weight on first load | ≤ 1 MB | Including fonts and images |
| Lighthouse Performance score (mobile) | ≥ 85 | Overview and Sales pages |

---

## 2. Database (Supabase Postgres)

### 2.1 Indexes
- Every table: index on `business_id`.
- Lists filtered by date: composite index `(business_id, <date column> DESC)` (sales, expenses, payments, purchases, stock movements).
- Every foreign key used in joins has an index (sale items → sale, sale payments → sale, recipe lines → dish, etc.).
- Status filters that select a small share of rows (e.g. unpaid sales, low stock) can use **partial indexes**: `WHERE status <> 'paid'`.
- Text search on names: `pg_trgm` GIN index when `ilike '%term%'` becomes slow on large businesses.
- Don't add indexes "just in case"; each one slows writes. Add them with a query plan that shows the need.
- Run Supabase **Performance Advisor** after every migration (unused and missing indexes).

### 2.2 RLS that stays fast
- Policies call a small membership helper (`STABLE`, `SECURITY DEFINER`, `search_path` set) instead of repeating subqueries. ✅ (migration 005)
- Wrap auth calls so Postgres evaluates them once per query, not once per row: `(select auth.uid())`, `(select auth.jwt())`.
- Policy columns (`business_id`, `user_id` in the membership table) are indexed.
- Re-measure with the benchmark (§9.3) whenever a policy changes. The 278 ms → 19 ms fix must never regress.

### 2.3 Query rules
- Select only the columns the screen shows; never `select('*')` for lists.
- Aggregate in SQL (`sum`, `count`, `group by`) or in a database function; never download rows to add them up in the browser.
- No N+1 queries: fetch related rows with a join/embedded select or one RPC, not one request per row.
- Avoid functions on indexed columns in `WHERE` (e.g. `date(created_at) = …`); use ranges (`created_at >= from AND created_at < to`).
- Dates are stored as `timestamptz`; range filters are converted to Asia/Manila boundaries once, in the function.
- Use `EXPLAIN (ANALYZE, BUFFERS)` on the benchmark dataset for every new list or report query; no sequential scans on large tables.
- Exact counts are expensive: use `count: 'estimated'` or `'planned'` for "about N results" labels; exact only where the number matters.
- Long reports: set a `statement_timeout` (e.g. 10 s) inside the function so a heavy request can't block others.
- Turn on `pg_stat_statements` (Supabase → Query Performance) and review the slowest queries every phase.

### 2.4 Pagination — ⬜ (top priority)
- Lists currently load up to 5,000 rows and filter in the browser. Replace with **server-side filtering and keyset (cursor) pagination**: `WHERE (sale_date, id) < (:last_date, :last_id) ORDER BY sale_date DESC, id DESC LIMIT 50`.
- Page size 50 (mobile) / 100 (desktop), "Load more" or infinite scroll.
- Offset pagination (`range(1000, 1050)`) only for small tables; it slows down as pages grow.
- Search, filters and totals run in the database on the full filtered set, not only on the loaded page.

### 2.5 Writes
- One RPC per user action (e.g. `create_sale` does items + payment + stock in one transaction). ✅
- Bulk inserts (📋 spreadsheet import) in batches of 500–1,000 rows per call, inside a function, with progress shown.
- Keep triggers light; no heavy recalculation per row. Recalculate derived numbers (e.g. dish cost per serving) only for the rows affected.

### 2.6 Connections
- The app and Edge Functions talk to Supabase through `supabase-js` (HTTP via PostgREST), which needs no connection pooling setup.
- If an Edge Function ever connects to Postgres directly (e.g. a big import), it uses the Supabase **pooler in transaction mode** (port 6543), never a new direct connection per request.

---

## 3. Front end (React)

### 3.1 Server vs client components
- Default to **Server Components**; add `'use client'` only to components that need state, effects or browser APIs.
- Keep client components small and low in the tree (a table's filter bar, not the whole page).
- Once `@supabase/ssr` is in place, Server Components may **read** data as the signed-in user (same RLS, no secrets), so the phone receives HTML + data in one round trip instead of loading JS first and then fetching. Writes still go to database functions or Edge Functions.

### 3.2 Bundle size
- **Lazy-load heavy libraries** with `next/dynamic` or `import()` only when used:
  - jsPDF → on "Download PDF" click
  - Recharts → only on screens with charts, below the KPI tiles
  - Spreadsheet parser (📋 import) → only on the import screen
  - Date picker calendar → when opened
- Import icons individually (`import { Plus } from 'lucide-react'`), never the whole library.
- No moment.js or full lodash; use `Intl` and native functions.
- Run `@next/bundle-analyzer` before each release and when adding a dependency; compare against budgets in §1.

### 3.3 Rendering
- Split the workspace context so a change in one value (e.g. a filter) doesn't re-render the whole app; keep rarely-changing data (user, business, role, modules) separate from fast-changing UI state.
- Memoize expensive derived values (`useMemo`) and row components (`React.memo`) in long tables; don't memoize everything by default.
- Debounce search inputs by 250 ms; use `useDeferredValue` for filtering large lists.
- Virtualize lists with more than ~200 visible rows (`@tanstack/react-virtual`, needs owner approval as a new dependency).
- Avoid layout shift: fixed heights for KPI tiles, chart containers and table rows; skeletons the same size as the content.
- Keys on lists are stable ids, never array indexes.

### 3.4 Data fetching on the client
- Run independent requests in parallel (`Promise.all`), never one after another.
- Don't refetch on every tab switch; keep recent results in memory and refresh after a write or when the user pulls to refresh.
- Cancel outdated requests when filters change (`AbortController`).
- No polling loops. If live updates are needed later, use Supabase Realtime on a single narrow channel per business.
- Money actions: show a spinner and wait for the database result (no optimistic totals). Non-money UI (opening a sheet, switching tabs) responds instantly.

### 3.5 Fonts, images, CSS
- Fonts through `next/font` (self-hosted, `display: swap`, Latin subset, 2 weights max in the critical path).
- Static images through `next/image` with explicit sizes; logos as SVG.
- Tailwind purges unused CSS automatically; no extra CSS frameworks.

---

## 4. Supabase Edge Functions and Next.js

### 4.1 Region — important for Davao
- Everything in **Singapore**, the closest major region to the Philippines: Supabase project `ap-southeast-1`, Upstash Redis database in Singapore, and later Vercel `sin1` for middleware/Server Components.
- Edge Functions that query the database several times should run next to the database: invoke them pinned to the project's region (Supabase supports regional invocation) rather than the region nearest the caller.
- Check the Supabase region now; moving later means a new project and a data migration.

### 4.2 Edge Functions
- **Don't put an Edge Function in front of a simple database read or write.** Browser → database function is one hop; browser → Edge Function → database is two. Use an Edge Function only for secrets, outside services, caching or rate limiting (Architecture.md §1).
- Keep functions small with few imports; heavy imports slow cold starts. Shared code lives in `_shared/` and is imported only where needed.
- Create Supabase and Redis clients once at module level (outside the request handler) so warm requests reuse them.
- Run independent awaits in parallel (`Promise.all`): e.g. JWT check + rate-limit check + cache read.
- One Edge Function call per user action; don't chain functions calling functions.
- Return compact JSON (only needed fields); let the platform compress it.
- Anything over a few seconds (large import, many emails) runs in the background (`EdgeRuntime.waitUntil`) or in batches via Supabase Cron, not while the user waits.
- Monitor duration and cold starts in Supabase → Edge Functions → Logs/Metrics.

### 4.3 Next.js rendering and streaming
- Each app route has a `loading.tsx` so the shell appears instantly; slow sections are wrapped in `<Suspense>` with skeletons.
- Signed-in pages are dynamic (they depend on the user). Public pages (landing, pricing 📋) are static.
- Never put business data in Next.js's shared data cache or full-route cache; per-business caching goes through Redis with tenant keys (§6).
- Middleware stays thin: session refresh and route checks only; no database queries beyond what `@supabase/ssr` needs.

### 4.4 Static assets
- Vercel serves `/_next/static` with long cache headers automatically; don't override them.
- Generated files (PDF, CSV) are created in the browser, so they cost no server time. ✅

---

## 5. Files and receipts
- Compress photos in the browser before upload: longest side ≤ 1600 px, JPEG/WebP quality ~0.7. ✅ (22 MB photo → 890 KB)
- Lists show a small icon or file name, not the full image; load the image only when the user opens it.
- Request signed URLs in one batch (`createSignedUrls`) when a screen shows several attachments.
- Don't auto-download receipts on mobile data; open on tap.

---

## 6. Caching with Redis (📋 Upstash)

Security rules for Redis are in `Security.md` and `Architecture.md` §7; they always apply. Redis is reached **only from Edge Functions**. This section is about using the cache well.

### 6.1 What to cache
| Data | Cache? | TTL | Why |
|---|---|---|---|
| Dashboard summary per business + period | Yes | 60–300 s | Opened often, costly to compute |
| Reports (P&L, cash flow, sales, expenses, who owes you) | Yes | 5–15 min | Same filters requested repeatedly |
| Modules, categories, business settings | Yes | 10 min | Read on every page |
| Product list for New sale picker (small fields only) | Maybe | 5 min | Only if measured as slow |
| Single records being edited | No | — | Must be fresh |
| Sessions, auth, signed URLs, payments | **Never** | — | Security.md |

### 6.2 How
- Key: `bp:{env}:{business_id}:{feature}:{params-hash}:v{version}`; the per-business version key is bumped after any write that changes totals.
- **Cache-aside** pattern: read cache → miss → compute from Supabase → store with TTL.
- Prevent a stampede when a popular key expires: short lock key (`SET NX EX 10`) so only one request recomputes, others briefly serve the old value or wait.
- Keep values small (aggregated JSON, not raw rows); target < 100 KB per value.
- Batch several reads/writes in one request (Upstash pipeline / `MGET`) to save round trips and command count.
- Never use `KEYS` or broad `SCAN` in request paths; invalidation is by version bump, not by searching keys.
- Redis down or slow (> 100 ms timeout): skip the cache and read from Supabase.
- Measure hit rate per feature; remove caches with a hit rate under ~50%, they add cost and complexity without benefit.

### 6.3 Don't cache too early
Add a cache only when a query exceeds its budget in §1 **after** indexing and query fixes. Caching hides slow queries; it doesn't fix them. Remember a cached read goes browser → Edge Function → Redis, which is only faster than a direct database call when the query itself is slow.

---

## 7. Mobile and network
- Assume prepaid data and patchy 4G: every screen must be usable with the first load under 1 MB and repeat visits mostly from browser cache.
- Compress API responses (Vercel and Supabase use gzip/brotli automatically; don't disable it).
- Avoid sending large JSON to the phone: lists return only the visible columns and one page at a time (§2.4).
- Touch interactions respond within 100 ms (pressed state), even if the save takes longer.
- Test on a real mid-range Android phone or Chrome DevTools "Mid-tier mobile" + "Slow 4G" for every new screen.
- Offline mode is out of scope (PRD), but failed requests show a clear "No connection, try again" message and keep form data.

---

## 8. Reports, exports and background work
- Reports are computed in database functions with indexed date ranges ✅; cached per §6 when Redis arrives.
- PDF and CSV are generated in the browser from data already on screen ✅; for very large exports (📋 > 20,000 rows) generate on the server or in an Edge Function and offer a download link.
- Scheduled reports save frozen snapshots ✅, so opening report history doesn't recompute anything.
- Anything that takes more than ~5 seconds runs in the background (Edge Function or a queue later), not in a page request.

---

## 9. Measuring and monitoring

### 9.1 Real users
- Enable **Vercel Speed Insights** (real-user Web Vitals per route) once the front end is on Vercel. ⬜
- Review Edge Function durations and cold starts in Supabase every phase.
- Review the slowest routes every phase.

### 9.2 Lab tests
- Lighthouse (mobile) on Overview, Sales, New sale, Products and one report before each release; scores and Web Vitals recorded in the performance report.
- Bundle analyzer output compared with the previous release.

### 9.3 Database benchmark
- Keep the benchmark dataset used before (**535,000 sales across 100 businesses**, including one 60,000-sale business) as the standard test set on a scratch Postgres.
- For every new list, report or policy: `EXPLAIN (ANALYZE, BUFFERS)` against it and record the time.
- 📋 Load test with k6 against a preview deployment before launch: 50 concurrent users recording sales and opening Overview; p95 within budgets.

### 9.4 Performance report
Saved as `docs/PERFORMANCE_REPORT_YYYY-MM-DD.md` at the end of each phase:
```
# Performance report — <date> — <version/commit>
Tested on: scratch DB benchmark / preview / production
| Area | Metric | Budget | Result | Pass? | Notes |
|---|---|---|---|---|---|
| Overview | LCP (mobile) | ≤ 2.5 s | | | |
| Sales list | p95 query | ≤ 100 ms | | | |
| … | | | | | |
Bundle size changes:
Slowest queries (pg_stat_statements):
Open issues:
```

---

## 10. Checklist for every change
- [ ] New queries: columns selected explicitly, filters in SQL, `EXPLAIN ANALYZE` on the benchmark within budget
- [ ] New tables: `business_id` and date/foreign-key indexes; RLS uses the helper and `(select auth.uid())`
- [ ] No row downloads to compute totals in the browser
- [ ] Heavy libraries lazy-loaded; route JS increase ≤ 20 KB gzipped (or explained)
- [ ] `loading.tsx` / skeletons in place; no layout shift
- [ ] Checked at 360 px on "Mid-tier mobile + Slow 4G"
- [ ] Any cache follows §6 and Security.md, with a measured reason
- [ ] New Edge Functions follow §4.2 (no wrapper around simple reads, clients at module level, parallel awaits)

---

## 11. Current status and priority order
| # | Item | Status | Why first |
|---|---|---|---|
| 1 | Supabase project in Singapore (later Upstash and Vercel too) | ✅ Supabase (new project, 10 Nov 2026); Upstash/Vercel when set up | Free, biggest effect on every request |
| 2 | Server-side pagination and filtering for long lists (§2.4) | ⬜ | 5,000-row loads are the main bottleneck on phones |
| 3 | Lazy-load jsPDF and Recharts (§3.2) | ✅ every screen, report tab and jsPDF load on demand; first load 387 → 203 kB (12 Nov 2026). The remaining ~3 kB over budget is React/Next.js itself plus the Supabase client | Cuts initial JS on Overview and Reports |
| 4 | RLS policies use `(select auth.uid())`; index audit (§2.1–2.2) | 🟡 | Keeps the migration-005 speed as data grows |
| 5 | Server Components + streaming with `@supabase/ssr` (§3.1, §4.2) | ⬜ | Same work as the security priority; do together |
| 6 | Vercel Speed Insights + first performance report (§9) | ⬜ | Gives real numbers before adding Redis |
| 7 | Redis caching for dashboard and reports (§6) | 📋 | Only after 1–6, where measurements show it's needed |
| 8 | List virtualization, business switcher, load test | ⬜ | When businesses grow past a few thousand rows per screen |
