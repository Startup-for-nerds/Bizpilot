> **Archived 16 Nov 2026. This file is no longer the security rule file.** The owner replaced it with the root `Security.md` (the owner's own rules). It is kept as reference for BizPilot-specific details the new file does not spell out: the Supabase and Edge Function checklists, the exact Content-Security-Policy, upload limits, the leaked-key runbook, Redis rules. **Where this file and the root `Security.md` disagree, the root file wins** (exceptions are listed in `Agents.md` §10). Older documents and code comments that cite "Security.md §N" mean a section of this archived file.

# BizPilot — Security Rules

_Version 1.1 · 10 Nov 2026 · Applies to every change, always. Stack: **Supabase-first** — Supabase (Auth, Postgres + RLS, Storage, Edge Functions) holds all backend logic and secrets · Next.js front end (Vercel, not set up yet) · Upstash Redis (planned, from Edge Functions) · Resend · payment provider (planned)._

**Where security code lives:** money/permission rules in database functions + RLS; anything with a secret or outside service in Edge Functions; Next.js only handles sessions, route blocking and headers. See `Architecture.md` §1.

**How to use this file.** Every feature, migration, dependency and pull request must satisfy all 27 sections below. If a change cannot satisfy one, stop and tell the owner before writing code. "It's only for the demo" is not an exception.

Status legend: ✅ in place · 🟡 partial / not verified on live · ⬜ not done · 📋 applies when the planned feature is built

**Golden rules**
1. The browser is untrusted. Everything it sends is re-checked on the server or in the database.
2. Row-level security (RLS) is the last line of defense; it is never turned off.
3. Secrets live only in server environment variables.
4. Money, prices, stock and permissions are decided in the database, not in React.
5. Fail closed: when in doubt, deny.

---

## 1. Authentication — 🟡
**Rule:** Every app page, Edge Function and RPC requires a verified user. Identity comes from Supabase Auth only.
- Edge Functions keep `verify_jwt = true` (default). Only webhook functions turn it off, and they verify the provider's signature instead. Inside a function, get the user from the token (`supabase.auth.getUser(token)`), never from the request body.
- Use `@supabase/ssr` with `middleware.ts` to refresh sessions. ✅ (part 1). The app is a single page today, so the sign-in screen is shown in place; when separate app routes are added, middleware must redirect signed-out users away from them.
- On the server use `supabase.auth.getUser()` (verifies the token with Supabase). Never trust `getSession()` or a user id sent by the client.
- Email confirmation required before using the app.
- Password policy (Supabase Auth settings): minimum 10 characters, require letters + digits, enable leaked-password protection.
- Generic error on sign-in failure ("Email or password is incorrect") so attackers can't learn which emails exist.
- 📋 Google sign-in: OAuth with PKCE (default in `@supabase/ssr`); only allow redirect URLs on our domains in Supabase → Auth → URL configuration.
- 📋 MFA (TOTP): required for owners and admins. Sensitive actions (members, roles, billing, module changes, delete business) require `aal2`; enforce in RLS/functions with `(auth.jwt() ->> 'aal') = 'aal2'`, not only in the UI.
- Sign-out revokes the session (`signOut({ scope: 'local' })`; "sign out everywhere" uses `global`).

## 2. Hide API keys — 🟡
**Rule:** No secret key appears in client code, the repo, logs, screenshots or chat.
- Public by design (safe only because RLS is on): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or the new publishable key).
- Secret, server only: `SUPABASE_SERVICE_ROLE_KEY` (bypasses RLS), `RESEND_API_KEY`, `UPSTASH_REDIS_REST_TOKEN`, payment secret + webhook secret, Google OAuth client secret (stored in Supabase, not in the app).
- All secrets are **Edge Function secrets** (`supabase secrets set NAME=value`), read with `Deno.env.get()`. The Next.js app holds no secrets at all.
- Never prefix a secret with `NEXT_PUBLIC_`. Grep check: `grep -ri "service_role\|SERVICE_ROLE\|RESEND\|UPSTASH" app components lib` returns nothing.
- Every third-party call that needs a secret goes through an Edge Function.
- Inside Edge Functions, use the service role only when there is no user (webhooks, cron), and then filter by `business_id` explicitly.

