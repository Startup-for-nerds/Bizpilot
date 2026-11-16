# BizPilot — Architecture

_Version 1.1 · 10 Nov 2026 · **Supabase-first**: all backend logic runs in Supabase (database functions + Edge Functions). Next.js is the front end only. Front-end hosting: **Vercel (not set up yet)** · Cache (planned): **Upstash Redis**_

Status legend: ✅ in place · 🟡 partial · ⬜ not started · 📋 planned

---

## 1. Where backend logic lives (decision, 10 Nov 2026)

The owner chose one backend platform: **Supabase**. Every piece of server-side logic goes in one of three places, using this rule:

| Put it in… | When | Examples |
|---|---|---|
| **Database functions (Postgres RPC)** | It reads or changes business data, especially money, stock or permissions, and must be all-or-nothing | `create_business`, `create_sale`, `add_sale_payment`, purchases, stock adjustments, `dashboard_summary`, reports, audit log, pagination |
| **Supabase Edge Functions** | It needs a secret key, talks to an outside service, or does work the database can't | Email (Resend), payment checkout + webhooks, Redis caching, rate limiting, large imports, scheduled jobs |
| **Supabase dashboard settings** (no code) | Supabase already provides it | Google sign-in, MFA, auth rate limits, reset-link expiry, password rules |

**Next.js has no business logic and no secrets.** It only does what must happen where pages are served: show screens, keep users signed in (`@supabase/ssr` middleware), block pages for signed-out users, and send security headers. There are no Next.js API routes or server actions that change data.

Why: database functions already give one-transaction safety and are built and tested (migrations 001–019). Edge Functions keep secrets and outside services in the same platform. Moving money logic into Edge Functions would add a network hop and lose single-transaction safety, so it is not done.

---

## 2. Tech stack

| Layer | Technology | Status | Notes |
|---|---|---|---|
| Front end | Next.js (App Router) + React + TypeScript (strict) | ✅ | Screens only |
| Styling / UI | Tailwind CSS → shadcn/ui, lucide-react, Recharts, Sonner | 🟡 | See `Design_System.md` |
| Sessions | `@supabase/ssr` + Next.js middleware | ✅ | Cookie sessions + CSP nonce (security foundation part 1) |
| Auth | Supabase Auth (email + password) | ✅ | Google OAuth 📋, MFA/TOTP 📋 (dashboard settings + DB checks) |
| Database | Supabase Postgres with row-level security (RLS) | ✅ | Migrations 001–032 (017–018 = employees, commissions; 019 = audit log; 020 = projects; 021 = evaluations; 022 = PINs, invites, split credit; 023 = evaluation files via Edge Function; 024 = per-person permissions; 027 = hidden cost prices; 030–031 = lists paged in the database; 032 = totals in the database). The live project has 001–032; see `docs/PROGRESS_REPORT.md` |
| Business logic | Postgres functions (RPC) | ✅ | Money, stock, reports |
| Server-side jobs and integrations | Supabase Edge Functions (Deno, TypeScript) | 🟡 | 1 built (report email, paused); others planned |
| Scheduler | Supabase Cron (`pg_cron`) calling Edge Functions or DB functions | ⏸ | Report schedules |
| File storage | Supabase Storage (private bucket, signed URLs) | 🟡 | Not verified on live |
| Email | Resend (from an Edge Function) | ⏸ | `docs/EMAIL_SETUP.md` |
| PDF / CSV | jsPDF and CSV in the browser | ✅ | No server cost |
| Cache + rate limiting | Upstash Redis (REST), called from Edge Functions | 📋 | |
| Payments | Provider TBD (PayMongo / Xendit / Stripe), via Edge Functions | 📋 | Subscriptions only |
| Front-end hosting | Vercel | ⬜ not set up | Static assets + middleware only; set up as private preview after the security foundation |
| Tests | Type-check, build, scratch Postgres SQL tests, demo-mode browser | 🟡 | Automated suite ⬜ |

---

## 3. Codebase layout

