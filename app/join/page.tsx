"use client";

import { useEffect, useState } from "react";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { AuthScreen, FullScreenLoading } from "@/components/AuthScreens";
import JoinInvite, { inviteSentence, previewInvite, savePendingInvite, type InvitePreview } from "@/components/JoinInvite";

/** Invite links look like /join#<secret>. The secret is kept in this browser until the person is signed in, so it also survives an email confirmation. */
function JoinFlow() {
  const { status, isDemo } = useWorkspace();
  const [token, setToken] = useState("");
  const [p, setP] = useState<InvitePreview | null>(null);
  useEffect(() => {
    const m = document.createElement("meta"); m.name = "robots"; m.content = "noindex, nofollow"; document.head.appendChild(m);
    const t = window.location.hash.replace(/^#/, "").trim();
    setToken(t); savePendingInvite(t);
    previewInvite(t).then(setP);
    return () => { m.remove(); };
  }, []);
  if (isDemo) return <main className="flex min-h-screen items-center justify-center p-5"><div className="card max-w-md p-8 text-sm text-slate-600">Invite links work only when BizPilot is connected to Supabase. This is the demo.</div></main>;
  if (status === "loading" || !token) return <FullScreenLoading />;
  if (status === "signed_out") {
    return <AuthScreen notice={<div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-base text-ink">{p ? inviteSentence(p) : "You opened an invite link."} Sign in, or create an account{p?.email_required ? " with the email address the invite was sent to" : ""}, to accept it.</div>} />;
  }
  return <JoinInvite token={token} />;
}

export default function JoinPage() {
  return <WorkspaceProvider><JoinFlow /></WorkspaceProvider>;
}
