import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BizPilot | Business Management",
  description: "Business management and automated reporting workspace",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
