# Setting up scheduled report emails: step by step

**What you are building:** every 5 minutes, Supabase runs a small program that checks whether any report is due, emails it through
Resend, and records the result in BizPilot. It runs on Supabase's servers, so your computer does not need to be on.

**You do not need a domain to test.** Without one, Resend can only deliver to the email address you signed up to Resend with. That is enough
to prove everything works. Sending to other people needs a domain (Part C at the end).

**Time needed:** about 30 minutes. **Cost:** nothing for testing.

Keep a notepad open. You will collect four values and paste them into commands:

| Name | Where it comes from | Example |
|---|---|---|
| `PROJECT_REF` | Part A, step 1 | `abcdwxyzabcd` |
| `RESEND_KEY` | Part A, step 3 | `re_AbC123...` |
| `CRON_SECRET` | Part A, step 4 | long random text |
| your test email | the address you sign up to Resend with | `you@gmail.com` |

Never share these four values, and never put them in `.env.local` or in the code.

---
## Part A. Collect what you need

**Step 1. Find your project reference (`PROJECT_REF`).**
Open your Supabase project. Look at the address bar: `https://supabase.com/dashboard/project/abcdwxyzabcd`. The last part is the reference. (It is also the part of your project URL before `.supabase.co`.) Write it down.

**Step 2. Create a Resend account.**
Go to resend.com and click Sign up. Use the email address where you want the test reports to arrive, and confirm it from the email Resend sends you.

**Step 3. Create the Resend API key (`RESEND_KEY`).**
In Resend, click **API Keys**, then **Create API Key**. Name: `bizpilot`. Permission: **Sending access**. Click Add, then **copy the key now** (starts with `re_`). Resend shows it only once. Write it down.

**Step 4. Make your scheduler password (`CRON_SECRET`).**
Open a terminal in your project folder (see "Opening a terminal" below) and run:
```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
It prints a long line of letters and numbers. Copy it and write it down. It stops strangers from triggering your function.

> **Opening a terminal in the project folder.**
> Windows: open the project folder in File Explorer (the one containing `package.json`), click the address bar, type `cmd`, press Enter.
> Mac: right-click the folder, "New Terminal at Folder". VS Code: open the folder, then Terminal, New Terminal.
> Check: type `dir` (Windows) or `ls` (Mac) and you should see `package.json` and a `supabase` folder.

---
## Part B. Install it on Supabase

**Step 5. Run the database file.**
In Supabase: **SQL Editor**, **New query**. Open `supabase/migrations/011_report_delivery.sql` in a text editor, copy everything, paste it, and click **Run**.
You should see "Success. No rows returned." (If it fails with "relation report_runs does not exist", run `010_report_schedules.sql` first, then this one again.)

**Step 6. Log in to Supabase from the terminal.**
```
npx supabase login
```
If it asks to install a package, type `y`. A browser window opens: click to approve. The terminal says you are logged in.

**Step 7. Link the folder to your project.**
```
npx supabase link --project-ref PROJECT_REF
```
Replace `PROJECT_REF` with your value. If it asks for the **database password**, enter the one you chose when you created the Supabase project. (Forgot it? Supabase: Project Settings, Database, Reset database password.) It ends with "Finished supabase link".

**Step 8. Store the secrets on Supabase.**
```
npx supabase secrets set RESEND_API_KEY=RESEND_KEY CRON_SECRET=CRON_SECRET
```
Replace the two words after `=` with your real values (no quotes, no spaces). You should see "Finished supabase secrets set".

**Step 9. Deploy the email function.**
```
npx supabase functions deploy send-scheduled-reports --no-verify-jwt
```
It uploads the function and ends with "Deployed Functions ... send-scheduled-reports". Check in Supabase: **Edge Functions** should list it.
(If it complains about Docker, add `--use-api` to the end of the command and run it again.)

**Step 10. Test the function by hand before starting the timer.**
Windows (cmd), one line, replacing the two values:
```
curl -X POST https://PROJECT_REF.supabase.co/functions/v1/send-scheduled-reports -H "Authorization: Bearer CRON_SECRET"
```
You should see something like `{"enqueued":0,"claimed":0,"sent":0,"retrying":0,"failed":0,"alerts":0,"errors":[]}`. That means it works and nothing is due yet.
If you see `Unauthorized`, the `CRON_SECRET` in the command differs from the one in step 8: run step 8 again with exactly the same value.

**Step 11. Switch on the 5-minute timer.**
1. Supabase: **Database**, **Extensions**. Search `pg_cron` and switch it on. Search `pg_net` and switch it on.
2. **SQL Editor**, **New query**. Paste this, replacing `PROJECT_REF` and `CRON_SECRET` (keep the quote marks), and click **Run**:
```sql
select cron.schedule(
  'send-scheduled-reports',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://PROJECT_REF.supabase.co/functions/v1/send-scheduled-reports',
       headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer CRON_SECRET'),
       body := '{}'::jsonb) $$);
