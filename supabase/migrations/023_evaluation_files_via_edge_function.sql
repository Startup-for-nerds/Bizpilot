-- BizPilot migration 023 — client links open evaluation files only through the open-shared-evaluation Edge Function.
-- Run AFTER 022. Safe to re-run. Deploy the Edge Function first (docs/PROGRESS_REPORT.md), or client links cannot open files.
--
-- Why: since 022, a correct PIN made the evaluation file readable in storage for 10 minutes by ANYONE who listed the
-- bucket (any signed-in user or the public app key), not just the client. Now:
--   * The storage bucket is readable only by staff who may open the evaluation (author, assigned employee, owner/admin).
--   * The PIN check (unlock_shared_evaluation) can only be called by the Edge Function, which then hands the client a
--     2-minute download address for that one file. Step 1 of the link page (get_shared_evaluation) is unchanged.

create or replace function public.can_read_evaluation_file(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evaluations e
     where e.file_path = p_name and public.can_view_evaluation(e.business_id, e.appointment_id, e.author_id));
$$;
revoke all on function public.can_read_evaluation_file(text) from public;
grant execute on function public.can_read_evaluation_file(text) to anon, authenticated;

revoke all on function public.unlock_shared_evaluation(text, text) from public, anon, authenticated;
grant execute on function public.unlock_shared_evaluation(text, text) to service_role;