## 3. Lock the database — ✅ (verify on live 🟡)
**Rule:** RLS is enabled and forced on every table in `public`, with explicit policies; nothing is open by default.
- Every new table in a migration: `ALTER TABLE … ENABLE ROW LEVEL SECURITY;` plus select/insert/update/delete policies based on business membership.
- Updates have `WITH CHECK`; `business_id` is immutable; deletes limited to owner/admin/manager.
- Money and stock tables: revoke direct `INSERT/UPDATE/DELETE` from `anon` and `authenticated`; writes go through `SECURITY DEFINER` functions.
- Every `SECURITY DEFINER` function: `SET search_path = ''` (or `public, pg_temp`) and fully qualified names; checks `auth.uid()` membership and role first; `REVOKE EXECUTE … FROM public, anon`, `GRANT EXECUTE … TO authenticated`.
- Storage buckets are private; storage policies check that the first path segment is a business the user belongs to.
- Run Supabase **Security Advisor** after every migration; zero errors allowed.
- No `anon` access to business data at all.

## 4. Enforce HTTPS — ✅ Supabase · ⬜ front end (Vercel not set up)
**Rule:** All traffic uses HTTPS; plain HTTP is never served.
- Supabase (database API, Auth, Storage, Edge Functions) is HTTPS only.
- Vercel issues certificates and redirects HTTP → HTTPS automatically once the front end is deployed there.
- Send `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (see §14).
- All external URLs (Supabase, Redis REST, Resend, payment provider) use `https://`.
- Supabase Auth Site URL and redirect URLs are `https://` only (except `http://localhost:3000` in the dev project).

## 5. Hash passwords — ✅ (Supabase)
**Rule:** We never store, log, email or transmit passwords ourselves.
- Supabase Auth stores passwords hashed with bcrypt. We never create our own password column.
- Passwords are never in logs, analytics, error reports or Redis.
- Any other secret we must store (e.g. API tokens for future integrations) is hashed (SHA-256 for lookup tokens) or encrypted (Supabase Vault), never plain text.

## 6. Server-side validation — 🟡
**Rule:** Every input is validated on the server/database even if the browser already validated it.
- `zod` schemas in `lib/validation/` for forms (UX only), and in `supabase/functions/_shared/validate.ts` for every Edge Function input (security). Reject the request with 400 if it doesn't match.
- Postgres functions validate again: positive quantities, discount limits, overpayment, dates in range, enum values, max lengths.
- Table `CHECK` constraints for amounts ≥ 0, valid statuses, text length limits.
- Reject unknown fields; never spread request bodies into inserts.
- Return error codes, not raw database errors.

## 7. Block XSS — 🟡
**Rule:** User text is always rendered as text, never as HTML or script.
- React escapes by default. `dangerouslySetInnerHTML` is forbidden; if ever unavoidable, sanitize with DOMPurify and get owner approval.
- Never build HTML strings from user data (including in PDF/print templates and emails).
- No user-controlled `href`/`src` without validating the scheme is `https:` (blocks `javascript:` links).
- CSV export: prefix cells starting with `=`, `+`, `-`, `@` with `'` to block spreadsheet formula injection.
- Content-Security-Policy (§14) as a second wall.

