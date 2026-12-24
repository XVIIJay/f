import "@fontsource-variable/bricolage-grotesque/index.css";
import "@fontsource-variable/instrument-sans/index.css";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Offcut",
  description: "Upload raw footage and get it back without the dead air.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <header className="mx-auto max-w-6xl px-5 pt-6">
          <Link href="/" className="font-display text-2xl font-bold tracking-tight">
            Offcut
          </Link>
        </header>
        <main className="mx-auto max-w-6xl px-5 pt-8 pb-24">{children}</main>
      </body>
    </html>
  );
}
