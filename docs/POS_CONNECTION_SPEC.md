# POS connection: build brief for a future session

_Written 16 Nov 2026 from the session notes (`docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md`) and the second professor's voice message. **Status: planned, nothing built.** This file is a handoff: it should let a developer or AI model that has not seen the planning sessions build the feature correctly._

**Where this sits in the roadmap:** Stage 5 ("send to us" endpoint) and Stage 6 (live connections) of `PROJECT_ROADMAP.md`. It comes after file import (Stage 3), because it reuses the import function built there. On 16 Nov 2026 the roadmap with these Stage numbers (rewritten 13 Nov) was only on the `kirky-dog` branch; the roadmap on `working` still used Phase numbers.

---

## 0. Read this before doing anything

1. **Do not start coding.** The owner's rule: plan first, code only after the owner says "Go". Start by giving the owner the plan in section 12 and the questions in section 13.
2. **Read first, in this order:** `Agents.md`, `Security.md`, `Performance.md`, `Architecture.md`, `PROJECT_ROADMAP.md`, `docs/PROGRESS_REPORT.md`, `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md`, `docs/HISTORICAL_DATA_MIGRATION.md`, then this file.
3. **Check that this brief is still true.** It was written before file import existed. Names marked _(proposed)_ below are suggestions; if Stage 3 was built with different names, use the real ones. Run section 3's checklist before planning.
4. **One branch per piece of work**, made from `working`. Nothing merges into `main`.
5. **Explain things to the owner in plain English** (`Agents.md` §1).
6. **Security outranks everything else.** This feature is the first time BizPilot calls an address typed in by a client and stores a client's key. Both are new risks and are covered in section 7. If a rule there cannot be met, stop and tell the owner.

---

## 1. What was asked for

**First professor:** let a business that already has a POS (point-of-sale system) connect it to BizPilot with an API key, so it does not have to switch.

**Second professor (meeting plus voice message):**
- The client's POS exposes an endpoint. BizPilot calls it with a date range and gets that period's sales back.
- The call is a **POST** request. The date range goes in the request **body** as `from` and `to` timestamps.
- The browser must not call the client's system. The front end calls a **Supabase Edge Function**; the Edge Function holds the client's API key and makes the call. The metrics screen talks only to the Edge Function.
- In this version the data is **not saved in BizPilot's database**. It is fetched, processed and shown.
- It is **on demand**, not automated: the owner picks dates with the screen's filters and the fetch happens then.
- He said on demand is much easier for the BizPilot side than automated syncing.
- The alternative he described: BizPilot exposes an endpoint and the client's system sends sales to it. The difference is that the data is then saved in BizPilot's database.
- At the end he appears to mention migrating a client's existing data into BizPilot's database (probably for clients who switch to BizPilot as their POS). This part of the recording is unclear. It is covered by file import (Stage 3), not by this brief.

> The voice message is in Bisaya mixed with English and was machine-transcribed with many errors. The points above are a reading of it. **Confirm them with the owner before relying on them.** The owner has confirmed one point: "not saved in the database" means saving is optional (see section 2).

---

## 2. The design problem, and the recommended answer

There are three ways to connect. They are not equal.

