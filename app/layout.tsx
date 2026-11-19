import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";
import { SIDEBAR_COOKIE, parseSidebar } from "@/lib/sidebar";

export const metadata: Metadata = {
  title: "BizPilot | Business Management",
  description: "Business management and automated reporting workspace",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f6f5" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1514" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Reading the request headers makes every page render per request, which Next.js needs to put the
  // Content-Security-Policy nonce (set in middleware.ts) on its scripts.
  await headers();
  // The appearance the owner picked in Settings. Light unless they chose otherwise; read on the server so
  // the page never flashes the wrong theme.
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  // The computer sidebar (full or icons), also read on the server so the first paint has the right width.
  const sidebar = parseSidebar(jar.get(SIDEBAR_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme} data-sidebar={sidebar} data-sidebar-content={sidebar}>
      <body>{children}</body>
    </html>
  );
}
