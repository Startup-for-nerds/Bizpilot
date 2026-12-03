# Optimization.md

**Read this when:** planning or building anything that reads or writes data, loads a page, or shows images or lists; and whenever asked to optimize, check or audit the system.

**How to use it**

- While building: follow the rules below from the first version. It is cheaper than fixing them later.
- When asked to optimize or audit: measure first, fix the biggest problem, then measure again. Report the before and after numbers.
- Use the skills in the last section for the audit. Do not rely on reading the code alone.
- Speed never overrides `Security.md`. Never cache, pre-render or expose private data to make something faster.

Rules 1–5 are the user's own. Rules 6 onward were added.

---

## The user's rules

**1. No N+1 queries.** An N+1 query is when the code fetches a list with one query, then runs one more query for each item in it: 50 items become 51 queries. Fetch related data in a single query (a join, a nested select, or one `where id in (…)` query). Find and fix every existing one, and never add a new one unless there is a real reason, which is stated in a comment.
Check: load the page and count the database queries. A query inside a loop, a `.map()` or a list item component is the usual culprit.

**2. Index the columns you search.** Add an index to every column used to filter, join or sort: foreign keys, `where` columns, `order by` columns. Use one combined index when columns are always filtered together. Each index slows writes slightly, so do not index columns that are never searched.
Check: run `EXPLAIN ANALYZE` on slow queries and look for a full table scan (Supabase: run the performance advisor).

**3. Cache data that rarely changes.** Settings, category lists, public content and reference data are cached, with a clear rule for when the cache is cleared (after a set time, or when the data is edited). Never share a cache of private data between users.
Check: a repeat visit does not re-fetch data that has not changed.

**4. Lazy-load every image below the fold.** "Below the fold" means not visible until the person scrolls. Those images get `loading="lazy"`. The main image at the top of the page is the opposite: load it first (`fetchpriority="high"`) and never lazy-load it. Every image has a set width and height so the page does not jump as it loads.

**5. Optimistic UI.** For actions that almost always succeed (like, tick, rename, reorder, add to a list), show the result immediately and send the request in the background. If it fails, put things back and say so in plain words. Do not use it for payments, deletions that cannot be undone, or anything where showing a false success would cause harm. Pair it with idempotency keys (see `Design_System.md`, item 19) so a retry never does the action twice.

## Added rules

### Measure

**6. Measure before optimizing.** Find the real bottleneck with numbers (Lighthouse, the browser's network and performance tabs, database query timings) before changing code. Do not optimize on a guess, and do not make code harder to read for a gain nobody can measure.

**7. Hold the page-speed targets.** On a mid-range phone: main content visible within 2.5 seconds (LCP), the page responds to a tap within 200 ms (INP), and the layout does not jump while loading (CLS under 0.1).

### Database and server

**8. Fetch only what is needed.** Select named columns, not `select *`. Page through long lists (cursor-based for large tables); never load a whole table.

**9. Run independent requests in parallel.** Requests that do not depend on each other go out together (`Promise.all`), not one after another.

**10. Do the work in the database.** Counting, summing, filtering and sorting happen in the query, not in application code after pulling every row.

**11. Move slow work to the background.** Sending email, generating files, processing images and long AI calls run in a queue or background job. The user gets an immediate answer and a status.

**12. Keep the server close to the database.** Host the server code in the same region as the database, and use connection pooling.

### Loading and assets

**13. Ship less JavaScript.** Split code by page, load heavy components (charts, editors, maps) only when they are needed, and check the size of a package before adding it. Remove unused packages.

**14. Serve right-sized images.** Use modern formats (WebP or AVIF), sized to how large they actually appear on screen (`srcset`, or the framework's image component). Never send a 4000-pixel photo to fill a 400-pixel slot.

**15. Load fonts properly.** Host fonts with the site, load only the weights in use, use `font-display: swap`, and preload the main one.

**16. Pre-render what does not change per user.** Public and marketing pages are built ahead of time or cached at the edge. Details in `Design_System.md`, item 7.

**17. Stale-while-revalidate.** Show the last saved data instantly, then refresh it quietly in the background (TanStack Query, SWR). Details in `Design_System.md`, item 6.

**18. Compress and cache static files.** Brotli or gzip is on, and static files are served from a CDN with long cache lifetimes and hashed filenames.

### Interface

**19. Virtualize long lists.** A list with hundreds of rows renders only the rows on screen.

**20. Debounce typing.** Search-as-you-type waits for a short pause (about 250 ms) before sending a request, and cancels requests that are no longer needed.

**21. Avoid wasted re-renders.** Keep state close to where it is used. Add memoization only where a measurement shows a problem.

**22. Animate only `transform` and `opacity`.** Animating width, height, margin or position makes the page stutter.

**23. Reserve space for what loads late.** Images, ads, embeds and skeleton loaders hold their final size from the start, so nothing shifts under the person's finger.

---

## Skills and tools for an audit

Use the ones that fit the request:

| Need | Use |
| --- | --- |
| Whole-codebase audit: bugs, slow paths, what breaks under load | `/ponytail-audit` |
| Review of one change | `/ponytail-review` or `/code-review` |
| Front-end performance, accessibility, responsiveness | `/impeccable audit`, then `/impeccable optimize` |
| Animation that stutters or drops frames | `animation-performance` skill |
| Slow or unknown cause | `investigate-first` skill, `anthropic-skills:systematic-debugging` skill |
| Finding where the slow code is in a large codebase | `graphify` skill |
| Fixing one slow path without disturbing the rest | `surgical-patch` skill |
| Restructuring for speed without changing behaviour | `safe-refactor` skill |
| Database changes such as new indexes on live data | `migration` skill |
| Animation that should be removed because it slows the feel | `remove-animations` skill |
| Proving the fix worked | `verify-and-stop` skill |
| Limits and abuse that can exhaust the system | `security-audit` skill (resource exhaustion) |
| Database: missing indexes, slow queries | Supabase performance advisor (`get_advisors`), `EXPLAIN ANALYZE` |
| Page speed numbers | Lighthouse in the browser |

## Reporting

After an optimization pass, tell the user: what was slow, what was changed, the number before and after, and anything found but left alone, with the reason. Record it in `Changelog.md` as a "Speed" entry.
