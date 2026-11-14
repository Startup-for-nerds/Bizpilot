# Session notes: professors' feedback, analytics and getting outside data in

_Planning session with the owner, 12 Nov 2026. Put this file in `docs/` and read it with `PROJECT_ROADMAP.md`. Nothing here is designed in detail or coded. The owner's rule still applies: plan first, and start no code until the owner says "Go". Each piece of work goes on its own branch made from `working`._

---

## 1. What the professors suggested

**First professor**
- Connect existing POS systems to BizPilot with an API key, instead of making clients switch.
- Make data analytics the main value: projected sales, moving sales, anything that helps the owner decide.
- Automatic inventory deduction from finished products (a hamburger deducts patty, bun, oil, butter, vegetables).

**Second professor**
- Clients with a POS expose an endpoint that BizPilot calls with `{ from: timestamp, to: timestamp }`.
- Also offer the option of using BizPilot as the POS and starting fresh.
- His first proposal was the reverse: BizPilot exposes an endpoint and the client sends data to it.

---

## 2. Conclusions reached in the session

### 2.1 Ingredient deduction is already built
Migration 015 (Phase 0.5 step 3b): selling a dish deducts its ingredients with unit conversion; deleting the sale restores them. No new work.

### 2.2 Analytics should be the product (agreed direction)
Today BizPilot reports what happened. The new goal is to tell the owner what will happen and what to do about it. The forecasting engine is the same for every industry; only the questions differ.

Rule: every forecast shows "not enough data yet" instead of a number when history is thin.

| Industry | Analytics |
|---|---|
| All | Projected sales (moving averages, day-of-week patterns), fast and slow movers, projected cash flow, who is likely to pay late |
| Retail | Days of stock left and run-out dates, reorder suggestions, slow and dead stock |
| Restaurants | Ingredient run-out dates from sales rate and recipes, menu engineering (popularity against profit), food cost trend, busiest days and hours |
| Service providers | Staff utilisation, busiest time slots, cancellations, repeat-client rate |
| Agencies | Budget used against progress, profit trend per client and project |

Any analytics that shows cost, profit or stock value must read costs through the permission-checked functions (migration 027: `cost_data`, `visible_item_costs`, `can_view_costs`).

### 2.3 Problems with "BizPilot calls the client's endpoint"
- **Most clients have no backend.** A small restaurant uses a vendor's POS and has no developer. Even when a backend exists, it belongs to the POS vendor, not the restaurant.
- **Not all POS have a backend:**
  - Cloud POS: data on the vendor's servers; connectable only if the vendor offers an API.
  - Offline POS software: data in a local database on the shop computer; needs a file export or a sync program.
  - Cash registers and basic POS machines: usually no connection at all, at best a USB export or printed report.
  - Many businesses have no POS at all (notebook, spreadsheet).
- **"Our FE to their BE" is not allowed.** The browser cannot hold the client's key, and Next.js holds no secrets (`Architecture.md` §1). Any call to an outside system must come from an Edge Function.
- **`{from, to}` is not enough.** A sales payload also needs paging, a unique sale ID from the source system (so re-pulling never duplicates), an agreed format (items, quantity, price, discounts, payment) and a way to report voids and refunds.
- **Security:** pulling means storing client credentials and fetching addresses a client typed in. Both need a `Security.md` review.

### 2.4 Direction of the connection: "they send to us" is preferred
The owner worried this direction is time-consuming, needs constant syncing and is error-prone because the payload must be exact. The session concluded:
- A strict format is needed in both directions. When they send to us, we define it once; when we pull, we adapt to each client.
- A strict format is protection: bad rows are rejected with a clear message instead of quietly corrupting profit and forecasts.
- Both directions need syncing. Each sale carries its source ID, so resending does no harm.
- Monthly syncing is too slow for analytics such as stock-out warnings; daily is the minimum useful rate.
- Sending to us means BizPilot stores no client passwords and never calls client-supplied addresses.
- The real obstacle in both directions is the same: someone on the client side must write code. File import avoids that.

### 2.5 Real-time sync
Only possible when the client side sends each sale as it happens: a cloud POS with webhooks, a custom POS, or our own sync program. Our side would need the receiving Edge Function, one API key per business, rate limiting (not built yet), product matching done in advance, and duplicate-safe retries.

Most analytics work fine on day-old data. Real time matters only for live stock and the "Today" figures; a sync every 10 to 15 minutes covers most of that at lower risk. Clients who want live numbers can record sales in BizPilot directly.

