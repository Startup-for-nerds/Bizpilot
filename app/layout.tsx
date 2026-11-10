import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "BizPilot | Business Management",
  description: "Business management and automated reporting workspace",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Reading the request headers makes every page render per request, which Next.js needs to put the
  // Content-Security-Policy nonce (set in middleware.ts) on its scripts.
  await headers();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