| Mode | How it works | Good | Bad |
|---|---|---|---|
| **A. Fetch and show** (professor's first version) | Owner picks dates; Edge Function calls the client's endpoint; result is shown, not stored | Simplest. No duplicate copy of the data | No forecasts, no stock run-out dates, no ingredient deduction, no combined profit: all of BizPilot's analytics read the database. Every screen load depends on the client's server being up and fast |
| **B. Fetch and save** | Same call, but the sales are saved through the shared import function | All analytics work. Works with day-old data | BizPilot stores a client key and calls a client-supplied address (section 7). Client needs a developer or POS vendor to build the endpoint |
| **C. They send to us** (professor's alternative; preferred in the session notes) | Client's system POSTs sales to a BizPilot Edge Function | BizPilot stores no client key and calls no outside address. One format we control. Can be near real time | Client needs a developer or POS vendor |

**The direction agreed with the owner (session notes §2.2) is that analytics is the product.** Mode A on its own cannot feed analytics, so it cannot be the whole feature.

**Owner's decision (16 Nov 2026): saving is optional.** The professor's "not saved" meant the owner can look at POS sales without saving them, not that saving is forbidden. So the design below is the one to build: fetch and show first, with Save as the owner's choice. Because many fetches will end at the preview, the preview must be useful on its own: it shows the display summary listed under "fetch and show only" below (totals, sales per day, top items, payment methods) as well as the unmatched items and bad rows.

**Design to build: one flow that covers A and B.**

1. Owner opens the connection, picks a date range and presses **Fetch**.
2. The Edge Function calls the client's endpoint and returns a **preview**: number of sales, total, date span, items not yet matched to BizPilot products, rows with problems. Nothing is saved. _This is the professor's Mode A._
3. Owner presses **Save to BizPilot**. The same sales go through the shared import function. _This is Mode B._ Saving the same range twice is harmless, because each sale carries its ID from the POS.
4. Later, and only if the owner wants it: a scheduled daily fetch that does steps 1 to 3 without the preview.

Fetch and Save are two separate calls to the client's endpoint, so the saved counts can differ slightly from the preview if sales changed in between. The save summary is the one that counts; say so on screen.

**The "fetch and show only, never save" version (not chosen; kept as the first slice to build if Stage 3 is not ready, and as the definition of the preview's display summary):**
- Build only section 4 (contract), the `pos_connections` table with Vault storage (5.2), `pos-fetch` (6.1) without step 10, section 7, and a display screen. In the build order (section 12) that is rows 1, 3, 4 and 5; rows 2, 6 and 7 drop out.
- File import (Stage 3) is **not** needed. Rate limiting, Vault, the outbound safety checks and host approval still are.
- Instead of the preview in step 9, the Edge Function works out and returns a summary for display: total sales and number of sales, sales per day, top items by quantity and by amount, sales by payment method, and the list of bad rows. It still does not return the raw payload.
- The screen is a "POS sales" report: From and To filters, a Fetch button, the summary, a clear "live from your POS, not saved in BizPilot" label, and the time it was fetched.
- Tell the owner plainly what this version cannot do: no forecasts, no stock run-out dates, no ingredient deduction, no profit (the POS sends no costs), nothing in the Overview or the other reports, and nothing at all while the client's server is down. Each view calls the client's server again.
- Keep the code shaped so that adding Save later is only step 10 plus the Stage 3 pieces.

Mode C is a second, separate Edge Function that feeds the same import function. Build it when a client can send but cannot expose an endpoint.

**All three modes must end in the same database function.** Never write a second copy of the sale-import rules.

---

## 3. What must exist before this starts

Check each one. If any is missing, this feature is blocked; tell the owner. Exception: rows 2 and 3 are not needed for the "fetch and show only" version in section 2.

| # | Needed | Why | How to check |
|---|---|---|---|
| 1 | All team branches merged into `working`, one migration sequence | On 16 Nov 2026 `working` stopped at migration 023 while `kirky-dog` had 024 to 030 and `abib` had a different 024 | `git ls-tree --name-only working supabase/migrations/` and compare with the list in `docs/PROGRESS_REPORT.md` |
| 2 | File import (Stage 3) built and tested live | Provides the shared import function, the "from import" mark, import history and product matching | Look for the import function and tables described in section 5 |
| 3 | Cost permissions (migration 027 on `kirky-dog`: `can_view_costs`, `cost_data`, `visible_item_costs`) | Previews and summaries that show cost or profit must use them | `git grep -n "can_view_costs" -- supabase/migrations` |
| 4 | Rate limiting for Edge Functions | Required before any endpoint is open to the internet (`Security.md` §12; decision of 13 Nov in the session notes) | Look for `supabase/functions/_shared/ratelimit.ts` or a rate-limit table |
| 5 | A real client, or the owner's decision to build a demo | Roadmap Stage 6 says "only when a real client asks" | Ask the owner |
| 6 | Repo security resolved | Malware was force-pushed to this repo on 13 Nov 2026. Before merging any remote branch, check the GitHub activity log for new force pushes and scan for an `init` file, very long lines in config files, and `.vscode/tasks.json` | The owner confirmed on 16 Nov 2026 that the repo is secured. Keep doing the scan before each merge |

Also find the **next free migration number** yourself. Do not trust a number written in any document, including this one.

---

## 4. The contract: what the client's endpoint must do

This is the document the owner gives to a client's developer or POS vendor. Write it up as `docs/POS_ENDPOINT_CONTRACT.md` as part of the work. The session notes §2.3 explain why `{from, to}` alone is not enough.

**Request (BizPilot → client)**

```
POST https://<client-host>/<path>
Authorization: Bearer <API key issued by the client>
Content-Type: application/json

{
  "version": 1,
  "from": "2026-11-01T00:00:00+08:00",
  "to":   "2026-11-02T00:00:00+08:00",
  "cursor": null,
  "limit": 500
}
```

- `from` is inclusive, `to` is exclusive. Both are ISO 8601 timestamps with a time zone offset.
- The range filters on **when the sale was last changed**, not only when it was made, so voids and refunds of older sales are picked up.
- `cursor` is `null` on the first call, then the `next_cursor` from the previous response.
- `limit` is at most 500.

**Response (client → BizPilot)**

```
{
  "version": 1,
  "sales": [
    {
      "source_sale_id": "INV-000123",
      "sold_at": "2026-11-01T12:34:56+08:00",
      "status": "completed",
      "items": [
        { "source_item_id": "SKU-1", "name": "Cheeseburger", "quantity": 2,
          "unit_price": 120.00, "line_discount": 0.00 }
      ],
      "sale_discount": 0.00,
      "total": 240.00,
      "payments": [ { "method": "cash", "amount": 240.00, "paid_at": "2026-11-01T12:34:56+08:00" } ],
      "customer_name": null
    }
  ],
  "next_cursor": null
}
```

Rules to state in the contract:
- `source_sale_id` is required, unique per sale in the POS, and never reused. It is what stops duplicates.
- `status` is `completed`, `voided` or `refunded`. A voided sale is sent again with the same `source_sale_id` and the new status.
- Money is in pesos with two decimals. `total` must equal the sum of lines minus discounts; BizPilot recomputes it and rejects the row if it differs.
- `quantity` may have decimals (0.5 kg). Negative numbers are not allowed.
- `next_cursor` is `null` on the last page.
- Errors: `401` wrong key, `400` bad request, `429` slow down (with `Retry-After`), `5xx` try later.
- HTTPS only, on port 443, on a public host name. No redirects.

Decide with the owner whether tax, service charge and tips are separate fields. They are left out above because BizPilot has no fields for them today.

---

## 5. Database work

All money and stock rules live in database functions (`Agents.md` §2 rule 4, `Architecture.md` §1). Follow `Agents.md` §3 for every migration: safe to re-run, row-level security and policies in the same migration, `SECURITY DEFINER` functions with `SET search_path`, membership and role check first, `REVOKE` from `public` and `anon`.

### 5.1 Expected from Stage 3 (verify, do not rebuild)

- An **import history table** (proposed name `import_batches` in `docs/HISTORICAL_DATA_MIGRATION.md` §5.2). It needs a way to record where a batch came from: file, POS fetch, or POS push. Add a value if it only knows about files.
- On `sales`: a **"from import" mark**, the **batch ID**, and the **source sale ID**, with a unique index on (business, connection or source, source sale ID).
- A **product matching table**: one row per (business, source, outside item name or ID) pointing to a BizPilot product or dish.
- The **shared import function** _(proposed name `import_sales`)_: takes a batch of rows, validates each, skips or updates duplicates by source sale ID, keeps the outside system's prices, returns counts and the list of bad rows with reasons. It does **not** call `create_sale`, because `create_sale` decides prices from the product list (session notes §2.6).

If Stage 3 was built for files only, these are the gaps to look for:
- **Voids and refunds.** A file import of history may not handle a sale that arrives again as `voided`. The function must reverse the sale's effect (payments, stock) without deleting the record.
- **Time of sale.** As of 16 Nov 2026 `sales.sale_date` is a plain date. A POS sends a full timestamp; a time-of-sale column is needed for "busiest hours". Check whether it was added.
- **Stock.** A history import must not drain today's stock, but a live POS connection should deduct stock and recipe ingredients. The function needs a switch for this.

### 5.2 New for this feature

**Table `pos_connections`** _(proposed)_: one row per connected POS.

| Column | Notes |
|---|---|
| `id`, `business_id` | `business_id` cannot change after insert |
| `name` | Label the owner types, e.g. "Main branch POS" |
| `mode` | `pull` (we call them) or `push` (they call us) |
| `endpoint_url` | Pull only. Validated; see section 7 |
| `host_approved` | Pull only. False until a BizPilot administrator approves the host; see section 7 |
| `secret_ref` | Pointer to the stored secret. **Never the secret itself** |
| `key_hash`, `key_last4` | Push only. Hash of the key BizPilot issued, plus the last 4 characters for display |
| `deduct_stock`, `deduct_from` | Whether saved sales reduce stock, and from which date |
| `status` | `active`, `paused`, `error` |
| `last_fetch_at`, `last_success_at`, `last_error` | For the status line on screen. `last_error` is a plain message with no secrets |
| `created_by`, `created_at` | |

Row-level security: members of the business can read the non-secret columns; only owner and admin can create, change or delete. No policy lets any browser read a key.

**Where the client's API key is stored (pull mode).** Edge Function secrets (`supabase secrets set`) are one set per project, so they cannot hold a different key per business. Use **Supabase Vault** (encrypted secrets inside Postgres): store the key with a database function, keep only the reference in `pos_connections.secret_ref`, and read it back only from a function that the Edge Function calls with the service role. _Verify how Vault works in the current Supabase docs before designing this; do not rely on this paragraph for function names._ If Vault is not available on the project's plan, stop and ask the owner; do not store the key in a normal column.

**Functions** _(proposed names)_:
- `save_pos_connection(...)`: owner or admin only. Validates the address format, stores the key in Vault, writes the row. The key is write-only: it can be replaced but never read back to the screen.
- `delete_pos_connection(...)`: removes the row and the stored secret. Saved sales stay.
- `pos_connection_secret(p_connection_id)`: returns address and key. Granted to the service role only, never to `authenticated`.
- `record_pos_fetch(...)`: updates the status columns and writes the audit log entry.

Add audit log entries (`Security.md` §8, migration 019's pattern) for: connection created, changed, key replaced, deleted, each fetch, each save, each failed sign-in on the push endpoint.

---

## 6. Edge Functions

Use the helpers in `supabase/functions/_shared/` and the template in its `README.md`: `serve()` from `http.ts`, `requireUser()` and `requireMember()` from `auth.ts`, `parseBody()` with a strict zod schema from `validate.ts`, `logEvent()` from `log.ts`. Every function must pass the "Edge Function checklist" at the end of `Security.md`.

### 6.1 `pos-fetch` _(proposed)_: BizPilot calls the client

Called by the signed-in owner from the screen.

Request body: `{ business_id, connection_id, from, to, save }` where `save` is `false` for a preview and `true` to store.

Steps, in this order:
1. `requireUser(req)`; parse and validate the body; `requireMember(db, user.id, business_id, ["owner","admin","manager"])`.
2. Rate limit per user and per connection (suggest 6 fetches per minute per connection).
3. Limit the date range (suggest 31 days per request; longer history goes through file import).
4. Load the connection with the caller's own database client, so row-level security proves it belongs to that business. Refuse if it is paused or the host is not approved.
5. Only now use the service client to read the address and key.
6. Run the outbound safety checks in section 7.
7. Call the client's endpoint page by page, following `next_cursor`. Stop at a page limit (suggest 40 pages, 20,000 sales) and tell the owner to narrow the dates.
8. Validate every sale against the contract with zod. Bad rows are collected with a reason, not thrown away silently.
9. If `save` is false: return the preview (counts, total, unmatched items, bad rows). Do not return the raw payload.
10. If `save` is true: pass the rows to the shared import function in chunks of about 500, as the calling user where possible so the database re-checks their role. Return the import summary.
11. Call `record_pos_fetch`. Log with `logEvent`; never log the key, the `Authorization` header or the response body.

Errors shown to the owner are plain sentences: "The POS did not answer", "The POS rejected the key", "The POS sent data in the wrong format (row 14: total does not match)". Never show the raw response.

### 6.2 `receive-sales` _(proposed)_: the client calls BizPilot

There is no signed-in user, so `verify_jwt` is off and the function checks the API key itself (the same pattern as `open-shared-evaluation`).

1. Rate limit by IP and by key **before** any database work. Fail closed if the limiter is down.
2. Read the key from the `Authorization` header. Look up the connection by key hash; compare with `sameSecret()`. Unknown key: return `401` with no detail, and log it.
3. Body limit: `parseBody` caps bodies at 64 KB by default. Raise the cap for this function to fit about 500 sales, or cap the number of sales per request and document it in the contract.
4. Validate with the same zod schema as `pos-fetch` (put it in `_shared/` so there is one copy).
5. Pass to the shared import function with the service client, with the `business_id` taken **from the connection row**, never from the request body.
6. Return `{ accepted, duplicates, rejected: [{ source_sale_id, reason }] }` so the sender can fix and resend.

Key handling: BizPilot generates the key, shows it to the owner **once**, stores only the hash and last 4 characters. The owner can revoke and issue a new one.

---

## 7. Security rules for this feature

These are in addition to `Security.md`. Write a short security report (`Security.md` §27 format) before asking the owner to test.

**Calling an address a client typed in.** A wrong or malicious address could make BizPilot's server call something internal. All of these are required:
- `https://` only, port 443 only, a host name and not a bare IP address.
- Reject hosts that resolve to private, loopback, link-local or cloud-metadata addresses (10.x, 172.16–31.x, 192.168.x, 127.x, 169.254.x, `localhost`, IPv6 equivalents). Check at save time and again on every fetch.
- Do not follow redirects (`redirect: "manual"`, treat any 3xx as an error).
- Timeout of about 10 seconds per page; cap the response size (suggest 2 MB per page).
- **Host approval.** A new host stays inactive until a BizPilot administrator approves it. With few clients this is cheap and it is the strongest protection, because checking the address in code cannot fully stop a host name that changes where it points between the check and the call. Whether the Edge Function runtime can resolve host names itself must be verified at build time; if it cannot, host approval is the main defence and the owner must be told.

**The client's key.**
- Stored only in Vault. Never in a normal column, never in Next.js, never in a `NEXT_PUBLIC_` variable, never in logs or error messages.
- Write-only on screen: show "Key saved, ending in ••••1234" at most.
- Only owner and admin can add or replace it.
- Deleting the connection deletes the key.

**Trust.** Everything the client's system sends is untrusted data. Validate types, lengths and ranges; treat item and customer names as plain text (the app already avoids `dangerouslySetInnerHTML`). The `business_id` always comes from BizPilot's own records.

**Rate limits.** Both functions are rate limited. See the 13 Nov decision in the session notes: choose between a small Postgres table and Upstash Redis when this is built.

**Data privacy.** Customer names from a POS are personal data. Import only what BizPilot uses. Ask the owner whether customer names should be imported at all.

---

## 8. Screens

Follow `Design_System.md`. Add menu entries and Overview widgets through `lib/modules.ts`, never hard-coded. Every screen needs loading, empty and error states and must work at 360 px wide.

1. **Settings → Connections** (owner and admin): list of connections with a status line ("Last fetched today 2:10 pm, 132 sales"), Add, Pause, Replace key, Delete.
2. **Add connection:** choose "BizPilot fetches from my POS" or "My POS sends to BizPilot". For fetch: name, address, key. For send: name, then the generated key shown once with a Copy button and a link to the contract document. Stock option: "Reduce stock for these sales: yes or no, starting from date".
3. **Fetch sales:** date range (labelled From and To), Fetch, then the preview with counts, total, unmatched items and bad rows, then Save to BizPilot.
4. **Product matching:** reuse the Stage 3 screen. Unmatched items block nothing, but the summary must warn that unmatched or cost-less lines overstate profit (session notes §2.7).
5. **Connection history:** each fetch or push with time, range, counts and result. Reuse the import history screen from Stage 3 if it exists.

Sales that came from a POS show a small "From POS" label in the Sales list. They cannot be edited in BizPilot, and deleting one would only make it return on the next fetch; decide with the owner whether delete is hidden for them.

---

## 9. Edge cases to decide and test

- **Time zones.** The business works in Asia/Manila. A sale at 12:30 am local time must land on the right local date.
- **A sale changed after it was saved** (void, refund, price correction): update the saved sale and reverse its stock and payment effect; never create a second sale.
- **The same sale arriving through two connections or through a file and a connection:** the source sale ID is unique per source, so define what "source" is (the connection).
- **Unknown items:** saved as unmatched lines with no cost; flagged; fixed later by matching, which must then apply to already saved lines.
- **Stock already counted.** If the owner recorded stock by hand for days that are then fetched, stock is deducted twice. The "starting from date" option exists to prevent this; explain it on screen.
- **The POS is down or slow:** the fetch fails cleanly, saves nothing partial for that page, and can be retried.
- **Very large ranges:** page limit reached; the owner is told to narrow the dates.
- **A staff member without the cost permission** must not see cost or profit in the preview or summary.
- **Totals that do not add up:** the row is rejected with the reason; other rows still save.

---

## 10. Testing

Say exactly where each thing was tested (`Agents.md` §1). Minimum:

1. **Scratch Postgres:** apply each migration twice; run row-level security checks as owner, admin, manager, staff, outsider and signed-out; confirm no role can read a key; import the same batch twice and confirm no duplicates; void a saved sale and confirm stock and totals reverse; compare report totals with independent SQL to the centavo.
2. **Edge Function tests (Deno, alongside the existing `*.test.ts` files):** a fake POS server that returns good pages, bad JSON, wrong totals, a 401, a 429, a redirect, a slow answer and an oversized answer. For `receive-sales`: wrong key, revoked key, oversized body, duplicate batch, a body that names another business.
3. **Address checks:** a table of addresses that must be refused (`http://`, IP addresses, `localhost`, private ranges, odd ports, addresses with a user name in them).
4. **Screens** in demo mode, phone and desktop, including empty and error states.
5. **Owner's live test:** add steps to `docs/TEST_CHECKLIST.md`. Provide a small sample endpoint the owner can use, or a test mode, because the owner has no POS of their own to connect.

Never run migrations or tests against the live project unless the owner asks for that specific action.

---

## 11. Things not to do

- Do not call the client's system from the browser or from Next.js.
- Do not put imported sales through `create_sale`.
- Do not write a second set of import rules for this feature; extend the shared function.
- Do not store a client key anywhere but Vault, and do not return it to any screen.
- Do not connect directly to a client's database (ruled out in the session notes §3).
- Do not build a connector for a named POS product, a sync program for shop computers, or real-time sync as part of this work. Those are separate roadmap items, each needing a real client.
- Do not add a package without the owner's approval (`Agents.md` §5).
- Do not open either function to the internet before rate limiting works.

---

## 12. Suggested build order

Each row is its own branch from `working`, its own plan shown to the owner, and its own "Go".

| # | Branch (suggested) | Contents | Depends on |
|---|---|---|---|
| 1 | `docs/pos-endpoint-contract` | The contract document (section 4), agreed with the owner and, if there is one, the client's developer | Owner's answers in section 13 |
| 2 | `feat/import-voids-and-time` | Any gaps from section 5.1: void and refund handling, time of sale, stock switch | Stage 3 |
| 3 | `feat/pos-connections-db` | `pos_connections`, Vault storage, the functions in 5.2, audit entries, scratch tests | 2 |
| 4 | `feat/pos-fetch` | The `pos-fetch` Edge Function with preview and save, outbound safety checks, Deno tests with a fake POS | 3, rate limiting |
| 5 | `feat/pos-connections-ui` | Settings → Connections, Fetch sales screen, history, "From POS" label | 4 |
| 6 | `feat/receive-sales` | The push endpoint, key issue and revoke, its tests | 3, rate limiting |
| 7 | `feat/pos-scheduled-fetch` | Daily automatic fetch through Supabase Cron (`Architecture.md` §5.6). Only if the owner asks | 5 |

After each: update `PROJECT_ROADMAP.md`, `docs/PROGRESS_REPORT.md`, `docs/TEST_CHECKLIST.md`, and `Security.md` where its status marks change. Run `graphify update .` after code changes (`CLAUDE.md`).

---

## 13. Questions for the owner before planning

1. Is there a real client with a POS now, and does the client have a developer or vendor who can build an endpoint? (16 Nov 2026: the target POS products are unknown, and the owner wants BizPilot to work with **any** POS. That is why section 4 is one documented format and no vendor-specific code is built until a real client needs it.)
2. ~~Did the second professor mean that fetched sales are never saved in BizPilot, or only that saving is optional?~~ **Answered 16 Nov 2026: saving is optional.** Build fetch and show first, then Save as the owner's choice (section 2).
3. Build fetch (we call them), send (they call us), or both? The session notes prefer "they send to us".
4. Should fetched sales reduce stock and recipe ingredients?
5. Who may add a connection: owner and admin only (recommended), or managers too?
6. Should customer names from the POS be imported?
7. Are tax, service charge and tips needed as separate fields?
8. Is an automatic daily fetch wanted, or is on demand enough for now?
9. Rate limiting: a small Postgres table or Upstash Redis?
10. Who approves a new client host, and where (a BizPilot admin screen, or directly in the database at first)?
