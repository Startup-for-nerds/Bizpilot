"use client";

import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import AppShell from "@/components/AppShell";
import { useEffect, useState } from "react";
import { AuthScreen, BusinessSetup, FullScreenError, FullScreenLoading } from "@/components/AuthScreens";
import { QaDataSwitch } from "@/components/QaDataSwitch";
import JoinInvite, { readPendingInvite } from "@/components/JoinInvite";

function Router() {
  const { status, error, retry, signOut, isDemo } = useWorkspace();
  const [pending, setPending] = useState("");
  useEffect(() => { setPending(readPendingInvite()); }, [status]);
  if (status === "loading") return <FullScreenLoading />;
  if (status === "signed_out") return <AuthScreen />;
  // Came back from signing up / confirming the email with an invite still waiting: offer to join first.
  if (status === "needs_business" && pending) return <JoinInvite token={pending} onCancel={() => setPending("")} />;
  if (status === "needs_business") return <BusinessSetup />;
  if (status === "error") return <FullScreenError message={error} onRetry={retry} onSignOut={signOut} />;
  return <><AppShell />{isDemo && <QaDataSwitch />}</>;
}

export default function Home() {
  return (
    <WorkspaceProvider>
      <Router />
    </WorkspaceProvider>
  );
}