### 2.6 Imported sales must not go through `create_sale`
They carry the other system's prices, while `create_sale` decides prices in the database. Imported sales need their own function and a "from import" mark.

### 2.7 Product matching is required
Each imported item name must be linked once to a BizPilot product or dish, or ingredient deduction and profit are wrong. Lines without a cost overstate profit; the import must warn about them.

### 2.8 Clients switching to BizPilot keep their history
They do not have to scrap old data: a one-time CSV import gives the analytics history from day one.

---

## 3. Ways to get data in (in build order)

| Way | Pros | Cons | When |
|---|---|---|---|
| Record sales in BizPilot | Built, instant, clean, matched to products | Client must switch | Now |
| File import (CSV/Excel) | Works with any POS, spreadsheet or notebook; history from day one | Manual, never real time | Next |
| Client sends to our endpoint | Real time, one format we control, no client passwords stored | Client side needs a developer or vendor; needs rate limiting first | Later |
| Connector to a POS vendor's API | Automatic, no client work | One connector per POS product | When a real client has that POS |
| Sync program on the shop computer | Reaches offline POS software | A second product to build and support | Only if a client needs it |
| Direct connection to the client's database | — | Database rarely online; we would store their password | Not planned |

All of them feed **one shared "import sales" function in the database**: validates each row, uses the source sale ID to skip duplicates, reports bad rows.

---

## 4. Other requested changes discussed

| Change | View | Needs from the owner |
|---|---|---|
| Fix Download PDF | Do first: a bug in a feature marked done. Possibly the new security headers (CSP) or on-demand loading from the `optimization` branch, since it was only tested in demo mode. | Which report, which branch, phone or desktop, what happens |
| Project document upload | Small. Reuse the receipt upload design (private bucket, signed URLs, limits); access follows the "projects and billing" permission. Needs a migration. | Allowed file types (suggested PDF, Word, images) and limit per project |
| Recurring billing (weekly, monthly, quarterly, for a period) | Biggest item. Needs a database timer. Suggested: "due to bill" with one-tap confirmation instead of automatic sales. The timer could later create recurring expenses too. | Automatic or confirm-to-bill |
| Toggle categories on the Overview | Build as show/hide switches for every Overview section. | Which list "categories" means; per business or per person |
| Initial dashboard must be empty | Signed-in users already see no sample data. A completely blank screen is not advised; short prompts ("Add your first product") work better. | Which meaning of "empty" |
| Calendar UI change | No view yet. | What should change; a sketch or screenshot |

Suggested order for these: PDF fix, project documents, Overview switches with the empty state, calendar, recurring billing.

Note: `PROJECT_ROADMAP.md` (rewritten 13 Nov) sets the launch focus on retail and restaurants/cafes. Under that focus, project documents, calendar, recurring billing and services/agency analytics move to "After launch".

---

## 5. Recommended overall order

1. **Close what is open:** owner's live click-through tests, Download PDF fix, pagination and filtering in the database (the import needs it).
2. **Analytics on existing data:** projected sales first, then days of stock left.
3. **File import** with the shared import function, its own sale-creation function and the product matching screen.
4. **Smaller changes:** Overview switches, first-time Overview prompts (and the services/agency items after launch).
5. **Rate limiting, then the "send to us" endpoint.**
6. **Vendor connectors and real-time sync**, only when a real client asks.

### Decision on Redis / rate limiting (13 Nov 2026)
Rate limiting (Upstash Redis) is **not** a prerequisite for steps 1–4. Analytics, pagination and file import all run as signed-in database functions under row-level security; any speed-up for analytics belongs in Postgres (summary tables or materialized views), not a Redis cache. Rate limiting is required:
- before the "send to us" endpoint opens (step 5), and
- before the Vercel private preview or real outside users: add a per-IP limit on `open-shared-evaluation` (the per-link PIN lock does not stop guessing across many links).

At that point, decide between a small Postgres rate-limit table (no new vendor; fine at low volume) and Upstash Redis (better once the endpoint carries real traffic).

## 6. Risks
- Thin data makes forecasts guesses; show "not enough data yet".
- Imported data without costs or product matches overstates profit.
- Scope: a lot of new work on top of untested live work; finish step 1 first.

## 7. Open questions for the owner
1. Which POS products, if any, the target restaurants use.
2. Download PDF details.
3. The "needs from the owner" items in section 4.
