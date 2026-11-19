"use client";

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { AuthScreen } from "@/components/AuthScreens";
import { newPasswordProblem, resetTokenFrom } from "@/lib/password-reset";
import { carryNotice } from "@/lib/notice";

/** Reset links look like /reset?token_hash=…&type=recovery (Supabase email template, design §4.1).
 *  The token is used only after "Continue", so an email scanner opening the link does not spend it. */
type Step = "start" | "ready" | "checking" | "invalid" | "form" | "saving" | "again";

function ResetFlow() {
  const { isDemo } = useWorkspace();
  const [step, setStep] = useState<Step>("start");
  const [token, setToken] = useState<string | null>(null);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const m = document.createElement("meta"); m.name = "robots"; m.content = "noindex, nofollow"; document.head.appendChild(m);
    const t = resetTokenFrom(window.location.search);
    setToken(t); setStep(t ? "ready" : "invalid");
    return () => { m.remove(); };
  }, []);

  async function check() {
    if (!supabase || !token) return setStep("invalid");
    setStep("checking");
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: token });
    window.history.replaceState(null, "", "/reset"); // the token is spent either way: keep it out of the address
    setStep(error ? "invalid" : "form");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = newPasswordProblem(a, b);
    if (problem) return setMessage(problem);
    if (!supabase) return;
    setMessage(""); setStep("saving");
    const { error } = await supabase.auth.updateUser({ password: a });
    if (error) { setStep("form"); setMessage("The password could not be saved. Try another password, or ask for a new link."); return; }
    // A reset often means the old password got out: other devices must sign in again (their access ends within the hour).
    await supabase.auth.signOut({ scope: "others" });
    carryNotice("Password changed. Other devices will be signed out within the hour.");
    window.location.href = "/";
  }

  if (isDemo) return <main className="flex min-h-screen items-center justify-center p-5"><div className="card max-w-md p-8 text-sm text-slate-600">Password reset works only when BizPilot is connected to Supabase. This is the demo.</div></main>;
  if (step === "again") return <AuthScreen initialMode="forgot" />;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      <div className="card p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-slate-500"><KeyRound size={16} /> Password reset</div>
        {step === "start" && <p className="text-sm text-slate-500" role="status">Opening…</p>}
        {(step === "ready" || step === "checking") && (
          <div>
            <h1 className="text-xl font-extrabold">Reset your password</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">Continue to set a new password for your BizPilot account.</p>
            <button className="btn btn-primary mt-5 w-full sm:w-auto" onClick={check} disabled={step === "checking"}>{step === "checking" ? "Checking your link…" : "Continue"}</button>
          </div>
        )}
        {step === "invalid" && (
          <div role="alert">
            <h1 className="text-xl font-extrabold">This reset link does not work</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">It has expired or was already used, or it is incomplete. Ask for a new link.</p>
            <button className="btn btn-primary mt-5 w-full sm:w-auto" onClick={() => setStep("again")}>Send a new link</button>
          </div>
        )}
        {(step === "form" || step === "saving") && (
          <form onSubmit={save}>
            <h1 className="text-xl font-extrabold">Set a new password</h1>
            <div className="mt-5 space-y-3">
              <label className="block text-sm font-semibold">New password
                <input className="field mt-2 font-normal" type="password" autoComplete="new-password" placeholder="At least 6 characters" value={a} onChange={(e) => setA(e.target.value)} /></label>
              <label className="block text-sm font-semibold">Type it again
                <input className="field mt-2 font-normal" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></label>
              <button className="btn btn-primary w-full" disabled={step === "saving"}>{step === "saving" ? "Saving…" : "Save new password"}</button>
            </div>
            {message && <p role="alert" className="mt-4 text-sm text-rose-600">{message}</p>}
          </form>
        )}
      </div>
    </main>
  );
}

export default function ResetPage() {
  return <WorkspaceProvider><ResetFlow /></WorkspaceProvider>;
}
