import type { Metadata } from "next";
import { Onest } from "next/font/google";
import "./globals.css";

// Registry names come in Cyrillic too, so the typeface has to draw both scripts.
const onest = Onest({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-onest" });
export const metadata: Metadata = {
  title: { default: "Vendor Screening", template: "%s | Vendor Screening" },
  description: "Check a company against registries, sanctions lists and the news, and get a sourced risk report.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={onest.variable}><body>{children}</body></html>;
}