## 8. Log suspicious activity — 🟡 (audit log built, migration 019; weekly review and alerts ⬜)
**Rule:** Security-relevant events are recorded, kept and reviewable; logs never contain secrets.
- `audit_log` table ✅ (migration 019): append-only; written only by `SECURITY DEFINER` triggers and `log_audit_event()`; owners/admins read their business's rows; no updates/deletes. Database events are captured by triggers (deletes, members/roles, employee status, commission rates, modules, stock adjustments); app events (exports) via `log_audit_event()` with a fixed list of event names. Edge Functions log with `_shared/log.ts`.
- Log: failed sign-ins (Supabase Auth logs), password resets, MFA changes, member invites/removals, role changes, module changes, deletes of sales/expenses/purchases, stock adjustments, report exports, rate-limit hits, permission-denied errors, webhook signature failures.
- Fields: time, business_id, user_id, action, target id, IP (from `x-forwarded-for` in Edge Functions), user agent, result.
- Edge Function logs (Supabase → Edge Functions → Logs) are reviewed with the auth logs.
- Never log passwords, tokens, full card data, signed URLs or entire request bodies.
- Review Supabase Auth logs and Vercel logs weekly; alert on bursts of failures (📋 later: Slack/email alert).
- Retention: 1 year for audit log.

## 9. Lock admin routes — 🟡
**Rule:** Admin pages (Settings, Members, Modules, Billing, delete business) are protected in three layers: middleware, server check, database.
- Hiding a menu item is not protection. Middleware blocks signed-out users; the database function/RLS (or the Edge Function, for integrations) checks the role on every action.
- Owner/admin only for settings and members; owner only for billing (📋) and deleting the business.
- 📋 MFA (`aal2`) required for these actions.
- There is no platform super-admin panel. If one is ever built: separate route group, separate allowlist of user ids, MFA mandatory, every action audit-logged, and it uses the service role only on the server.

## 10. Parameterized queries — ✅
**Rule:** User input is never concatenated into SQL.
- Use the Supabase query builder and `rpc()` with named parameters; they are parameterized.
- In PL/pgSQL, no `EXECUTE '… ' || input`. If dynamic SQL is unavoidable use `format('%I', ident)` / `%L` and `EXECUTE … USING`.
- Never pass user input into `.or()` / `.filter()` filter strings without escaping; prefer `.eq()`, `.ilike()` with a value.
- Search: `ilike` with the value escaped for `%` and `_`.

## 11. Env variables — 🟡
**Rule:** Configuration and secrets come from environment variables, set per environment.
- Front end: `.env.local` (git-ignored) holds only the public Supabase URL/key and `NEXT_PUBLIC_APP_URL`; on Vercel the same, set per environment.
- Secrets: Edge Function secrets per Supabase project (`supabase secrets set`); locally in `supabase/functions/.env` (git-ignored).
- Commit `.env.example` with names and no values.
- Separate Supabase projects (and keys) for preview and production.
- Validate env at startup with a zod schema (`lib/env.ts`); fail the build if a required variable is missing.
- Required list:

| Variable | Scope | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public | RLS protects data |
| `NEXT_PUBLIC_APP_URL` | public | front-end address |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function (provided automatically) | webhooks/cron only |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Edge Function secret | 📋 |
| `RESEND_API_KEY` | Edge Function secret | ⏸ |
| `PAYMENT_SECRET_KEY` / `PAYMENT_WEBHOOK_SECRET` | Edge Function secret | 📋 |
| `APP_URL` | Edge Function secret | CORS/redirect allowlist |

## 12. Rate limiting — ⬜
**Rule:** Every endpoint that can be abused has a limit; auth endpoints have strict limits.
- Supabase Auth has built-in limits (sign-in, sign-up, OTP, email sends). Review them in Supabase → Auth → Rate limits; keep email sends low.
- Edge Functions: `@upstash/ratelimit` with Upstash Redis, in `_shared/ratelimit.ts`, called at the top of every function after the JWT check. Suggested limits:
  - Sign-in / reset request forms (if proxied): 5 per 15 min per IP + per email
  - Edge Function writes: 60 per minute per user
  - Report generation / PDF / CSV exports: 10 per minute per user
  - Webhooks: by provider IP or signature only (no user)
  - Uploads: 20 per 10 min per user
