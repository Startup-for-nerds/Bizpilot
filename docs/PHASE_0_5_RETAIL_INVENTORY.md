# Phase 0.5 step 1 — Retail inventory and optional modules

## How it works
- **Modules**: `businesses.modules` (JSON, e.g. `{"inventory": true}`) is switched in Settings by the owner or an admin. New Retail and Wholesale businesses start with Inventory on. The menu and Overview read it through `lib/modules.ts`, so each business type can get its own layout as more modules are added.
- **Tracking**: a product has `track_stock`, `stock_qty` and `reorder_level`. Services and custom lines are never tracked.
- **Stock can only change through the database functions** (`record_stock_movement`, `create_sale`, and a trigger when a sale is deleted). A direct update of `stock_qty` is rejected. Every change writes a line in `stock_movements` (the history), which has no insert/update/delete policy of its own.
- **Selling**: `create_sale` takes the sold quantity out of stock. Selling more than is on hand is allowed (the shelf count may simply not be recorded yet) and shows as negative stock with a warning.
- **Cost**: Stock in with a unit cost updates the product cost as a moving average: (old stock × old cost + new qty × new cost) ÷ total. If there was no stock, the new cost is used. Valuation = on hand × cost; negative stock counts as zero value.
- **Roles**: any member can record Stock in; only owners, admins and managers can record damaged/lost stock or stock-count adjustments.
- **Deleting a sale** puts its stock back and records "Sale deleted (returned)".

## Known limits
- Existing sales made before you turned tracking on do not change stock.
- Editing a sale is not possible (delete and re-enter), so stock follows delete + re-enter.
- Stock history shows the latest 300 movements per view.
- Purchase records with supplier payments (for wholesalers) come in step 2.
- Demo (preview) mode approximates deletions: stock is not restored there.

## Step 2 — Supplier purchases (migration 013)
- A purchase has one or more lines (tracked product, quantity, cost per unit). `create_purchase` does everything in one transaction: purchase, lines, stock in (average cost), stock-history lines linked to the purchase, and the first payment.
- Payments: `add_purchase_payment` (cannot exceed the balance). Status unpaid / partial / paid is maintained by the database.
- Accounting: a purchase is **not an expense**. Profit uses cost of goods sold when you sell. Supplier payments are **money out** in Cash flow on the payment date.
- Only owners, admins and managers can record or pay purchases; everyone in the business can view them.
- Deleting a purchase removes the stock it added (it can go negative if the goods were already sold) and its payments; the average cost is not rewound.
- Not included yet: purchase returns, receiving a purchase in parts, a "who you owe" aging report, purchase receipts/attachments.
