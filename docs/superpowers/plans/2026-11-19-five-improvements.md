# Five Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Forgot password, an address per menu section, a sliding sidebar (icon strip on computers, drawer on phones), a favicon and a BizPilot 404 page.

**Architecture:** Front end only, no database change. Small pure helpers in `lib/` carry the logic that can be unit-tested (`node --test`); screens use them. Three branches, each with its own docs and checks.

**Tech Stack:** Next.js 15 App Router, React, TypeScript, Tailwind, Supabase Auth (`@supabase/ssr` browser client), lucide-react, `node --test` via `npm test`.

**Spec:** `docs/superpowers/specs/2026-11-19-five-improvements-design.md` (approved by the owner, 19 Nov 2026). Read it with this plan; section numbers below (§4.1 …) refer to it.

## Global Constraints

- Branches: `feat/forgot-password` **from `fix/small-ui-bugs`** (it changes the same sign-in card; merge `fix/small-ui-bugs` first). `feat/sidebar-and-addresses` and `feat/icon-and-404` from `working`. Nothing merges into `main`. No push or merge without the owner. No Claude attribution lines in commits.
- No new npm packages (`Agents.md` §5). No database migrations.
- `Design_System.md`: tokens only, 44 × 44 px targets, visible focus ring, labels above inputs, sentence case, no exclamation marks, no middle dots, reduced motion respected.
- Motion: CSS transitions on `transform` and `opacity` only, `cubic-bezier(0.23, 1, 0.32, 1)`, 200 ms (labels 150 ms), never keyframes on the drawer or sidebar (`Optimization.md` rule 22; `animate` skill).
- Security: `Security.md` rules 9, 11, 13 (open gap), 16, 28 as written in spec §4.1.
- Before each branch is done: `rm -rf .test-build && npm test`, `node_modules/.bin/tsc --noEmit -p tsconfig.json`, `npm run build`; browser checks at 360 px, 768 px and desktop, light and dark; `graphify update .`; Changelog entry, `docs/TEST_CHECKLIST.md` section, roadmap line (`Agents.md` §7).
- Browser checks run on a local dev server of the branch (`.claude/launch.json`: `bizpilot-live-3002` for real data, `bizpilot-noauth-3002` for signed-out screens). Any test record is deleted straight after (owner's permission, 19 Nov).
- Skills: `ponytail` and `surgical-patch` throughout; `test-driven-development` for every `lib/` helper; `animate` and `gestures` rules for Task 4; `verification-before-completion` before each branch is called done.

## Review Focus

1. **A person without "See reports" opens `/#reports`** → Overview, address corrected, Reports never opens even briefly. Test: `sectionFromHash` unit test + browser check with a staff login if the owner provides one, else checked by forcing `can` in dev and noted as such.
2. **Reset link opened twice, or after 1 hour** → the "expired or already used" state, with "Send a new link". Browser check with a real email to a team address.
3. **Tapping ☰ twice quickly, or Esc while the drawer is still sliding** → the drawer reverses smoothly and focus returns to ☰. Browser check.
4. **Shrinking the sidebar while a chart is on screen** → the chart fills the new width with no stutter and no horizontal scroll. Browser check on Overview.
5. **Refresh on a section after toggling to icons** → first paint already at 64 px (no jump), including the loading placeholder. Browser check with the network throttled.

---

## Branch `feat/forgot-password`

### Task 1: Reset helpers and the "Forgot password?" mode

**Files:**
- Create: `lib/password-reset.ts`, `lib/password-reset.test.ts`
- Modify: `lib/workspace.tsx` (Workspace type ~line 73, next to `signIn`/`signUp` ~line 1158, the returned object ~line 1198), `components/AuthScreens.tsx` (`AuthScreen`)

**Interfaces:**
- Produces: `RESET_SENT_TEXT: string` (the one generic message, spec §4.1); `resetTokenFrom(search: string): string | null` (returns `token_hash` when `type=recovery`, else null); `newPasswordProblem(a: string, b: string): string | null`; workspace `requestPasswordReset(email: string): Promise<void>` (never reveals anything).

- [ ] **Step 1: Write failing tests** in `lib/password-reset.test.ts`:
  - `resetTokenFrom("?token_hash=abc&type=recovery") === "abc"`; `resetTokenFrom("?token_hash=abc&type=signup") === null`; `resetTokenFrom("") === null`.
  - `newPasswordProblem("", "")` → `"Enter a new password of at least 6 characters."`; `newPasswordProblem("12345", "12345")` → same text; `newPasswordProblem("secret1", "secret2")` → `"The two passwords are not the same."`; `newPasswordProblem("secret1", "secret1") === null`.
  - `RESET_SENT_TEXT === "If an account uses this email, a reset link is on its way. It works once and expires in 1 hour. Check your spam folder too."`
- [ ] **Step 2: Run** `rm -rf .test-build && npm test`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `lib/password-reset.ts` (use `URLSearchParams`).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Workspace** `requestPasswordReset(email)`: `supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + "/reset" })`; ignore the result except `console.error` when `process.env.NODE_ENV !== "production"`; no return value (rule 28).
- [ ] **Step 6: AuthScreen** gets mode `"forgot"`. Login mode shows a `link` button "Forgot password?" under the password box. Forgot mode: title "Reset your password", line "Enter your email and we will send you a link to set a new password.", email box only, button "Send reset link", then the card shows `RESET_SENT_TEXT` (role `status`) and "Back to sign in". `AuthScreen` accepts `initialMode?: "login" | "signup" | "forgot"` (used by Task 2's "Send a new link").
- [ ] **Step 7: Check** tsc and build; browser (noauth server): the link, the forgot card, the sent text for any email, Back to sign in, 360 px.
- [ ] **Step 8: Commit** `feat: forgot password request on the sign-in screen`

### Task 2: Reset page, notice across pages, docs

**Files:**
- Create: `app/reset/page.tsx`, `lib/notice.ts`
- Modify: `components/AppShell.tsx` (show a carried notice once), `Agents.md` §10 table, `Changelog.md`, `docs/TEST_CHECKLIST.md` (new section 34), `PROJECT_ROADMAP.md`

**Interfaces:**
- Consumes: `resetTokenFrom`, `newPasswordProblem`, `AuthScreen initialMode` from Task 1.
- Produces: `carryNotice(text: string): void` and `takeNotice(): string` in `lib/notice.ts` (`sessionStorage` key `bizpilot_notice`, try/catch, `takeNotice` removes it).

- [ ] **Step 1: `/reset` page** per spec §4.1: `noindex` meta like `/join`; demo-mode text; no token → invalid state; token → ready state with **Continue**; Continue → `verifyOtp({ type: "recovery", token_hash })` → on error invalid state ("This reset link has expired or was already used." + "Send a new link" rendering `AuthScreen initialMode="forgot"`), on success remove the query with `history.replaceState` and show the form ("Set a new password", "New password", "Type it again", `autoComplete="new-password"`, "Save new password"). Save → `newPasswordProblem` → `updateUser({ password })` → `signOut({ scope: "others" })` → `carryNotice("Password changed. Other devices will be signed out within the hour.")` → `location.href = "/"`. Card layout as `app/share/page.tsx`.
- [ ] **Step 2: AppShell** on mount: `const n = takeNotice(); if (n) notify(n);`.
- [ ] **Step 3: Check** tsc, build, `npm test`. Browser (noauth): `/reset` with no token, with a fake token (Continue → invalid), 360 px, dark.
- [ ] **Step 4: Live check** (owner's Supabase dashboard steps from spec §4.1 done first — ask the owner, this is theirs): a real reset email to a team address, open it on a second device or browser, set a password, land in the app with the notice; open the same link again → invalid. Unknown email → same text. If the owner has not done the dashboard steps yet, record "live check pending" honestly.
- [ ] **Step 5: Docs.** `Agents.md` §10 table row: "Reset link lifetime (rule 11) | One-time codes expire within minutes | Password reset links last 1 hour (Supabase applies the same to sign-up confirmation links) | **BizPilot**, owner 19 Nov 2026; every other one-time code still expires within minutes". Decision row D-15 in `Changelog.md` for the same. Changelog entry, checklist section 34 (dashboard steps, then the test steps), roadmap line including "custom SMTP for auth emails" as the step that switches it on for customers.
- [ ] **Step 6: Commit** `feat: reset password page; carry the notice into the app` and `docs: ...`

---

## Branch `feat/sidebar-and-addresses`

### Task 3: Section addresses and the permission re-check

**Files:**
- Create: `lib/sections.ts`, `lib/sections.test.ts`
- Modify: `components/AppShell.tsx`, `lib/workspace.tsx` (`permsLoaded`)

**Interfaces:**
- Produces: `sectionSlug(name: string): string`; `sectionFromHash(hash: string, allowed: string[]): string` (returns the allowed section name or `"Overview"`); workspace `permsLoaded: boolean`.

- [ ] **Step 1: Write failing tests:** `sectionSlug("Products & Services") === "products-services"`; `sectionSlug("Overview") === "overview"`; `sectionFromHash("#reports", ["Overview", "Reports"]) === "Reports"`; `sectionFromHash("#reports", ["Overview", "Sales"]) === "Overview"`; `sectionFromHash("", [...]) === "Overview"`; `sectionFromHash("#nonsense", [...]) === "Overview"`; `sectionFromHash("#Products-Services", ["Products & Services"]) === "Products & Services"` (case-insensitive).
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/sections.ts` (slug = lower case, `&` and spaces to single `-`).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Workspace** `permsLoaded`: `false` when `loadPerms` starts for a real business, `true` when it ends (any outcome, including the demo and "migration not run" paths). Add to the Workspace type and the returned object.
- [ ] **Step 6: AppShell:** initial `nav.section` from `sectionFromHash(location.hash, NAV names)` (in an effect on mount, to stay SSR-safe); `setSection` also `history.pushState(null, "", "#" + sectionSlug(s))`; `popstate` listener sets the section without pushing; an effect on the NAV names list: if the current section is not in it, set Overview and `history.replaceState` the address. While `!permsLoaded`, sections behind a permission (Reports, Projects, Menu) render `<LoadingState />` instead of the screen.
- [ ] **Step 7: Check** tsc, build; browser (live): Refresh on each section, Back and Forward, a nonsense hash, the address after a dashboard `goTo` (Overview → Sales).
- [ ] **Step 8: Commit** `feat: each menu section has its own address`

### Task 4: Sliding sidebar and phone drawer

**Files:**
- Create: `lib/sidebar.ts`, `lib/sidebar.test.ts`, `components/MenuDrawer.tsx`
- Modify: `components/AppShell.tsx`, `components/AuthScreens.tsx` (`FullScreenLoading`), `app/layout.tsx`, `app/globals.css`, `Design_System.md` §2.6 and §4.1

**Interfaces:**
- Consumes: `setSection`, `NAV`, `section` from AppShell (Task 3).
- Produces: `SIDEBAR_COOKIE = "bp-sidebar"`; `parseSidebar(v: string | undefined): "full" | "icons"`; `setSidebar(v: "full" | "icons"): void` (sets `document.documentElement.dataset.sidebar` and the cookie, like `setTheme`); `MenuDrawer` props `{ open: boolean; onClose: () => void; items: { name: string; icon: LucideIcon }[]; current: string; onPick: (name: string) => void; returnFocusTo: RefObject<HTMLButtonElement> }`.

- [ ] **Step 1: Write failing tests:** `parseSidebar("icons") === "icons"`; `parseSidebar("full") === "full"`; `parseSidebar(undefined) === "full"`; `parseSidebar("x") === "full"`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL. **Step 3: Implement** `lib/sidebar.ts` mirroring `lib/theme.ts`. **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Layout:** `app/layout.tsx` reads `SIDEBAR_COOKIE` and sets `data-sidebar` on `<html>` next to `data-theme`.
- [ ] **Step 6: CSS** in `app/globals.css`: `[data-sidebar="icons"]` rules for the desktop sidebar (transform `translateX(-192px)` on the 256 px aside, icon counter-shift to centre in 64 px, labels `opacity: 0`, content `padding-left: 64px` at ≥ 1024 px); transitions per spec §4.3 (200 ms / 150 ms, the app curve, `transform` and `opacity` only); `@media (prefers-reduced-motion: reduce)` drops the transforms' transition; tooltip for icon state gated to `(hover: hover) and (pointer: fine)` plus `:focus-visible`; drawer and backdrop classes (`translateX(-100%)` ↔ `0`, backdrop `opacity`), reduced motion = 150 ms opacity only. Content padding: shrinking switches at once; growing switches on `transitionend` of the aside (250 ms fallback timer) — the attribute for the content (`data-sidebar-content`) is set by the toggle handler.
- [ ] **Step 7: AppShell desktop:** toggle button in the sidebar's top row (`PanelLeftClose` / `PanelLeftOpen`, 44 × 44, labels "Shrink menu" / "Show full menu", `aria-expanded`, `aria-controls`), names visually hidden in icon state (still read by screen readers).
- [ ] **Step 8: MenuDrawer + phone header:** remove the tab strip; ☰ button (`Menu` icon, "Open menu", `aria-expanded`, `aria-controls`) before the business name below 1024 px; `MenuDrawer` per spec §4.3: `role="dialog"`, `aria-modal`, `aria-label="Menu"`, `inert` when closed, `useScrollLock(open)`, focus to the current item on open, Tab kept inside, Esc / backdrop / X / pick closes, focus back to ☰, closes when the window reaches 1024 px (`matchMedia` listener).
- [ ] **Step 9: FullScreenLoading** uses the same `data-sidebar` CSS so the placeholder sidebar is 64 px in icon state.
- [ ] **Step 10: Design_System.md:** rewrite §4.1 (computer: full or icons, toggle, remembered per device; phone and tablet: header with ☰ and a drawer, no tab strip, no bottom bar); one §2.6 line for the drawer and sidebar motion.
- [ ] **Step 11: Check** tsc, build, `npm test`; browser per Review Focus 3, 4, 5, plus keyboard-only, reduced motion (emulated), 360 / 768 / desktop, light and dark.
- [ ] **Step 12: Commit** `feat: sliding sidebar (icon strip on computers, drawer on phones)`, then docs (Changelog, checklist section 35, roadmap) and `graphify update .`, commit.

---

## Branch `feat/icon-and-404`

### Task 5: Favicon and Page not found

**Files:**
- Create: `app/icon.svg`, `app/not-found.tsx`
- Modify: `Changelog.md`, `docs/TEST_CHECKLIST.md` (section 36), `PROJECT_ROADMAP.md`

- [ ] **Step 1: Reproduce:** `curl -s -o /dev/null -w "%{http_code}" http://localhost:3002/icon.svg` on the branch's dev server → 404; `/does-not-exist` shows the black Next.js page.
- [ ] **Step 2: `app/icon.svg`**: 32 × 32 viewBox, rounded square (rx 7) `#123D3D`, lucide `briefcase-business` paths scaled to ~18 px centred, stroke `#F2FBF7`, stroke-width 2, no fill.
- [ ] **Step 3: `app/not-found.tsx`** per spec §4.4 (server component, no data calls).
- [ ] **Step 4: Check** build; `curl` → 200 for `/icon.svg` and a `<link rel="icon"` in the page head; `/does-not-exist` → 404 status with the BizPilot card, light and dark, 360 px; the tab shows the icon.
- [ ] **Step 5: Commit** `feat: BizPilot favicon and Page not found`, docs, `graphify update .`, commit.

---

## After all three branches

- [ ] Final review of all three branches by a fresh reviewer (most capable model) against the spec and this plan's Review Focus; fix Critical and Important findings test-first.
- [ ] **Owner walk-through:** bring the Browser pane to the front and go through each change live while the owner watches: Forgot password and the reset page (signed-out server), the section addresses with Refresh and Back, the sidebar shrinking and growing on desktop, the phone drawer at 375 px, the favicon and the 404 page.
