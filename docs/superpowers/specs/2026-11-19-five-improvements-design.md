# Five improvements from the 19 Nov site walk-through: design

**Status:** the owner answered the builder check on 19 Nov 2026 (section 7). Waiting for the owner's approval of this document.

Owner's request, 19 Nov 2026: plan all five improvements proposed after the walk-through of the running app; for the menu, a sliding sidebar on both phone and computer that can be toggled, so the Overview and lists get more room on a computer. The owner chose **shrink to icons** on computers.

Rule files this design was checked against: `Design_System.md` (§2.6 motion, §4.1 app frame, §6 accessibility, §7 writing), `PRD.md` F1 (password reset by expiring link), `Architecture.md` §1 and §5.5 (Next.js only shows screens; Supabase Auth does auth), `Security.md` rules 9, 11, 13, 16, 28, `Optimization.md` rules 9, 13, 22, `Agents.md` §5 (no new packages without approval). Skills used: `brainstorming`, `gestures`, `animate`.

## 1. Why

- **Forgot password:** `PRD.md` F1 promises "password reset by expiring link", and the app has none. An owner who forgets their password is locked out of their own books.
- **An address per menu section:** the address bar never changes, so Refresh and Back always land on the Overview and nobody can bookmark Reports.
- **Sidebar:** on phones the sideways tab strip hides most sections and does not show where you are; on computers the fixed 256 px sidebar takes room the Overview and lists could use.
- **Favicon and 404 page:** the browser tab shows a blank icon, and a wrong address shows Next.js's plain black page. Both look unfinished.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A signed-out person can ask for a reset link, open it on any device, set a new password and land in the app.
2. Every menu section has its own address. Refresh keeps it; Back and Forward move between sections.
3. Computers: the sidebar can shrink to a 64 px strip of icons and grow back, the choice remembered on that device. Phones and tablets: the same menu opens as a drawer from a ☰ button.
4. A BizPilot icon in the browser tab and a BizPilot-styled "Page not found".

**Non-goals** (not in this work)
- Swipe gestures on the drawer (swipe to close, swipe from the edge to open).
- A keyboard shortcut for the sidebar.
- Filters in the address (e.g. Sales filtered to "unpaid" is not bookmarkable).
- Real Next.js page routes per section (`/sales`, `/reports`).
- Bot protection (CAPTCHA) on the reset form: already an open item for sign-up and sign-in (`Agents.md` §10, rule 13); the reset form joins it.
- An app icon for phone home screens (PNG sizes, manifest).

**Anti-goals** (would make this a failure even if it works)
- The reset form telling anyone whether an email has an account (`Security.md` rule 28).
- A reset link that only works in the browser that asked for it (people read email on their phone).
- A menu animation that stutters or makes switching sections feel slower. Switching sections on a phone happens tens of times a day.
- Losing the current section or its data when the sidebar is toggled.

## 3. Approaches considered

**Sidebar** (owner chose A)
- **A. Icon strip on computers, drawer on phones (chosen).** Computers keep one-click navigation and gain about 190 px. Phones get the full menu with labels, one tap more per switch than the tab strip, but always clear.
- B. Hide fully on computers. Gains 256 px, but every switch becomes two clicks (open menu, pick).
- C. Keep the phone tab strip and only scroll the current tab into view. Smallest change, but does not give computers more room, which is what the owner wants.

