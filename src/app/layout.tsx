import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AutoApply Open — Autonomous AI Job Search & Auto-Apply",
  description:
    "100% open-source autonomous job search and application platform. Sign in with Google, GitHub, or LinkedIn, upload your resume, discover real jobs, and auto-apply.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased selection:bg-emerald-500/30">
        {children}
      </body>
    </html>
  );
}
