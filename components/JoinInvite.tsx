"use client";

import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useWorkspace } from "@/lib/workspace";

export const PENDING_INVITE_KEY = "bizpilot_pending_invite";
export const readPendingInvite = () => { try { return localStorage.getItem(PENDING_INVITE_KEY) ?? ""; } catch { return ""; } };
export const savePendingInvite = (t: string) => { try { if (t) localStorage.setItem(PENDING_INVITE_KEY, t); else localStorage.removeItem(PENDING_INVITE_KEY); } catch { /* storage blocked: the link still works while this tab is open */ } };

export type InvitePreview = { business_name: string; role: string; employee_name: string | null; email_required: boolean; expires_at: string };
const ROLE_TEXT: Record<string, string> = { admin: "an admin", manager: "a manager", staff: "a staff member" };

export async function previewInvite(token: string): Promise<InvitePreview | null> {
  if (!supabase || !token) return null;
  const { data, error } = await supabase.rpc("get_business_invite", { p_token: token });
  return error ? null : ((data as InvitePreview | null) ?? null);
}

export function inviteSentence(p: InvitePreview) {
  return `You are invited to join ${p.business_name} as ${ROLE_TEXT[p.role] ?? p.role}${p.employee_name ? ` (employee record: ${p.employee_name})` : ""}.`;
}

/** Shown to a signed-in person who opened an invite link. */
export default function JoinInvite({ token, onCancel }: { token: string; onCancel?: () => void }) {
  const { acceptInvite, user, status, business, signOut } = useWorkspace();
  const [p, setP] = useState<InvitePreview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { previewInvite(token).then(setP); }, [token]);

  async function join() {
    setBusy(true); setMsg("");
    const r = await acceptInvite(token);
    setBusy(false);
    if (r.error) return setMsg(r.error);
    savePendingInvite("");
    window.location.href = "/";
  }
  function dismiss() { savePendingInvite(""); if (onCancel) onCancel(); else window.location.href = "/"; }

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <div className="card w-full max-w-md p-8">
        <div className="mb-5 w-fit rounded-2xl bg-blue-50 p-4 text-blue-600"><UserPlus size={24} /></div>
        {p === undefined ? <p className="text-sm text-slate-500" role="status">Checking the invite…</p> : p === null ? (
          <div role="alert">
            <h1 className="text-xl font-extrabold">This invite does not work</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">It may have expired, already been used or been switched off. Ask the business owner for a new invite link.</p>
            <button className="btn btn-light mt-5" onClick={dismiss}>Continue</button>
          </div>
        ) : (
          <div>
            <h1 className="text-xl font-extrabold">Join {p.business_name}</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">{inviteSentence(p)}</p>
            <p className="mt-2 text-xs text-slate-500">Signed in as <strong>{user?.email}</strong>.{p.email_required ? " This invite only works for the email address it was sent to." : ""}</p>
            {status === "ready" && business && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">You already belong to {business.name}. BizPilot opens the first business you joined; switching between businesses is not available yet. To use {p.business_name}, join with a different account.</p>}
            {msg && <p role="alert" className="mt-3 text-sm text-rose-600">{msg}</p>}
            <div className="mt-5 flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={busy} onClick={join}>{busy ? "Joining…" : `Join ${p.business_name}`}</button>
              <button className="btn btn-light" onClick={dismiss}>Not now</button>
            </div>
            <button type="button" className="mt-4 text-xs text-slate-400 hover:text-slate-600" onClick={signOut}>Use a different account</button>
          </div>
        )}
      </div>
    </main>
  );
}
