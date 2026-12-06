import type { Metadata } from "next";
import { Chakra_Petch, IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const chakra = Chakra_Petch({
  weight: ["500", "600", "700"],
  subsets: ["latin"],
  variable: "--f-disp",
  display: "swap",
});

const plexSans = IBM_Plex_Sans({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--f-ui",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  variable: "--f-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://ouroboros.build"),
  title: "Ouroboros — Infinity in Autonomy",
  description:
    "Ouroboros is a self-hosted autonomous development loop: it sizes the issue, writes the change, builds it on your own hardware and opens a draft pull request with the evidence. A person reviews and merges.",
  openGraph: {
    title: "Ouroboros — Infinity in Autonomy",
    description:
      "Autonomous development loops: issue in, draft pull request out. On your models, your build farm, your rules.",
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