- Key format: `bp:{env}:rl:{route}:{user_id|ip}`.
- Return HTTP 429 with `Retry-After`; log the hit (§8).
- Failure mode: if Redis is down, **fail closed for auth-related routes**, fail open (with logging) for normal reads.
- Database RPCs called directly from the browser don't pass through Edge Functions. Protect them by keeping them fast and tenant-scoped, adding a `statement_timeout`, and moving expensive ones (reports, exports) behind an Edge Function with rate limiting once Redis is in place.

## 13. Restrict CORS — ✅ helper built (`_shared/cors.ts`), applies to every new function
**Rule:** Only our own origins may call our Edge Functions from a browser.
- Edge Functions are on a different domain from the app, so CORS matters. One shared `_shared/cors.ts`: `Access-Control-Allow-Origin` is the request's `Origin` only if it is in the allowlist (`APP_URL`, `http://localhost:3000` in dev, the preview domain), otherwise no CORS headers. Never `*` (Supabase examples use `*`; don't copy that).
- Allow only the methods and headers each function needs (`authorization, content-type, apikey, x-client-info`); answer `OPTIONS` preflight.
- Next.js has no API routes, so no CORS there.
- Webhook endpoints need no CORS (server-to-server).

## 14. Security headers — ✅ (part 1: `next.config.ts` + nonce CSP in `middleware.ts`; live check pending)
**Rule:** Every response carries these headers (set in `next.config` `headers()`; CSP with a nonce via middleware).
```
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(self), microphone=(), geolocation=()
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'nonce-{nonce}' 'strict-dynamic';
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https://<project>.supabase.co;
  font-src 'self';
  connect-src 'self' https://<project>.supabase.co wss://<project>.supabase.co;
  frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com;
  object-src 'none'; upgrade-insecure-requests
```
- `camera=(self)` because receipts can be photographed. Add the payment provider's domains to `connect-src`/`frame-src`/`form-action` only when billing is built.
- Remove `X-Powered-By` (`poweredByHeader: false`).
- Check with securityheaders.com (target grade A).

## 15. Secure cookies — 🟡
**Rule:** Auth cookies are `Secure`, `SameSite=Lax`, `Path=/`, scoped to our domain.
- `@supabase/ssr` sets the session cookies; keep `secure: true` in production and `sameSite: 'lax'`.
- Note: Supabase SSR session cookies are readable by JavaScript by design (the browser client needs them). That makes XSS prevention (§7, §14) essential.
- Any cookie we create ourselves: `HttpOnly; Secure; SameSite=Lax` (or `Strict`), short `Max-Age`, no sensitive data inside.
- No auth tokens in `localStorage` for new code once SSR sessions are in place.

## 16. CSRF protection — 🟡
**Rule:** State-changing requests must prove they come from our site.
- Database RPCs and Edge Functions are called with the user's token in the `Authorization` header, not with cookies, so a malicious site can't make the browser send it automatically. Keep it that way: never authenticate an Edge Function from a cookie.
- Edge Functions that change data accept only `POST/PUT/PATCH/DELETE` with JSON and check `Origin` against the allowlist (§13).
- Next.js has no data-changing server actions or API routes; if one is ever added, Next.js's built-in `Origin` check must stay on.
- Never change data on `GET`.
- `SameSite=Lax` cookies (§15) as an extra layer.
- Webhooks are exempt from Origin checks but must verify signatures.

## 17. Expiring reset links — ✅ Supabase (configure 🟡)
**Rule:** Password reset and magic links expire quickly and work once.
- Supabase Auth → Email OTP expiry: **3600 s (1 hour) or less**; links are single-use.
- Redirect target only to allowlisted `https://` URLs (`/auth/reset`).
- After a successful reset, sign out other sessions.
- Same response whether or not the email exists ("If that email has an account, we've sent a link").
- Invites to a business also expire (7 days) and are single-use.

