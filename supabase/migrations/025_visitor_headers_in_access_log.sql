-- BizPilot migration 025 — the evaluation access log reads the visitor's IP and browser from the headers the
-- open-shared-evaluation Edge Function now sends ("x-visitor-ip", "x-visitor-user-agent").
-- Run AFTER 024. Safe to re-run.
--
-- Why: the function used to forward the visitor's browser "user-agent" on its own database call. Supabase blocks a secret
-- key that arrives with a browser user-agent, so every PIN check failed with "This link does not work". The function now
-- sends the visitor's details under its own header names; this migration makes the log read them.
-- The x-visitor-* headers are trusted ONLY when the call comes from the server (service role), so a visitor's browser
-- cannot fake the IP address written to the log.

create or replace function public.log_evaluation_event(p_business uuid, p_evaluation uuid, p_share uuid, p_action text, p_detail text, p_actor_label text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_title text; v_customer uuid; v_label text := p_actor_label; hdr json; from_server boolean := false; v_ip text; v_ua text;
begin
  if p_business is null or not exists (select 1 from public.businesses where id = p_business) then return; end if; -- e.g. the business is being deleted
  select title, customer_id into v_title, v_customer from public.evaluations where id = p_evaluation;
  if v_label is null and uid is not null then select email into v_label from auth.users where id = uid; end if;
  begin hdr := nullif(current_setting('request.headers', true), '')::json; exception when others then hdr := null; end;
  begin from_server := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role', '') = 'service_role'; exception when others then from_server := false; end;
  if from_server and nullif(trim(hdr ->> 'x-visitor-ip'), '') is not null then
    v_ip := trim(hdr ->> 'x-visitor-ip'); v_ua := hdr ->> 'x-visitor-user-agent';
  else
    v_ip := trim(split_part(coalesce(hdr ->> 'x-forwarded-for', hdr ->> 'x-real-ip', ''), ',', 1)); v_ua := hdr ->> 'user-agent';
  end if;
  insert into public.evaluation_access_log (business_id, evaluation_id, evaluation_title, customer_id, share_id, actor_id, actor_label, action, detail, ip, user_agent)
  values (p_business, p_evaluation, v_title, v_customer, p_share, uid, v_label, p_action, p_detail, nullif(left(v_ip, 64), ''), left(v_ua, 300));
end $$;
revoke all on function public.log_evaluation_event(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
