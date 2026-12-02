import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { WalletShell } from "@/components/WalletShell";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
});

export const metadata: Metadata = {
  title: "ClearPay Solana — Pay & Request Money in Plain Local Currency",
  description:
    "Everyday Solana payments with zero crypto jargon: price in your local currency, pay with any coin you hold, and check token safety in plain English.",
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable}>
      <body className="min-h-screen antialiased">
        <WalletShell>{children}</WalletShell>
      </body>
    </html>
  );
}
