"use client";

import { useState, type ReactNode } from "react";
import { BriefcaseBusiness } from "lucide-react";
import { useWorkspace } from "@/lib/workspace";
import { LoadingState } from "./ui";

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
  return <main className="flex min-h-screen items-center justify-center"><LoadingState label="Loading your workspace..." /></main>;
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
  const { signIn, signUp } = useWorkspace();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    if (!email.trim() || password.length < 6) { setMessage("Enter your email and a password of at least 6 characters."); return; }
    setBusy(true);
    const result = mode === "login" ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (result) setMessage(result);
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <form onSubmit={submit} className="card w-full max-w-md p-6 sm:p-8">
        <Logo title="BizPilot" subtitle="Business clarity starts here." />
        {notice}
        <h2 className="text-xl font-bold">{mode === "login" ? "Welcome back" : "Create your account"}</h2>
        <p className="mb-5 mt-1 text-sm text-slate-500">Sign in to access your business workspace.</p>
        <div className="space-y-3">
          <label className="block text-sm font-semibold">Email address
            <input className="field mt-2 font-normal" type="email" autoComplete="email" placeholder="e.g. owner@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="block text-sm font-semibold">Password
            <input className="field mt-2 font-normal" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="At least 6 characters" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}</button>
        </div>
        {message && <p role="alert" className="mt-4 text-sm text-rose-600">{message}</p>}
        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "login" ? "New to BizPilot?" : "Already have an account?"}{" "}
          <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMessage(""); }}>
            {mode === "login" ? "Create account" : "Sign in"}
          </button>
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