```
app/                       Next.js routes (screens only)
  (auth)/                  sign-in, sign-up, reset
  (app)/                   signed-in app, protected by middleware ⬜
components/                feature components (sales, expenses, inventory, menu, reports …)
components/ui/             shadcn primitives ⬜
lib/
  modules.ts               module switches → menu + Overview widgets ✅
  supabase/                browser + server clients (@supabase/ssr) ⬜
  format.ts                money/date formatting (target)
  validation/              zod schemas for forms (UX only)
middleware.ts              session refresh + CSP nonce ✅
supabase/
  migrations/              001 … 032 SQL, each safe to re-run except 001 (next: 033)
  functions/
    _shared/               ✅ http.ts (serve wrapper), cors.ts, auth.ts (user client from JWT), validate.ts, log.ts; 📋 redis.ts, ratelimit.ts
    send-scheduled-reports/  ⏸ existing email function
    dashboard/             📋 cached dashboard summary
    reports/               📋 cached reports
    billing-checkout/      📋 create checkout session
    billing-webhook/       📋 payment provider webhook (no user JWT; signature check)
    import/                📋 large spreadsheet imports (if browser-side import is not enough)
  config.toml              per-function settings (verify_jwt on, except webhooks)
docs/                      EMAIL_SETUP, TEST_CHECKLIST, HISTORICAL_DATA_MIGRATION, PHASE_0_4_AUTOMATED_REPORTING …
```

Browser state: one workspace context (user, business, role, modules) and a generic table hook. Only the first business the user belongs to loads.

---

