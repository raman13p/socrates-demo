import localFont from "next/font/local";
import type { Metadata } from "next";
import "./globals.css";

// Geist (SIL Open Font License), served from here so a build needs no network. The second file has ₹
// and accented letters, and browsers load it only for those.
const geist = localFont({ src: "./fonts/geist-latin.woff2", weight: "100 900", variable: "--geist-latin", adjustFontFallback: false });
const geistExt = localFont({
  src: "./fonts/geist-latin-ext.woff2",
  weight: "100 900",
  variable: "--geist-ext",
  adjustFontFallback: false,
  preload: false,
  declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+1E00-1E9F, U+20A0-20AB, U+20AD-20C0" }],
});

const description = "Practise consulting cases with an AI interviewer, talk through your reasoning and get a report on your performance.";

export const metadata: Metadata = {
  title: { default: "Socrates · Case interview practice", template: "%s · Socrates" },
  description,
  openGraph: { title: "Socrates · Case interview practice", description },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${geistExt.variable}`}>
      <body>{children}</body>
    </html>
  );
}
