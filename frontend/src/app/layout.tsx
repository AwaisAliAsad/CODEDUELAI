import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import ContentGuard from "@/components/ContentGuard";
import "./globals.css";

const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-manrope" });

export const metadata: Metadata = {
  title: "CodeDuel AI · Live AI mock interviews for CS students",
  description:
    "Practise spoken technical interviews with Nova, an AI interviewer. Get scored on a published rubric: half on your answers, half on how you present.",
  openGraph: {
    title: "CodeDuel AI · Live AI mock interviews",
    description: "Talk to Nova, answer follow ups, and get a rubric based report.",
    type: "website",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={manrope.variable}>
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-ink"
        >
          Skip to content
        </a>
        {children}
        <ContentGuard />
      </body>
    </html>
  );
}
