# BizPilot — Coding Assistant Ground Rules

_For any AI coding assistant (Claude, Claude Code, Cursor, Copilot …) or developer working on BizPilot. Version 1.0 · 10 Nov 2026._

## 0. Read first, every session
1. `Agents.md` (this file)
2. `Security.md` — the owner's security rules and attack tests; applies to every plan, check and change, always (see §10)
3. `Optimization.md` — the owner's speed rules; applies to anything that reads or writes data or loads a page (see §10)
   - `Changelog.md` — read the Decisions and Mistakes tables and the newest entries before starting
4. `PRD.md` — what we are building and the business rules
5. `Architecture.md` — stack, data flow, boundaries
6. `Design_System.md` — tokens, layout, components
7. `PROJECT_ROADMAP.md` and `PROGRESS_REPORT.md` — current status and what's next

If these files conflict, the order of authority is: **Security.md → owner's latest instruction → PRD.md → Optimization.md → Architecture.md → Design_System.md → this file**. Security always beats speed. Point out the conflict to the owner rather than guessing.

## 1. Working with the owner
- The owner decides scope and priority. Work only on the step that was assigned; don't start the next phase or a "quick extra".
- Ask before: changing scope, adding a dependency, changing a business rule, changing the database design in a way that touches existing data, or deleting anything.
- Explain in plain English. Avoid jargon; when a technical term is needed, explain it in one short sentence.
- Never claim something is tested if it wasn't. Say exactly where it was tested (type-check, build, scratch Postgres, demo browser, live Supabase).
- Report honestly what is not done and what could break.

## 2. Non-negotiable rules
1. **Security.md is always on.** Every change is checked against the rules it touches (name them by number). If a change can't meet one, stop and explain.
2. **RLS is never disabled**, weakened, or bypassed in app code. New tables ship with RLS and policies in the same migration.
3. **No secrets in code, commits, logs or chat.** Service role key only on the server.
4. **Money, prices, stock and permissions are decided in Postgres functions**, not in React. Sales and payments are written only through `create_sale` / `add_sale_payment` (and similar functions for new features).
5. **Never touch the owner's live data** (no running migrations on production, no deleting rows) unless the owner explicitly asks for that specific action.
6. **Business rules are fixed** unless the owner changes them: Net profit = Sales − COGS − Expenses; supplier purchases are not expenses; past sales keep their snapshotted prices.

## 3. Database and migrations
- New migration file: next number (**031** next), `supabase/migrations/NNN_short_description.sql`.
- Every migration is **idempotent / safe to re-run** (`IF NOT EXISTS`, `CREATE OR REPLACE`, guarded `DO $$` blocks, backfills that can run twice).
- Never edit an applied migration; write a new one.
- Every table: `business_id` (immutable), RLS enabled, policies for select/insert/update (with `WITH CHECK`)/delete, indexes on `business_id` and common filters.
- `SECURITY DEFINER` functions: `SET search_path`, membership + role check first, `REVOKE` from `public`/`anon`, `GRANT` to `authenticated`.
- Amounts: `numeric(12,2)` (or wider where needed) in the DB; do totals in SQL. In TypeScript don't sum money with floating point for anything that is saved; display only.
- Test each migration on a scratch Postgres: apply, re-apply, run RLS checks as owner/admin/manager/staff/outsider/anon, compare totals with independent SQL to the cent.
- Update the "migrations to run" list in `PROGRESS_REPORT.md`.

## 4. Code style
- TypeScript strict; no `any` without a comment explaining why.
- Next.js App Router conventions; Next.js holds no secrets and no business logic (Architecture.md §1). Money/stock/permission logic goes in database functions; secrets and outside services go in Supabase Edge Functions (`supabase/functions/`, with shared helpers in `_shared/`).
- Validation with shared zod schemas (`lib/validation/`), used on both client and server.
- UI from `Design_System.md` only: tokens, shadcn components, `lib/format.ts` for money/dates (₱, Asia/Manila).
- Menu and Overview widgets come from `lib/modules.ts`; never hard-code module tabs.
- Small, focused components; reuse the generic table hook and workspace context.
- No `dangerouslySetInnerHTML`, no `console.log` of data, no `TODO` left without a roadmap entry.
- Handle loading, empty and error states on every screen.
- Mobile first: check every screen at 360 px.

## 5. Dependencies
- Prefer what's already installed. A new package needs a reason, a maintenance check and owner approval.
- Remove packages that become unused in the same change.
- Run `npm audit --omit=dev` when dependencies change.

## 6. Redis (when introduced)
- Upstash Redis from Edge Functions only; keys always include `business_id`; authorize before reading cache; TTL on every key; invalidate with the per-business version key after writes (`Architecture.md` §7, `Security.md` Redis rules).
- Cache is an optimization: the app must still work correctly if Redis is empty or down.

