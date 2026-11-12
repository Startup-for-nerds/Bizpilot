# BizPilot — Coding Assistant Ground Rules

_For any AI coding assistant (Claude, Claude Code, Cursor, Copilot …) or developer working on BizPilot. Version 1.0 · 10 Nov 2026._

## 0. Read first, every session
1. `Agents.md` (this file)
2. `Security.md` — applies to every change, always
3. `Performance.md` — budgets and optimization rules, applies to every change
4. `PRD.md` — what we are building and the business rules
5. `Architecture.md` — stack, data flow, boundaries
6. `Design_System.md` — tokens, layout, components
7. `PROJECT_ROADMAP.md` and `PROGRESS_REPORT.md` — current status and what's next

If these files conflict, the order of authority is: **Security.md → owner's latest instruction → PRD.md → Performance.md → Architecture.md → Design_System.md → this file**. Security always beats speed. Point out the conflict to the owner rather than guessing.

## 1. Working with the owner
- The owner decides scope and priority. Work only on the step that was assigned; don't start the next phase or a "quick extra".
- Ask before: changing scope, adding a dependency, changing a business rule, changing the database design in a way that touches existing data, or deleting anything.
- Explain in plain English. Avoid jargon; when a technical term is needed, explain it in one short sentence.
- Never claim something is tested if it wasn't. Say exactly where it was tested (type-check, build, scratch Postgres, demo browser, live Supabase).
- Report honestly what is not done and what could break.

## 2. Non-negotiable rules
1. **Security.md is always on.** Every change is checked against its 27 sections. If a change can't meet one, stop and explain.
2. **RLS is never disabled**, weakened, or bypassed in app code. New tables ship with RLS and policies in the same migration.
3. **No secrets in code, commits, logs or chat.** Service role key only on the server.
4. **Money, prices, stock and permissions are decided in Postgres functions**, not in React. Sales and payments are written only through `create_sale` / `add_sale_payment` (and similar functions for new features).
5. **Never touch the owner's live data** (no running migrations on production, no deleting rows) unless the owner explicitly asks for that specific action.
6. **Business rules are fixed** unless the owner changes them: Net profit = Sales − COGS − Expenses; supplier purchases are not expenses; past sales keep their snapshotted prices.

## 3. Database and migrations
- New migration file: next number (**026** next), `supabase/migrations/NNN_short_description.sql`.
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
- [ ] Security.md sections relevant to the change checked; nothing weakened
- [ ] Performance.md §10 checklist passed; budgets in §1 still met
- [ ] `npm run build` and type-check pass, no lint errors
- [ ] Migrations tested on scratch Postgres (apply, re-run, RLS per role, totals match independent SQL)
- [ ] UI tested in demo/preview mode, mobile and desktop, empty/loading/error states
- [ ] `PROJECT_ROADMAP.md` updated (✅ / 🟡 / ⬜, with what was verified and what wasn't)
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
- If a secret might have leaked, follow `Security.md` §25.
