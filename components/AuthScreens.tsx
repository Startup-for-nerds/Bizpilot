"use client";

import { useState, type ReactNode } from "react";
import { BriefcaseBusiness } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { SkeletonStats } from "./ui";
import { PASSWORD_MIN, RESET_SENT_TEXT, passwordProblem } from "@/lib/password-reset";

const INDUSTRIES = ["Retail", "Restaurant & Cafe", "Distribution & Wholesale", "Professional Services", "Other"];

function Logo({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-7 flex items-center gap-3">
      <div className="grid h-12 w-12 place-items-center rounded-xl bg-brand text-on-brand"><BriefcaseBusiness size={22} /></div>
      <div><h1 className="text-2xl font-bold">{title}</h1><p className="text-sm text-slate-500">{subtitle}</p></div>
    </div>
  );
}

export function FullScreenLoading() {
  // A skeleton of the app frame, so the page keeps its shape while the workspace loads.
  return (
    <div className="min-h-screen" role="status" aria-label="Loading your workspace">
      <aside aria-hidden className="app-sidebar-skel fixed inset-y-0 left-0 hidden w-64 border-r border-slate-200 bg-surface px-4 py-6 lg:block">
        <div className="mb-8 flex items-center gap-3 px-2"><span className="skel h-9 w-9 rounded-xl" /><span className="skel h-5 w-24" /></div>
        <div className="space-y-4 px-3">{Array.from({ length: 9 }, (_, i) => <span key={i} className="skel h-4" style={{ width: `${55 + ((i * 17) % 35)}%` }} />)}</div>
      </aside>
      <main className="app-main">
        <div aria-hidden className="flex min-h-[64px] items-center border-b border-slate-200 bg-surface px-4 md:px-8"><span className="skel h-5 w-40" /></div>
        <div className="px-4 pt-6 md:px-8 md:pt-8">
          <span aria-hidden className="skel mb-6 h-9 w-56" />
          <div className="max-w-3xl"><SkeletonStats rows={4} label="Loading your workspace" /></div>
        </div>
      </main>
    </div>
  );
}

export function FullScreenError({ message, onRetry, onSignOut }: { message: string; onRetry: () => void; onSignOut: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <div className="card w-full max-w-md p-8 text-center">
        <h1 className="text-lg font-bold">We could not load your workspace</h1>
        <p role="alert" className="mt-2 text-base text-rose-600">{message}</p>
        <p className="mt-2 text-xs text-slate-500">If this mentions a missing table or function, run the latest SQL migration (see README).</p>
        <div className="mt-5 flex justify-center gap-2">
          <button className="btn btn-primary" onClick={onRetry}>Try again</button>
          <button className="btn btn-light" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </main>
  );
}

export function AuthScreen({ notice }: { notice?: ReactNode } = {}) {
  const { signIn, signUp, requestPasswordReset } = useWorkspace();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const go = (m: "login" | "signup" | "forgot") => { setMode(m); setMessage(""); setSent(false); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    if (mode === "forgot") {
      if (!email.trim()) { setMessage("Enter your email address."); return; }
      setBusy(true);
      await requestPasswordReset(email);
      setBusy(false);
      setSent(true);
      return;
    }
    if (mode === "login" && (!email.trim() || !password)) { setMessage("Enter your email and password."); return; }
    if (mode === "signup" && !email.trim()) { setMessage("Enter your email and a password."); return; }
    if (mode === "signup") { const bad = passwordProblem(password); if (bad) { setMessage(bad); return; } }
    setBusy(true);
    const result = mode === "login" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (result) setMessage(result);
  }

  const title = mode === "login" ? "Welcome back" : mode === "signup" ? "Create your account" : "Reset your password";
  const lead = mode === "login" ? "Sign in to access your business workspace." : mode === "signup" ? "Set up BizPilot for your business." : "Enter your email and we will send you a link to set a new password.";

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <form onSubmit={submit} className="card w-full max-w-md p-6 sm:p-8">
        <Logo title="BizPilot" subtitle="Business clarity starts here." />
        {notice}
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mb-5 mt-1 text-sm text-slate-500">{lead}</p>
        {mode === "forgot" && sent ? (
          <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-base text-ink">{RESET_SENT_TEXT}</p>
        ) : (
          <div className="space-y-3">
            <label className="block text-sm font-semibold">Email address
              <input className="field mt-2 font-normal" type="email" autoComplete="email" placeholder="e.g. owner@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {mode !== "forgot" && (
              <label className="block text-sm font-semibold">Password
                <input className="field mt-2 font-normal" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder={mode === "signup" ? `At least ${PASSWORD_MIN} characters` : undefined} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            )}
            {mode === "login" && <p className="text-right text-sm"><button type="button" className="link" onClick={() => go("forgot")}>Forgot password?</button></p>}
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Please wait..." : mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : "Send reset link"}</button>
          </div>
        )}
        {message && <p role="alert" className="mt-4 text-sm text-rose-600">{message}</p>}
        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "forgot" ? (
            <button type="button" className="link" onClick={() => go("login")}>Back to sign in</button>
          ) : (
            <>
              {mode === "login" ? "New to BizPilot?" : "Already have an account?"}{" "}
              <button type="button" className="link" onClick={() => go(mode === "login" ? "signup" : "login")}>
                {mode === "login" ? "Create account" : "Sign in"}
              </button>
            </>
          )}
        </p>
      </form>
    </main>
  );
}

export function BusinessSetup() {
  const { createBusiness, signOut } = useWorkspace();
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState(INDUSTRIES[0]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setMessage("Enter your business name."); return; }
    setBusy(true);
    const err = await createBusiness(name, industry);
    setBusy(false);
    if (err) setMessage(err);
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <form onSubmit={submit} className="card w-full max-w-lg p-6 sm:p-8">
        <Logo title="Set up your business" subtitle="Create your first workspace." />
        <div className="space-y-4">
          <label className="block text-sm font-semibold">Business name
            <input className="field mt-2" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Northstar Trading" />
          </label>
          <label className="block text-sm font-semibold">Industry
            <select className="field mt-2" value={industry} onChange={(e) => setIndustry(e.target.value)}>
              {INDUSTRIES.map((x) => <option key={x}>{x}</option>)}
            </select>
          </label>
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Creating..." : "Create workspace"}</button>
          {message && <p className="text-sm text-rose-600">{message}</p>}
          <p className="text-center text-sm text-slate-500">Joining someone else&rsquo;s business? Open the invite link they sent you instead of creating a workspace.</p>
          <button type="button" className="link mx-auto block min-h-[44px] text-sm" onClick={signOut}>Sign out</button>
        </div>
      </form>
    </main>
  );
}
