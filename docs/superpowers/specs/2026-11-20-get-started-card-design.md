# First-time Overview: the "Get started" card — design

_20 Nov 2026. Short design (small change). **Approved by the owner 21 Nov 2026.** Nothing is built yet. Roadmap: Stage 4, "First-time Overview"._

## Intent
A new business sees what to do first instead of an empty Overview. **Owner's answer (20 Nov 2026):** yes, prompts such as "Add your first product", no sample data. This replaces the 18 Nov answer 12 ("blank until used, no prompt cards", `docs/ANALYTICS_AND_DATA_IMPORT_NOTES.md` §8).

## Approaches
| | Approach | Verdict |
|---|---|---|
| **A** | **A checklist card at the top of the Overview whose steps tick themselves off from the business's own data** | **Chosen:** no new data to keep, always correct, works on every device |
| B | Steps the person ticks by hand, stored in the database | Rejected: needs a migration and can say "done" when it is not |
| C | Sample data to explore | Rejected by the owner |

## Design
- **Where:** top of the Overview, above everything else, for a business that has not yet recorded both a product and a sale.
- **Steps**, each linking to the right screen and ticking itself when done:
  1. Add your first product or service
  2. Record your first sale
  3. Add an expense
  4. Add stock (only if Inventory is on)
  5. Build a dish (only if Menu is on)
  6. Invite your team (owners and admins only)
  7. Import from a spreadsheet (only once the import exists; links to it)
- **Who sees which steps:** each person sees only the steps their switches allow (including the new screen switches from `2026-11-20-role-screens-design.md`). Someone who can do none of them sees no card.
- **When it goes away:** for good once the business has at least one product and one sale. "Hide for now" hides it on that device only (stored in the browser).
- **Data:** uses counts the Overview already loads or one small read; no new table, no migration.
- **Look:** follows `Design_System.md` (card, check icons, plain wording); works at 360 px.

## Calls made by the assistant
- "Done for good" = at least one product and one sale (the two steps every retail shop and restaurant needs).
- "Hide for now" is per device, not saved for the business, so it needs no database change.

## Rules
- Security.md 16 (all text static or escaped); no new data exposed: each tick uses only what that person may already see.
- Optimization.md 1, 8 (no extra query per step), 23 (the card holds its size while loading, no jump).

## Testing
- Empty business as owner, manager and staff; ticks appear as each step is done; card gone after the first product and sale; "Hide for now" survives a refresh on that device only; 360 px and computer.
