import type { Metadata, Viewport } from "next";
import "./globals.css";

import { JetBrains_Mono, Manrope } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import ServiceWorker from "@/components/ServiceWorker";
import { Analytics } from "@vercel/analytics/next";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, TWITTER_IMAGE, siteUrl } from "@/lib/site";

// Syntra type: Manrope for everything people read and click -- geometric,
// open apertures, crisp at 12-14px, confident at 28px. JetBrains Mono only
// for small technical accents (times, durations, links, codes).
const sans = Manrope({ subsets: ["latin"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

// Lets the call UI use the full screen and respect device safe areas.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#111116" },
    { media: "(prefers-color-scheme: dark)", color: "#111116" },
  ],
};

// Defaults for every page; public pages refine them, private ones opt out of indexing.
export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: SITE_NAME, template: "%s · Syntra" },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  manifest: "/manifest.json",
  appleWebApp: { title: SITE_NAME, capable: true, statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_GB",
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    description: SITE_DESCRIPTION,
    images: [TWITTER_IMAGE],
  },
};

// Dark is the default; a saved Light or System choice is applied before first paint.
const themeScript = `try{var t=localStorage.getItem("syntra-theme");if(t==="light"||t==="system")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider
      // Only Clerk's own components read these (the auth pages); plain words
      // that add to the page around them instead of repeating it.
      localization={{
        signIn: { start: { title: "Sign in to Syntra", subtitle: "Continue with an account below, or use your email or username." } },
        signUp: { start: { title: "Create your account", subtitle: "It takes a minute. You can invite your team afterwards." } },
      }}
      appearance={{
        layout: {
          unsafe_disableDevelopmentModeWarnings: true,
          logoImageUrl: "/logo-2.png",
          socialButtonsVariant: "iconButton",
        },
      }}
    >
      <html lang="en" suppressHydrationWarning>
        <head>
          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        </head>
        <body
          className={`${sans.variable} ${mono.variable} bg-canvas font-sans text-content antialiased`}
          suppressHydrationWarning={true}
        >
          <TooltipProvider delayDuration={350} skipDelayDuration={150}>
            {children}
          </TooltipProvider>
          <Analytics />
          <ServiceWorker />
          <Toaster />
        </body>
      </html>
    </ClerkProvider>
  );
}