## 18. Upload limits — ✅ (live 🟡)
**Rule:** Uploads are limited in size, count and type, and checked on the server side, not only in the browser.
- Receipts: max 5 files per record, 5 MB per file, types `image/jpeg`, `image/png`, `image/webp`, `application/pdf`.
- Enforce in the Storage bucket (`file_size_limit`, `allowed_mime_types`) and in storage policies/attachment table constraints; browser compression is just convenience.
- Private bucket; path `{business_id}/…`; viewing via signed URLs that expire in ≤ 10 minutes.
- Generate file names on the server (UUID); never use the user's file name in the path.
- Never render uploaded HTML/SVG; serve with `Content-Disposition: attachment` for non-images.
- 📋 Spreadsheet import: parsed in the browser, never uploaded; 10 MB / 20,000 rows; values still validated by server functions.

## 19. Verify prices — ✅ sales · 📋 subscriptions
**Rule:** The server decides every price, cost, total, discount and subscription amount.
- `create_sale` loads prices from `products` and snapshots them; client totals are ignored. Discount and overpayment limits enforced in the function.
- Purchases and stock adjustments: quantities and costs validated (no negatives where not allowed).
- 📋 Subscriptions: the browser sends only a plan id to the `billing-checkout` Edge Function, which looks up the price; activation only in the `billing-webhook` Edge Function after a **verified webhook** (signature + amount + currency + plan match + idempotency key). Never activate from a "success" redirect page.

## 20. Debug mode off — 🟡 (production build refuses to run without Supabase settings, so demo mode can't appear in production; lint rule ⬜)
**Rule:** Production shows no debug output, stack traces or test data.
- `NODE_ENV=production`; `productionBrowserSourceMaps: false`.
- Error boundaries show friendly messages; raw errors only in server logs.
- No `console.log` of data in production code (lint rule `no-console`, allow `warn/error`).
- Demo/preview mode and sample data are disabled when `NODE_ENV=production` or `VERCEL_ENV=production`.
- No test routes, seed endpoints or feature flags that skip auth in production.

## 21. Update dependencies — ⬜
**Rule:** Dependencies are kept patched.
- `npm audit --omit=dev` before every release; no high/critical issues.
- Enable GitHub Dependabot (or Renovate) for security updates weekly.
- Keep Next.js, `@supabase/*`, React on supported versions; read security advisories for Next.js middleware/auth issues.
- Commit `package-lock.json`; use `npm ci` in CI.

## 22. Remove unused packages — ⬜
**Rule:** Every dependency must be used and justified.
- Run `npx depcheck` (or `knip`) before each release; remove what's unused.
- New dependency requires: purpose, weekly downloads/maintenance check, license, and owner approval in the PR description.
- Prefer platform features over small packages.

## 23. Exposed files — 🟡
**Rule:** Nothing private is reachable by URL.
- `.gitignore`: `.env*` (except `.env.example`), `.vercel`, `node_modules`, `*.pem`, `*.key`, `backup*`, `*.sql.gz`, `supabase/.temp`.
- `public/` contains only public assets; never put exports, backups or keys there.
- After deploy, check that `/.env`, `/.git/config`, `/.env.local`, `/package.json`, `/supabase/migrations/001…sql` return 404.
- Zip deliveries to the owner exclude `.env.local` and `node_modules`.

## 24. Scan Git history — ⬜
**Rule:** No secret has ever been committed; if one has, it is treated as leaked.
- Run `gitleaks detect --source . --log-opts="--all"` (or `trufflehog git file://. --only-verified`) before first deploy and in CI on every push.
- Enable GitHub secret scanning + push protection.
- Removing a secret from history does not make it safe; revoke it (§25).

## 25. Revoke leaked keys — runbook
**Rule:** A leaked or suspected key is rotated immediately, then investigated.
1. Revoke/rotate at the source:
   - Supabase: rotate the JWT secret / create new API keys and disable the old ones (Settings → API); this signs out users.
   - Resend, Upstash, payment provider, Google OAuth: create a new key, delete the old one.
