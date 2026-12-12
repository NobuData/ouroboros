import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { TAGLINE } from "./teaser";

// Font files are vendored (latin subset, from Google Fonts) rather than loaded via next/font/google:
// Google sometimes answers CI runners with `/l/font?kit=…&skey=…` URLs, which
// Turbopack's font loader cannot parse, and the build then fails outright.
const chakra = localFont({
  src: [
    { path: "./fonts/ChakraPetch-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ChakraPetch-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/ChakraPetch-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--f-disp",
  display: "swap",
});

const plexSans = localFont({
  src: "./fonts/IBMPlexSans-Variable.woff2",
  weight: "400 600",
  style: "normal",
  variable: "--f-ui",
  display: "swap",
});

const plexMono = localFont({
  src: [
    { path: "./fonts/IBMPlexMono-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBMPlexMono-500.woff2", weight: "500", style: "normal" },
  ],
  variable: "--f-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://ouroboros.build"),
  title: "Ouroboros — Coming soon",
  description: TAGLINE,
  openGraph: {
    title: "Ouroboros — Coming soon",
    description: TAGLINE,
    url: "https://ouroboros.build",
    siteName: "Ouroboros",
    images: [{ url: "/logo-lockup.png", width: 571, height: 443 }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${chakra.variable} ${plexSans.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("theme");if(t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
