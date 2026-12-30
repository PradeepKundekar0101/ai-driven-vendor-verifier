import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

const schibsted = Schibsted_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-schibsted" });
export const metadata: Metadata = {
  title: { default: "Vendor Screening", template: "%s | Vendor Screening" },
  description: "Check a company against registries, sanctions lists and the news, and get a sourced risk report.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={schibsted.variable}><body>{children}</body></html>;
}