2. Update Edge Function secrets (`supabase secrets set`) and, if the public key changed, the front-end env vars; redeploy.
3. Check logs (§8) for use of the old key since the leak time.
4. Purge from Git history if committed (`git filter-repo`) and force-push; ask collaborators to re-clone.
5. Write a short incident note: what leaked, when, impact, fix.

## 26. Full security review — ⬜ (before production launch, then every phase)
Review checklist, done before going live and at the end of every phase:
- RLS on every table; Supabase Security Advisor clean; every `SECURITY DEFINER` function has `search_path` set and role checks.
- Cross-tenant tests: user of business A cannot read/insert/update/delete any row or file of business B (tables, RPCs, storage, cached data).
- Role tests: staff cannot delete; manager cannot reach Settings/Members; only owner can bill/delete business.
- All 27 sections of this file reviewed and statuses updated.
- 📋 Redis: every key includes `business_id`; no cross-tenant cache hit possible; TTLs set.
- 📋 Payments: webhook signature, idempotency and amount checks.
- Dependencies audited; headers graded A; no secrets in history.

## 27. Test + report
**Rule:** Security is tested, not assumed, and the result is written down.
- Automated (target): SQL tests for RLS and functions on a scratch database (pgTAP or plain SQL asserts) — owner/admin/manager/staff/outsider/anon for every table and RPC; Playwright tests for sign-in, route protection and role-hidden pages.
- Manual before release: OWASP ZAP baseline scan against preview; check headers; try reaching admin pages as staff; try editing a price in the request.
- Report saved as `docs/SECURITY_REPORT_YYYY-MM-DD.md`:

```
# Security report — <date> — <version/commit>
Scope:
Tested on: scratch DB / preview / production
| # | Area | Result (pass/fail/n.a.) | Evidence | Fix / owner |
|---|------|-------------------------|----------|-------------|
| 1 | Authentication | | | |
… (all 27)
Open risks:
Next review date:
```
- A failing item in sections 1, 2, 3, 9, 10, 19 blocks release.

---

## Redis-specific rules (planned)
- Access only from Edge Functions; URL and token are Edge Function secrets (§2, §11).
- Every cache key includes `business_id` (and role when output differs by role); authorize before reading cache.
- TTL on every key; version-key invalidation after writes.
- Never store passwords, tokens, MFA secrets, signed URLs, payment data or bulk customer contact details.
- Use TLS (Upstash REST is HTTPS); separate Redis databases for preview and production.
- Rate-limit counters (§12) and cache share the instance but use different key prefixes (`rl:` vs feature names).

## Edge Function checklist (every function)
- [ ] `verify_jwt` on (off only for webhooks, which verify signatures)
- [ ] User taken from the token; Supabase client created with the caller's `Authorization` header so RLS applies
- [ ] Input validated with zod; unknown fields rejected
- [ ] Rate limit applied (§12)
- [ ] CORS from `_shared/cors.ts` (§13), never `*`
- [ ] Secrets only via `Deno.env.get()`; nothing secret in responses or logs
- [ ] Errors return a code and a plain message, no stack traces (§20)
- [ ] Security events logged (§8)

## Current priority order (from the gaps above)
1. ✅ Owner tested migrations 001–016 on live Supabase (Singapore)
2. ✅ `@supabase/ssr` cookie sessions (§1, §15) — part 1
3. ✅ Security headers + CSP (§14), demo mode blocked in production (§20) — part 1
4. ✅ Shared Edge Function helpers (auth, CORS, validation, logging); ⬜ rate limiting with Upstash (§12)
5. ✅ Audit log (§8) — migration 019
6. Secret scan, dependency audit, unused packages (§21–24)
7. Vercel private preview, then first security report (§26–27)
