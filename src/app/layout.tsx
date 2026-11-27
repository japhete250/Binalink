import type { Metadata } from "next";
import type { ReactNode } from "react";
import { messages } from "@/i18n/translations";
import "./globals.css";

export const metadata: Metadata = {
  title: `${messages.rw.brand} | ${messages.rw.tagline}`,
  description: messages.rw.metadataDescription,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="rw" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