## 4. Multi-tenancy model
- Every business-owned row has an immutable `business_id`; a membership table gives each user a role: `owner`, `admin`, `manager`, `staff`.
- **RLS is the security boundary** on every table. Updates have `WITH CHECK`. Deletes limited to owner/admin/manager.
- Money and stock writes go through `SECURITY DEFINER` functions that check membership and role; direct inserts are revoked.
- Edge Functions act **as the signed-in user** by default (Supabase client created with the caller's `Authorization` header), so RLS still applies. The service role key is used only where no user exists (webhooks, cron jobs) and then always filters by `business_id` explicitly.
- Fast membership helper keeps totals quick (~19 ms for a 60,000-sale business after migration 005).

---

## 5. Data flow

### 5.1 Reads (lists and screens)
```
Browser ──(supabase-js, user JWT)──▶ PostgREST ──▶ Postgres + RLS ──▶ this business's rows only
```
Lists ask database functions for one page at a time, with search, filters and totals over every record (`list_*`, migrations 030–031; keyset paging, Optimization.md rule 8). Totals such as staff performance and project profit are database functions too (032). Sales, expenses and purchases are never downloaded whole; pick lists (products, customers, employees, suppliers) and, with Services, appointments still load up to 5,000 rows.

### 5.2 Writes (money and stock)
```
Browser form ──▶ zod check (UX only)
            ──▶ supabase.rpc('create_sale', …)
            ──▶ DB function: member + role check → prices/costs from DB → totals → limits
                → insert sale/items/payment → deduct stock → commit (all or nothing)
```
The browser never decides a price, total or cost. Same pattern for payments, purchases, stock and `create_business`.

### 5.3 Dashboard and reports
Today:
```
Browser ──▶ rpc('dashboard_summary' | report functions) ──▶ JSON computed in Postgres
```
📋 With Redis (only where measured as slow, Optimization.md rules 3 and 6):
```
Browser ──(user JWT)──▶ Edge Function `dashboard`
        ──▶ verify JWT → rate limit → membership check (as user)
        ──▶ key bp:{env}:{business_id}:dash:{range}:v{ver}
        ──▶ Redis hit → return │ miss → rpc as the user → store with TTL → return
```

### 5.4 Files (receipts)
```
Browser compresses image ──▶ private bucket, path {business_id}/{record}/{uuid}
Storage policies check membership; 5 files/record, 5 MB/file, image/pdf only; signed URLs to view
```

### 5.5 Auth
```
Sign-in (password / Google OAuth PKCE 📋) ──▶ Supabase Auth ──▶ session cookies (@supabase/ssr)
middleware.ts ──▶ refresh session ──▶ redirect signed-out users away from (app) routes
Edge Functions ──▶ verify_jwt on; read user from the token; never trust a user id in the body
MFA 📋 ──▶ owners/admins need aal2 for members, billing, delete business (checked in DB functions)
```

### 5.6 Scheduled work
```
Supabase Cron ──▶ Edge Function (e.g. send-scheduled-reports) ──▶ snapshot ──▶ report history ──▶ Resend ⏸
```

### 5.7 Subscriptions (📋)
```
Owner ──▶ Edge Function `billing-checkout` (plan id only; price from server table/provider) ──▶ provider hosted page
Provider ──▶ Edge Function `billing-webhook` (verify_jwt off) ──▶ verify signature, amount, plan, idempotency
         ──▶ update subscription row (service role) ──▶ app reads plan; limits enforced in DB
```

---

## 6. System boundaries and trust

| Zone | Trusted? | Holds | Rules |
|---|---|---|---|
| Browser | **No** | Anon/publishable key, user session | Everything it sends is re-checked |
| Next.js (Vercel, later) | Front end only | No secrets | Middleware, headers, screens |
| Supabase Postgres | Yes (final authority) | All data | RLS everywhere; money logic in functions |
| Supabase Edge Functions | Yes | All server secrets (Resend, Upstash, payment, service role) | verify_jwt on (except webhooks); act as user by default |
| Supabase Storage | Yes | Receipts | Private bucket, membership policies |
| Upstash Redis 📋 | Yes, holds copies | Cached aggregates, rate-limit counters | Tenant keys, TTL, no secrets |
| Resend, Google, payment provider | External | — | Verify webhooks, allowlist redirects |

Keys: the Supabase URL and anon/publishable key are public by design (safe only because RLS is on). Every other secret is an **Edge Function secret** (`supabase secrets set …`), never in Next.js, never `NEXT_PUBLIC_`.

---

## 7. Redis (planned) — design rules
- Upstash Redis via REST (`@upstash/redis`, `@upstash/ratelimit` work in Deno), called **only from Edge Functions**. URL and token are Edge Function secrets.
- Key format `bp:{env}:{business_id}:{feature}:{params-hash}:v{version}`; every business key includes `business_id`; role in the key if output differs by role.
- Authorize (JWT + membership) before reading the cache; the cache never replaces RLS.
- TTL on every key: dashboard 60–300 s, reports 5–15 min, reference data 10 min.
- Invalidation: a per-business version key bumped after writes that change totals (the write's DB function can't call Redis, so the Edge Function or the browser's follow-up call bumps it; or use short TTLs where bumping isn't practical).
- Never cache sessions, passwords, reset tokens, MFA secrets, payment data, signed URLs or bulk customer contact details.
- Redis down → skip cache (reads) / see Security.md rule 12 for rate limiting.
- Upstash database in Singapore, next to Supabase.

---

## 8. Environments

| Env | Front end | Supabase | Notes |
|---|---|---|---|
| Local / demo | `npm run dev` | Demo data or a dev project; Edge Functions via `supabase functions serve` | Demo mode never in production |
| Scratch DB | — | Local Postgres | Migration and RLS tests |
| Preview 📋 | Vercel preview (private) | Separate Supabase project | Set up after the security foundation |
| Production 📋 | Vercel production | Production Supabase project (Singapore region) | Migrations applied in order; functions deployed with `supabase functions deploy` |

---

## 9. Scalability notes (measured)
- 535,000 sales / 100 businesses: old per-row access rule made totals ~17× slower (278 ms vs 16 ms); migration 005 fixed it (~19 ms) with isolation unchanged.
- Pagination done (030–032; measured on a scratch test business with 60,000 sales: a list page 2–49 ms, totals 12–147 ms). Still to do: paged pick lists, business switcher, Redis where measured, isolation test suite, load tests.

## 10. Known gaps before real users (in order)
1. Live Supabase test of migrations 001–016 and Storage ✅ (owner, 11 Nov 2026); email function still paused
2. `@supabase/ssr` cookie sessions + `middleware.ts` ✅ (live test pending)
3. Security headers + CSP ✅ (live test pending)
4. Server-side pagination ✅ 030–032 live (owner's signed-in check still open)
5. Rate limiting in Edge Functions (Upstash) ⬜
6. Audit log table ✅ migration 019 (live test pending)
7. Vercel private preview ⬜
8. Automated tests ⬜