**Reset link** (builder's call, made here)
- **A. Link carries a one-time token that the reset page checks (`verifyOtp` with `token_hash`) (chosen).** Works on any device. Needs one change in the Supabase dashboard: the reset email template.
- B. Supabase's default link (PKCE code). No dashboard change, but it only works in the same browser that asked for it, which breaks "read the email on my phone".

**Section addresses** (builder's call, made here)
- **A. The section after `#` on the same page, e.g. `/#reports` (chosen).** Small change in `AppShell`, no new pages, nothing reloads.
- B. Real routes (`/reports`). Cleaner addresses, but means splitting the single-page app frame into many pages. Too big for what it buys now.

## 4. Design

### 4.1 Forgot password (branch `feat/forgot-password`)

**Sign-in screen** (`components/AuthScreens.tsx`): a "Forgot password?" link under the password box, in sign-in mode only. It switches the card to a third mode, "forgot":
- Title "Reset your password", line "Enter your email and we will send you a link to set a new password."
- Email box (same as sign-in), button "Send reset link", and "Back to sign in".
- On send: `supabase.auth.resetPasswordForEmail(email, { redirectTo: <this site's origin> + "/reset" })` through a new workspace function `requestPasswordReset(email)` next to `signIn`/`signUp` in `lib/workspace.tsx`.
- Whatever the answer (account or not, sent or rate-limited, any error), the card shows the same text: "If an account uses this email, a reset link is on its way. It works once and expires in 1 hour. Check your spam folder too." (rule 28). There is no separate "too many requests" message: Supabase only rate-limits addresses that have an account, so such a message would reveal which emails are registered. Errors go to the console in development only.
- Demo mode never shows the sign-in screen, so there is nothing to hide there. `/reset` in demo mode shows "Password reset works only when BizPilot is connected to Supabase. This is the demo." (like `/join`).

**Reset page** (new `app/reset/page.tsx`, client page, `noindex` like `/join`):
- Reads `token_hash` and `type=recovery` from the address and first shows "Reset your password" with a **Continue** button. Only that tap calls `supabase.auth.verifyOtp({ type: "recovery", token_hash })`, because some email security scanners open links and run their scripts, which would use up the one-time token before the person clicks. After the call the token is removed from the address (`history.replaceState`).
- No token in the address: the invalid state straight away.
- States: ready (Continue), checking ("Checking your link…"), invalid ("This reset link has expired or was already used." with "Send a new link", which goes to the sign-in screen in forgot mode), and the form.
- Form: "Set a new password", "New password" and "Type it again", both `autoComplete="new-password"`, at least 6 characters (same as sign-up; Supabase checks its own rule too). Mismatch: "The two passwords are not the same." Button "Save new password".
- On save: `supabase.auth.updateUser({ password })`, then `supabase.auth.signOut({ scope: "others" })` so other devices have to sign in again (a reset often means the password was exposed; rule 9). Then go to `/` signed in, with the notice "Password changed. Other devices will be signed out within the hour." (Their refresh is revoked at once; the access they already hold lasts until it expires, at most 1 hour.) `/reset` has its own workspace, so the notice is carried across the page load in `sessionStorage` (key `bizpilot_notice`, try/catch) and shown by `AppShell` once, then removed. If the person lands on business setup or an invite instead, it waits for the app frame.
- Card style: same as `app/share/page.tsx` (centred `.card`, `max-w-2xl`, gutters per §4.1).

**Who sends the emails (owner's answer: build now, switch on later).** Sign-in emails currently go through Supabase's built-in mailer, which (to check in the dashboard) only delivers to members of the Supabase team and sends about 2 emails an hour for the whole project. So the feature is built and tested now with team addresses, and works for customers once custom SMTP (a domain plus Resend or similar) is set up. Until then the "Forgot password?" link shows for everyone, but only team addresses get the email. The roadmap records "custom SMTP for auth emails" as the step that switches it on for customers.

**Supabase dashboard (owner, once):**
1. Authentication → URL configuration → Redirect URLs: add `<each site address>/reset` (e.g. `http://localhost:3000/reset`, the LAN address used for testing, and later the Vercel address).
2. Authentication → Email templates → Reset password: link `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery`.
3. Keep the email link lifetime at 1 hour (owner's decision, 19 Nov 2026). Recorded as an exception to `Security.md` rule 11 in `Agents.md` §10: password reset links last 1 hour; every other one-time code BizPilot makes (PINs, future MFA codes) still expires within minutes. Note: Supabase uses this one setting for all its email links, so sign-up confirmation links also last 1 hour.

**Security:** rule 28 (no account enumeration, generic errors), rule 11 (Supabase's built-in limits on reset emails; no extra limiter in this work), rule 9 (other sessions signed out), rule 13 (bot check: open gap, see non-goals), PRD F1 accept "reset links expire and work once" (Supabase one-time token, lifetime setting).

### 4.2 Address per section (branch `feat/sidebar-and-addresses`, with 4.3)

In `components/AppShell.tsx`:
- Each section gets a slug: `overview`, `sales`, `expenses`, `products-services`, `projects`, `services`, `menu`, `inventory`, `customers`, `employees`, `reports`, `settings`. Defined once next to `BASE_NAV`.
- On load, the section comes from the address after `#` if it is in this person's menu (`NAV`); otherwise Overview, and the address is corrected with `history.replaceState`.
- Permissions arrive after the app frame first draws (`lib/workspace.tsx` starts with every permission allowed and loads the real ones afterwards). So the check runs again whenever the menu changes: if the current section is no longer in `NAV`, go to Overview and correct the address. The workspace exposes a `permsLoaded` flag, and screens behind a permission (e.g. Reports) wait for it before loading, so a person without that permission never sees them open briefly. `lib/workspace.tsx` is part of this branch.
- `setSection` keeps working as today (state, remount key, filter) and also adds an address entry with `history.pushState` (`#reports`). It does not set `location.hash`, so no `hashchange` loop.
- Back and Forward: a `popstate` listener sets the section from the address without adding a new entry. A filter passed by `goTo` (e.g. Overview → Sales "unpaid") is not restored on Back (non-goal).
- The `/join` page's own `#secret` is a different page and is not touched.

### 4.3 Sidebar (branch `feat/sidebar-and-addresses`)

**Computers (≥ 1024 px)**
- The sidebar has two states: **full** (256 px, as today) and **icons** (64 px). A toggle button sits in the sidebar's top row next to the BizPilot mark: `PanelLeftClose` / `PanelLeftOpen` (lucide, 19 px, 1.75 stroke), 44 × 44 px target, `aria-label` "Shrink menu" / "Show full menu", `aria-expanded`, `aria-controls` on the nav.
- Icons state: each item shows only its icon, centred, 44 px tall. The name stays in the page for screen readers (visually hidden) and appears as a small tooltip on hover (gated to `hover: hover` and `pointer: fine`) and on keyboard focus. The active item keeps its fill, gold icon and gold right-edge marker.
- The choice is remembered on this device in a cookie (`bp-sidebar` = `full` or `icons`), the same way the theme is (`lib/theme.ts`), so the server reads it in `app/layout.tsx` and the first paint already has the right width. The loading placeholder (`FullScreenLoading`) uses it too, so the page never jumps from 256 px to 64 px on load. Default: full.
- Content follows: `pl-64` ↔ `pl-16`. Charts and lists fill the new width.

**Phones and tablets (< 1024 px)**
- The sideways tab strip is removed.
- The header gets a ☰ button (lucide `Menu`, 44 × 44 px) before the business name: `aria-label` "Open menu", `aria-expanded`, `aria-controls`.
- It opens a **drawer** from the left: the same menu with labels, `min(280px, 85vw)` wide, full height, `surface` background, `slate-300` outline on its right edge (floating layer rule, §2.6), safe-area padding top and bottom, a close button (X) in its top row next to the BizPilot mark. Behind it, the same dim backdrop as dialogs (`bg-black/40`).
- It closes on: picking a section, tapping the backdrop, the X, Esc, or the window growing to 1024 px or wider.
- While open: page scrolling is locked (`useScrollLock`), focus moves to the current section's item, Tab stays inside the drawer, and on close focus returns to ☰. The drawer is `role="dialog"`, `aria-modal`, `aria-label` "Menu". When closed it stays in the page but is `inert` and hidden from screen readers, so it can slide out instead of vanishing.
- Always starts closed.

**Motion** (`animate` skill gate: the drawer opens tens of times a day and the toggle a few times, so both pass as standard UI motion; the purpose is spatial: showing where the menu comes from and goes)
- CSS transitions only (interruptible: tapping ☰ twice quickly reverses smoothly), never keyframes. Only `transform` and `opacity` (`Optimization.md` rule 22).
- Drawer: `transform: translateX(-100%)` ↔ `translateX(0)`, 200 ms, `cubic-bezier(0.23, 1, 0.32, 1)` (the app's existing curve, §2.6), the same in and out. Backdrop: `opacity` 0 ↔ 1 over the same 200 ms. No bounce.
- Computer toggle: the 256 px sidebar slides left by 192 px (`translateX(-192px)`) while its icons move right just enough to land centred in the 64 px strip (a short glide, not perfectly still); the names fade out (`opacity`, 150 ms). In icon state the active item's fill is a 44 px rounded square around the icon, with the gold marker on the strip's right edge. Same curve, 200 ms. The content's padding changes in one step, never animated: when shrinking, at the start (the panel slides over content that has already widened); when growing, at the end of the slide (`transitionend`, with a 250 ms fallback timer).
- Reduced motion: no sliding. The drawer and backdrop fade (`opacity`, 150 ms); on computers the switch is instant apart from the names fading.

**Design system:** `Design_System.md` §4.1 is rewritten to describe this (and the "no bottom navigation bar" line stays true). §2.6 gets one line for the drawer and sidebar motion.

### 4.4 Favicon and 404 (branch `feat/icon-and-404`)

- **`app/icon.svg`**: the BizPilot mark as on the sign-in card: a rounded square in Deep Pine `#123D3D` with lucide's `briefcase-business` drawn in `#F2FBF7` (the `on-brand` light colour), sized to read at 16 px. Next.js serves it and adds the `<link rel="icon">` itself.
- **`app/not-found.tsx`**: the same card layout as `app/share/page.tsx`. Title "Page not found", line "This page does not exist. Check the address, or go to BizPilot.", button "Go to BizPilot" (`btn btn-primary`, full width on phones) linking to `/`. Works in light and dark themes (it sits inside the root layout). No database calls.

## 5. Left to the builder

- Exact component split inside `AppShell.tsx` (e.g. a `Sidebar` and a `MenuDrawer` in their own files) and the tooltip's CSS.
- Focus-trap code (small and local; no new package).
- How `requestPasswordReset` and the reset page share the Supabase client (`lib/supabase.ts`).
- Test steps for `docs/TEST_CHECKLIST.md`, Changelog entries and roadmap lines, per `Agents.md` §7.

## 6. Checks before calling each branch done

- `npm test`, type-check and `npm run build` pass (with a clean `.test-build`).
- Browser at 360 px, 768 px and desktop, light and dark, reduced motion on and off; keyboard only (Tab, Esc, Enter) through the drawer and the sidebar toggle.
- Reset: a real reset email on the live project to the owner's test account, opened on a second device; an expired or reused link shows the invalid state; an unknown email shows the same message as a known one.
- Section addresses: Refresh on each section, Back and Forward, a section the person may not see (e.g. Reports without the permission) falls back to Overview.

## 7. Builder check and owner's answers (19 Nov 2026)

| Question | Answer |
|---|---|
| Who sends reset emails? | Owner: build now, test with team addresses, switch on for customers when custom SMTP is set up (§4.1). |
| Reset link lifetime vs `Security.md` rule 11 | Owner: reset links may last 1 hour; other one-time codes still expire within minutes. Exception recorded in `Agents.md` §10 (Supabase applies the same 1 hour to sign-up confirmation links). |
| "Too many requests" message reveals registered emails | My call, owner agreed: no such message; always the same text. |
| Email scanners using up the link | My call, owner agreed: Continue tap before the link is used. |
| Other devices keep access up to an hour | My call, owner agreed: notice says "within the hour". |
| Section check before permissions load | My call, owner agreed: re-check when the menu changes; `permsLoaded` flag. |
| Notice across the page load | My call, owner agreed: `sessionStorage`. |
| Sidebar choice storage | My call, owner agreed: cookie like the theme, no jump on load. |
| Icons still vs centred | My call, owner agreed: centred, with a short glide. |

After everything is built, the owner wants a live walk-through in the Browser pane, moving through each change so they can watch.

