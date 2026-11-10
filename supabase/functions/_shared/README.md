# Shared helpers for BizPilot Edge Functions

Every new Edge Function uses these so the rules in `Security.md` are applied the same way everywhere.

| File | What it does | Security.md |
|---|---|---|
| `http.ts` | `serve()` wrapper: CORS preflight, POST-only by default, rejects foreign browser origins, turns errors into `{ error: { code, message } }` without stack traces | §6, §16, §20 |
| `cors.ts` | Allowlist from the `APP_URL` and `EXTRA_ALLOWED_ORIGINS` secrets. Never `*` | §13 |
| `auth.ts` | `requireUser()` verifies the caller's token and returns a client that acts as them (RLS still applies); `requireMember()` checks business membership and role; `serviceClient()` for webhooks/cron only; `sameSecret()` | §1, §2, §9 |
| `validate.ts` | `parseBody()` with a zod schema: JSON only, max 64 KB, unknown fields rejected when the schema uses `.strict()` | §6 |
| `log.ts` | `logEvent()` one JSON line per event, secrets removed automatically | §8 |

## Template

```ts
import { serve, json } from "../_shared/http.ts";
import { requireUser, requireMember } from "../_shared/auth.ts";
import { parseBody, fields, z } from "../_shared/validate.ts";

const Body = z.object({ business_id: fields.uuid, from: fields.date, to: fields.date }).strict();

Deno.serve(serve({ name: "example" }, async (req) => {
  const { user, db } = await requireUser(req);
  const body = await parseBody(req, Body);
  await requireMember(db, user.id, body.business_id);          // add roles: ["owner","admin"] when needed
  const { data, error } = await db.rpc("dashboard_summary", { /* ... */ });
  if (error) throw error;
  return json(req, { data });
}));
```

Still to add (next step): rate limiting with Upstash Redis (`ratelimit.ts`, Security.md §12).

## Secrets to set per Supabase project
`APP_URL` (the front-end address) and, for local testing, `EXTRA_ALLOWED_ORIGINS=http://localhost:3000`:
```
supabase secrets set APP_URL=https://your-domain EXTRA_ALLOWED_ORIGINS=http://localhost:3000
```
`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

## Tests
```
deno test --node-modules-dir=none --allow-env --allow-net supabase/functions/_shared/
```
