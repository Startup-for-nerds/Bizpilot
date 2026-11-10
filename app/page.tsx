"use client";

import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import AppShell from "@/components/AppShell";
import { AuthScreen, BusinessSetup, FullScreenError, FullScreenLoading } from "@/components/AuthScreens";

function Router() {
  const { status, error, retry, signOut } = useWorkspace();
  if (status === "loading") return <FullScreenLoading />;
  if (status === "signed_out") return <AuthScreen />;
  if (status === "needs_business") return <BusinessSetup />;
  if (status === "error") return <FullScreenError message={error} onRetry={retry} onSignOut={signOut} />;
  return <AppShell />;
}

export default function Home() {
  return (
    <WorkspaceProvider>
      <Router />
    </WorkspaceProvider>
  );
}
