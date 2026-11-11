"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FileText, Lock } from "lucide-react";
import { supabase } from "@/lib/supabase";

type Shared = { title: string; evaluation_date: string; summary: string | null; business_name: string; client_name: string; file_name: string | null; file_path: string | null; mime_type: string | null; expires_at: string };
type Step = "loading" | "invalid" | "locked" | "pin" | "ok";

/**
 * Public page for a client or guardian. No sign-in. The link carries a secret after "#" (browsers never send that part to a server),
 * and the business gives a 6-digit PIN separately. The database checks the secret, the PIN, expiry and whether the link was switched off,
 * and logs every attempt. Five wrong PINs lock the link.
 */
export default function SharedEvaluation() {
  const [step, setStep] = useState<Step>("loading");
  const [token, setToken] = useState("");
  const [business, setBusiness] = useState("");
  const [left, setLeft] = useState(5);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [ev, setEv] = useState<Shared | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);

  useEffect(() => {
    const m = document.createElement("meta"); m.name = "robots"; m.content = "noindex, nofollow"; document.head.appendChild(m); // keep private links out of search engines
    (async () => {
      const t = window.location.hash.replace(/^#/, "").trim();
      setToken(t);
      if (!supabase || !t) return setStep("invalid");
      const { data, error } = await supabase.rpc("get_shared_evaluation", { p_token: t });
      const d = data as { status: string; business_name: string; attempts_left?: number } | null;
      if (error || !d) return setStep("invalid");
      setBusiness(d.business_name);
      if (d.status === "locked") return setStep("locked");
      setLeft(d.attempts_left ?? 5);
      setStep("pin");
    })();
    return () => { m.remove(); };
  }, []);

  async function unlock(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    if (!/^\d{6}$/.test(pin)) return setMsg("Enter the 6-digit PIN.");
    setBusy(true); setMsg("");
    const { data, error } = await supabase.rpc("unlock_shared_evaluation", { p_token: token, p_pin: pin });
    setBusy(false); setPin("");
    const d = data as ({ status: string; attempts_left?: number } & Partial<Shared>) | null;
    if (error || !d) return setStep("invalid");
    if (d.status === "locked") return setStep("locked");
    if (d.status === "wrong_pin") { setLeft(d.attempts_left ?? 0); return setMsg(`That PIN is not right. ${d.attempts_left} ${d.attempts_left === 1 ? "try" : "tries"} left before the link locks.`); }
    const s = d as Shared;
    setEv(s); setStep("ok");
    if (s.file_path) {
      const { data: u } = await supabase.storage.from("evaluations").createSignedUrl(s.file_path, 120);
      setFileUrl(u?.signedUrl ?? null);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      <div className="card p-7">
        <div className="mb-5 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-400"><Lock size={14} /> Private document</div>
        {step === "loading" && <p className="text-sm text-slate-500" role="status">Opening…</p>}
        {step === "invalid" && (
          <div role="alert">
            <h1 className="text-xl font-extrabold">This link does not work</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">It may have expired or been switched off, or it may be incomplete. Please ask the business that sent it for a new link.</p>
          </div>
        )}
        {step === "locked" && (
          <div role="alert">
            <h1 className="text-xl font-extrabold">This link is locked</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">A wrong PIN was entered too many times, so the link no longer opens.{business ? ` Please ask ${business} for a new link and PIN.` : " Please ask the business for a new link and PIN."}</p>
          </div>
        )}
        {step === "pin" && (
          <form onSubmit={unlock}>
            <p className="text-sm text-slate-500">{business}</p>
            <h1 className="mt-1 text-xl font-extrabold">Enter your PIN</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">{business || "The business"} gave you a 6-digit PIN separately from this link. Enter it to open the document.</p>
            <input className="field mt-4 max-w-[220px] text-center font-mono text-2xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="6-digit PIN"
              value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} autoFocus />
            {msg && <p role="alert" className="mt-2 text-sm text-rose-600">{msg}</p>}
            <div className="mt-4 flex items-center gap-3"><button className="btn btn-primary" disabled={busy}>{busy ? "Checking…" : "Open"}</button><span className="text-xs text-slate-400">{left} {left === 1 ? "try" : "tries"} left</span></div>
          </form>
        )}
        {step === "ok" && ev && (
          <div>
            <p className="text-sm text-slate-500">{ev.business_name}</p>
            <h1 className="mt-1 text-2xl font-extrabold">{ev.title}</h1>
            <p className="mt-1 text-sm text-slate-500">For {ev.client_name} · {new Date(ev.evaluation_date + "T12:00:00").toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" })}</p>
            {ev.summary && <p className="mt-5 whitespace-pre-line rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">{ev.summary}</p>}
            {ev.file_name && (
              <div className="mt-5">
                {fileUrl ? <a className="btn btn-primary" href={fileUrl} target="_blank" rel="noopener noreferrer"><FileText size={15} /> Open {ev.file_name}</a> : <p className="text-sm text-slate-500">Preparing the file…</p>}
                <p className="mt-2 text-xs text-slate-400">The download button works for a few minutes. If it stops, reload this page and enter the PIN again.</p>
              </div>
            )}
            <p className="mt-6 text-xs text-slate-400">This link stops working on {new Date(ev.expires_at).toLocaleString("en-PH", { dateStyle: "long", timeStyle: "short" })}. Please do not forward the link or the PIN.</p>
          </div>
        )}
      </div>
    </main>
  );
}
