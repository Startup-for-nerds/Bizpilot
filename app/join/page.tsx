"use client";

import { useEffect, useState } from "react";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { AuthScreen, FullScreenLoading } from "@/components/AuthScreens";
import JoinInvite, { inviteSentence, previewInvite, savePendingInvite, type InvitePreview } from "@/components/JoinInvite";

/** Invite links look like /join#<secret>. The secret is kept in this browser until the person is signed in, so it also survives an email confirmation. */
function JoinFlow() {
  const { status, isDemo } = useWorkspace();
  const [token, setToken] = useState("");
  const [checked, setChecked] = useState(false); // the link's #secret has been read
  const [p, setP] = useState<InvitePreview | null>(null);
  useEffect(() => {
    const m = document.createElement("meta"); m.name = "robots"; m.content = "noindex, nofollow"; document.head.appendChild(m);
    const t = window.location.hash.replace(/^#/, "").trim();
    setToken(t); setChecked(true);
    savePendingInvite(t); // an empty link clears any older saved invite, as before
    if (t) previewInvite(t).then(setP);
    return () => { m.remove(); };
  }, []);
  if (isDemo) return <main className="flex min-h-screen items-center justify-center p-5"><div className="card max-w-md p-8 text-sm text-slate-600">Invite links work only when BizPilot is connected to Supabase. This is the demo.</div></main>;
  if (checked && !token) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
        <div className="card p-6 sm:p-8" role="alert">
          <h1 className="text-xl font-extrabold">This invite link is incomplete</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">Open the full link from your invite message, or ask the business owner to send a new one.</p>
          <a href="/" className="btn btn-primary mt-5 w-full sm:w-auto">Go to BizPilot</a>
        </div>
      </main>
    );
  }
  if (status === "loading" || !checked) return <FullScreenLoading />;
  if (status === "signed_out") {
    return <AuthScreen notice={<div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-base text-ink">{p ? inviteSentence(p) : "You opened an invite link."} Sign in, or create an account{p?.email_required ? " with the email address the invite was sent to" : ""}, to accept it.</div>} />;
  }
  return <JoinInvite token={token} />;
}

export default function JoinPage() {
  return <WorkspaceProvider><JoinFlow /></WorkspaceProvider>;
}
