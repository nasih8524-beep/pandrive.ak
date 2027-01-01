import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PENdrive.AK · Personal Media Vault",
  description: "Private Next.js media hub for photos, videos, and audio tracks.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
