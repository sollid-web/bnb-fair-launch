import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Familjen_Grotesk } from "next/font/google";
import "./globals.css";

const display = Familjen_Grotesk({ subsets: ["latin"], variable: "--display" });
const body = Atkinson_Hyperlegible({ subsets: ["latin"], weight: ["400", "700"], variable: "--body" });

export const metadata: Metadata = {
  title: "SealedSale",
  description: "A token sale where nobody can see your bid. Launches on Flap, on BSC testnet.",
};
export const viewport: Viewport = { themeColor: "#e8edf4" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