```
You should see one row with a number (the job id).

---
## Part C-test. Send your first report

**Step 12.** Start BizPilot (`npm run dev`), sign in, open **Reports**, then **Automated reports**, then **New schedule**.
Name: `Test`. How often: Every day. Send to: **the email you used for Resend**. Click Create schedule.

**Step 13.** Click **Send now** on the schedule. A message says it is queued.

**Step 14.** Wait up to 5 minutes, then look at **Report history**: the report should show **Emailed**. Check your inbox (and spam folder, the first time). The email shows yesterday's sales, expenses and profit.

If you do not want to wait, run the command from step 10 again: it should now show `"sent":1`.

---
## If something goes wrong
| What you see | What it means / what to do |
|---|---|
| History shows **Failed** or **Retrying** with a reason | Read the reason. `Resend 403 ... only send testing emails to your own email address` means the recipient is not your Resend sign-up address: use that address, or set up a domain (below). `Resend 401` means the API key is wrong: redo steps 3 and 8. |
| History shows **Skipped** "Nobody to email" | The schedule has no recipients, or you switched off "Email me scheduled reports" in Notification preferences and your address is the only recipient. |
| Nothing happens after 5+ minutes | Supabase, SQL Editor: `select * from cron.job_run_details order by start_time desc limit 5;`. No rows means the timer is not on (redo step 11). A row with a failure message tells you why. Also check **Edge Functions, send-scheduled-reports, Logs**. |
| `Unauthorized` from the function | `CRON_SECRET` mismatch between step 8 and steps 10/11. |
| `relation ... does not exist` | A migration is missing: run 010 and 011 in the SQL Editor. |
| Email is in spam | Normal for the Resend test sender; a verified domain fixes it. |

To stop the timer at any time: `select cron.unschedule('send-scheduled-reports');`

---
## Part C. Sending to other people (needs a domain, later)
1. Buy a domain from any registrar (for example `yourbusiness.ph`).
2. Resend, **Domains**, **Add Domain**. Resend shows a few DNS records. Add them at your registrar and wait until Resend says **Verified** (minutes to a few hours).
3. Pick a sender address such as `reports@yourbusiness.ph` and run:
```
npx supabase secrets set REPORT_FROM="BizPilot Reports <reports@yourbusiness.ph>"
```
No redeploy is needed. Recipients on schedules can then be anyone (up to 5 per schedule).

## How it behaves
- Philippine time. New schedules default to 9:00 AM; every schedule has its own time. Emails can arrive up to ~5 minutes after the scheduled time.
- Daily = the previous day; weekly = the previous Monday to Sunday; monthly = the previous month.
- A failed send is retried after 5, 30 and 120 minutes; after the third failure the report is marked Failed and owners/admins (with "delivery failure alerts" on) are emailed.
- The same report is never sent twice for the same schedule and period.
- A business can have at most 50 scheduled reports per 24 hours. Free Resend plan: 100 emails a day, 3,000 a month.
- Leaked a secret? Make a new one and redo steps 8 and 11 (use `cron.unschedule` first, then `cron.schedule` again).