## 7. Definition of done (every step)
- [ ] Feature matches the PRD spec and the owner's instruction
- [ ] `Security.md`: the rules this change touches are named and their checks run; nothing weakened; applicable attack tests run on a test copy (§10)
- [ ] `Optimization.md`: no N+1 queries, searched columns indexed, only needed columns fetched, page-speed targets (rule 7) still met; speed changes measured before and after
- [ ] `npm run build` and type-check pass, no lint errors
- [ ] Migrations tested on scratch Postgres (apply, re-run, RLS per role, totals match independent SQL)
- [ ] UI tested in demo/preview mode, mobile and desktop, empty/loading/error states
- [ ] `PROJECT_ROADMAP.md` updated (✅ / 🟡 / ⬜, with what was verified and what wasn't)
- [ ] `Changelog.md` entry added (what changed, why, what was verified, how to undo); attack-test table updated if tests were run
- [ ] `PROGRESS_REPORT.md` updated (summary, migrations list, known limitations, next steps)
- [ ] `docs/TEST_CHECKLIST.md` has steps for the owner to test the new feature on live Supabase
- [ ] Delivered with a list of changed files and any migrations to run, in order

## 8. Delivery to the owner
- Deliver the full project as a zip (without `.env.local` and `node_modules`), plus a short message: what changed, migrations to run, what to test, what's next.
- Keep the owner's `.env.local` untouched; list any new environment variables in `.env.example` and in the message.
- End with one clear question about the next step, not a list of options unless the owner must choose.

## 9. When something goes wrong
- If a test fails, say so and fix it before marking done.
- If you discover a security problem in existing code, report it to the owner immediately with severity and a proposed fix, even if it's outside the current step.
- If a secret might have leaked, follow `Security.md` rule 2 (rotate first); the step-by-step runbook is §25 of `docs/archive/Security_BizPilot_v1.1.md`.

## 10. The owner's rule files: `Security.md` and `Optimization.md`
Since 16 Nov 2026 the root `Security.md` and `Optimization.md` are the owner's own rule files, the same ones the owner uses on every project, copied in unchanged (the master copies live outside this repo). They replaced BizPilot's earlier `Security.md` (v1.1) and `Performance.md` (v1.1), which are kept in `docs/archive/` only as reference for BizPilot-specific details: Supabase and Edge Function checklists, the exact Content-Security-Policy, upload limits, the leaked-key runbook, Redis rules, the speed budgets and the benchmark dataset. Where an archived file disagrees with the owner's files, the owner's files win.
- **When planning a feature:** name the `Security.md` rule numbers it touches (e.g. "rules 4, 7, 15") and the `Optimization.md` rules it must meet.
- **Before calling work done:** run the "Check" of every rule that applies and say which were verified and which were not.
- **Attack tests** (`Security.md`, 15 tests): run the ones that apply on a scratch database or demo/preview copy only, never on the live project.
- **Speed work:** measure before and after, and report both numbers.
- Older documents and code comments that cite "Security.md §N" or "Performance.md §N" mean the archived files.
- `PRD.md`, `Architecture.md`, `Design_System.md`, this file and the roadmap are still BizPilot's own and still apply.
- The owner's files mention `Changelog.md` and "`Design_System.md`, items 6, 7 and 19". Those point at the owner's general templates, not at BizPilot's files: BizPilot's `Design_System.md` has no numbered items. The ideas themselves (stale-while-revalidate, pre-rendering, idempotency keys) are explained in `Optimization.md` rules 5, 16 and 17. Where to record results is an open point in the table below.

**Exceptions and open points (16 Nov 2026):**

| Topic | The owner's files say | BizPilot does | Which wins |
|---|---|---|---|
| Numbers (Security rule 34) | Quantities and amounts are whole numbers, at least 1; decimals refused | Quantities can be fractional (0.036 kg, ½ cup) and money has centavos | **BizPilot**, keeping the rest of rule 34: no negatives where not allowed, an upper limit, checked in the database. Up to 3 decimals for quantities, 2 for money |
| Session cookies (rule 9) | `HttpOnly` | Supabase SSR session cookies are readable by JavaScript by design (archived `Security.md` §15) | **Allowed, as rule 9 itself permits:** the Content-Security-Policy and escaping (rules 16 and 19) are mandatory and stay on |
| Where results are recorded | `Changelog.md` (Speed, Security entries, attack-test table) | `docs/PROGRESS_REPORT.md` and dated report files | **`Changelog.md`** (owner, 16 Nov 2026). `docs/PROGRESS_REPORT.md` stays the short status summary |
| Rate limits (rule 12) | Every public endpoint, including search and exports | Database functions called straight from the browser (lists, search) have no rate limit; Edge Functions will | **Open gap.** Covered by the rate-limiting stage before the Vercel preview |
| Caching (Optimization rules 3, 17) | Cache rarely-changing data; stale-while-revalidate | Cache only after measuring (archived Performance.md §6.3); no SWR library | **Both:** measure first (Optimization rule 6 agrees). A new library such as TanStack Query needs owner approval (§5) |
| Reset link lifetime (Security rule 11) | One-time codes expire within minutes | Password reset links last 1 hour (Supabase applies the same setting to sign-up confirmation links) | **BizPilot**, owner 19 Nov 2026 (D-15). Every other one-time code BizPilot makes (PINs, future MFA codes) still expires within minutes |

**Rules in `Security.md` and `Optimization.md` that BizPilot does not meet yet** (not conflicts; to plan in, not to fix unasked):
- Rule 13 bot protection (CAPTCHA and honeypot on sign-up, sign-in, reset).
- Rule 35 idempotency keys: a double-tapped save is only stopped by the disabled button, not on the server.
- Rule 18 / Optimization rule 8: some lists still load whole tables (`useBusinessTable`, up to 5,000 rows) and some functions return whole rows. Paging step 2 fixes the lists.
- Rule 5 field-level encryption: confidential evaluations and employee private details are protected by access rules only.
- Rule 2: no `gitleaks` scan of the full history yet.
