import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Secretaria IA",
  description: "Atendimento automatizado por IA para WhatsApp e Instagram Direct.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
